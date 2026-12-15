import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { JobStatus } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';
import {
  applyDlqReplay,
  parseDlqStreamEntries,
} from '../src/modules/jobs/dlq-replay';
import { JobPublisherSweeper } from '../src/modules/jobs/job-publisher.sweeper';
import { ForecastResultConsumer } from '../src/modules/jobs/result-consumer.service';

const TEST_EMAIL_PREFIX = 't62-';
const PASSWORD = 'CorrectHorse123!';

const VALID_REQUEST = {
  market: 'crypto',
  symbol: 'BTCUSDT',
  timeframe: '4h',
  analysis: ['technical'],
  method: ['ml'],
  candles: 300,
};

interface Envelope {
  schemaVersion: string;
  jobId: string;
  status: 'RUNNING' | 'OK' | 'ERROR';
  attempt: number;
  producedAt: string;
  durationMs: number;
  result?: Record<string, unknown>;
  error?: { code: string; message: string; retryable: boolean };
}

function uniqueEmail(label: string): string {
  return `${TEST_EMAIL_PREFIX}${label}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}@example.com`;
}

function errorEnvelope(
  jobId: string,
  attempt: number,
  retryable = true,
): Envelope {
  return {
    schemaVersion: 'result.v1',
    jobId,
    status: 'ERROR',
    attempt,
    producedAt: new Date().toISOString(),
    durationMs: 1000,
    error: {
      code: retryable ? 'DATA_UNAVAILABLE' : 'INVALID_DATA',
      message: retryable
        ? 'market data source unavailable'
        : 'candles are incomplete',
      retryable,
    },
  };
}

