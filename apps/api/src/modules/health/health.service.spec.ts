import { PrismaService } from '../../infra/prisma/prisma.service';
import { RedisService } from '../../infra/redis/redis.service';
import { HealthService } from './health.service';

interface PrismaMock {
  $queryRaw: jest.Mock;
}

interface RedisMock {
  ping: jest.Mock;
}

function createService(prisma: PrismaMock, redis: RedisMock): HealthService {
  return new HealthService(
    prisma as unknown as PrismaService,
    redis as unknown as RedisService,
  );
}

describe('HealthService', () => {
  it('reports ok for the liveness endpoint', () => {
    const service = createService(
      { $queryRaw: jest.fn() },
      { ping: jest.fn() },
    );

    expect(service.getHealth()).toEqual({ status: 'ok' });
  });

  it('reports ready when database and redis are healthy', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ result: 1 }]) };
    const redis = { ping: jest.fn().mockResolvedValue('PONG') };
    const service = createService(prisma, redis);

    await expect(service.getReadiness()).resolves.toEqual({
      status: 'ready',
      checks: { database: 'ok', redis: 'ok' },
    });
  });

  it('reports not ready when the database is down', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockRejectedValue(new Error('connection refused')),
    };
    const redis = { ping: jest.fn().mockResolvedValue('PONG') };
    const service = createService(prisma, redis);

    await expect(service.getReadiness()).resolves.toEqual({
      status: 'not_ready',
      checks: { database: 'down', redis: 'ok' },
    });
  });

  it('reports not ready when redis is down', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ result: 1 }]) };
    const redis = {
      ping: jest.fn().mockRejectedValue(new Error('connection refused')),
    };
    const service = createService(prisma, redis);

    await expect(service.getReadiness()).resolves.toEqual({
      status: 'not_ready',
      checks: { database: 'ok', redis: 'down' },
    });
  });

  it('reports not ready when both dependencies are down', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockRejectedValue(new Error('database down')),
    };
    const redis = {
      ping: jest.fn().mockRejectedValue(new Error('redis down')),
    };
    const service = createService(prisma, redis);

    await expect(service.getReadiness()).resolves.toEqual({
      status: 'not_ready',
      checks: { database: 'down', redis: 'down' },
    });
  });

  it('reports redis down when ping does not return PONG', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([]) };
    const redis = { ping: jest.fn().mockResolvedValue('') };
    const service = createService(prisma, redis);

    await expect(service.getReadiness()).resolves.toEqual({
      status: 'not_ready',
      checks: { database: 'ok', redis: 'down' },
    });
  });
});
