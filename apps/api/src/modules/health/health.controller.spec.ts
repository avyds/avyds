import { Reflector } from '@nestjs/core';
import {
  HEALTH_READY_THROTTLE_LIMIT,
  HealthController,
} from './health.controller';

/**
 * Metadata keys written by @nestjs/throttler 6.8.0's @Throttle/@SkipThrottle
 * decorators and read method-first by ThrottlerGuard via getAllAndOverride.
 */
const THROTTLER_LIMIT = 'THROTTLER:LIMIT';
const THROTTLER_TTL = 'THROTTLER:TTL';
const THROTTLER_SKIP = 'THROTTLER:SKIP';
const THROTTLER_NAME = 'default';

type Handler = (...args: never[]) => unknown;

describe('HealthController throttling', () => {
  const reflector = new Reflector();

  function handler(name: string): Handler {
    return (HealthController.prototype as unknown as Record<string, unknown>)[
      name
    ] as Handler;
  }

  it('applies a dedicated generous throttle to the readiness probe', () => {
    expect(
      reflector.get(
        `${THROTTLER_LIMIT}${THROTTLER_NAME}`,
        handler('getReadiness'),
      ),
    ).toBe(HEALTH_READY_THROTTLE_LIMIT);
    expect(
      reflector.get(
        `${THROTTLER_TTL}${THROTTLER_NAME}`,
        handler('getReadiness'),
      ),
    ).toBe(60_000);
  });

  it('keeps the liveness probe outside the throttler', () => {
    expect(
      reflector.get(`${THROTTLER_SKIP}${THROTTLER_NAME}`, handler('getHealth')),
    ).toBe(true);
  });
});
