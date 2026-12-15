import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Job, JobStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { JobPublisherService } from './job-publisher.service';
import { JobPublisherSweeper } from './job-publisher.sweeper';

function buildJob(id: string): Job {
  const now = new Date('2026-11-12T12:00:00Z');

  return {
    id,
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
  };
}

function buildConfig(
  overrides: Partial<Record<string, unknown>> = {},
): ConfigService {
  const values: Record<string, unknown> = {
    FORECAST_SWEEPER_ENABLED: true,
    FORECAST_PUBLISH_GRACE_SECONDS: 5,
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

describe('JobPublisherSweeper', () => {
  let findMany: jest.Mock;
  let publish: jest.Mock;
  let warn: jest.Mock;
  let logger: Logger;

  beforeEach(() => {
    findMany = jest.fn().mockResolvedValue([]);
    publish = jest.fn().mockResolvedValue(undefined);
    warn = jest.fn();
    logger = { warn } as unknown as Logger;
  });

  function createSweeper(
    configOverrides: Partial<Record<string, unknown>> = {},
  ): JobPublisherSweeper {
    return new JobPublisherSweeper(
      { job: { findMany } } as unknown as PrismaService,
      { publish } as unknown as JobPublisherService,
      buildConfig(configOverrides),
      logger,
    );
  }

  it('does nothing when the sweeper is disabled', async () => {
    const sweeper = createSweeper({ FORECAST_SWEEPER_ENABLED: false });

    await sweeper.handleInterval();

    expect(findMany).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('selects only old queued jobs that are due for publishing', async () => {
    const sweeper = createSweeper();
    const now = new Date('2026-11-12T12:00:10Z');

    await expect(sweeper.sweepOnce(now)).resolves.toBe(0);

    expect(findMany).toHaveBeenCalledWith({
      where: {
        status: JobStatus.QUEUED,
        publishedAt: null,
        createdAt: { lte: new Date('2026-11-12T12:00:05Z') },
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
  });

  it('keeps publishing after one job fails and returns the success count', async () => {
    const first = buildJob('33333333-3333-4333-8333-333333333333');
    const second = buildJob('44444444-4444-4444-8444-444444444444');
    const third = buildJob('55555555-5555-4555-8555-555555555555');
    findMany.mockResolvedValue([first, second, third]);

    const failure = new Error('redis://:supersecret@redis:6379/0');
    failure.name = 'ConnectionError';
    publish
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(undefined);

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce()).resolves.toBe(2);
    expect(publish).toHaveBeenCalledTimes(3);

    expect(warn).toHaveBeenCalledTimes(1);
    const message = warn.mock.calls[0][0] as string;
    expect(message).toBe(
      `job publish deferred jobId=${second.id} error=ConnectionError`,
    );
    expect(message).not.toContain('supersecret');
    expect(message).not.toContain('redis://');
  });

  it('does not overlap interval runs while a sweep is in progress', async () => {
    const first = buildJob('66666666-6666-4666-8666-666666666666');
    findMany.mockResolvedValue([first]);

    let resolvePublish: (() => void) | undefined;
    publish.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolvePublish = resolve;
        }),
    );

    const sweeper = createSweeper();

    const firstRun = sweeper.handleInterval();
    await Promise.resolve();

    await sweeper.handleInterval();

    expect(findMany).toHaveBeenCalledTimes(1);

    resolvePublish?.();
    await firstRun;

    expect(publish).toHaveBeenCalledTimes(1);
  });
});
