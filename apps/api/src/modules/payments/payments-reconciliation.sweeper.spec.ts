import { Logger, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { PaymentStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { PaymentsReconciliationSweeper } from './payments-reconciliation.sweeper';
import { PaymentsService } from './payments.service';

const NOW = new Date('2026-12-16T12:00:00Z');
const ONE_HOUR_MS = 60 * 60 * 1000;

interface PaymentRow {
  id: string;
  userId: string;
  planId: string;
  status: PaymentStatus;
  subscriptionId: string | null;
  updatedAt: Date;
}

interface FindManyArgs {
  where: {
    status?: PaymentStatus;
    subscriptionId?: string | null;
    updatedAt?: { lte?: Date };
    id?: { notIn?: string[] };
  };
  select?: { id: boolean };
  orderBy?: Array<Record<string, 'asc' | 'desc'>>;
  take?: number;
}

interface TxMock {
  $queryRaw: jest.Mock;
  payment: { findUnique: jest.Mock; update: jest.Mock };
  subscription: { findUnique: jest.Mock };
}

function makeRow(id: string, overrides: Partial<PaymentRow> = {}): PaymentRow {
  return {
    id,
    userId: '11111111-1111-4111-8111-111111111111',
    planId: 'pro',
    status: PaymentStatus.PAID,
    subscriptionId: null,
    updatedAt: new Date(NOW.getTime() - ONE_HOUR_MS),
    ...overrides,
  };
}

function buildConfig(
  overrides: Partial<Record<string, unknown>> = {},
): ConfigService {
  const values: Record<string, unknown> = {
    PAYMENTS_RECONCILE_ENABLED: true,
    PAYMENTS_RECONCILE_INTERVAL_SECONDS: 300,
    PAYMENTS_RECONCILE_BATCH_SIZE: 50,
    PAYMENTS_RECONCILE_MAX_BATCHES: 4,
    PAYMENTS_RECONCILE_MIN_AGE_SECONDS: 60,
    PAYMENTS_RECONCILE_RETRY_BASE_SECONDS: 30,
    PAYMENTS_RECONCILE_RETRY_MAX_SECONDS: 3600,
    PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS: 5,
    ...overrides,
  };

  return {
    getOrThrow: (key: string) => {
      if (!(key in values)) {
        throw new Error(`unexpected config key ${key}`);
      }
      return values[key];
    },
  } as unknown as ConfigService;
}

function matchesWhere(row: PaymentRow, where: FindManyArgs['where']): boolean {
  if (where.status !== undefined && row.status !== where.status) {
    return false;
  }

  if (
    'subscriptionId' in where &&
    row.subscriptionId !== where.subscriptionId
  ) {
    return false;
  }

  if (
    where.updatedAt?.lte &&
    row.updatedAt.getTime() > where.updatedAt.lte.getTime()
  ) {
    return false;
  }

  if (where.id?.notIn?.includes(row.id)) {
    return false;
  }

  return true;
}

describe('PaymentsReconciliationSweeper', () => {
  let rows: PaymentRow[];
  let planActive: boolean;
  let nextSubscriptionId: number;
  let findMany: jest.Mock;
  let activatePaidPlanInTransaction: jest.Mock;
  let log: jest.Mock;
  let warn: jest.Mock;
  let error: jest.Mock;
  let logger: Logger;
  let prisma: { payment: { findMany: jest.Mock }; $transaction: jest.Mock };
  let tx: TxMock;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);

    rows = [];
    planActive = true;
    nextSubscriptionId = 0;

    findMany = jest.fn((args: FindManyArgs) => {
      const selected = rows
        .filter((row) => matchesWhere(row, args.where))
        .sort(
          (left, right) =>
            left.updatedAt.getTime() - right.updatedAt.getTime() ||
            left.id.localeCompare(right.id),
        )
        .slice(0, args.take);

      return Promise.resolve(selected.map((row) => ({ id: row.id })));
    });

    const txMock: TxMock = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'locked' }]),
      payment: {
        findUnique: jest.fn((args: { where: { id: string } }) =>
          Promise.resolve(rows.find((row) => row.id === args.where.id) ?? null),
        ),
        update: jest.fn(
          (args: {
            where: { id: string };
            data: { subscriptionId?: string };
          }) => {
            const row = rows.find((entry) => entry.id === args.where.id);

            if (row && args.data.subscriptionId) {
              row.subscriptionId = args.data.subscriptionId;
            }

            return Promise.resolve(row);
          },
        ),
      },
      subscription: {
        findUnique: jest.fn((args: { where: { id: string } }) =>
          Promise.resolve(
            rows.some((row) => row.subscriptionId === args.where.id)
              ? { id: args.where.id }
              : null,
          ),
        ),
      },
    };
    tx = txMock;

    prisma = {
      payment: { findMany },
      $transaction: jest.fn((callback: (client: TxMock) => unknown) =>
        Promise.resolve(callback(txMock)),
      ),
    };

    activatePaidPlanInTransaction = jest.fn(() => {
      if (!planActive) {
        return Promise.reject(
          new NotFoundException({
            code: 'NOT_FOUND',
            message: 'plan not found',
          }),
        );
      }

      nextSubscriptionId += 1;

      return Promise.resolve({ id: `subscription-${nextSubscriptionId}` });
    });

    log = jest.fn();
    warn = jest.fn();
    error = jest.fn();
    logger = { log, warn, error } as unknown as Logger;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  function createSweeper(
    configOverrides: Partial<Record<string, unknown>> = {},
  ): PaymentsReconciliationSweeper {
    const paymentsService = new PaymentsService(
      prisma as unknown as PrismaService,
      { toSummary: jest.fn() } as unknown as PlansService,
      {
        activatePaidPlanInTransaction,
      } as unknown as SubscriptionsService,
      {
        name: 'zarinpal',
        configured: true,
        initiate: jest.fn(),
        verify: jest.fn(),
      },
      {
        getOrThrow: (key: string) =>
          key === 'ZARINPAL_CALLBACK_URL'
            ? 'https://example.com/api/payments/callback'
            : 'https://example.com',
      } as unknown as ConfigService,
    );

    return new PaymentsReconciliationSweeper(
      prisma as unknown as PrismaService,
      paymentsService,
      buildConfig(configOverrides),
      logger,
    );
  }

  it('does nothing when reconciliation is disabled', async () => {
    const sweeper = createSweeper({ PAYMENTS_RECONCILE_ENABLED: false });

    await sweeper.handleInterval();

    expect(findMany).not.toHaveBeenCalled();
  });

  it('activates a stuck payment after the plan is reactivated, without a new callback', async () => {
    rows = [makeRow('payment-1')];
    planActive = false;

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(new Date())).resolves.toEqual({
      attempted: 1,
      activated: 0,
      failed: 1,
      skipped: 0,
    });
    expect(rows[0]?.subscriptionId).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('payment reconcile failed paymentId=payment-1'),
    );

    // Still inside the exponential backoff: the payment is not attempted again.
    planActive = true;
    jest.setSystemTime(new Date(NOW.getTime() + 10_000));

    await expect(sweeper.sweepOnce(new Date())).resolves.toEqual({
      attempted: 0,
      activated: 0,
      failed: 0,
      skipped: 0,
    });
    expect(activatePaidPlanInTransaction).toHaveBeenCalledTimes(1);

    // The operator reactivated the plan; the next due attempt links the
    // existing PAID payment with no provider callback involved.
    jest.setSystemTime(new Date(NOW.getTime() + 31_000));

    await expect(sweeper.sweepOnce(new Date())).resolves.toEqual({
      attempted: 1,
      activated: 1,
      failed: 0,
      skipped: 0,
    });
    expect(rows[0]?.subscriptionId).toBe('subscription-1');

    // Claim-safety: every attempt took the payment row lock before re-reading
    // the payment, so a concurrent callback can never double-extend it.
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.payment.findUnique.mock.invocationCallOrder[0] ?? 0,
    );
    expect(tx.payment.update).toHaveBeenCalledWith({
      where: { id: 'payment-1' },
      data: { subscriptionId: 'subscription-1' },
    });

    // Idempotent: a linked payment is no longer a target and is never
    // extended a second time.
    await expect(sweeper.sweepOnce(new Date())).resolves.toEqual({
      attempted: 0,
      activated: 0,
      failed: 0,
      skipped: 0,
    });
    expect(activatePaidPlanInTransaction).toHaveBeenCalledTimes(2);
  });

  it('selects only PAID payments without a subscription that are older than the age window', async () => {
    rows = [
      makeRow('old-unlinked'),
      makeRow('linked', { subscriptionId: 'subscription-9' }),
      makeRow('pending', { status: PaymentStatus.PENDING }),
      makeRow('fresh', { updatedAt: new Date(NOW.getTime() - 10_000) }),
    ];

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(new Date())).resolves.toMatchObject({
      attempted: 1,
      activated: 1,
    });

    expect(findMany).toHaveBeenCalledWith({
      where: {
        status: PaymentStatus.PAID,
        subscriptionId: null,
        updatedAt: { lte: new Date(NOW.getTime() - 60_000) },
      },
      select: { id: true },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take: 50,
    });
    expect(rows.find((row) => row.id === 'linked')?.subscriptionId).toBe(
      'subscription-9',
    );
    expect(rows.find((row) => row.id === 'pending')?.subscriptionId).toBeNull();
    expect(rows.find((row) => row.id === 'fresh')?.subscriptionId).toBeNull();
  });

  it('processes at most MAX_BATCHES x BATCH_SIZE payments per run', async () => {
    rows = Array.from({ length: 5 }, (_, index) =>
      makeRow(`payment-${index + 1}`),
    );

    const sweeper = createSweeper({
      PAYMENTS_RECONCILE_BATCH_SIZE: 2,
      PAYMENTS_RECONCILE_MAX_BATCHES: 2,
    });

    await expect(sweeper.sweepOnce(new Date())).resolves.toEqual({
      attempted: 4,
      activated: 4,
      failed: 0,
      skipped: 0,
    });

    expect(findMany).toHaveBeenCalledTimes(2);
    expect(activatePaidPlanInTransaction).toHaveBeenCalledTimes(4);
    expect(rows.filter((row) => row.subscriptionId !== null)).toHaveLength(4);
  });

  it('attempts a permanently failing payment once per run and backs it off across runs', async () => {
    rows = [makeRow('payment-1'), makeRow('payment-2'), makeRow('payment-3')];
    planActive = false;

    const sweeper = createSweeper({
      PAYMENTS_RECONCILE_BATCH_SIZE: 1,
      PAYMENTS_RECONCILE_MAX_BATCHES: 3,
      PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS: 2,
    });

    // One run touches each payment exactly once: a failure never re-enters the
    // same run, so a stuck payment cannot loop until the batch cap.
    await expect(sweeper.sweepOnce(new Date())).resolves.toEqual({
      attempted: 3,
      activated: 0,
      failed: 3,
      skipped: 0,
    });
    expect(findMany).toHaveBeenCalledTimes(3);
    expect(activatePaidPlanInTransaction).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalledTimes(3);

    // Immediately after, every payment is still in backoff.
    await expect(sweeper.sweepOnce(new Date())).resolves.toEqual({
      attempted: 0,
      activated: 0,
      failed: 0,
      skipped: 0,
    });
    expect(activatePaidPlanInTransaction).toHaveBeenCalledTimes(3);

    // After the base delay each one is retried; the second failure crosses the
    // alert threshold and is logged at error level for alerting.
    jest.setSystemTime(new Date(NOW.getTime() + 31_000));

    await expect(sweeper.sweepOnce(new Date())).resolves.toEqual({
      attempted: 3,
      activated: 0,
      failed: 3,
      skipped: 0,
    });
    expect(error).toHaveBeenCalledTimes(3);
    expect(error).toHaveBeenCalledWith(
      expect.stringMatching(
        /^stuck_payment reconcile failed paymentId=payment-\d attempts=2 nextAttemptAt=\d{4}-\d{2}-\d{2}T/,
      ),
    );
  });

  it('caps the exponential backoff at RETRY_MAX_SECONDS', async () => {
    rows = [makeRow('payment-1')];
    planActive = false;

    const sweeper = createSweeper({
      PAYMENTS_RECONCILE_RETRY_BASE_SECONDS: 10,
      PAYMENTS_RECONCILE_RETRY_MAX_SECONDS: 15,
      PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS: 100,
    });

    await sweeper.sweepOnce(new Date());
    jest.setSystemTime(new Date(NOW.getTime() + 11_000));
    await sweeper.sweepOnce(new Date());

    // failures=2 would be 20s uncapped; the cap keeps it at 15s.
    const message = warn.mock.calls[1]?.[0] as string;
    expect(message).toContain(
      `nextAttemptAt=${new Date(NOW.getTime() + 11_000 + 15_000).toISOString()}`,
    );
  });

  it('skips a payment that stopped being PAID before the row lock', async () => {
    rows = [makeRow('payment-1')];
    findMany.mockResolvedValueOnce([{ id: 'payment-1' }]);

    // Simulate a refund winning the race between the sweep query and the lock:
    // the locked re-read no longer finds a PAID payment.
    prisma.$transaction.mockImplementationOnce(
      (callback: (client: unknown) => unknown) =>
        Promise.resolve(
          callback({
            $queryRaw: jest.fn().mockResolvedValue([]),
            payment: {
              findUnique: jest.fn().mockResolvedValue(null),
              update: jest.fn(),
            },
            subscription: { findUnique: jest.fn() },
          }),
        ),
    );

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(new Date())).resolves.toEqual({
      attempted: 1,
      activated: 0,
      failed: 0,
      skipped: 1,
    });
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('honours the configured effective interval between runs', async () => {
    const sweeper = createSweeper({
      PAYMENTS_RECONCILE_INTERVAL_SECONDS: 60,
    });

    await sweeper.handleInterval();
    expect(findMany).toHaveBeenCalledTimes(1);

    // Same instant: the tick is a no-op until the interval elapses.
    await sweeper.handleInterval();
    expect(findMany).toHaveBeenCalledTimes(1);

    jest.setSystemTime(new Date(NOW.getTime() + 60_000));
    await sweeper.handleInterval();
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('does not overlap runs while a sweep is in progress', async () => {
    let resolveFind: ((rows: Array<{ id: string }>) => void) | undefined;
    findMany.mockImplementationOnce(
      () =>
        new Promise<Array<{ id: string }>>((resolve) => {
          resolveFind = resolve;
        }),
    );

    const sweeper = createSweeper();

    const firstRun = sweeper.handleInterval();
    await Promise.resolve();
    await Promise.resolve();

    await sweeper.handleInterval();

    expect(findMany).toHaveBeenCalledTimes(1);

    resolveFind?.([]);
    await firstRun;
  });

  it('catches interval errors and logs only a safe error name', async () => {
    findMany.mockRejectedValueOnce(
      new Error('database unavailable payload=super-secret'),
    );

    const sweeper = createSweeper();

    await expect(sweeper.handleInterval()).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledTimes(1);
    const message = error.mock.calls[0][0] as string;
    expect(message).toMatch(
      /^payments_reconcile_sweep_failed errorName=Error durationMs=\d+$/,
    );
    expect(message).not.toContain('super-secret');
    expect(message).not.toContain('payload');
  });

  it('logs a sweep summary only when something was attempted', async () => {
    const sweeper = createSweeper();

    await sweeper.sweepOnce(new Date());
    expect(log).not.toHaveBeenCalled();

    rows = [makeRow('payment-1')];
    await sweeper.sweepOnce(new Date());
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(
        /^payments_reconcile_sweep attempted=1 activated=1 failed=0 skipped=0 backoff=0 batches=1 durationMs=\d+$/,
      ),
    );
  });
});
