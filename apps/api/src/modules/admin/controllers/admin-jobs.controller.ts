import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import type { Request } from 'express';
import { ApiJwtAuth } from '../../../common/swagger/api-auth.decorator';
import {
  ApiErrorResponse,
  ApiStandardErrors,
} from '../../../common/swagger/api-errors.decorator';
import type { AuthenticatedUser } from '../../auth/auth.types';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { JwtOnly } from '../../auth/decorators/jwt-only.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { AdminPageQueryDto } from '../dto/admin-page-query.dto';
import { AdminListJobsQueryDto, AdminRetryJobDto } from '../dto/admin-jobs.dto';
import { AdminJobsService } from '../services/admin-jobs.service';
import type {
  AdminJobDetail,
  AdminJobListItem,
  AdminPage,
} from '../types/admin.types';
import { requireAdminActor } from '../utils/admin-actor';

const JOB_ID_PARAM = {
  name: 'jobId',
  description: 'Job identifier.',
  format: 'uuid',
  example: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
} as const;

const USER_ID_PARAM = {
  name: 'userId',
  description: 'User identifier.',
  format: 'uuid',
  example: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
} as const;

@ApiTags('admin')
@Roles(UserRole.ADMIN)
@JwtOnly()
@ApiJwtAuth()
@ApiErrorResponse(
  403,
  'FORBIDDEN',
  'admin access required',
  'The caller is not an active administrator.',
)
@ApiStandardErrors()
@Controller('admin')
export class AdminJobsController {
  constructor(private readonly jobsService: AdminJobsService) {}

  @Get('jobs')
  @ApiOperation({
    summary: 'List jobs',
    description:
      'Cursor-paginated jobs across all users with status, user and date filters.',
  })
  @ApiOkResponse({ description: 'Job page.' })
  list(
    @Query() query: AdminListJobsQueryDto,
  ): Promise<AdminPage<AdminJobListItem>> {
    return this.jobsService.list(query);
  }

  @Get('jobs/:jobId')
  @ApiOperation({
    summary: 'Get a job',
    description: 'Returns the stored request, status, error and result.',
  })
  @ApiParam(JOB_ID_PARAM)
  @ApiOkResponse({ description: 'Job detail.' })
  async get(
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
  ): Promise<{ job: AdminJobDetail }> {
    return { job: await this.jobsService.get(jobId) };
  }

  @Post('jobs/:jobId/retry')
  @ApiOperation({
    summary: 'Retry a failed job',
    description:
      'Requeues a FAILED or EXPIRED job that is still within the retention window. The usage reservation is recreated only when it is missing, then the job is published. Quota and plan limits are deliberately bypassed; the override and a plan snapshot are recorded in the JOB_RETRIED audit metadata. Disabled users and users pending deletion are rejected with 409.',
  })
  @ApiParam(JOB_ID_PARAM)
  @ApiBody({ type: AdminRetryJobDto })
  @ApiOkResponse({ description: 'Requeued job.' })
  @ApiErrorResponse(
    409,
    'JOB_NOT_RETRYABLE',
    'job is not retryable',
    'Only FAILED or EXPIRED jobs inside the retention window can be retried. Retries for a disabled user or a user pending deletion return USER_DISABLED or USER_DELETION_REQUESTED.',
  )
  async retry(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('jobId', new ParseUUIDPipe()) jobId: string,
    @Body() dto: AdminRetryJobDto,
    @Req() request: Request,
  ): Promise<{ job: AdminJobDetail }> {
    return {
      job: await this.jobsService.retry(
        requireAdminActor(currentUser),
        jobId,
        dto,
        request.requestId,
      ),
    };
  }

  @Get('users/:userId/jobs')
  @ApiOperation({
    summary: 'List a user jobs',
    description: 'Cursor-paginated job history for one user.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiOkResponse({ description: 'Job page.' })
  listForUser(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Query() query: AdminPageQueryDto,
  ): Promise<AdminPage<AdminJobListItem>> {
    return this.jobsService.listForUser(userId, query);
  }
}
