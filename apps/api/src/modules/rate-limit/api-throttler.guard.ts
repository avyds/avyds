import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { ThrottlerLimitDetail } from '@nestjs/throttler';
import type { Response } from 'express';

/**
 * Resolves the stable rate-limit bucket for a request.
 *
 * Authenticated requests (JWT or API key) are limited per user so that one
 * user cannot dodge the limit by rotating IPs. Public requests fall back to the
 * client IP. Credentials and headers never enter the tracker.
 */
export function resolveThrottlerTracker(req: Record<string, any>): string {
  const userId = req.user?.id;

  if (typeof userId === 'string' && userId.length > 0) {
    return `user:${userId}`;
  }

  const forwarded = Array.isArray(req.ips) ? req.ips[0] : undefined;
  const ip =
    (typeof forwarded === 'string' && forwarded.length > 0
      ? forwarded
      : undefined) ||
    (typeof req.ip === 'string' && req.ip.length > 0 ? req.ip : undefined) ||
    (typeof req.socket?.remoteAddress === 'string' &&
    req.socket.remoteAddress.length > 0
      ? req.socket.remoteAddress
      : undefined) ||
    'unknown';

  return `ip:${ip}`;
}

@Injectable()
export class ApiThrottlerGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, any>): Promise<string> {
    return Promise.resolve(resolveThrottlerTracker(req));
  }

  /**
   * `@nestjs/throttler` only sends `Retry-After` on a blocked response. Mirror
   * the standard rate-limit headers there as well so clients always get a
   * complete, numeric picture of the active limit.
   */
  protected async throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    const response = context.switchToHttp().getResponse<Response>();

    response.setHeader('X-RateLimit-Limit', throttlerLimitDetail.limit);
    response.setHeader('X-RateLimit-Remaining', 0);
    response.setHeader(
      'X-RateLimit-Reset',
      Math.max(0, throttlerLimitDetail.timeToExpire),
    );

    await super.throwThrottlingException(context, throttlerLimitDetail);
  }
}
