import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RedisService } from '../../infra/redis/redis.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { normalizeForecastRequest, type JobMessagePayload } from './jobs.types';

@Injectable()
export class JobPublisherService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly subscriptionsService: SubscriptionsService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Publishes a JobMessage v1 and marks the job as published. The worker is
   * idempotent by jobId, so a duplicate publish after a failed DB update is
   * safe. The caller decides how to handle Redis failures.
   */
  async publish(job: Job): Promise<void> {
    const subscription =
      await this.subscriptionsService.ensureActiveSubscription(job.userId);

    const payloadObject: JobMessagePayload = {
      schemaVersion: 'job.v1',
      jobId: job.id,
      userId: job.userId,
      planTier: subscription.planId,
      request: normalizeForecastRequest(job.paramsJson),
      requestedAt: job.createdAt.toISOString(),
      attempt: job.attempt,
    };
    const payload = JSON.stringify(payloadObject);
    const client = this.redisService.getClient();

    await client.xadd(
      this.config.getOrThrow<string>('FORECAST_JOBS_STREAM'),
      '*',
      'payload',
      payload,
    );

    await this.prisma.job.updateMany({
      where: { id: job.id, publishedAt: null },
      data: { publishedAt: new Date(), nextAttemptAt: null },
    });
  }
}
