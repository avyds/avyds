import { Injectable } from '@nestjs/common';
import { PaymentStatus, Prisma, type Payment, type Plan } from '@prisma/client';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import {
  AdminAuditService,
  type AuditActor,
} from '../audit/admin-audit.service';
import type { AdminPageQueryDto } from '../dto/admin-page-query.dto';
import type {
  AdminListPaymentsQueryDto,
  AdminRefundPaymentDto,
} from '../dto/admin-payments.dto';
import type { AdminPaymentView } from '../types/admin.types';
import { adminDateRange } from '../utils/admin-dates';
import {
  adminCursorWhere,
  decodeAdminCursor,
  toAdminPage,
  type AdminPage,
} from '../utils/admin-pagination';
import { adminNotFound, paymentNotRefundable } from '../utils/admin-errors';

const PAYMENT_INCLUDE = {
  user: { select: { email: true } },
  plan: { select: { id: true, name: true } },
} as const;

type PaymentWithRelations = Payment & {
  user: { email: string };
  plan: Pick<Plan, 'id' | 'name'>;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class AdminPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  async list(
    query: AdminListPaymentsQueryDto,
  ): Promise<AdminPage<AdminPaymentView>> {
    const cursor = decodeAdminCursor(query.cursor);
    const range = adminDateRange(query.from, query.to);
    const filters: Prisma.PaymentWhereInput[] = [];

    if (cursor) {
      filters.push(adminCursorWhere(cursor));
    }

    const search = query.query?.trim();

    if (search) {
      const clauses: Prisma.PaymentWhereInput[] = [
        { refId: { contains: search, mode: 'insensitive' } },
        { authority: { contains: search } },
        { user: { email: { contains: search, mode: 'insensitive' } } },
      ];

      if (UUID_PATTERN.test(search)) {
        clauses.push({ id: search });
      }

      filters.push({ OR: clauses });
    }

    const where: Prisma.PaymentWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.provider ? { provider: query.provider } : {}),
      ...(query.planId ? { planId: query.planId } : {}),
      ...(query.userId ? { userId: query.userId } : {}),
      ...(range ? { createdAt: range } : {}),
      ...(filters.length > 0 ? { AND: filters } : {}),
    };

    return this.queryPage(where, query.limit);
  }

  async listForUser(
    userId: string,
    query: AdminPageQueryDto,
  ): Promise<AdminPage<AdminPaymentView>> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!user) {
      throw adminNotFound('user not found');
    }

    const cursor = decodeAdminCursor(query.cursor);
    const filters: Prisma.PaymentWhereInput[] = [];

    if (cursor) {
      filters.push(adminCursorWhere(cursor));
    }

    return this.queryPage(
      {
        userId,
        ...(filters.length > 0 ? { AND: filters } : {}),
      },
      query.limit,
    );
  }

  async get(paymentId: string): Promise<AdminPaymentView> {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: PAYMENT_INCLUDE,
    });

    if (!payment) {
      throw adminNotFound('payment not found');
    }

    return this.toView(payment);
  }

  async refund(
    actor: AuditActor,
    paymentId: string,
    dto: AdminRefundPaymentDto,
    requestId?: string,
  ): Promise<AdminPaymentView> {
    const payment = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.payment.updateMany({
        where: { id: paymentId, status: PaymentStatus.PAID },
        data: {
          status: PaymentStatus.REFUNDED,
          refundedAt: new Date(),
          refundReason: dto.reason,
        },
      });

      if (updated.count === 0) {
        const current = await tx.payment.findUnique({
          where: { id: paymentId },
          select: { id: true },
        });

        if (!current) {
          throw adminNotFound('payment not found');
        }

        throw paymentNotRefundable();
      }

      const refunded = await tx.payment.findUniqueOrThrow({
        where: { id: paymentId },
        include: PAYMENT_INCLUDE,
      });

      await this.audit.record(
        {
          actor,
          action: 'PAYMENT_REFUNDED',
          targetType: 'PAYMENT',
          targetId: refunded.id,
          metadata: {
            userId: refunded.userId,
            amountToman: refunded.amountToman,
            planId: refunded.planId,
            reason: dto.reason,
          },
          requestId,
        },
        tx,
      );

      return refunded;
    });

    return this.toView(payment);
  }

  private async queryPage(
    where: Prisma.PaymentWhereInput,
    limit: number,
  ): Promise<AdminPage<AdminPaymentView>> {
    const rows = await this.prisma.payment.findMany({
      where,
      include: PAYMENT_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    return toAdminPage(
      rows.map((row) => this.toView(row)),
      limit,
    );
  }

  private toView(payment: PaymentWithRelations): AdminPaymentView {
    return {
      id: payment.id,
      userId: payment.userId,
      userEmail: payment.user.email,
      planId: payment.planId,
      planName: payment.planName ?? payment.plan.name,
      provider: payment.provider,
      authority: payment.authority,
      refId: payment.refId,
      amountToman: payment.amountToman,
      currency: payment.currency,
      status: payment.status,
      paidAt: payment.paidAt,
      refundedAt: payment.refundedAt,
      refundReason: payment.refundReason,
      subscriptionId: payment.subscriptionId,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    };
  }
}
