import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { JobStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { JobPublisherService } from './job-publisher.service';

const SWEEP_INTERVAL_MS = 10_000;
const SWEEP_BATCH_SIZE = 50;

@Injectable()
export class JobPublisherSweeper {
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly publisher: JobPublisherService,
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
   * Publishes a bounded batch of queued jobs that are due. Jobs that have never
   * been published are due after the grace window; retried jobs are due once
   * their nextAttemptAt passes. One failing job does not block the rest of the
   * batch, and an unpublished retry keeps its nextAttemptAt for the next sweep.
   */
  async sweepOnce(now = new Date()): Promise<number> {
    const graceSeconds = this.config.getOrThrow<number>(
      'FORECAST_PUBLISH_GRACE_SECONDS',
    );
    const cutoff = new Date(now.getTime() - graceSeconds * 1000);

    const jobs = await this.prisma.job.findMany({
      where: {
        status: JobStatus.QUEUED,
        publishedAt: null,
        createdAt: { lte: cutoff },
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
      },
      orderBy: { createdAt: 'asc' },
      take: SWEEP_BATCH_SIZE,
    });

    let published = 0;

    for (const job of jobs) {
      try {
        await this.publisher.publish(job);
        published += 1;
      } catch (error) {
        const errorName = error instanceof Error ? error.name : 'UnknownError';
        this.logger.warn(
          `job publish deferred jobId=${job.id} error=${errorName}`,
        );
      }
    }

    return published;
  }
}
