import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RedisService } from '../../infra/redis/redis.service';

export interface HealthResponse {
  status: 'ok';
}

export interface ReadinessChecks {
  database: 'ok' | 'down';
  redis: 'ok' | 'down';
}

export interface ReadinessResponse {
  status: 'ready' | 'not_ready';
  checks: ReadinessChecks;
}

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  getHealth(): HealthResponse {
    return { status: 'ok' };
  }

  async getReadiness(): Promise<ReadinessResponse> {
    const [databaseResult, redisResult] = await Promise.allSettled([
      this.prisma.$queryRaw`SELECT 1`,
      this.redis.ping(),
    ]);

    const checks: ReadinessChecks = {
      database: databaseResult.status === 'fulfilled' ? 'ok' : 'down',
      redis:
        redisResult.status === 'fulfilled' && redisResult.value === 'PONG'
          ? 'ok'
          : 'down',
    };

    const ready = checks.database === 'ok' && checks.redis === 'ok';

    return {
      status: ready ? 'ready' : 'not_ready',
      checks,
    };
  }
}
