import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, SubscriptionStatus, type Plan } from '@prisma/client';
import type { BillingMode } from '../../config/env.validation';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import {
  SubscriptionSummary,
  SubscriptionWithPlan,
} from './subscriptions.types';

const FREE_PLAN_ID = 'free';
const BILLING_PERIOD_DAYS = 30;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

function freePlanUnavailable(): InternalServerErrorException {
  return new InternalServerErrorException({
    code: 'INTERNAL',
    message: 'free plan is not configured',
  });
}

function planNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'NOT_FOUND',
    message: 'plan not found',
  });
}

function paymentProviderNotConfigured(): HttpException {
  return new HttpException(
    {
      code: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
      message: 'payment provider is not configured',
    },
    HttpStatus.NOT_IMPLEMENTED,
  );
}

function activeSubscriptionConflict(): ConflictException {
  return new ConflictException({
    code: 'CONFLICT',
    message: 'active subscription conflict',
  });
}

function billingPeriod(now: Date): {
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
} {
  return {
    currentPeriodStart: now,
    currentPeriodEnd: new Date(now.getTime() + BILLING_PERIOD_DAYS * DAY_IN_MS),
  };
}

@Injectable()
export class SubscriptionsService {
  private readonly billingMode: BillingMode;

  constructor(
    private readonly prisma: PrismaService,
    private readonly plansService: PlansService,
    config: ConfigService,
  ) {
    this.billingMode = config.getOrThrow<BillingMode>('BILLING_MODE');
  }

