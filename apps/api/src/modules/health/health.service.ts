import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RedisService } from '../../infra/redis/redis.service';

export interface HealthResponse {
  status: 'ok';
}

export interface ReadinessResponse {
  status: 'ready' | 'not_ready';
}

/**
 * The readiness cache has exactly one entry. Keeping the constant key makes
 * the single-flight entry explicit and leaves room for more probes later.
 */
const READINESS_CACHE_KEY = 'health:ready';

const DEFAULT_READINESS_CACHE_TTL_MS = 5000;

interface ReadinessCacheEntry {
  expiresAt: number;
  result: Promise<ReadinessResponse>;
}

@Injectable()
export class HealthService {
  private readonly readinessCache = new Map<string, ReadinessCacheEntry>();
  private readonly readinessCacheTtlMs: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    config: ConfigService,
  ) {
    this.readinessCacheTtlMs = config.get<number>(
      'HEALTH_READY_CACHE_TTL_MS',
      DEFAULT_READINESS_CACHE_TTL_MS,
    );
  }

  getHealth(): HealthResponse {
    return { status: 'ok' };
  }

  /**
   * Readiness probe with a short TTL cache (#68).
   *
   * The first caller within the TTL probes Postgres and Redis and stores the
   * pending promise; every concurrent or later caller until `expiresAt` awaits
   * that same promise (single-flight). A burst therefore costs one round trip
   * per dependency instead of one per request, while a probe cadence longer
   * than the TTL (Compose probes every 10s) still observes fresh state.
   * `HEALTH_READY_CACHE_TTL_MS=0` disables caching.
   */
  async getReadiness(): Promise<ReadinessResponse> {
    const now = Date.now();
    const cached = this.readinessCache.get(READINESS_CACHE_KEY);

    if (cached && now < cached.expiresAt) {
      return cached.result;
    }

    const result = this.probeReadiness();
    this.readinessCache.set(READINESS_CACHE_KEY, {
      expiresAt: now + this.readinessCacheTtlMs,
      result,
    });

    return result;
  }

  private async probeReadiness(): Promise<ReadinessResponse> {
    const [databaseResult, redisResult] = await Promise.allSettled([
      this.prisma.$queryRaw`SELECT 1`,
      this.redis.ping(),
    ]);

    const databaseOk = databaseResult.status === 'fulfilled';
    const redisOk =
      redisResult.status === 'fulfilled' && redisResult.value === 'PONG';

    return { status: databaseOk && redisOk ? 'ready' : 'not_ready' };
  }
}
