import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiAuth, ApiJwtAuth } from '../../common/swagger/api-auth.decorator';
import {
  ApiErrorResponse,
  ApiStandardErrors,
} from '../../common/swagger/api-errors.decorator';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtOnly } from '../auth/decorators/jwt-only.decorator';
import { CreateSubscriptionDto } from './dto/create-subscription.dto';
import { SubscriptionsService } from './subscriptions.service';
import { SubscriptionSummary } from './subscriptions.types';

const SUBSCRIPTION_EXAMPLE = {
  subscription: {
    id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    status: 'ACTIVE',
    currentPeriodStart: '2026-11-17T10:00:00.000Z',
    currentPeriodEnd: '2026-12-17T10:00:00.000Z',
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

@ApiTags('subscriptions')
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(private readonly subscriptionsService: SubscriptionsService) {}

  @Get()
  @ApiAuth()
  @ApiOperation({
    summary: 'List subscription history',
    description:
      'Returns the current user subscription history, newest first. This is a read-only history; plan changes go through the existing activation and payment flows.',
  })
  @ApiOkResponse({ description: 'Subscription history.' })
  @ApiStandardErrors()
  async history(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
  ): Promise<{ subscriptions: SubscriptionSummary[] }> {
    if (!currentUser) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    const subscriptions = await this.subscriptionsService.listHistory(
      currentUser.id,
    );

    return {
      subscriptions: subscriptions.map((subscription) =>
        this.subscriptionsService.toSummary(subscription),
      ),
    };
  }

  @Post()
  @JwtOnly()
  @HttpCode(HttpStatus.OK)
  @ApiJwtAuth()
  @ApiOperation({
    summary: 'Activate a plan',
    description:
      'Activates the free plan for the current user. Requires a Bearer JWT, not an API key, so a leaked key cannot cancel a paid plan. Paid plans use POST /api/payments/checkout when BILLING_MODE=zarinpal; manual billing is limited to non-production.',
  })
  @ApiBody({ type: CreateSubscriptionDto })
  @ApiOkResponse({
    description: 'Activated subscription.',
    schema: { example: SUBSCRIPTION_EXAMPLE },
  })
  @ApiStandardErrors()
  @ApiErrorResponse(
    501,
    'PAYMENT_PROVIDER_NOT_CONFIGURED',
    'payment provider is not configured',
    'Paid plans are not available while billing is disabled.',
  )
  async create(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Body() dto: CreateSubscriptionDto,
  ): Promise<{ subscription: SubscriptionSummary }> {
    if (!currentUser) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    const subscription = await this.subscriptionsService.activatePlan(
      currentUser.id,
      dto.planId,
    );

    return {
      subscription: this.subscriptionsService.toSummary(subscription),
    };
  }
}
