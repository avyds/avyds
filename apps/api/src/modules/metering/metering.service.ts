import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JobStatus, Plan, Prisma, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import type { SubscriptionWithPlan } from '../subscriptions/subscriptions.types';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { QuotaContext, QuotaRequest, UsageSummary } from './metering.types';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

export function startOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

export function nextUtcDay(date: Date): Date {
  return new Date(startOfUtcDay(date).getTime() + DAY_IN_MS);
}

function planLimit(details: Record<string, unknown>): HttpException {
  return new HttpException(
    {
      code: 'PLAN_LIMIT',
      message: 'request exceeds plan limits',
      details,
    },
    HttpStatus.UNPROCESSABLE_ENTITY,
  );
}

function quotaExceeded(details: Record<string, unknown>): HttpException {
  return new HttpException(
    {
      code: 'QUOTA_EXCEEDED',
      message: 'job quota exceeded',
      details,
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

function concurrencyLimit(details: Record<string, unknown>): HttpException {
  return new HttpException(
    {
      code: 'CONCURRENCY_LIMIT',
      message: 'too many concurrent jobs',
      details,
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

@Injectable()
export class MeteringService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptionsService: SubscriptionsService,
  ) {}

  async assertQuota(
    tx: Prisma.TransactionClient,
    userId: string,
    request: QuotaRequest,
  ): Promise<QuotaContext> {
    const locked = await tx.$queryRaw<
      Array<{ id: string; disabled_at: Date | null }>
    >`
      SELECT id, disabled_at FROM "users" WHERE id = ${userId}::uuid FOR UPDATE
    `;

    if (locked.length === 0) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    if (locked[0]?.disabled_at) {
      throw new ForbiddenException({
        code: 'ACCOUNT_DISABLED',
        message: 'account is disabled',
      });
    }

    const subscription =
      await this.subscriptionsService.ensureActiveSubscriptionInTransaction(
        tx,
        userId,
      );

    const plan = subscription.plan;

    this.assertPlanConstraints(plan, request);

    const now = new Date();
    const dayStart = startOfUtcDay(now);

    const dailyUsed = await tx.usageLedger.count({
      where: {
        userId,
        createdAt: { gte: dayStart },
      },
    });

    if (dailyUsed >= plan.dailyJobQuota) {
      throw quotaExceeded({
        period: 'daily',
        used: dailyUsed,
        limit: plan.dailyJobQuota,
      });
    }

    // Monthly usage is counted by the stored periodStart stamped at
    // reservation time, not by createdAt: after a chained early renewal the
    // previous period's rows keep their old periodStart and stop counting.
    const monthlyUsed = await tx.usageLedger.count({
      where: {
        userId,
        periodStart: {
          gte: subscription.currentPeriodStart,
          lt: subscription.currentPeriodEnd,
        },
      },
    });

    if (monthlyUsed >= plan.monthlyJobQuota) {
      throw quotaExceeded({
        period: 'monthly',
        used: monthlyUsed,
        limit: plan.monthlyJobQuota,
      });
    }

    const concurrentUsed = await tx.job.count({
      where: {
        userId,
        status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
      },
    });

    if (concurrentUsed >= plan.maxConcurrentJobs) {
      throw concurrencyLimit({
        used: concurrentUsed,
        limit: plan.maxConcurrentJobs,
      });
    }

    return {
      plan,
      subscription,
      periodStart: subscription.currentPeriodStart,
      periodEnd: subscription.currentPeriodEnd,
    };
  }

  /**
   * Stamps the ledger row with the subscription periodStart resolved by
   * assertQuota in the same transaction, so monthly readers (which count by
   * this column) attribute the reservation to that paid period.
   */
  async recordUsage(
    tx: Prisma.TransactionClient,
    userId: string,
    jobId: string,
    request: QuotaRequest,
    periodStart: Date,
  ): Promise<void> {
    await tx.usageLedger.create({
      data: {
        userId,
        jobId,
        candles: request.candles,
        costUnits: 1,
        periodStart,
      },
    });
  }

  /**
   * Releases the quota reserved at job creation when the job reaches a final
   * failure. Retries keep the reservation until the last attempt succeeds or
   * fails, so a job is charged at most once.
   */
  async releaseUsage(
    tx: Prisma.TransactionClient,
    jobId: string,
  ): Promise<void> {
    await tx.usageLedger.deleteMany({ where: { jobId } });
  }

  async getUsage(userId: string): Promise<UsageSummary> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { disabledAt: true },
    });

    if (!user || user.disabledAt !== null) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    const subscription =
      await this.subscriptionsService.ensureActiveSubscription(userId);

    return this.computeUsageForSubscription(userId, subscription);
  }

  /**
   * Admin variant. Read-only: it must never create a free subscription as a
   * side effect of inspecting a disabled or deleted account.
   */
  async getUsageForAdmin(userId: string): Promise<UsageSummary> {
    const active = await this.prisma.subscription.findFirst({
      where: { userId, status: SubscriptionStatus.ACTIVE },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
    });
    const subscription =
      active ??
      (await this.prisma.subscription.findFirst({
        where: { userId },
        include: { plan: true },
        orderBy: { createdAt: 'desc' },
      }));

    if (!subscription) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'subscription not found',
      });
    }

    return this.computeUsageForSubscription(userId, subscription);
  }

  private async computeUsageForSubscription(
    userId: string,
    subscription: SubscriptionWithPlan,
  ): Promise<UsageSummary> {
    const now = new Date();
    const dayStart = startOfUtcDay(now);

    const [dailyUsed, monthlyUsed, concurrentUsed] = await Promise.all([
      this.prisma.usageLedger.count({
        where: {
          userId,
          createdAt: { gte: dayStart },
        },
      }),
      this.prisma.usageLedger.count({
        where: {
          userId,
          periodStart: {
            gte: subscription.currentPeriodStart,
            lt: subscription.currentPeriodEnd,
          },
        },
      }),
      this.prisma.job.count({
        where: {
          userId,
          status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
        },
      }),
    ]);

    return {
      planId: subscription.planId,
      periodStart: subscription.currentPeriodStart,
      periodEnd: subscription.currentPeriodEnd,
      daily: {
        used: dailyUsed,
        limit: subscription.plan.dailyJobQuota,
        resetsAt: nextUtcDay(now),
      },
      monthly: {
        used: monthlyUsed,
        limit: subscription.plan.monthlyJobQuota,
      },
      concurrent: {
        used: concurrentUsed,
        limit: subscription.plan.maxConcurrentJobs,
      },
      maxCandles: subscription.plan.maxCandles,
    };
  }

  private assertPlanConstraints(plan: Plan, request: QuotaRequest): void {
    if (request.candles > plan.maxCandles) {
      throw planLimit({
        field: 'candles',
        requested: request.candles,
        allowed: plan.maxCandles,
      });
    }

    const invalidAnalysis = request.analysis.find(
      (analysis) => !plan.allowedAnalyses.includes(analysis),
    );

    if (invalidAnalysis !== undefined) {
      throw planLimit({
        field: 'analysis',
        requested: invalidAnalysis,
        allowed: plan.allowedAnalyses,
      });
    }

    const invalidMethod = request.method.find(
      (method) => !plan.allowedMethods.includes(method),
    );

    if (invalidMethod !== undefined) {
      throw planLimit({
        field: 'method',
        requested: invalidMethod,
        allowed: plan.allowedMethods,
      });
    }
  }
}
