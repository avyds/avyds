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
import {
  AdminCancelSubscriptionDto,
  AdminExtendSubscriptionDto,
  AdminGrantSubscriptionDto,
  AdminListSubscriptionsQueryDto,
} from '../dto/admin-subscriptions.dto';
import { AdminSubscriptionsService } from '../services/admin-subscriptions.service';
import type {
  AdminPage,
  AdminSubscriptionListItem,
  AdminSubscriptionView,
} from '../types/admin.types';
import { requireAdminActor } from '../utils/admin-actor';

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
export class AdminSubscriptionsController {
  constructor(
    private readonly subscriptionsService: AdminSubscriptionsService,
  ) {}

  @Get('subscriptions')
  @ApiOperation({
    summary: 'List subscriptions',
    description:
      'Cursor-paginated subscriptions across all users, newest first.',
  })
  @ApiOkResponse({ description: 'Subscription page.' })
  list(
    @Query() query: AdminListSubscriptionsQueryDto,
  ): Promise<AdminPage<AdminSubscriptionListItem>> {
    return this.subscriptionsService.list(query);
  }

  @Get('users/:userId/subscriptions')
  @ApiOperation({
    summary: 'List a user subscriptions',
    description: 'Returns the subscription history of one user.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiOkResponse({ description: 'Subscription history.' })
  async listForUser(
    @Param('userId', new ParseUUIDPipe()) userId: string,
  ): Promise<{ subscriptions: AdminSubscriptionView[] }> {
    return {
      subscriptions: await this.subscriptionsService.listForUser(userId),
    };
  }

  @Post('users/:userId/subscription/grant')
  @ApiOperation({
    summary: 'Grant a subscription',
    description:
      'Grants an active plan until an explicit period end (at most 365 days). The current active row is canceled, or extended when the plan is unchanged.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiBody({ type: AdminGrantSubscriptionDto })
  @ApiOkResponse({ description: 'Granted subscription.' })
  @ApiErrorResponse(
    409,
    'CONFLICT',
    'subscription conflict',
    'A concurrent subscription change won the race.',
  )
  async grant(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: AdminGrantSubscriptionDto,
    @Req() request: Request,
  ): Promise<{ subscription: AdminSubscriptionView }> {
    return {
      subscription: await this.subscriptionsService.grant(
        requireAdminActor(currentUser),
        userId,
        dto,
        request.requestId,
      ),
    };
  }

  @Post('users/:userId/subscription/extend')
  @ApiOperation({
    summary: 'Extend a subscription',
    description:
      'Moves the current active period end to a future date at most 365 days away.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiBody({ type: AdminExtendSubscriptionDto })
  @ApiOkResponse({ description: 'Extended subscription.' })
  async extend(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: AdminExtendSubscriptionDto,
    @Req() request: Request,
  ): Promise<{ subscription: AdminSubscriptionView }> {
    return {
      subscription: await this.subscriptionsService.extend(
        requireAdminActor(currentUser),
        userId,
        dto,
        request.requestId,
      ),
    };
  }

  @Post('users/:userId/subscription/cancel')
  @ApiOperation({
    summary: 'Cancel a subscription',
    description:
      'Cancels the active subscription immediately and creates a fresh free period.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiBody({ type: AdminCancelSubscriptionDto })
  @ApiOkResponse({ description: 'Free subscription created.' })
  @ApiErrorResponse(
    409,
    'CONFLICT',
    'subscription conflict',
    'A concurrent subscription change won the race.',
  )
  async cancel(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: AdminCancelSubscriptionDto,
    @Req() request: Request,
  ): Promise<{ subscription: AdminSubscriptionView }> {
    return {
      subscription: await this.subscriptionsService.cancel(
        requireAdminActor(currentUser),
        userId,
        dto,
        request.requestId,
      ),
    };
  }
}
