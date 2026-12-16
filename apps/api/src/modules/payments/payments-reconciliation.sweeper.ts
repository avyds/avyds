import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { PaymentStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { PaymentsService } from './payments.service';

/**
 * Scheduler tick. The effective run interval comes from
 * PAYMENTS_RECONCILE_INTERVAL_SECONDS and is enforced inside handleInterval,
 * so operators can tune it without changing the cron expression. A tick that
 * arrives before the interval elapsed is a cheap no-op.
 */
const TICK_INTERVAL_MS = 10_000;

interface BackoffState {
  failures: number;
  nextAttemptAt: number;
}

export interface PaymentsReconciliationResult {
  attempted: number;
  activated: number;
  failed: number;
  skipped: number;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

@Injectable()
export class PaymentsReconciliationSweeper {
  private running = false;
  private lastRunAt = 0;
  /**
   * Per-payment retry state. A failed activation transaction rolls back, so
   * the payment row (and its updatedAt) is unchanged by an attempt; without a
   * schema change this in-memory map is the only place to remember that a
   * payment already failed. It is intentionally process-local: on restart each
   * stuck payment gets one fresh attempt, which is harmless because
   * activatePaidPayment is idempotent under its row lock.
   */
  private readonly backoff = new Map<string, BackoffState>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly config: ConfigService,
    private readonly logger: Logger,
  ) {}

  @Interval(TICK_INTERVAL_MS)
  async handleInterval(): Promise<void> {
    if (!this.config.getOrThrow<boolean>('PAYMENTS_RECONCILE_ENABLED')) {
      return;
    }

    if (this.running) {
      return;
    }

    const now = Date.now();
    const intervalMs =
      this.config.getOrThrow<number>('PAYMENTS_RECONCILE_INTERVAL_SECONDS') *
      1000;

    if (now - this.lastRunAt < intervalMs) {
      return;
    }

    this.running = true;
    const startedAt = now;

    try {
      await this.sweepOnce(new Date(now));
    } catch (error) {
      this.logger.error(
        `payments_reconcile_sweep_failed errorName=${errorName(error)} durationMs=${
          Date.now() - startedAt
        }`,
      );
    } finally {
      this.running = false;
      this.lastRunAt = Date.now();
    }
  }

  /**
   * Retries activation for PAID payments that never got linked to a
   * subscription, for example because the plan was inactive when the payment
   * callback activated it. It reuses PaymentsService.activatePaidPayment,
   * which takes a FOR UPDATE lock on the payment row and re-reads it under the
   * lock: a concurrent callback and a sweep can never extend the same payment
   * twice, and a payment already linked is a no-op.
   *
   * A payment is eligible only when it has been PAID and unlinked for at least
   * PAYMENTS_RECONCILE_MIN_AGE_SECONDS (updatedAt window), so the sweeper does
   * not race a callback that is still activating it. Failed attempts do not
   * change the row, so they are tracked in memory with exponential backoff
   * (base/max envs); once a payment failed PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS
   * times the failure is logged at error level for alerting instead of warn.
   * Each run processes at most PAYMENTS_RECONCILE_MAX_BATCHES ×
   * PAYMENTS_RECONCILE_BATCH_SIZE payments and never attempts the same payment
   * twice within one run.
   */
  async sweepOnce(now = new Date()): Promise<PaymentsReconciliationResult> {
    const batchSize = this.config.getOrThrow<number>(
      'PAYMENTS_RECONCILE_BATCH_SIZE',
    );
    const maxBatches = this.config.getOrThrow<number>(
      'PAYMENTS_RECONCILE_MAX_BATCHES',
    );
    const minAgeSeconds = this.config.getOrThrow<number>(
      'PAYMENTS_RECONCILE_MIN_AGE_SECONDS',
    );
    const retryBaseSeconds = this.config.getOrThrow<number>(
      'PAYMENTS_RECONCILE_RETRY_BASE_SECONDS',
    );
    const retryMaxSeconds = this.config.getOrThrow<number>(
      'PAYMENTS_RECONCILE_RETRY_MAX_SECONDS',
    );
    const alertAfterAttempts = this.config.getOrThrow<number>(
      'PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS',
    );
    const nowMs = now.getTime();
    const cutoff = new Date(nowMs - minAgeSeconds * 1000);
    const startedAt = Date.now();

    const dueBackoffIds = [...this.backoff.entries()]
      .filter(([, state]) => state.nextAttemptAt > nowMs)
      .map(([id]) => id);

    const attempted = new Set<string>();
    const seen = new Set<string>();
    const result: PaymentsReconciliationResult = {
      attempted: 0,
      activated: 0,
      failed: 0,
      skipped: 0,
    };

    let batches = 0;

    while (batches < maxBatches) {
      const excluded = [...attempted, ...dueBackoffIds];

      const rows = await this.prisma.payment.findMany({
        where: {
          status: PaymentStatus.PAID,
          subscriptionId: null,
          updatedAt: { lte: cutoff },
          ...(excluded.length > 0 ? { id: { notIn: excluded } } : {}),
        },
        select: { id: true },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        take: batchSize,
      });

      if (rows.length === 0) {
        break;
      }

      batches += 1;

      for (const row of rows) {
        attempted.add(row.id);
        seen.add(row.id);
        result.attempted += 1;

        try {
          const activated = await this.payments.activatePaidPayment(row.id);

          if (activated) {
            result.activated += 1;
            this.backoff.delete(row.id);
          } else {
            // The payment stopped being PAID (refund/cancel) or disappeared
            // between the query and the lock: nothing left to retry.
            result.skipped += 1;
            this.backoff.delete(row.id);
          }
        } catch (error) {
          result.failed += 1;
          const failures = (this.backoff.get(row.id)?.failures ?? 0) + 1;
          const delaySeconds = Math.min(
            retryBaseSeconds * 2 ** (failures - 1),
            retryMaxSeconds,
          );
          const nextAttemptAt = nowMs + delaySeconds * 1000;

          this.backoff.set(row.id, { failures, nextAttemptAt });

          const message = `payment reconcile failed paymentId=${row.id} attempts=${failures} nextAttemptAt=${new Date(
            nextAttemptAt,
          ).toISOString()} errorName=${errorName(error)}`;

          if (failures >= alertAfterAttempts) {
            this.logger.error(`stuck_${message}`);
          } else {
            this.logger.warn(message);
          }
        }
      }

      if (rows.length < batchSize) {
        break;
      }
    }

    // Drop backoff entries that were due but not returned by any query: the
    // payment was resolved elsewhere or it fell outside this run's cap. Either
    // way the next run starts it from a clean state instead of leaking entries.
    for (const [id, state] of this.backoff) {
      if (!seen.has(id) && state.nextAttemptAt <= nowMs) {
        this.backoff.delete(id);
      }
    }

    if (result.attempted > 0) {
      const remaining = [...this.backoff.values()].length;

      this.logger.log(
        `payments_reconcile_sweep attempted=${result.attempted} activated=${
          result.activated
        } failed=${result.failed} skipped=${result.skipped} backoff=${remaining} batches=${batches} durationMs=${
          Date.now() - startedAt
        }`,
      );
    }

    return result;
  }
}
