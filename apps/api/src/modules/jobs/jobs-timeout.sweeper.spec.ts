import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { JobStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { MeteringService } from '../metering/metering.service';
import { JobsTimeoutSweeper } from './jobs-timeout.sweeper';

interface SweepJob {
  id: string;
  status: JobStatus;
  createdAt: Date;
  nextAttemptAt: Date | null;
  startedAt: Date | null;
  updatedAt: Date;
}

type DateFilter = { lt?: Date; lte?: Date } | null;

interface Where {
  id?: string;
  status?: JobStatus | { in: JobStatus[] };
  createdAt?: DateFilter;
  nextAttemptAt?: DateFilter;
  startedAt?: DateFilter;
  updatedAt?: DateFilter;
  OR?: Where[];
}

const DATE_FIELDS = [
  'createdAt',
  'nextAttemptAt',
  'startedAt',
  'updatedAt',
] as const;

/** Evaluates the subset of Prisma where operators the sweeper uses. */
function matchesWhere(job: SweepJob, where: Where): boolean {
  if (where.id !== undefined && job.id !== where.id) {
    return false;
  }

  if (where.status !== undefined) {
    if (typeof where.status === 'string') {
      if (job.status !== where.status) {
        return false;
      }
    } else if (!where.status.in.includes(job.status)) {
      return false;
    }
  }

  for (const field of DATE_FIELDS) {
    const filter = where[field];

    if (filter === undefined) {
      continue;
    }

    const value = job[field];

    if (filter === null) {
      if (value !== null) {
        return false;
      }
      continue;
    }

    if (value === null) {
      return false;
    }

    if (filter.lt !== undefined && !(value.getTime() < filter.lt.getTime())) {
      return false;
    }

    if (
      filter.lte !== undefined &&
      !(value.getTime() <= filter.lte.getTime())
    ) {
      return false;
    }
  }

  if (
    where.OR !== undefined &&
    !where.OR.some((sub) => matchesWhere(job, sub))
  ) {
    return false;
  }

  return true;
}

const NOW = new Date('2026-11-14T12:00:00Z');
const OLD_CREATED_AT = new Date(NOW.getTime() - 1_000_000);
const CUTOFF = new Date(NOW.getTime() - 900 * 1000);
const FUTURE_RETRY = new Date(NOW.getTime() + 60_000);
const PAST_RETRY = new Date(NOW.getTime() - 1_000);
const RECENT = new Date(NOW.getTime() - 5_000);

function buildJob(
  id: string,
  status: JobStatus,
  overrides: Partial<SweepJob> = {},
): SweepJob {
  return {
    id,
    status,
    createdAt: OLD_CREATED_AT,
    nextAttemptAt: null,
    startedAt: null,
    updatedAt: OLD_CREATED_AT,
    ...overrides,
  };
}

function buildConfig(
  overrides: Partial<Record<string, unknown>> = {},
): ConfigService {
  const values: Record<string, unknown> = {
    FORECAST_SWEEPER_ENABLED: true,
    FORECAST_JOB_TIMEOUT_SECONDS: 900,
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

describe('JobsTimeoutSweeper', () => {
  let findMany: jest.Mock;
  let updateMany: jest.Mock;
  let releaseUsage: jest.Mock;
  let warn: jest.Mock;
  let logger: Logger;

  beforeEach(() => {
    findMany = jest.fn().mockResolvedValue([]);
    updateMany = jest.fn().mockResolvedValue({ count: 1 });
    releaseUsage = jest.fn().mockResolvedValue(undefined);
    warn = jest.fn();
    logger = { warn } as unknown as Logger;
  });

  function createSweeper(
    configOverrides: Partial<Record<string, unknown>> = {},
  ): JobsTimeoutSweeper {
    const tx = { job: { updateMany } };
    const prisma = {
      job: { findMany },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };

    return new JobsTimeoutSweeper(
      prisma as unknown as PrismaService,
      { releaseUsage } as unknown as MeteringService,
      buildConfig(configOverrides),
      logger,
    );
  }

  async function captureSweepWhere(): Promise<Where> {
    const sweeper = createSweeper();

    await sweeper.sweepOnce(NOW);

    return findMany.mock.calls[0][0].where as Where;
  }

  it('expires an old QUEUED job with JOB_TIMEOUT and logs its age', async () => {
    const job = buildJob(
      '11111111-1111-4111-8111-111111111111',
      JobStatus.QUEUED,
    );
    findMany.mockResolvedValue([job]);

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).resolves.toBe(1);

    expect(findMany).toHaveBeenCalledWith({
      where: {
        status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
        OR: [
          {
            status: JobStatus.QUEUED,
            createdAt: { lt: CUTOFF },
            OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: NOW } }],
          },
          {
            status: JobStatus.RUNNING,
            OR: [
              { startedAt: { lt: CUTOFF } },
              { startedAt: null, updatedAt: { lt: CUTOFF } },
            ],
          },
        ],
      },
      select: { id: true, status: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });

    expect(updateMany).toHaveBeenCalledWith({
      where: {
        status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
        OR: [
          {
            status: JobStatus.QUEUED,
            createdAt: { lt: CUTOFF },
            OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: NOW } }],
          },
          {
            status: JobStatus.RUNNING,
            OR: [
              { startedAt: { lt: CUTOFF } },
              { startedAt: null, updatedAt: { lt: CUTOFF } },
            ],
          },
        ],
        id: job.id,
      },
      data: {
        status: JobStatus.EXPIRED,
        errorCode: 'JOB_TIMEOUT',
        errorMessage: 'job exceeded time limit',
        errorRetryable: false,
        finishedAt: NOW,
      },
    });

    expect(releaseUsage).toHaveBeenCalledWith(expect.anything(), job.id);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      `job expired jobId=${job.id} previousStatus=QUEUED ageSeconds=1000`,
    );
  });

  it('expires an old RUNNING job', async () => {
    const job = buildJob(
      '22222222-2222-4222-8222-222222222222',
      JobStatus.RUNNING,
      { startedAt: OLD_CREATED_AT },
    );
    findMany.mockResolvedValue([job]);

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).resolves.toBe(1);

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: job.id,
          status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
        }),
        data: expect.objectContaining({ status: JobStatus.EXPIRED }),
      }),
    );
    expect(releaseUsage).toHaveBeenCalledWith(expect.anything(), job.id);
    expect(warn).toHaveBeenCalledWith(
      `job expired jobId=${job.id} previousStatus=RUNNING ageSeconds=1000`,
    );
  });

  it('keeps a QUEUED job whose retry is scheduled past the createdAt cutoff', async () => {
    const where = await captureSweepWhere();

    expect(
      matchesWhere(
        buildJob('retry-future', JobStatus.QUEUED, {
          nextAttemptAt: FUTURE_RETRY,
        }),
        where,
      ),
    ).toBe(false);
    expect(
      matchesWhere(
        buildJob('retry-due', JobStatus.QUEUED, {
          nextAttemptAt: PAST_RETRY,
        }),
        where,
      ),
    ).toBe(true);
    expect(matchesWhere(buildJob('no-retry', JobStatus.QUEUED), where)).toBe(
      true,
    );
  });

  it('keeps a RUNNING job that recently started from a backlog', async () => {
    const where = await captureSweepWhere();

    const recentlyStarted = buildJob('running-recent', JobStatus.RUNNING, {
      startedAt: RECENT,
      updatedAt: RECENT,
    });
    const staleRunning = buildJob('running-stale', JobStatus.RUNNING, {
      startedAt: OLD_CREATED_AT,
      updatedAt: OLD_CREATED_AT,
    });
    // startedAt wins over a recent updatedAt when the job did start long ago.
    const staleStartedRecentlyTouched = buildJob(
      'running-stale-touched',
      JobStatus.RUNNING,
      { startedAt: OLD_CREATED_AT, updatedAt: RECENT },
    );
    // Without startedAt the sweeper falls back to updatedAt.
    const neverStartedRecentlyTouched = buildJob(
      'running-no-start-recent',
      JobStatus.RUNNING,
      { startedAt: null, updatedAt: RECENT },
    );
    const neverStartedStale = buildJob(
      'running-no-start-stale',
      JobStatus.RUNNING,
      {
        startedAt: null,
        updatedAt: OLD_CREATED_AT,
      },
    );

    expect(matchesWhere(recentlyStarted, where)).toBe(false);
    expect(matchesWhere(staleRunning, where)).toBe(true);
    expect(matchesWhere(staleStartedRecentlyTouched, where)).toBe(true);
    expect(matchesWhere(neverStartedRecentlyTouched, where)).toBe(false);
    expect(matchesWhere(neverStartedStale, where)).toBe(true);
  });

  it('measures a QUEUED job without a retry from createdAt, not updatedAt', async () => {
    const where = await captureSweepWhere();

    // Only RUNNING jobs use updatedAt; a queued job with a recent touch but
    // no scheduled retry is still stale by createdAt.
    expect(
      matchesWhere(
        buildJob('queued-recent-update', JobStatus.QUEUED, {
          updatedAt: RECENT,
        }),
        where,
      ),
    ).toBe(true);
  });

  it('expires a stale QUEUED retry once nextAttemptAt has passed and releases usage', async () => {
    const job = buildJob('retry-due', JobStatus.QUEUED, {
      nextAttemptAt: PAST_RETRY,
    });
    findMany.mockResolvedValue([job]);

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).resolves.toBe(1);
    expect(releaseUsage).toHaveBeenCalledWith(expect.anything(), job.id);
  });

  it('re-checks the same activity conditions in the updateMany guard', async () => {
    const job = buildJob(
      '33333333-3333-4333-8333-333333333333',
      JobStatus.QUEUED,
    );
    findMany.mockResolvedValue([job]);

    const sweeper = createSweeper();

    await sweeper.sweepOnce(NOW);

    const findWhere = findMany.mock.calls[0][0].where as Where;
    const guardWhere = updateMany.mock.calls[0][0].where as Where;

    expect(guardWhere).toEqual({ ...findWhere, id: job.id });
    // A retry scheduled between the read and the update no longer matches.
    expect(
      matchesWhere(
        buildJob(job.id, JobStatus.QUEUED, { nextAttemptAt: FUTURE_RETRY }),
        guardWhere,
      ),
    ).toBe(false);
    // A job that started running between the read and the update no longer matches.
    expect(
      matchesWhere(
        buildJob(job.id, JobStatus.RUNNING, {
          startedAt: RECENT,
          updatedAt: RECENT,
        }),
        guardWhere,
      ),
    ).toBe(false);
  });

  it('does not update a fresh job', async () => {
    findMany.mockResolvedValue([]);

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).resolves.toBe(0);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
          OR: [
            {
              status: JobStatus.QUEUED,
              createdAt: { lt: CUTOFF },
              OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: NOW } }],
            },
            {
              status: JobStatus.RUNNING,
              OR: [
                { startedAt: { lt: CUTOFF } },
                { startedAt: null, updatedAt: { lt: CUTOFF } },
              ],
            },
          ],
        },
      }),
    );
    expect(updateMany).not.toHaveBeenCalled();
    expect(releaseUsage).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('never queries terminal jobs', async () => {
    findMany.mockResolvedValue([]);

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).resolves.toBe(0);

    const query = findMany.mock.calls[0][0] as {
      where: { status: { in: JobStatus[] } };
    };

    expect(query.where.status.in).toEqual([
      JobStatus.QUEUED,
      JobStatus.RUNNING,
    ]);
    expect(query.where.status.in).not.toContain(JobStatus.DONE);
    expect(query.where.status.in).not.toContain(JobStatus.FAILED);
    expect(query.where.status.in).not.toContain(JobStatus.EXPIRED);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it.each([JobStatus.DONE, JobStatus.FAILED, JobStatus.EXPIRED])(
    'does not touch a stale %s job returned by a stale read',
    async (status) => {
      const job = buildJob(`terminal-${status}`, status);
      findMany.mockResolvedValue([job]);
      updateMany.mockResolvedValue({ count: 0 });

      const sweeper = createSweeper();

      await expect(sweeper.sweepOnce(NOW)).resolves.toBe(0);

      expect(updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: job.id,
            status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
          }),
        }),
      );
      expect(releaseUsage).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    },
  );

  it('does not count or log a job that lost the race to another writer', async () => {
    const job = buildJob(
      '44444444-4444-4444-8444-444444444444',
      JobStatus.RUNNING,
      { startedAt: OLD_CREATED_AT },
    );
    findMany.mockResolvedValue([job]);
    updateMany.mockResolvedValue({ count: 0 });

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).resolves.toBe(0);

    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(releaseUsage).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('does nothing when the sweeper is disabled', async () => {
    const sweeper = createSweeper({ FORECAST_SWEEPER_ENABLED: false });

    await sweeper.handleInterval();

    expect(findMany).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('does not overlap interval runs while a sweep is in progress', async () => {
    let resolveFind: ((jobs: SweepJob[]) => void) | undefined;
    findMany.mockImplementation(
      () =>
        new Promise<SweepJob[]>((resolve) => {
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

    expect(updateMany).not.toHaveBeenCalled();
  });
});
