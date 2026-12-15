import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBody,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiAuth, ApiJwtAuth } from '../../common/swagger/api-auth.decorator';
import {
  ApiErrorResponse,
  ApiStandardErrors,
} from '../../common/swagger/api-errors.decorator';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtOnly } from '../auth/decorators/jwt-only.decorator';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { SubscriptionSummary } from '../subscriptions/subscriptions.types';
import { RequestDeletionDto } from './dto/request-deletion.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UsersService } from './users.service';
import { PublicUser } from './users.types';

const CURRENT_USER_EXAMPLE = {
  user: {
    id: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
    email: 'user@example.com',
    displayName: null,
    role: 'USER',
    emailVerifiedAt: '2026-11-17T10:00:00.000Z',
    createdAt: '2026-11-17T10:00:00.000Z',
  },
  subscription: {
    id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    status: 'ACTIVE',
    currentPeriodStart: '2026-11-01T00:00:00.000Z',
    currentPeriodEnd: '2026-12-01T00:00:00.000Z',
    plan: {
      id: 'free',
      name: 'Free',
      monthlyJobQuota: 20,
      dailyJobQuota: 5,
      maxCandles: 1000,
      maxConcurrentJobs: 2,
      allowedAnalyses: ['technical', 'fundamental', 'candle', 'indicator'],
      allowedMethods: ['ml', 'dl'],
      priceToman: 0,
      currency: 'IRT',
    },
  },
};

@ApiTags('me')
@Controller('me')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly subscriptionsService: SubscriptionsService,
  ) {}

  @Get()
  @ApiAuth()
  @ApiOperation({
    summary: 'Get the current user',
    description:
      'Returns the authenticated user profile and their active subscription. Creates a free subscription when none is active.',
  })
  @ApiOkResponse({
    description: 'Current user and subscription.',
    schema: { example: CURRENT_USER_EXAMPLE },
  })
  @ApiStandardErrors()
  async getCurrentUser(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
  ): Promise<{ user: PublicUser; subscription: SubscriptionSummary }> {
    const user = await this.requireActiveUser(currentUser);

    const subscription =
      await this.subscriptionsService.ensureActiveSubscription(user.id);

    return {
      user,
      subscription: this.subscriptionsService.toSummary(subscription),
    };
  }

  @Patch()
  @JwtOnly()
  @ApiJwtAuth()
  @ApiOperation({
    summary: 'Update the current profile',
    description:
      'Updates the display name. Email changes use the verified /auth/email/change flow.',
  })
  @ApiBody({ type: UpdateProfileDto })
  @ApiOkResponse({ description: 'Updated user profile.' })
  @ApiStandardErrors()
  async updateProfile(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Body() dto: UpdateProfileDto,
  ): Promise<{ user: PublicUser }> {
    const user = await this.requireActiveUser(currentUser);
    const updated = await this.usersService.updateDisplayName(
      user.id,
      dto.displayName ?? null,
    );

    return { user: updated };
  }

  @Post('deletion-request')
  @JwtOnly()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiJwtAuth()
  @ApiOperation({
    summary: 'Request account deletion',
    description:
      'Requires the current password and the literal confirmation phrase DELETE. The account is disabled immediately and all sessions are revoked. Financial history is preserved; an administrator can cancel the request.',
  })
  @ApiBody({ type: RequestDeletionDto })
  @ApiNoContentResponse({ description: 'Deletion request recorded.' })
  @ApiErrorResponse(
    401,
    'UNAUTHORIZED',
    'invalid email or password',
    'The current password is wrong.',
  )
  @ApiStandardErrors()
  async requestDeletion(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Body() dto: RequestDeletionDto,
  ): Promise<void> {
    const user = await this.requireActiveUser(currentUser);
    await this.usersService.requestDeletion(user.id, dto.password);
  }

  private async requireActiveUser(
    currentUser: AuthenticatedUser | undefined,
  ): Promise<PublicUser> {
    if (!currentUser) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    const access = await this.usersService.findAccessById(currentUser.id);

    if (!access) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    if (access.disabledAt !== null || access.deletionRequestedAt !== null) {
      throw new ForbiddenException({
        code: 'ACCOUNT_DISABLED',
        message: 'account is disabled',
      });
    }

    const user = await this.usersService.findPublicById(currentUser.id);

    if (!user) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    return user;
  }
}
