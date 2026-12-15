import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCreatedResponse,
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
import { CreatePlanDto, UpdatePlanDto } from '../dto/admin-plans.dto';
import { AdminPlansService } from '../services/admin-plans.service';
import type { AdminPlanView } from '../types/admin.types';
import { requireAdminActor } from '../utils/admin-actor';

const PLAN_ID_PARAM = {
  name: 'planId',
  description: 'Plan identifier.',
  maxLength: 32,
  example: 'pro',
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
@Controller('admin/plans')
export class AdminPlansController {
  constructor(private readonly plansService: AdminPlansService) {}

  @Get()
  @ApiOperation({
    summary: 'List plans',
    description:
      'Returns every plan, including inactive plans. Plans are never deleted.',
  })
  @ApiOkResponse({ description: 'Plans.' })
  async list(): Promise<{ plans: AdminPlanView[] }> {
    return { plans: await this.plansService.list() };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create a plan',
    description:
      'Creates a plan with an immutable id. The free plan must stay active with a zero price.',
  })
  @ApiBody({ type: CreatePlanDto })
  @ApiCreatedResponse({ description: 'Created plan.' })
  @ApiErrorResponse(
    409,
    'CONFLICT',
    'plan already exists',
    'A plan with the same id already exists.',
  )
  async create(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Body() dto: CreatePlanDto,
    @Req() request: Request,
  ): Promise<{ plan: AdminPlanView }> {
    return {
      plan: await this.plansService.create(
        requireAdminActor(currentUser),
        dto,
        request.requestId,
      ),
    };
  }

  @Patch(':planId')
  @ApiOperation({
    summary: 'Update a plan',
    description:
      'Updates mutable plan fields and audits only changed values. A plan with active subscriptions cannot be deactivated.',
  })
  @ApiParam(PLAN_ID_PARAM)
  @ApiBody({ type: UpdatePlanDto })
  @ApiOkResponse({ description: 'Updated plan.' })
  @ApiErrorResponse(
    409,
    'PLAN_HAS_ACTIVE_SUBSCRIPTIONS',
    'plan has active subscriptions',
    'Deactivate the plan only after moving every active subscriber.',
  )
  async update(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('planId') planId: string,
    @Body() dto: UpdatePlanDto,
    @Req() request: Request,
  ): Promise<{ plan: AdminPlanView }> {
    return {
      plan: await this.plansService.update(
        requireAdminActor(currentUser),
        planId,
        dto,
        request.requestId,
      ),
    };
  }
}
