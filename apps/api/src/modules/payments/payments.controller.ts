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
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import {
  ApiErrorResponse,
  ApiStandardErrors,
} from '../../common/swagger/api-errors.decorator';
import { ApiAuth, ApiJwtAuth } from '../../common/swagger/api-auth.decorator';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtOnly } from '../auth/decorators/jwt-only.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { ListPaymentsQueryDto } from './dto/list-payments-query.dto';
import { PaymentsService } from './payments.service';
import type { CheckoutResponse, PaymentSummary } from './payments.types';

const CHECKOUT_EXAMPLE = {
  payment: {
    id: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
    status: 'PENDING',
    amountToman: 190000,
    currency: 'IRT',
    redirectUrl:
      'https://sandbox.zarinpal.com/pg/StartPay/S00000000000000000000000000000000001',
  },
};

const PAYMENT_EXAMPLE = {
  payment: {
    id: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
    status: 'PAID',
    amountToman: 190000,
    currency: 'IRT',
    provider: 'zarinpal',
    refId: '201',
    paidAt: '2026-11-17T10:00:00.000Z',
    createdAt: '2026-11-17T09:58:00.000Z',
    plan: {
      id: 'pro',
      name: 'Pro',
      monthlyJobQuota: 500,
      dailyJobQuota: 50,
      maxCandles: 5000,
      maxConcurrentJobs: 5,
      allowedAnalyses: ['technical', 'fundamental', 'candle', 'indicator'],
      allowedMethods: ['ml', 'dl'],
      priceToman: 190000,
      currency: 'IRT',
    },
  },
};

@ApiTags('payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('checkout')
  @JwtOnly()
  @HttpCode(HttpStatus.CREATED)
  @ApiJwtAuth()
  @ApiOperation({
    summary: 'Create a Zarinpal checkout',
    description:
      'Creates a pending payment for a paid plan and returns the Zarinpal sandbox/production redirect URL. Requires a Bearer JWT, not an API key. The plan stays unchanged until the callback verifies the payment.',
  })
  @ApiBody({ type: CreatePaymentDto })
  @ApiCreatedResponse({
    description: 'Payment created and ready for redirect.',
    schema: { example: CHECKOUT_EXAMPLE },
  })
  @ApiErrorResponse(
    422,
    'PLAN_NOT_PAYABLE',
    'plan does not require payment',
    'The selected plan is free or has no payable amount.',
  )
  @ApiErrorResponse(
    409,
    'PLAN_ALREADY_ACTIVE',
    'plan is already active',
    'The selected plan is already active for this user.',
  )
  @ApiErrorResponse(
    501,
    'PAYMENT_PROVIDER_NOT_CONFIGURED',
    'payment provider is not configured',
    'Paid checkout is disabled because BILLING_MODE is not zarinpal.',
  )
  @ApiErrorResponse(
    502,
    'PAYMENT_PROVIDER_ERROR',
    'payment provider request failed',
    'The payment provider did not accept the checkout request.',
  )
  @ApiStandardErrors()
  async checkout(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Body() dto: CreatePaymentDto,
  ): Promise<CheckoutResponse> {
    if (!currentUser) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    return this.paymentsService.createCheckout(
      currentUser.id,
      dto.planId,
      currentUser.email,
    );
  }

  @Get('callback')
  @Public()
  @Throttle({
    default: { limit: 10, ttl: 60_000, blockDuration: 60_000 },
  })
  @ApiOperation({
    summary: 'Zarinpal payment callback',
    description:
      'Receives Authority and Status from Zarinpal, verifies the transaction server-side, activates the paid plan once and redirects the browser back to the web app.',
  })
  @ApiQuery({ name: 'Authority', required: false })
  @ApiQuery({ name: 'Status', required: false })
  @ApiResponse({
    status: HttpStatus.FOUND,
    description: 'Redirects to the web app with the payment outcome.',
  })
  async callback(
    @Query('Authority') authority: string | undefined,
    @Query('Status') status: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const result = await this.paymentsService.handleCallback(authority, status);

    response.redirect(
      HttpStatus.FOUND,
      this.paymentsService.buildWebRedirect(result),
    );
  }

  @Get()
  @ApiAuth()
  @ApiOperation({
    summary: 'List payment history',
    description:
      'Returns the current user payments, newest first, with a stable cursor for pagination.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Maximum number of payments to return (1-100).',
    example: 20,
  })
  @ApiQuery({
    name: 'cursor',
    required: false,
    description: 'Cursor returned by the previous page.',
  })
  @ApiOkResponse({ description: 'Payment history page.' })
  @ApiStandardErrors()
  async listPayments(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Query() query: ListPaymentsQueryDto,
  ): Promise<{
    payments: PaymentSummary[];
    nextCursor: string | null;
  }> {
    if (!currentUser) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    return this.paymentsService.listForUser(
      currentUser.id,
      query.limit,
      query.cursor,
    );
  }

  @Get(':paymentId')
  @ApiAuth()
  @ApiOperation({
    summary: 'Get a payment receipt',
    description:
      'Returns one payment owned by the current user with its plan, amount and verification reference.',
  })
  @ApiParam({
    name: 'paymentId',
    description: 'Payment identifier.',
    format: 'uuid',
    example: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
  })
  @ApiOkResponse({
    description: 'Payment receipt.',
    schema: { example: PAYMENT_EXAMPLE },
  })
  @ApiStandardErrors()
  async getPayment(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('paymentId', new ParseUUIDPipe()) paymentId: string,
  ): Promise<{ payment: PaymentSummary }> {
    if (!currentUser) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    const payment = await this.paymentsService.getForUser(
      currentUser.id,
      paymentId,
    );

    return { payment };
  }
}
