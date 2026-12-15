import { Injectable } from '@nestjs/common';
import { Prisma, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { SubscriptionsService } from '../../subscriptions/subscriptions.service';
import type { SubscriptionWithPlan } from '../../subscriptions/subscriptions.types';
import {
  AdminAuditService,
  type AuditActor,
} from '../audit/admin-audit.service';
import type {
  AdminCancelSubscriptionDto,
  AdminExtendSubscriptionDto,
  AdminGrantSubscriptionDto,
  AdminListSubscriptionsQueryDto,
} from '../dto/admin-subscriptions.dto';
import type {
  AdminSubscriptionListItem,
  AdminSubscriptionView,
} from '../types/admin.types';
import {
  adminConflict,
  adminInvalidRequest,
  adminNotFound,
} from '../utils/admin-errors';
import {
  adminCursorWhere,
  decodeAdminCursor,
  toAdminPage,
  type AdminPage,
} from '../utils/admin-pagination';

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const MAX_PERIOD_DAYS = 365;

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

@Injectable()
export class AdminSubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptionsService: SubscriptionsService,
    private readonly audit: AdminAuditService,
  ) {}

  async list(
    query: AdminListSubscriptionsQueryDto,
  ): Promise<AdminPage<AdminSubscriptionListItem>> {
    const cursor = decodeAdminCursor(query.cursor);
    const filters: Prisma.SubscriptionWhereInput[] = [];

    if (cursor) {
      filters.push(adminCursorWhere(cursor));
    }

    const where: Prisma.SubscriptionWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.planId ? { planId: query.planId } : {}),
      ...(query.userId ? { userId: query.userId } : {}),
      ...(filters.length > 0 ? { AND: filters } : {}),
    };

    const rows = await this.prisma.subscription.findMany({
      where,
      include: {
        plan: true,
        user: { select: { email: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });

    return toAdminPage(
      rows.map((row) => ({
        ...this.toView(row),
        userEmail: row.user.email,
      })),
      query.limit,
    );
  }

  async listForUser(userId: string): Promise<AdminSubscriptionView[]> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!user) {
      throw adminNotFound('user not found');
    }

    const rows = await this.prisma.subscription.findMany({
      where: { userId },
      include: { plan: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });

    return rows.map((row) => this.toView(row));
  }

  async grant(
    actor: AuditActor,
    userId: string,
    dto: AdminGrantSubscriptionDto,
    requestId?: string,
  ): Promise<AdminSubscriptionView> {
    const currentPeriodEnd = this.parsePeriodEnd(dto.currentPeriodEnd);

    try {
      const subscription = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { id: true },
        });

        if (!user) {
          throw adminNotFound('user not found');
        }

        const created = await this.subscriptionsService.grantPlanForAdmin(
          tx,
          userId,
          dto.planId,
          currentPeriodEnd,
        );

        await this.audit.record(
          {
            actor,
            action: 'SUBSCRIPTION_GRANTED',
            targetType: 'SUBSCRIPTION',
            targetId: created.id,
            metadata: {
              userId,
              planId: created.planId,
              planName: created.planName ?? created.plan.name,
              currentPeriodEnd: currentPeriodEnd.toISOString(),
              reason: dto.reason,
            },
            requestId,
          },
          tx,
        );

        return created;
      });

      return this.toView(subscription);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw adminConflict('CONFLICT', 'subscription conflict');
      }

      throw error;
    }
  }

  async extend(
    actor: AuditActor,
    userId: string,
    dto: AdminExtendSubscriptionDto,
    requestId?: string,
  ): Promise<AdminSubscriptionView> {
    const currentPeriodEnd = this.parsePeriodEnd(dto.currentPeriodEnd);

    const subscription = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true },
      });

      if (!user) {
        throw adminNotFound('user not found');
      }

      const active = await tx.subscription.findFirst({
        where: { userId, status: SubscriptionStatus.ACTIVE },
        select: { id: true },
      });

      if (!active) {
        throw adminNotFound('active subscription not found');
      }

      const updated = await this.subscriptionsService.extendForAdmin(
        tx,
        active.id,
        currentPeriodEnd,
      );

      await this.audit.record(
        {
          actor,
          action: 'SUBSCRIPTION_EXTENDED',
          targetType: 'SUBSCRIPTION',
          targetId: updated.id,
          metadata: {
            userId,
            currentPeriodEnd: currentPeriodEnd.toISOString(),
            reason: dto.reason,
          },
          requestId,
        },
        tx,
      );

      return updated;
    });

    return this.toView(subscription);
  }

  async cancel(
    actor: AuditActor,
    userId: string,
    dto: AdminCancelSubscriptionDto,
    requestId?: string,
  ): Promise<AdminSubscriptionView> {
    try {
      const subscription = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { id: true },
        });

        if (!user) {
          throw adminNotFound('user not found');
        }

        const previous = await tx.subscription.findFirst({
          where: { userId, status: SubscriptionStatus.ACTIVE },
          select: { id: true },
        });

        const fallback = await this.subscriptionsService.cancelForAdmin(
          tx,
          userId,
        );

        await this.audit.record(
          {
            actor,
            action: 'SUBSCRIPTION_CANCELED',
            targetType: 'SUBSCRIPTION',
            targetId: fallback.id,
            metadata: {
              userId,
              previousSubscriptionId: previous?.id ?? null,
              reason: dto.reason,
            },
            requestId,
          },
          tx,
        );

        return fallback;
      });

      return this.toView(subscription);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw adminConflict('CONFLICT', 'subscription conflict');
      }

      throw error;
    }
  }

  private parsePeriodEnd(value: string): Date {
    const end = new Date(value);
    const now = new Date();

    if (Number.isNaN(end.getTime()) || end.getTime() <= now.getTime()) {
      throw adminInvalidRequest('currentPeriodEnd must be in the future');
    }

    if (end.getTime() > now.getTime() + MAX_PERIOD_DAYS * DAY_IN_MS) {
      throw adminInvalidRequest(
        'currentPeriodEnd must be at most 365 days from now',
      );
    }

    return end;
  }

  private toView(subscription: SubscriptionWithPlan): AdminSubscriptionView {
    return {
      ...this.subscriptionsService.toSummary(subscription),
      userId: subscription.userId,
      planId: subscription.planId,
      createdAt: subscription.createdAt,
    };
  }
}
