import type { ConfigService } from '@nestjs/config';
import { AuthTokenPurpose, type Prisma } from '@prisma/client';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { AuthTokenService } from './auth-token.service';

const NOW = new Date('2026-11-14T12:00:00Z');
const CUTOFF_7D = new Date(NOW.getTime() - 7 * 24 * 60 * 60 * 1000);

// Rows are stale when expiresAt or usedAt is older than the fixed 7-day
// cutoff. A still-valid token (expiresAt and usedAt both after the cutoff)
// never matches.
function staleWhere(): Prisma.AuthTokenWhereInput {
  return {
    OR: [{ expiresAt: { lt: CUTOFF_7D } }, { usedAt: { lt: CUTOFF_7D } }],
  };
}

function buildConfig(): ConfigService {
  const values: Record<string, unknown> = {
    EMAIL_VERIFICATION_TTL_MINUTES: 1440,
    EMAIL_CHANGE_TTL_MINUTES: 60,
    PASSWORD_RESET_TTL_MINUTES: 60,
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

describe('AuthTokenService.deleteStale', () => {
  let findMany: jest.Mock;
  let deleteMany: jest.Mock;

  beforeEach(() => {
    findMany = jest.fn().mockResolvedValue([]);
    deleteMany = jest.fn().mockResolvedValue({ count: 0 });
  });

  function createService(): AuthTokenService {
    return new AuthTokenService(
      { authToken: { findMany, deleteMany } } as unknown as PrismaService,
      buildConfig(),
    );
  }

  it('preserves the historical single deleteMany when no batch bounds are given', async () => {
    deleteMany.mockResolvedValue({ count: 4 });

    const service = createService();

    await expect(service.deleteStale(NOW)).resolves.toBe(4);

    expect(findMany).not.toHaveBeenCalled();
    expect(deleteMany).toHaveBeenCalledTimes(1);
    expect(deleteMany).toHaveBeenCalledWith({ where: staleWhere() });
  });

  it('deletes only rows older than the 7-day cutoff, in bounded batches', async () => {
    findMany
      .mockResolvedValueOnce([{ id: 'at-1' }, { id: 'at-2' }])
      .mockResolvedValueOnce([]);
    deleteMany.mockResolvedValue({ count: 2 });

    const service = createService();

    await expect(
      service.deleteStale(NOW, { batchSize: 2, maxBatches: 20 }),
    ).resolves.toBe(2);

    expect(findMany).toHaveBeenNthCalledWith(1, {
      where: staleWhere(),
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: 2,
    });
    expect(deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['at-1', 'at-2'] }, ...staleWhere() },
    });
  });

  it('respects maxBatches even when more stale rows may exist', async () => {
    findMany.mockResolvedValue([{ id: 'at-1' }]);
    deleteMany.mockResolvedValue({ count: 1 });

    const service = createService();

    await expect(
      service.deleteStale(NOW, { batchSize: 1, maxBatches: 2 }),
    ).resolves.toBe(2);

    expect(findMany).toHaveBeenCalledTimes(2);
    expect(deleteMany).toHaveBeenCalledTimes(2);
  });

  it('breaks when a delete removes fewer rows than were selected', async () => {
    findMany.mockResolvedValueOnce([{ id: 'at-1' }, { id: 'at-2' }]);
    deleteMany.mockResolvedValue({ count: 1 });

    const service = createService();

    await expect(
      service.deleteStale(NOW, { batchSize: 2, maxBatches: 20 }),
    ).resolves.toBe(1);

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(deleteMany).toHaveBeenCalledTimes(1);
  });

  it('returns zero without deleting when no rows are stale', async () => {
    const service = createService();

    await expect(
      service.deleteStale(NOW, { batchSize: 500, maxBatches: 20 }),
    ).resolves.toBe(0);

    expect(deleteMany).not.toHaveBeenCalled();
  });
});

describe('AuthTokenService.invalidateForUser', () => {
  it('marks only unused tokens of the requested purpose as used', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 2 });
    const service = new AuthTokenService(
      { authToken: { updateMany } } as unknown as PrismaService,
      buildConfig(),
    );

    await service.invalidateForUser('user-1', AuthTokenPurpose.PASSWORD_RESET);

    expect(updateMany).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        purpose: AuthTokenPurpose.PASSWORD_RESET,
        usedAt: null,
      },
      data: { usedAt: expect.any(Date) },
    });
  });

  it('uses the transaction client when one is passed', async () => {
    const txUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const prismaUpdateMany = jest.fn();
    const service = new AuthTokenService(
      {
        authToken: { updateMany: prismaUpdateMany },
      } as unknown as PrismaService,
      buildConfig(),
    );

    await service.invalidateForUser('user-1', AuthTokenPurpose.EMAIL_CHANGE, {
      authToken: { updateMany: txUpdateMany },
    } as unknown as Prisma.TransactionClient);

    expect(txUpdateMany).toHaveBeenCalledTimes(1);
    expect(prismaUpdateMany).not.toHaveBeenCalled();
  });
});
