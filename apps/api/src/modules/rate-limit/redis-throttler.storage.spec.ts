import { Logger } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { RedisThrottlerStorage } from './redis-throttler.storage';

const ALLOWED_RECORD = {
  totalHits: 2,
  timeToExpire: 42,
  isBlocked: false,
  timeToBlockExpire: 0,
};

function createInnerStorage(increment: jest.Mock): ThrottlerStorage {
  return { increment };
}

describe('RedisThrottlerStorage', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('delegates increment to the inner storage unchanged', async () => {
    const increment = jest.fn().mockResolvedValue(ALLOWED_RECORD);
    const storage = new RedisThrottlerStorage(createInnerStorage(increment));

    const result = await storage.increment(
      'hashed-key',
      60_000,
      5,
      60_000,
      'default',
    );

    expect(result).toEqual(ALLOWED_RECORD);
    expect(increment).toHaveBeenCalledTimes(1);
    expect(increment).toHaveBeenCalledWith(
      'hashed-key',
      60_000,
      5,
      60_000,
      'default',
    );
  });

  it('fails open and logs only a safe event when Redis is unavailable', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const sensitiveError = new Error(
      'connect ECONNREFUSED redis://:super-secret@redis:6379/0 ' +
        'key=user:11111111-1111-4111-8111-111111111111 tracker=ip:198.51.100.7',
    );
    const increment = jest.fn().mockRejectedValue(sensitiveError);
    const storage = new RedisThrottlerStorage(createInnerStorage(increment));

    const result = await storage.increment(
      'key-user:11111111-1111-4111-8111-111111111111',
      60_000,
      5,
      60_000,
      'default',
    );

    expect(result).toEqual({
      totalHits: 0,
      timeToExpire: 0,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
    expect(warn).toHaveBeenCalledTimes(1);

    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain('rate_limit_storage_unavailable');
    expect(logged).toContain('Error');

    for (const sensitive of [
      'super-secret',
      'ECONNREFUSED',
      'redis://',
      '11111111-1111-4111-8111-111111111111',
      '198.51.100.7',
      'tracker=',
      'key=',
    ]) {
      expect(logged).not.toContain(sensitive);
    }
  });

  it('fails open when the inner storage throws a non-Error value', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const increment = jest.fn().mockRejectedValue('redis down');
    const storage = new RedisThrottlerStorage(createInnerStorage(increment));

    await expect(
      storage.increment('hashed-key', 60_000, 5, 60_000, 'default'),
    ).resolves.toEqual({
      totalHits: 0,
      timeToExpire: 0,
      isBlocked: false,
      timeToBlockExpire: 0,
    });

    expect(JSON.stringify(warn.mock.calls)).toContain('UnknownError');
  });
});
