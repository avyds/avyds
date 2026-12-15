import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { AuthRetentionSweeper } from './auth-retention.sweeper';
import type { AuthTokenService } from './services/auth-token.service';

interface RefreshTokenRef {
  id: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-11-14T12:00:00Z');
const DEFAULT_CUTOFF = new Date(NOW.getTime() - 30 * DAY_MS);

// A refresh token is eligible only when it was revoked before the cutoff, or
// when it was never revoked and expired before the cutoff. An active session
// (revokedAt=null, expiresAt in the future) and a token revoked inside the
// grace window (revokedAt after the cutoff, however old its expiresAt is)
// never match.
function eligibleWhere(cutoff: Date): Prisma.RefreshTokenWhereInput {
  return {
    OR: [
      { revokedAt: { lt: cutoff } },
      { revokedAt: null, expiresAt: { lt: cutoff } },
    ],
  };
}

function buildConfig(
  overrides: Partial<Record<string, unknown>> = {},
): ConfigService {
  const values: Record<string, unknown> = {
    AUTH_RETENTION_ENABLED: true,
    AUTH_RETENTION_BATCH_SIZE: 500,
    AUTH_RETENTION_MAX_BATCHES: 20,
    REFRESH_TOKEN_RETENTION_DAYS: 30,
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

describe('AuthRetentionSweeper', () => {
  let refreshFindMany: jest.Mock;
  let refreshDeleteMany: jest.Mock;
  let deleteStale: jest.Mock;
  let log: jest.Mock;
  let error: jest.Mock;
  let logger: Logger;

  beforeEach(() => {
    refreshFindMany = jest.fn().mockResolvedValue([]);
    refreshDeleteMany = jest.fn().mockResolvedValue({ count: 0 });
    deleteStale = jest.fn().mockResolvedValue(0);
    log = jest.fn();
    error = jest.fn();
    logger = { log, error } as unknown as Logger;
  });

  function createSweeper(
    configOverrides: Partial<Record<string, unknown>> = {},
  ): AuthRetentionSweeper {
    return new AuthRetentionSweeper(
      {
        refreshToken: {
          findMany: refreshFindMany,
          deleteMany: refreshDeleteMany,
        },
      } as unknown as PrismaService,
      buildConfig(configOverrides),
      logger,
      { deleteStale } as unknown as AuthTokenService,
    );
  }

  it('does nothing when retention is disabled', async () => {
    const sweeper = createSweeper({ AUTH_RETENTION_ENABLED: false });

    await sweeper.handleInterval();

    expect(deleteStale).not.toHaveBeenCalled();
    expect(refreshFindMany).not.toHaveBeenCalled();
    expect(refreshDeleteMany).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('wires AuthTokenService.deleteStale with the batch bounds and deletes eligible refresh tokens', async () => {
    refreshFindMany
      .mockResolvedValueOnce([{ id: 'rt-1' }, { id: 'rt-2' }])
      .mockResolvedValueOnce([]);
    refreshDeleteMany.mockResolvedValue({ count: 2 });
    deleteStale.mockResolvedValue(3);

    const sweeper = createSweeper({ AUTH_RETENTION_BATCH_SIZE: 2 });

    await expect(sweeper.sweepOnce(NOW)).resolves.toEqual({
      deletedAuthTokens: 3,
      deletedRefreshTokens: 2,
    });

    expect(deleteStale).toHaveBeenCalledWith(NOW, {
      batchSize: 2,
      maxBatches: 20,
    });

    expect(refreshFindMany).toHaveBeenNthCalledWith(1, {
      where: eligibleWhere(DEFAULT_CUTOFF),
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: 2,
    });

    expect(refreshDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['rt-1', 'rt-2'] }, ...eligibleWhere(DEFAULT_CUTOFF) },
    });

    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(
        /^auth_retention_sweep deletedAuthTokens=3 deletedRefreshTokens=2 batches=1 durationMs=\d+ cutoff=2026-10-15T12:00:00\.000Z$/,
      ),
    );
  });

  it('never selects active sessions or tokens revoked inside the grace window', async () => {
    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).resolves.toEqual({
      deletedAuthTokens: 0,
      deletedRefreshTokens: 0,
    });

    const query = refreshFindMany.mock.calls[0][0] as {
      where: Prisma.RefreshTokenWhereInput;
    };

    expect(query.where).toEqual(eligibleWhere(DEFAULT_CUTOFF));

    const clauses = (query.where.OR ?? []) as Array<Record<string, unknown>>;

    // Clause 1 requires revokedAt before the cutoff, so a token revoked
    // one day ago (inside the 30-day grace) is kept even if it expired
    // long before that.
    // Clause 2 requires revokedAt=null AND expiresAt before the cutoff, so
    // an active session with a future expiresAt never matches.
    expect(clauses).toHaveLength(2);
    expect(refreshDeleteMany).not.toHaveBeenCalled();
  });

  it('honours a shorter configured grace window in the cutoff', async () => {
    const sweeper = createSweeper({ REFRESH_TOKEN_RETENTION_DAYS: 7 });

    await sweeper.sweepOnce(NOW);

    const query = refreshFindMany.mock.calls[0][0] as {
      where: Prisma.RefreshTokenWhereInput;
    };

    expect(query.where).toEqual(
      eligibleWhere(new Date(NOW.getTime() - 7 * DAY_MS)),
    );
  });

  it('does not count rows changed by a concurrent writer', async () => {
    refreshFindMany.mockResolvedValueOnce([{ id: 'rt-1' }]);
    refreshDeleteMany.mockResolvedValue({ count: 0 });

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).resolves.toEqual({
      deletedAuthTokens: 0,
      deletedRefreshTokens: 0,
    });

    expect(refreshDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['rt-1'] }, ...eligibleWhere(DEFAULT_CUTOFF) },
    });
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('deletedRefreshTokens=0 batches=1'),
    );
  });

  it('runs multiple batches up to the configured maximum', async () => {
    refreshFindMany
      .mockResolvedValueOnce([{ id: 'rt-1' }, { id: 'rt-2' }])
      .mockResolvedValueOnce([{ id: 'rt-3' }, { id: 'rt-4' }])
      .mockResolvedValueOnce([{ id: 'rt-5' }, { id: 'rt-6' }]);
    refreshDeleteMany.mockResolvedValue({ count: 2 });

    const sweeper = createSweeper({
      AUTH_RETENTION_BATCH_SIZE: 2,
      AUTH_RETENTION_MAX_BATCHES: 3,
    });

    await expect(sweeper.sweepOnce(NOW)).resolves.toEqual({
      deletedAuthTokens: 0,
      deletedRefreshTokens: 6,
    });

    expect(refreshFindMany).toHaveBeenCalledTimes(3);
    expect(refreshDeleteMany).toHaveBeenCalledTimes(3);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('deletedRefreshTokens=6 batches=3'),
    );
  });

  it('stops after max batches even when more eligible refresh tokens may exist', async () => {
    refreshFindMany.mockResolvedValue([{ id: 'rt-1' }]);
    refreshDeleteMany.mockResolvedValue({ count: 1 });

    const sweeper = createSweeper({
      AUTH_RETENTION_BATCH_SIZE: 1,
      AUTH_RETENTION_MAX_BATCHES: 2,
    });

    await expect(sweeper.sweepOnce(NOW)).resolves.toEqual({
      deletedAuthTokens: 0,
      deletedRefreshTokens: 2,
    });

    expect(refreshFindMany).toHaveBeenCalledTimes(2);
    expect(refreshDeleteMany).toHaveBeenCalledTimes(2);
  });

  it('breaks when a delete removes fewer rows than were selected', async () => {
    refreshFindMany.mockResolvedValueOnce([{ id: 'rt-1' }, { id: 'rt-2' }]);
    refreshDeleteMany.mockResolvedValue({ count: 1 });

    const sweeper = createSweeper({ AUTH_RETENTION_BATCH_SIZE: 2 });

    await expect(sweeper.sweepOnce(NOW)).resolves.toEqual({
      deletedAuthTokens: 0,
      deletedRefreshTokens: 1,
    });

    expect(refreshFindMany).toHaveBeenCalledTimes(1);
    expect(refreshDeleteMany).toHaveBeenCalledTimes(1);
  });

  it('returns zeros and logs when nothing is eligible', async () => {
    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).resolves.toEqual({
      deletedAuthTokens: 0,
      deletedRefreshTokens: 0,
    });

    expect(deleteStale).toHaveBeenCalledWith(NOW, {
      batchSize: 500,
      maxBatches: 20,
    });
    expect(refreshDeleteMany).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining(
        'deletedAuthTokens=0 deletedRefreshTokens=0 batches=0',
      ),
    );
  });

  it('propagates AuthToken cleanup errors from sweepOnce before touching refresh tokens', async () => {
    deleteStale.mockRejectedValue(new Error('database unavailable'));

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).rejects.toThrow(
      'database unavailable',
    );
    expect(refreshFindMany).not.toHaveBeenCalled();
    expect(refreshDeleteMany).not.toHaveBeenCalled();
  });

  it('propagates database errors from the refresh sweep', async () => {
    refreshFindMany.mockRejectedValue(new Error('database unavailable'));

    const sweeper = createSweeper();

    await expect(sweeper.sweepOnce(NOW)).rejects.toThrow(
      'database unavailable',
    );
  });

  it('catches interval errors and logs only a safe error name', async () => {
    refreshFindMany.mockRejectedValue(
      new Error('database unavailable payload=super-secret'),
    );

    const sweeper = createSweeper();

    await expect(sweeper.handleInterval()).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledTimes(1);
    const message = error.mock.calls[0][0] as string;
    expect(message).toMatch(/^auth_retention_sweep_failed errorName=Error /);
    expect(message).not.toContain('super-secret');
    expect(message).not.toContain('payload');
  });

  it('does not overlap interval runs while a sweep is in progress', async () => {
    let resolveFind: ((rows: RefreshTokenRef[]) => void) | undefined;
    refreshFindMany.mockImplementation(
      () =>
        new Promise<RefreshTokenRef[]>((resolve) => {
          resolveFind = resolve;
        }),
    );

    const sweeper = createSweeper();

    const firstRun = sweeper.handleInterval();
    await Promise.resolve();
    await Promise.resolve();

    await sweeper.handleInterval();

    expect(refreshFindMany).toHaveBeenCalledTimes(1);
    expect(deleteStale).toHaveBeenCalledTimes(1);

    resolveFind?.([]);
    await firstRun;

    expect(refreshDeleteMany).not.toHaveBeenCalled();
  });
});
