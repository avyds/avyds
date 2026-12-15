import { Controller, Get, Res } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import {
  HealthResponse,
  HealthService,
  ReadinessResponse,
} from './health.service';

@ApiTags('health')
@Controller('health')
@Public()
@SkipThrottle()
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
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
  @ApiOperation({
    summary: 'Readiness probe',
    description:
      'Checks Postgres and Redis. Returns 200 when both are healthy and 503 otherwise. Bottleneck details stay internal.',
  })
  @ApiOkResponse({
    description: 'Dependencies are healthy.',
    schema: {
      example: {
        status: 'ready',
        checks: { database: 'ok', redis: 'ok' },
      },
    },
  })
  @ApiResponse({
    status: 503,
    description: 'At least one dependency is unavailable.',
    schema: {
      example: {
        status: 'not_ready',
        checks: { database: 'ok', redis: 'down' },
      },
    },
  })
  async getReadiness(
    @Res({ passthrough: true }) response: Response,
  ): Promise<ReadinessResponse> {
    const readiness = await this.healthService.getReadiness();
    response.status(readiness.status === 'ready' ? 200 : 503);
    return readiness;
  }
}