  /**
   * Creates the mandatory free subscription during registration. The caller
   * must pass the same transaction that creates the user so a missing free plan
   * rolls the whole registration back.
   */
  async createFreeForUser(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<SubscriptionWithPlan> {
    const freePlan = await tx.plan.findUnique({
      where: { id: FREE_PLAN_ID },
    });

    if (!freePlan || !freePlan.isActive) {
      throw freePlanUnavailable();
    }

    return tx.subscription.create({
      data: {
        userId,
        planId: FREE_PLAN_ID,
        planName: freePlan.name,
        status: SubscriptionStatus.ACTIVE,
        ...billingPeriod(new Date()),
      },
      include: { plan: true },
    });
  }

  /**
   * Single source of truth for the active plan. Expired or missing
   * subscriptions fall back to a fresh free period.
   */
  async ensureActiveSubscription(
    userId: string,
  ): Promise<SubscriptionWithPlan> {
    const now = new Date();

    const active = await this.prisma.subscription.findFirst({
      where: { userId, status: SubscriptionStatus.ACTIVE },
      include: { plan: true },
    });

    if (active) {
      if (
        active.currentPeriodEnd.getTime() > now.getTime() &&
        active.plan.isActive
      ) {
        return active;
      }

      await this.prisma.subscription.updateMany({
        where: { id: active.id, status: SubscriptionStatus.ACTIVE },
        data: { status: SubscriptionStatus.EXPIRED },
      });
    }

    const freePlan = await this.prisma.plan.findUnique({
      where: { id: FREE_PLAN_ID },
    });

    if (!freePlan || !freePlan.isActive) {
      throw freePlanUnavailable();
    }

    try {
      return await this.prisma.subscription.create({
        data: {
          userId,
          planId: FREE_PLAN_ID,
          planName: freePlan.name,
          status: SubscriptionStatus.ACTIVE,
          ...billingPeriod(now),
        },
        include: { plan: true },
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }

      const raced = await this.prisma.subscription.findFirst({
        where: { userId, status: SubscriptionStatus.ACTIVE },
        include: { plan: true },
      });

      if (!raced) {
        throw error;
      }

      return raced;
    }
  }

  /**
   * Transaction-aware variant used after the caller has locked the user row
   * (metering/job creation). Because the row lock serializes writers for the
   * same user, a concurrent ACTIVE subscription cannot be created here.
   */
  async ensureActiveSubscriptionInTransaction(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<SubscriptionWithPlan> {
    const now = new Date();

    const active = await tx.subscription.findFirst({
      where: { userId, status: SubscriptionStatus.ACTIVE },
      include: { plan: true },
    });

    if (active) {
      if (
        active.currentPeriodEnd.getTime() > now.getTime() &&
        active.plan.isActive
      ) {
        return active;
      }

      await tx.subscription.update({
        where: { id: active.id },
        data: { status: SubscriptionStatus.EXPIRED },
      });
    }

    const freePlan = await tx.plan.findUnique({
      where: { id: FREE_PLAN_ID },
    });

    if (!freePlan || !freePlan.isActive) {
      throw freePlanUnavailable();
    }

    return tx.subscription.create({
      data: {
        userId,
        planId: FREE_PLAN_ID,
        planName: freePlan.name,
        status: SubscriptionStatus.ACTIVE,
        ...billingPeriod(now),
      },
      include: { plan: true },
    });
  }

  /**
   * Activates the free plan always, and paid plans only when the operator
   * explicitly opted into `BILLING_MODE=manual` (test/demo environments).
   */
  async activatePlan(
    userId: string,
    planId: string,
  ): Promise<SubscriptionWithPlan> {
    const plan = await this.plansService.getById(planId);

    if (!plan || !plan.isActive) {
      throw planNotFound();
    }

    if (planId !== FREE_PLAN_ID && this.billingMode !== 'manual') {
      throw paymentProviderNotConfigured();
    }

    try {
      return await this.prisma.$transaction(async (tx) =>
        this.activatePlanInTransaction(tx, userId, plan),
      );
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }

      const raced = await this.prisma.subscription.findFirst({
        where: { userId, status: SubscriptionStatus.ACTIVE },
        include: { plan: true },
      });

      if (raced && raced.planId === planId) {
        return raced;
      }

      throw activeSubscriptionConflict();
    }
  }

  /**
   * Used by the payment callback after the provider has verified the amount.
   * The caller's transaction also marks the payment PAID, so a failed
   * activation cannot leave a charged payment without a subscription.
   */
  async activatePaidPlanInTransaction(
    tx: Prisma.TransactionClient,
    userId: string,
    planId: string,
    renewalDays = 0,
  ): Promise<SubscriptionWithPlan> {
    await tx.$queryRaw`
      SELECT id FROM "plans" WHERE id = ${planId} FOR UPDATE
    `;
    const plan = await tx.plan.findUnique({ where: { id: planId } });

    if (!plan || !plan.isActive) {
      throw planNotFound();
    }

    return this.activatePlanInTransaction(tx, userId, plan, renewalDays);
  }

  private async activatePlanInTransaction(
    tx: Prisma.TransactionClient,
    userId: string,
    plan: Plan,
    renewalDays = 0,
  ): Promise<SubscriptionWithPlan> {
    const now = new Date();
    const planId = plan.id;

    const active = await tx.subscription.findFirst({
      where: { userId, status: SubscriptionStatus.ACTIVE },
      include: { plan: true },
    });

    if (active) {
      const samePlan = active.planId === planId;

      if (samePlan && active.currentPeriodEnd.getTime() > now.getTime()) {
        if (renewalDays <= 0) {
          return active;
        }

        const extendedEnd = new Date(
          active.currentPeriodEnd.getTime() + renewalDays * DAY_IN_MS,
        );

        // Chain the new paid period onto the previous one so usage stamped
        // with the previous periodStart no longer counts: each paid period
        // gets a fresh monthly quota. Reservations made after this renewal
        // are stamped with the new currentPeriodStart (the previous end).
        return tx.subscription.update({
          where: { id: active.id },
          data: {
            currentPeriodStart: active.currentPeriodEnd,
            currentPeriodEnd: extendedEnd,
            planName: plan.name,
          },
          include: { plan: true },
        });
      }

      await tx.subscription.update({
        where: { id: active.id },
        data: {
          status: samePlan
            ? SubscriptionStatus.EXPIRED
            : SubscriptionStatus.CANCELED,
        },
      });
    }

    return tx.subscription.create({
      data: {
        userId,
        planId,
        planName: plan.name,
        status: SubscriptionStatus.ACTIVE,
        ...billingPeriod(now),
      },
      include: { plan: true },
    });
  }

  /**
   * Admin grant. Reuses the active row when the requested plan is already
   * active so the partial unique index (one ACTIVE row per user) is never
   * violated; otherwise the current ACTIVE row is canceled and a new one is
   * created in the same transaction. The same-plan reuse goes through
   * extendForAdmin, so it chains the period like a paid renewal.
   */
  async grantPlanForAdmin(
    tx: Prisma.TransactionClient,
    userId: string,
    planId: string,
    currentPeriodEnd: Date,
  ): Promise<SubscriptionWithPlan> {
    await tx.$queryRaw`
      SELECT id FROM "plans" WHERE id = ${planId} FOR UPDATE
    `;
    const plan = await tx.plan.findUnique({ where: { id: planId } });

    if (!plan || !plan.isActive) {
      throw planNotFound();
    }

    const active = await tx.subscription.findFirst({
      where: { userId, status: SubscriptionStatus.ACTIVE },
      include: { plan: true },
    });

    if (active && active.planId === planId) {
      return this.extendForAdmin(tx, active.id, currentPeriodEnd);
    }

    if (active) {
      await tx.subscription.update({
        where: { id: active.id },
        data: { status: SubscriptionStatus.CANCELED },
      });
    }

    return tx.subscription.create({
      data: {
        userId,
        planId,
        planName: plan.name,
        status: SubscriptionStatus.ACTIVE,
        currentPeriodStart: new Date(),
        currentPeriodEnd,
      },
      include: { plan: true },
    });
  }

  /**
   * Admin extension. Only an ACTIVE subscription may be extended. Uses the
   * same period-chaining semantics as a paid same-plan renewal: the new
   * period starts at the previous currentPeriodEnd, so usage stamped with
   * the previous periodStart stops counting against the monthly quota.
   */
  async extendForAdmin(
    tx: Prisma.TransactionClient,
    subscriptionId: string,
    currentPeriodEnd: Date,
  ): Promise<SubscriptionWithPlan> {
    const subscription = await tx.subscription.findUnique({
      where: { id: subscriptionId },
      select: {
        id: true,
        status: true,
        currentPeriodStart: true,
        currentPeriodEnd: true,
      },
    });

    if (!subscription) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'subscription not found',
      });
    }

