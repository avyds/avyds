import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RedisService } from '../../infra/redis/redis.service';
import { HealthService } from './health.service';

interface PrismaMock {
  $queryRaw: jest.Mock;
}

interface RedisMock {
  ping: jest.Mock;
}

function createService(
  prisma: PrismaMock,
  redis: RedisMock,
  readinessCacheTtlMs?: number,
): HealthService {
  const config = {
    get: jest.fn((_key: string, defaultValue: number) =>
      readinessCacheTtlMs === undefined ? defaultValue : readinessCacheTtlMs,
    ),
  };

  return new HealthService(
    prisma as unknown as PrismaService,
    redis as unknown as RedisService,
    config as unknown as ConfigService,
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

    await expect(service.getReadiness()).resolves.toEqual({ status: 'ready' });
  });

  it('reports not ready when the database is down', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockRejectedValue(new Error('connection refused')),
    };
    const redis = { ping: jest.fn().mockResolvedValue('PONG') };
    const service = createService(prisma, redis);

    await expect(service.getReadiness()).resolves.toEqual({
      status: 'not_ready',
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
    });
  });

  it('reports not ready when ping does not return PONG', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([]) };
    const redis = { ping: jest.fn().mockResolvedValue('') };
    const service = createService(prisma, redis);

    await expect(service.getReadiness()).resolves.toEqual({
      status: 'not_ready',
    });
  });

  describe('readiness cache', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    it('collapses a burst inside the TTL into one dependency probe', async () => {
      const prisma = {
        $queryRaw: jest.fn().mockResolvedValue([{ result: 1 }]),
      };
      const redis = { ping: jest.fn().mockResolvedValue('PONG') };
      const service = createService(prisma, redis);

      const results = await Promise.all([
        service.getReadiness(),
        service.getReadiness(),
        service.getReadiness(),
      ]);

      expect(results).toEqual([
        { status: 'ready' },
        { status: 'ready' },
        { status: 'ready' },
      ]);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(redis.ping).toHaveBeenCalledTimes(1);
    });

    it('shares one in-flight probe between concurrent callers', async () => {
      let resolveQuery!: (value: unknown) => void;
      const pendingQuery = new Promise((resolve) => {
        resolveQuery = resolve;
      });
      const prisma = { $queryRaw: jest.fn().mockReturnValue(pendingQuery) };
      const redis = { ping: jest.fn().mockResolvedValue('PONG') };
      const service = createService(prisma, redis);

      const first = service.getReadiness();
      const second = service.getReadiness();
      resolveQuery([{ result: 1 }]);

      await expect(Promise.all([first, second])).resolves.toEqual([
        { status: 'ready' },
        { status: 'ready' },
      ]);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(redis.ping).toHaveBeenCalledTimes(1);
    });

    it('probes again after the TTL expires', async () => {
      jest.useFakeTimers();
      const prisma = {
        $queryRaw: jest.fn().mockResolvedValue([{ result: 1 }]),
      };
      const redis = { ping: jest.fn().mockResolvedValue('PONG') };
      const service = createService(prisma, redis);

      await service.getReadiness();
      jest.advanceTimersByTime(4_999);
      await service.getReadiness();

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);

      jest.advanceTimersByTime(1);
      await service.getReadiness();

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
      expect(redis.ping).toHaveBeenCalledTimes(2);
    });

    it('probes on every call when the cadence is longer than the TTL', async () => {
      jest.useFakeTimers();
      const prisma = {
        $queryRaw: jest.fn().mockResolvedValue([{ result: 1 }]),
      };
      const redis = { ping: jest.fn().mockResolvedValue('PONG') };
      const service = createService(prisma, redis);

      // Compose probes every 10s, i.e. outside the 5s cache window.
      for (let probe = 0; probe < 3; probe += 1) {
        await service.getReadiness();
        jest.advanceTimersByTime(10_000);
      }

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
      expect(redis.ping).toHaveBeenCalledTimes(3);
    });

    it('caches a not_ready result for the TTL too', async () => {
      jest.useFakeTimers();
      const prisma = {
        $queryRaw: jest
          .fn()
          .mockRejectedValueOnce(new Error('database down'))
          .mockResolvedValue([{ result: 1 }]),
      };
      const redis = { ping: jest.fn().mockResolvedValue('PONG') };
      const service = createService(prisma, redis);

      await expect(service.getReadiness()).resolves.toEqual({
        status: 'not_ready',
      });
      await expect(service.getReadiness()).resolves.toEqual({
        status: 'not_ready',
      });
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);

      jest.advanceTimersByTime(5_000);
      await expect(service.getReadiness()).resolves.toEqual({
        status: 'ready',
      });
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    });

    it('disables the cache when HEALTH_READY_CACHE_TTL_MS is 0', async () => {
      const prisma = {
        $queryRaw: jest.fn().mockResolvedValue([{ result: 1 }]),
      };
      const redis = { ping: jest.fn().mockResolvedValue('PONG') };
      const service = createService(prisma, redis, 0);

      await service.getReadiness();
      await service.getReadiness();

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
      expect(redis.ping).toHaveBeenCalledTimes(2);
    });
  });
});
