import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { JobStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { JobsRetentionSweeper } from './jobs-retention.sweeper';

interface JobRef {
  id: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-11-14T12:00:00Z');
const DEFAULT_CUTOFF = new Date(NOW.getTime() - 30 * DAY_MS);
const TERMINAL_STATUSES = [JobStatus.DONE, JobStatus.FAILED, JobStatus.EXPIRED];

function buildConfig(
  overrides: Partial<Record<string, unknown>> = {},
): ConfigService {
  const values: Record<string, unknown> = {
    FORECAST_RETENTION_ENABLED: true,
    FORECAST_RETENTION_DAYS: 30,
    FORECAST_RETENTION_BATCH_SIZE: 500,
    FORECAST_RETENTION_MAX_BATCHES: 20,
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

describe('JobsRetentionSweeper', () => {
  let findMany: jest.Mock;
  let deleteMany: jest.Mock;
  let log: jest.Mock;
  let error: jest.Mock;
  let logger: Logger;

  beforeEach(() => {
    findMany = jest.fn().mockResolvedValue([]);
    deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    log = jest.fn();
    error = jest.fn();
    logger = { log, error } as unknown as Logger;
  });

  function createSweeper(
    configOverrides: Partial<Record<string, unknown>> = {},
  ): JobsRetentionSweeper {
    return new JobsRetentionSweeper(
      { job: { findMany, deleteMany } } as unknown as PrismaService,
      buildConfig(configOverrides),
      logger,
    );
  }

  it('does nothing when retention is disabled', async () => {
    const sweeper = createSweeper({ FORECAST_RETENTION_ENABLED: false });

    await sweeper.handleInterval();

    expect(findMany).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('selects only terminal jobs older than the cutoff and deletes them', async () => {
    findMany
      .mockResolvedValueOnce([{ id: 'job-1' }, { id: 'job-2' }])
      .mockResolvedValueOnce([]);
    deleteMany.mockResolvedValue({ count: 2 });

    const sweeper = createSweeper({
      FORECAST_RETENTION_BATCH_SIZE: 2,
    });

    await expect(sweeper.sweepOnce(NOW)).resolves.toBe(2);

    expect(findMany).toHaveBeenNthCalledWith(1, {
      where: {
        status: { in: TERMINAL_STATUSES },
        createdAt: { lt: DEFAULT_CUTOFF },
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: 2,
    });

    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['job-1', 'job-2'] },
        status: { in: TERMINAL_STATUSES },
        createdAt: { lt: DEFAULT_CUTOFF },
      },
    });

    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(
        /^retention_sweep deletedJobs=2 batches=1 durationMs=\d+ cutoff=2026-10-15T12:00:00\.000Z$/,
      ),
    );
  });

  it('never selects QUEUED or RUNNING jobs', async () => {
    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).resolves.toBe(0);

    const query = findMany.mock.calls[0][0] as {
      where: { status: { in: JobStatus[] } };
    };

    expect(query.where.status.in).toEqual(TERMINAL_STATUSES);
    expect(query.where.status.in).not.toContain(JobStatus.QUEUED);
    expect(query.where.status.in).not.toContain(JobStatus.RUNNING);
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('does not count a stale active job returned by a race', async () => {
    findMany.mockResolvedValueOnce([{ id: 'queued-job' }]);
    deleteMany.mockResolvedValue({ count: 0 });

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).resolves.toBe(0);

    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['queued-job'] },
        status: { in: TERMINAL_STATUSES },
        createdAt: { lt: DEFAULT_CUTOFF },
      },
    });
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('deletedJobs=0 batches=1'),
    );
  });

  it('does not delete a terminal job newer than the cutoff on a stale read', async () => {
    findMany.mockResolvedValueOnce([{ id: 'fresh-terminal-job' }]);
    deleteMany.mockResolvedValue({ count: 0 });

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).resolves.toBe(0);

    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['fresh-terminal-job'] },
        status: { in: TERMINAL_STATUSES },
        createdAt: { lt: DEFAULT_CUTOFF },
      },
    });
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('deletedJobs=0 batches=1'),
    );
  });

  it('runs multiple batches up to the configured maximum', async () => {
    findMany
      .mockResolvedValueOnce([{ id: 'job-1' }, { id: 'job-2' }])
      .mockResolvedValueOnce([{ id: 'job-3' }, { id: 'job-4' }])
      .mockResolvedValueOnce([{ id: 'job-5' }, { id: 'job-6' }]);
    deleteMany.mockResolvedValue({ count: 2 });

    const sweeper = createSweeper({
      FORECAST_RETENTION_BATCH_SIZE: 2,
      FORECAST_RETENTION_MAX_BATCHES: 3,
    });

    await expect(sweeper.sweepOnce(NOW)).resolves.toBe(6);

    expect(findMany).toHaveBeenCalledTimes(3);
    expect(deleteMany).toHaveBeenCalledTimes(3);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('deletedJobs=6 batches=3'),
    );
  });

  it('stops after max batches even when more eligible jobs may exist', async () => {
    findMany.mockResolvedValue([{ id: 'job' }]);
    deleteMany.mockResolvedValue({ count: 1 });

    const sweeper = createSweeper({
      FORECAST_RETENTION_BATCH_SIZE: 1,
      FORECAST_RETENTION_MAX_BATCHES: 2,
    });

    await expect(sweeper.sweepOnce(NOW)).resolves.toBe(2);

    expect(findMany).toHaveBeenCalledTimes(2);
    expect(deleteMany).toHaveBeenCalledTimes(2);
  });

  it('breaks when a delete removes fewer rows than were selected', async () => {
    findMany.mockResolvedValueOnce([{ id: 'job-1' }, { id: 'job-2' }]);
    deleteMany.mockResolvedValue({ count: 1 });

    const sweeper = createSweeper({
      FORECAST_RETENTION_BATCH_SIZE: 2,
    });

    await expect(sweeper.sweepOnce(NOW)).resolves.toBe(1);

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(deleteMany).toHaveBeenCalledTimes(1);
  });

  it('returns zero and logs when no jobs are eligible', async () => {
    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).resolves.toBe(0);

    expect(deleteMany).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('deletedJobs=0 batches=0'),
    );
  });

  it('propagates database errors from sweepOnce', async () => {
    findMany.mockRejectedValue(new Error('database unavailable'));

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).rejects.toThrow(
      'database unavailable',
    );
  });

  it('catches interval errors and logs only a safe error name', async () => {
    findMany.mockRejectedValue(
      new Error('database unavailable payload=super-secret'),
    );

    const sweeper = createSweeper();

    await expect(sweeper.handleInterval()).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledTimes(1);
    const message = error.mock.calls[0][0] as string;
    expect(message).toMatch(/^retention_sweep_failed errorName=Error /);
    expect(message).not.toContain('super-secret');
    expect(message).not.toContain('payload');
  });

  it('does not overlap interval runs while a sweep is in progress', async () => {
    let resolveFind: ((jobs: JobRef[]) => void) | undefined;
    findMany.mockImplementation(
      () =>
        new Promise<JobRef[]>((resolve) => {
          resolveFind = resolve;
        }),
    );

    const sweeper = createSweeper();

    const firstRun = sweeper.handleInterval();
    await Promise.resolve();

    await sweeper.handleInterval();

    expect(findMany).toHaveBeenCalledTimes(1);

    resolveFind?.([]);
    await firstRun;

    expect(deleteMany).not.toHaveBeenCalled();
  });
});