    if (subscription.status !== SubscriptionStatus.ACTIVE) {
      throw new ConflictException({
        code: 'CONFLICT',
        message: 'subscription is not active',
      });
    }

    if (currentPeriodEnd.getTime() <= subscription.currentPeriodEnd.getTime()) {
      throw new BadRequestException({
        code: 'INVALID_REQUEST',
        message: 'currentPeriodEnd must be later than the current period end',
      });
    }

    return tx.subscription.update({
      where: { id: subscriptionId },
      data: {
        currentPeriodStart: subscription.currentPeriodEnd,
        currentPeriodEnd,
      },
      include: { plan: true },
    });
  }

  /**
   * Admin cancellation. The paid period is canceled immediately and the user
   * falls back to a fresh free period, mirroring normal plan expiration.
   */
  async cancelForAdmin(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<SubscriptionWithPlan> {
    const active = await tx.subscription.findFirst({
      where: { userId, status: SubscriptionStatus.ACTIVE },
      select: { id: true },
    });

    if (active) {
      await tx.subscription.update({
        where: { id: active.id },
        data: { status: SubscriptionStatus.CANCELED },
      });
    }

    const freePlan = await tx.plan.findUnique({
      where: { id: FREE_PLAN_ID },
    });

    if (!freePlan || !freePlan.isActive) {
      throw freePlanUnavailable();
    }

    return tx.subscription.create({
      data: {
        userId,
        planId: FREE_PLAN_ID,
        planName: freePlan.name,
        status: SubscriptionStatus.ACTIVE,
        ...billingPeriod(new Date()),
      },
      include: { plan: true },
    });
  }

  async listHistory(userId: string): Promise<SubscriptionWithPlan[]> {
    return this.prisma.subscription.findMany({
      where: { userId },
      include: { plan: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
  }

  toSummary(subscription: SubscriptionWithPlan): SubscriptionSummary {
    return {
      id: subscription.id,
      status: subscription.status,
      currentPeriodStart: subscription.currentPeriodStart,
      currentPeriodEnd: subscription.currentPeriodEnd,
      planName: subscription.planName ?? subscription.plan.name,
      plan: this.plansService.toSummary(subscription.plan),
    };
  }
}
