import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { JobStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_STATUSES = [
  JobStatus.DONE,
  JobStatus.FAILED,
  JobStatus.EXPIRED,
];

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

@Injectable()
export class JobsRetentionSweeper {
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly logger: Logger,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_3AM, { timeZone: 'UTC' })
  async handleInterval(): Promise<void> {
    if (!this.config.getOrThrow<boolean>('FORECAST_RETENTION_ENABLED')) {
      return;
    }

    if (this.running) {
      return;
    }

    this.running = true;
    const startedAt = Date.now();

    try {
      await this.sweepOnce();
    } catch (error) {
      this.logger.error(
        `retention_sweep_failed errorName=${errorName(error)} durationMs=${
          Date.now() - startedAt
        }`,
      );
    } finally {
      this.running = false;
    }
  }

  /**
   * Deletes a bounded number of old terminal jobs. Only jobs in
   * DONE/FAILED/EXPIRED state are eligible; QUEUED/RUNNING are owned by the
   * timeout sweeper and are never removed here. forecast_results is removed by
   * the job FK cascade, while usage_ledger.job_id is set to NULL so billing
   * history survives.
   */
  async sweepOnce(now = new Date()): Promise<number> {
    const retentionDays = this.config.getOrThrow<number>(
      'FORECAST_RETENTION_DAYS',
    );
    const batchSize = this.config.getOrThrow<number>(
      'FORECAST_RETENTION_BATCH_SIZE',
    );
    const maxBatches = this.config.getOrThrow<number>(
      'FORECAST_RETENTION_MAX_BATCHES',
    );
    const cutoff = new Date(now.getTime() - retentionDays * DAY_MS);
    const startedAt = Date.now();

    let deletedJobs = 0;
    let batches = 0;

    while (batches < maxBatches) {
      const jobs = await this.prisma.job.findMany({
        where: {
          status: { in: RETENTION_STATUSES },
          createdAt: { lt: cutoff },
        },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
        take: batchSize,
      });

      if (jobs.length === 0) {
        break;
      }

      batches += 1;
      const ids = jobs.map((job) => job.id);

      const deleted = await this.prisma.job.deleteMany({
        where: {
          id: { in: ids },
          status: { in: RETENTION_STATUSES },
          createdAt: { lt: cutoff },
        },
      });

      deletedJobs += deleted.count;

      // A concurrent writer changed at least one selected job (for example an
      // active job got a fresh result). Stop instead of spinning on the same
      // rows; the next daily run will pick up whatever is still eligible.
      if (deleted.count < jobs.length) {
        break;
      }
    }

    this.logger.log(
      `retention_sweep deletedJobs=${deletedJobs} batches=${batches} durationMs=${
        Date.now() - startedAt
      } cutoff=${cutoff.toISOString()}`,
    );

    return deletedJobs;
  }
}
