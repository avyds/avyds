import { Injectable, Logger } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';

/**
 * Redis-backed throttler storage with a deliberately fail-open error path.
 *
 * Rate limiting is an abuse control, not an authorization check. If Redis is
 * unavailable, requests are allowed through instead of returning 500 or
 * locking every user out until the datastore recovers. The failure is logged
 * without the key, tracker, IP, headers, or any other request detail.
 */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);

  constructor(private readonly storage: ThrottlerStorage) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ) {
    try {
      return await this.storage.increment(
        key,
        ttl,
        limit,
        blockDuration,
        throttlerName,
      );
    } catch (error) {
      this.logger.warn({
        event: 'rate_limit_storage_unavailable',
        errorName: error instanceof Error ? error.name : 'UnknownError',
      });

      return {
        totalHits: 0,
        timeToExpire: 0,
        isBlocked: false,
        timeToBlockExpire: 0,
      };
    }
  }
}
