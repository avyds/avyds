import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ApiAuth } from '../../common/swagger/api-auth.decorator';
import {
  ApiErrorResponse,
  ApiStandardErrors,
} from '../../common/swagger/api-errors.decorator';
import {
  RATE_LIMIT_BLOCK_DURATION_MS,
  RATE_LIMIT_WINDOW_MS,
  RATE_LIMITS,
} from '../rate-limit/rate-limit.constants';
import { CreateForecastDto, ListJobsQueryDto } from './dto/create-forecast.dto';
import { JobsService } from './jobs.service';

const CREATE_FORECAST_EXAMPLE = {
  jobId: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
  status: 'QUEUED',
  pollAfterMs: 1500,
};

const LIST_JOBS_EXAMPLE = {
  jobs: [
    {
      id: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
      status: 'DONE',
      symbol: 'BTC/USDT',
      timeframe: '1h',
      createdAt: '2026-11-17T10:00:00.000Z',
      finishedAt: '2026-11-17T10:00:02.000Z',
      errorCode: null,
    },
  ],
};

const JOB_DETAIL_EXAMPLE = {
  job: {
    id: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
    status: 'DONE',
    request: {
      market: 'crypto',
      symbol: 'BTC/USDT',
      timeframe: '1h',
      analysis: ['technical', 'indicator'],
      method: ['ml'],
      candles: 500,
      session: 'utc',
    },
    createdAt: '2026-11-17T10:00:00.000Z',
    startedAt: '2026-11-17T10:00:01.000Z',
    finishedAt: '2026-11-17T10:00:02.000Z',
    error: null,
  },
  // `result` holds a contracts/v1 forecast-result object once the job is DONE.
  result: null,
};

@ApiTags('forecast')
@ApiAuth()
@Controller('forecast')
export class JobsController {
  constructor(private readonly jobsService: JobsService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({
    default: {
      limit: RATE_LIMITS.forecast,
      ttl: RATE_LIMIT_WINDOW_MS,
      blockDuration: RATE_LIMIT_BLOCK_DURATION_MS,
    },
  })
  @ApiOperation({
    summary: 'Create a forecast job',
    description:
      'Checks plan quota, reserves usage with the job, then publishes JobMessage v1 to Redis Streams. The reservation is released when the job ends as FAILED or EXPIRED, so failed forecasts do not consume quota. Poll GET /api/forecast/{jobId} until the job is terminal.',
  })
  @ApiBody({ type: CreateForecastDto })
  @ApiAcceptedResponse({
    description: 'Job queued.',
    schema: { example: CREATE_FORECAST_EXAMPLE },
  })
  @ApiErrorResponse(
    422,
    'PLAN_LIMIT',
    'request exceeds plan limits',
    'The request exceeds the active plan analysis, method or candle limits.',
  )
  @ApiErrorResponse(
    429,
    'QUOTA_EXCEEDED',
    'job quota exceeded',
    'Daily/monthly quota, concurrency limit or request rate limit exceeded.',
  )
  @ApiStandardErrors()
  createForecast(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateForecastDto,
  ) {
    return this.jobsService.createForecast(this.requireUser(user).id, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'List forecast jobs',
    description:
      'Returns recent jobs for the authenticated user, newest first. Results are not included in the list.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Maximum number of jobs to return.',
    example: 20,
  })
  @ApiOkResponse({
    description: 'Recent jobs for the current user.',
    schema: { example: LIST_JOBS_EXAMPLE },
  })
  @ApiStandardErrors()
  listJobs(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: ListJobsQueryDto,
  ) {
    return this.jobsService.listJobs(this.requireUser(user).id, query.limit);
  }

  @Get(':jobId')
  @ApiOperation({
    summary: 'Get a forecast job',
    description:
      'Returns job status, the normalized request and the v1 result. Jobs owned by another user return 404.',
  })
  @ApiParam({
    name: 'jobId',
    description: 'Job identifier.',
    format: 'uuid',
    example: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
  })
  @ApiOkResponse({
    description: 'Job detail and result when available.',
    schema: { example: JOB_DETAIL_EXAMPLE },
  })
  @ApiStandardErrors()
  getJob(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
  ) {
    return this.jobsService.getJob(this.requireUser(user).id, jobId);
  }

  private requireUser(user: AuthenticatedUser | undefined): AuthenticatedUser {
    if (!user) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    return user;
  }
}
