import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import { Job, JobStatus } from '@prisma/client';
import Ajv2020, { type ValidateFunction } from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RedisService } from '../../infra/redis/redis.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { JobPublisherService } from './job-publisher.service';
import type { JobMessagePayload } from './jobs.types';

const CONTRACTS_DIR = resolve(__dirname, '../../../../../contracts/v1');

function loadJobMessageValidator(): ValidateFunction {
  const forecastRequest = JSON.parse(
    readFileSync(
      resolve(CONTRACTS_DIR, 'forecast-request.schema.json'),
      'utf8',
    ),
  ) as Record<string, unknown> & { $id: string };
  const jobMessage = JSON.parse(
    readFileSync(resolve(CONTRACTS_DIR, 'job-message.schema.json'), 'utf8'),
  ) as Record<string, unknown>;

  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  ajv.addSchema(forecastRequest, forecastRequest.$id);

  return ajv.compile(jobMessage);
}

function buildJob(overrides: Partial<Job> = {}): Job {
  const now = new Date('2026-11-12T12:00:00Z');

  return {
    id: '11111111-1111-4111-8111-111111111111',
    userId: '22222222-2222-4222-8222-222222222222',
    paramsJson: {
      market: 'crypto',
      symbol: 'BTCUSDT',
      timeframe: '4h',
      analysis: ['technical'],
      method: ['ml'],
      candles: 300,
      session: 'utc',
    },
    status: JobStatus.QUEUED,
    errorCode: null,
    errorMessage: null,
    errorRetryable: false,
    attempt: 0,
    publishedAt: null,
    nextAttemptAt: null,
    createdAt: now,
    startedAt: null,
    finishedAt: null,
    updatedAt: now,
    ...overrides,
  };
}

describe('JobPublisherService', () => {
  let service: JobPublisherService;
  let xadd: jest.Mock;
  let updateMany: jest.Mock;
  let ensureActiveSubscription: jest.Mock;
  let validate: ValidateFunction;

  beforeEach(() => {
    xadd = jest.fn().mockResolvedValue('1-0');
    updateMany = jest.fn().mockResolvedValue({ count: 1 });
    ensureActiveSubscription = jest.fn().mockResolvedValue({ planId: 'free' });

    const prisma = {
      job: { updateMany },
    };
    const redisService = {
      getClient: () => ({ xadd }),
    };
    const subscriptionsService = { ensureActiveSubscription };
    const config = {
      getOrThrow: (key: string) => {
        if (key === 'FORECAST_JOBS_STREAM') {
          return 'forecast:jobs';
        }
        throw new Error(`unexpected config key ${key}`);
      },
    };

    service = new JobPublisherService(
      prisma as unknown as PrismaService,
      redisService as unknown as RedisService,
      subscriptionsService as unknown as SubscriptionsService,
      config as unknown as ConfigService,
    );

    validate = loadJobMessageValidator();
  });

  it('publishes a schema-valid JobMessage v1 and marks the job published', async () => {
    const job = buildJob();

    await service.publish(job);

    expect(ensureActiveSubscription).toHaveBeenCalledWith(job.userId);
    expect(xadd).toHaveBeenCalledTimes(1);

    const [stream, id, field, rawPayload] = xadd.mock.calls[0] as [
      string,
      string,
      string,
      string,
    ];

    expect(stream).toBe('forecast:jobs');
    expect(id).toBe('*');
    expect(field).toBe('payload');

    const payload = JSON.parse(rawPayload) as JobMessagePayload;

    const valid = validate(payload);
    expect(valid ? null : validate.errors).toBeNull();
    expect(payload).toMatchObject({
      schemaVersion: 'job.v1',
      jobId: job.id,
      userId: job.userId,
      planTier: 'free',
      request: job.paramsJson,
      attempt: 0,
    });
    expect(new Date(payload.requestedAt).toISOString()).toBe(
      payload.requestedAt,
    );

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: job.id, publishedAt: null },
      data: { publishedAt: expect.any(Date), nextAttemptAt: null },
    });
  });

  it('propagates a Redis xadd failure without marking the job published', async () => {
    xadd.mockRejectedValueOnce(new Error('redis down'));

    await expect(service.publish(buildJob())).rejects.toThrow('redis down');

    expect(updateMany).not.toHaveBeenCalled();
  });

  it('does not include Redis connection secrets in the payload', async () => {
    await service.publish(buildJob());

    const rawPayload = xadd.mock.calls[0][3] as string;

    expect(rawPayload).not.toContain('redis://');
    expect(rawPayload).not.toContain('REDIS_URL');
    expect(rawPayload).not.toContain('password');
  });
});
