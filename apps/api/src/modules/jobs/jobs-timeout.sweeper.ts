import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { JobStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { MeteringService } from '../metering/metering.service';

const SWEEP_INTERVAL_MS = 30_000;
const SWEEP_BATCH_SIZE = 100;

@Injectable()
export class JobsTimeoutSweeper {
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly metering: MeteringService,
    private readonly config: ConfigService,
    private readonly logger: Logger,
  ) {}

  @Interval(SWEEP_INTERVAL_MS)
  async handleInterval(): Promise<void> {
    if (!this.config.getOrThrow<boolean>('FORECAST_SWEEPER_ENABLED')) {
      return;
    }

    if (this.running) {
      return;
    }

    this.running = true;

    try {
      await this.sweepOnce();
    } finally {
      this.running = false;
    }
  }

  /**
   * Expires a bounded batch of queued/running jobs whose whole age is older
   * than the configured timeout. The updateMany predicate re-checks the
   * active status so a concurrent worker/consumer outcome always wins.
   */
  async sweepOnce(now = new Date()): Promise<number> {
    const timeoutSeconds = this.config.getOrThrow<number>(
      'FORECAST_JOB_TIMEOUT_SECONDS',
    );
    const cutoff = new Date(now.getTime() - timeoutSeconds * 1000);

    const jobs = await this.prisma.job.findMany({
      where: {
        status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
        createdAt: { lt: cutoff },
      },
      select: { id: true, status: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
      take: SWEEP_BATCH_SIZE,
    });

    let expired = 0;

    for (const job of jobs) {
      const updated = await this.prisma.$transaction(async (tx) => {
        const result = await tx.job.updateMany({
          where: {
            id: job.id,
            status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
          },
          data: {
            status: JobStatus.EXPIRED,
            errorCode: 'JOB_TIMEOUT',
            errorMessage: 'job exceeded time limit',
            errorRetryable: false,
            finishedAt: now,
          },
        });

        if (result.count === 1) {
          await this.metering.releaseUsage(tx, job.id);
        }

        return result;
      });

      if (updated.count === 1) {
        const ageSeconds = Math.max(
          0,
          Math.floor((now.getTime() - job.createdAt.getTime()) / 1000),
        );

        this.logger.warn(
          `job expired jobId=${job.id} previousStatus=${job.status} ageSeconds=${ageSeconds}`,
        );
        expired += 1;
      }
    }

    return expired;
  }
}
