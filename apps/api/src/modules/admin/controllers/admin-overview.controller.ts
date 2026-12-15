import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import {
  ApiErrorResponse,
  ApiStandardErrors,
} from '../../../common/swagger/api-errors.decorator';
import { ApiJwtAuth } from '../../../common/swagger/api-auth.decorator';
import { JwtOnly } from '../../auth/decorators/jwt-only.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { AdminOverviewService } from '../services/admin-overview.service';
import type { AdminOverview } from '../types/admin.types';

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
export class AdminOverviewController {
  constructor(private readonly overviewService: AdminOverviewService) {}

  @Get('overview')
  @ApiOperation({
    summary: 'Platform overview',
    description:
      'Aggregate user, subscription, payment and job metrics for the admin dashboard. Redis stream lengths are reported as null when Redis is unavailable.',
  })
  @ApiOkResponse({ description: 'Platform metrics.' })
  getOverview(): Promise<AdminOverview> {
    return this.overviewService.getOverview();
  }

  @Get('operations/queue')
  @ApiOperation({
    summary: 'Queue depth',
    description:
      'Read-only Redis stream lengths. Returns a null queue when Redis is unavailable.',
  })
  @ApiOkResponse({ description: 'Queue depth.' })
  async getQueue(): Promise<{
    queue: { jobsStreamLength: number; dlqLength: number } | null;
  }> {
    return { queue: await this.overviewService.getQueueCounts() };
  }
}
