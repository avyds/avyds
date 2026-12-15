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
import {
  AdminListPaymentsQueryDto,
  AdminRefundPaymentDto,
} from '../dto/admin-payments.dto';
import { AdminPaymentsService } from '../services/admin-payments.service';
import type { AdminPage, AdminPaymentView } from '../types/admin.types';
import { requireAdminActor } from '../utils/admin-actor';

const USER_ID_PARAM = {
  name: 'userId',
  description: 'User identifier.',
  format: 'uuid',
  example: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
} as const;

const PAYMENT_ID_PARAM = {
  name: 'paymentId',
  description: 'Payment identifier.',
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
export class AdminPaymentsController {
  constructor(private readonly paymentsService: AdminPaymentsService) {}

  @Get('payments')
  @ApiOperation({
    summary: 'List payments',
    description:
      'Cursor-paginated payments with status, provider, plan, user, text and date filters.',
  })
  @ApiOkResponse({ description: 'Payment page.' })
  list(
    @Query() query: AdminListPaymentsQueryDto,
  ): Promise<AdminPage<AdminPaymentView>> {
    return this.paymentsService.list(query);
  }

  @Get('payments/:paymentId')
  @ApiOperation({
    summary: 'Get a payment',
    description: 'Returns the full payment record, including refund fields.',
  })
  @ApiParam(PAYMENT_ID_PARAM)
  @ApiOkResponse({ description: 'Payment detail.' })
  async get(
    @Param('paymentId', new ParseUUIDPipe()) paymentId: string,
  ): Promise<{ payment: AdminPaymentView }> {
    return { payment: await this.paymentsService.get(paymentId) };
  }

  @Post('payments/:paymentId/refund')
  @ApiOperation({
    summary: 'Refund a payment',
    description:
      'Marks a PAID payment REFUNDED and records the operator reason. The gateway is not called and the subscription is not changed.',
  })
  @ApiParam(PAYMENT_ID_PARAM)
  @ApiBody({ type: AdminRefundPaymentDto })
  @ApiOkResponse({ description: 'Refunded payment.' })
  @ApiErrorResponse(
    409,
    'PAYMENT_NOT_REFUNDABLE',
    'payment is not refundable',
    'Only a PAID payment can be refunded.',
  )
  async refund(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
    @Param('paymentId', new ParseUUIDPipe()) paymentId: string,
    @Body() dto: AdminRefundPaymentDto,
    @Req() request: Request,
  ): Promise<{ payment: AdminPaymentView }> {
    return {
      payment: await this.paymentsService.refund(
        requireAdminActor(currentUser),
        paymentId,
        dto,
        request.requestId,
      ),
    };
  }

  @Get('users/:userId/payments')
  @ApiOperation({
    summary: 'List a user payments',
    description: 'Cursor-paginated payment history for one user.',
  })
  @ApiParam(USER_ID_PARAM)
  @ApiOkResponse({ description: 'Payment page.' })
  listForUser(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Query() query: AdminPageQueryDto,
  ): Promise<AdminPage<AdminPaymentView>> {
    return this.paymentsService.listForUser(userId, query);
  }
}
