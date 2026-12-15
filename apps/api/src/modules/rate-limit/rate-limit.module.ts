import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { RedisService } from '../../infra/redis/redis.service';
import { ApiThrottlerGuard } from './api-throttler.guard';
import {
  DEFAULT_THROTTLER_NAME,
  RATE_LIMIT_BLOCK_DURATION_MS,
  RATE_LIMIT_ERROR_MESSAGE,
  RATE_LIMIT_WINDOW_MS,
  RATE_LIMITS,
} from './rate-limit.constants';
import { RedisThrottlerStorage } from './redis-throttler.storage';

@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, RedisService],
      useFactory: (config: ConfigService, redisService: RedisService) => {
        const enabled = config.getOrThrow<boolean>('THROTTLE_ENABLED');
        // Tests/E2E disable throttling and may not provide a Redis client.
        // Only wire the Redis storage when limiting is actually active.
        const storage = enabled
          ? new RedisThrottlerStorage(
              // The shared ioredis client belongs to RedisService; the storage
              // must never disconnect it, so no second client is created here.
              new ThrottlerStorageRedisService(redisService.getClient()),
            )
          : undefined;

        return {
          throttlers: [
            {
              name: DEFAULT_THROTTLER_NAME,
              ttl: RATE_LIMIT_WINDOW_MS,
              limit: RATE_LIMITS.default,
              blockDuration: RATE_LIMIT_BLOCK_DURATION_MS,
            },
          ],
          errorMessage: RATE_LIMIT_ERROR_MESSAGE,
          skipIf: () => !config.getOrThrow<boolean>('THROTTLE_ENABLED'),
          ...(storage ? { storage } : {}),
        };
      },
    }),
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ApiThrottlerGuard,
    },
  ],
})
export class RateLimitModule {}
