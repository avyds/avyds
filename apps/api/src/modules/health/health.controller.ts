import { Controller, Get, Res } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import {
  HealthResponse,
  HealthService,
  ReadinessResponse,
} from './health.service';

const HEALTH_READY_THROTTLE_TTL_MS = 60_000;

/**
 * Dedicated readiness limit (#68). The Compose healthcheck probes every 10s
 * (6/min), so 60/min leaves 10x headroom for operators, load balancers and
 * manual checks while still bounding request-level abuse. The 5s readiness
 * cache already collapses bursts into one dependency probe; the throttle
 * bounds the HTTP work in front of it.
 */
export const HEALTH_READY_THROTTLE_LIMIT = 60;

@ApiTags('health')
@Controller('health')
@Public()
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @SkipThrottle()
  @ApiOperation({
    summary: 'Liveness probe',
    description: 'Public liveness check. Does not touch dependencies.',
  })
  @ApiOkResponse({
    description: 'API process is alive.',
    schema: { example: { status: 'ok' } },
  })
  getHealth(): HealthResponse {
    return this.healthService.getHealth();
  }

  @Get('ready')
  @Throttle({
    default: {
      limit: HEALTH_READY_THROTTLE_LIMIT,
      ttl: HEALTH_READY_THROTTLE_TTL_MS,
    },
  })
  @ApiOperation({
    summary: 'Readiness probe',
    description:
      'Checks Postgres and Redis. Returns 200 when both are healthy and 503 otherwise. The response is aggregate-only and the dependency probe is cached for HEALTH_READY_CACHE_TTL_MS (default 5s); the route is throttled to 60 requests/minute.',
  })
  @ApiOkResponse({
    description: 'Dependencies are healthy.',
    schema: { example: { status: 'ready' } },
  })
  @ApiResponse({
    status: 503,
    description: 'At least one dependency is unavailable.',
    schema: { example: { status: 'not_ready' } },
  })
  async getReadiness(
    @Res({ passthrough: true }) response: Response,
  ): Promise<ReadinessResponse> {
    const readiness = await this.healthService.getReadiness();
    response.status(readiness.status === 'ready' ? 200 : 503);
    return readiness;
  }
}