describe('Job retry and sweeper (e2e, real Postgres and Redis)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let consumer: ForecastResultConsumer;
  let sweeper: JobPublisherSweeper;
  let resultsStream: string;
  let dlqStream: string;
  let jobsStream: string;
  let consumerGroup: string;

  const email = uniqueEmail('owner');
  const extraStreams: string[] = [];
  let accessToken: string;

  async function publishResult(envelope: Envelope): Promise<string> {
    const id = await redis
      .getClient()
      .xadd(resultsStream, '*', 'payload', JSON.stringify(envelope));

    if (id === null) {
      throw new Error('failed to publish result');
    }

    return id;
  }

  async function consumeOne(): Promise<void> {
    await expect(consumer.consumeOnce(1)).resolves.toBe(1);
  }

  async function pendingCount(): Promise<number> {
    const response = await redis
      .getClient()
      .xpending(resultsStream, consumerGroup);

    return Number(response[0] ?? 0);
  }

  async function usageFor(jobId: string) {
    return prisma.usageLedger.findUnique({ where: { jobId } });
  }

  async function createJob(): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/forecast')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(VALID_REQUEST);

    expect(response.status).toBe(202);

    const jobId = response.body.jobId as string;

    // Backdate the job so publisher grace never masks the nextAttemptAt test.
    await prisma.job.update({
      where: { id: jobId },
      data: { createdAt: new Date(Date.now() - 60_000) },
    });

    return jobId;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    app.useLogger(false);
    await app.init();

    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    consumer = app.get(ForecastResultConsumer);
    sweeper = app.get(JobPublisherSweeper);

    const config = app.get(ConfigService);
    resultsStream = config.getOrThrow<string>('FORECAST_RESULTS_STREAM');
    dlqStream = config.getOrThrow<string>('FORECAST_DLQ_STREAM');
    jobsStream = config.getOrThrow<string>('FORECAST_JOBS_STREAM');
    consumerGroup = config.getOrThrow<string>(
      'FORECAST_RESULTS_CONSUMER_GROUP',
    );

    await prisma.user.deleteMany({
      where: { email: { startsWith: TEST_EMAIL_PREFIX } },
    });
    await redis.getClient().del(resultsStream, dlqStream, jobsStream);

    const register = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password: PASSWORD });

    expect(register.status).toBe(201);
    accessToken = register.body.accessToken as string;

    // Create the group on an empty stream before scenarios.
    await consumer.consumeOnce(1);
    await expect(pendingCount()).resolves.toBe(0);
  });

  afterAll(async () => {
    if (redis) {
      const streams = [resultsStream, dlqStream, jobsStream, ...extraStreams];

      await redis.getClient().del(...streams);
    }

    if (prisma) {
      await prisma.user.deleteMany({
        where: { email: { startsWith: TEST_EMAIL_PREFIX } },
      });
    }

    if (app) {
      await app.close();
    }
  });

  it('reschedules a retryable ERROR and ACKs it', async () => {
    const jobId = await createJob();
    const before = Date.now();

    await publishResult(errorEnvelope(jobId, 0));
    await consumeOne();

    const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });

    expect(job.status).toBe(JobStatus.QUEUED);
    expect(job.attempt).toBe(1);
    expect(job.publishedAt).toBeNull();
    expect(job.nextAttemptAt).not.toBeNull();
    expect(job.startedAt).toBeNull();
    expect(job.finishedAt).toBeNull();
    expect(job.errorCode).toBe('DATA_UNAVAILABLE');
    expect(job.errorMessage).toBe('market data source unavailable');
    expect(job.errorRetryable).toBe(true);
    expect(job.nextAttemptAt?.getTime()).toBeGreaterThanOrEqual(before + 5_000);
    await expect(usageFor(jobId)).resolves.not.toBeNull();
    await expect(pendingCount()).resolves.toBe(0);

    const nextAttemptAt = job.nextAttemptAt as Date;

    await sweeper.sweepOnce(new Date(nextAttemptAt.getTime() - 1_000));

    const notYet = await prisma.job.findUniqueOrThrow({
      where: { id: jobId },
    });

    expect(notYet.publishedAt).toBeNull();
    expect(notYet.attempt).toBe(1);

    await sweeper.sweepOnce(new Date(nextAttemptAt.getTime() + 1_000));

    const published = await prisma.job.findUniqueOrThrow({
      where: { id: jobId },
    });

    expect(published.publishedAt).not.toBeNull();
    expect(published.nextAttemptAt).toBeNull();
    expect(published.attempt).toBe(1);

    // A late result from attempt 0 must not overwrite the retried attempt.
    await publishResult(errorEnvelope(jobId, 0));
    await consumeOne();

    const afterLate = await prisma.job.findUniqueOrThrow({
      where: { id: jobId },
    });

    expect(afterLate.status).toBe(JobStatus.QUEUED);
    expect(afterLate.attempt).toBe(1);
    expect(afterLate.publishedAt).not.toBeNull();
    expect(afterLate.nextAttemptAt).toBeNull();
    await expect(pendingCount()).resolves.toBe(0);

    await publishResult(errorEnvelope(jobId, 1));
    await consumeOne();

    const secondRetry = await prisma.job.findUniqueOrThrow({
      where: { id: jobId },
    });

    expect(secondRetry.status).toBe(JobStatus.QUEUED);
    expect(secondRetry.attempt).toBe(2);
    expect(secondRetry.publishedAt).toBeNull();
    expect(secondRetry.nextAttemptAt).not.toBeNull();

    await sweeper.sweepOnce(
      new Date((secondRetry.nextAttemptAt as Date).getTime() + 1_000),
    );

    await publishResult(errorEnvelope(jobId, 2));
    await consumeOne();

    const failed = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });

    expect(failed.status).toBe(JobStatus.FAILED);
    expect(failed.attempt).toBe(2);
    expect(failed.errorCode).toBe('DATA_UNAVAILABLE');
    expect(failed.errorRetryable).toBe(true);
    expect(failed.nextAttemptAt).toBeNull();
    expect(failed.finishedAt).not.toBeNull();
    await expect(usageFor(jobId)).resolves.toBeNull();
    await expect(pendingCount()).resolves.toBe(0);
  });

  it('fails a non-retryable ERROR without scheduling a retry', async () => {
    const jobId = await createJob();

    await publishResult(errorEnvelope(jobId, 0, false));
    await consumeOne();

    const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });

    expect(job.status).toBe(JobStatus.FAILED);
    expect(job.attempt).toBe(0);
    expect(job.errorCode).toBe('INVALID_DATA');
    expect(job.errorRetryable).toBe(false);
    expect(job.nextAttemptAt).toBeNull();
    expect(job.finishedAt).not.toBeNull();
    await expect(usageFor(jobId)).resolves.toBeNull();
    await expect(pendingCount()).resolves.toBe(0);
  });

  it('replays valid DLQ jobs with dry-run/apply and is idempotent', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const replayJobsStream = `t62:jobs:${suffix}`;
    const replayDlqStream = `t62:dlq:${suffix}`;
    extraStreams.push(replayJobsStream, replayDlqStream);

    const jobId = '33333333-3333-4333-8333-333333333333';
    const originalPayload = JSON.stringify({
      schemaVersion: 'job.v1',
      jobId,
      userId: '44444444-4444-4444-8444-444444444444',
      planTier: 'free',
      request: { market: 'crypto', symbol: 'BTCUSDT' },
      requestedAt: new Date().toISOString(),
      attempt: 0,
    });

    const validEntry = {
      schemaVersion: 'dlq.v1',
      sourceStream: replayJobsStream,
      sourceId: '1-0',
      reason: 'worker_error',
      originalPayload,
      failedAt: new Date().toISOString(),
    };
    const wrongStreamEntry = {
      ...validEntry,
      sourceStream: resultsStream,
      sourceId: '2-0',
    };

    await redis
      .getClient()
      .xadd(replayDlqStream, '*', 'payload', JSON.stringify(validEntry));
    await redis
      .getClient()
      .xadd(replayDlqStream, '*', 'payload', JSON.stringify(wrongStreamEntry));

    const entries = parseDlqStreamEntries(
      await redis.getClient().xrange(replayDlqStream, '-', '+'),
    );

    expect(entries).toHaveLength(2);

    const dryRun = await applyDlqReplay(redis.getClient(), entries, {
      jobsStream: replayJobsStream,
      dlqStream: replayDlqStream,
      apply: false,
    });

    expect(dryRun).toMatchObject({
      scanned: 2,
      replayed: 0,
      skipped: 1,
      failed: 0,
    });
    await expect(redis.getClient().xlen(replayJobsStream)).resolves.toBe(0);
    await expect(redis.getClient().xlen(replayDlqStream)).resolves.toBe(2);

    const applied = await applyDlqReplay(redis.getClient(), entries, {
      jobsStream: replayJobsStream,
      dlqStream: replayDlqStream,
      apply: true,
    });

    expect(applied).toMatchObject({
      scanned: 2,
      replayed: 1,
      skipped: 1,
      failed: 0,
    });

    const replayedEntries = await redis
      .getClient()
      .xrange(replayJobsStream, '-', '+');

    expect(replayedEntries).toHaveLength(1);
    expect(replayedEntries[0][1]).toContain(originalPayload);
    await expect(redis.getClient().xlen(replayDlqStream)).resolves.toBe(1);

    const rerun = await applyDlqReplay(
      redis.getClient(),
      parseDlqStreamEntries(
        await redis.getClient().xrange(replayDlqStream, '-', '+'),
      ),
      {
        jobsStream: replayJobsStream,
        dlqStream: replayDlqStream,
        apply: true,
      },
    );

    expect(rerun).toMatchObject({
      scanned: 1,
      replayed: 0,
      skipped: 1,
      failed: 0,
    });
    await expect(redis.getClient().xlen(replayJobsStream)).resolves.toBe(1);
  });
});
