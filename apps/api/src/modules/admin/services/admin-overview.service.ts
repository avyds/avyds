import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentStatus, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { RedisService } from '../../../infra/redis/redis.service';
import { dlqCapacityLevel, logDlqCapacity } from '../../jobs/dlq-cap';
import type { AdminOverview } from '../types/admin.types';

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const WINDOW_30_DAYS = 30 * DAY_IN_MS;
const WINDOW_24_HOURS = DAY_IN_MS;
const EXPIRING_WINDOW = 7 * DAY_IN_MS;

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

@Injectable()
export class AdminOverviewService {
  private readonly logger = new Logger(AdminOverviewService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly config: ConfigService,
  ) {}

  async getOverview(now = new Date()): Promise<AdminOverview> {
    const last30Days = new Date(now.getTime() - WINDOW_30_DAYS);
    const last24Hours = new Date(now.getTime() - WINDOW_24_HOURS);
    const expiringBefore = new Date(now.getTime() + EXPIRING_WINDOW);
    const jobsStream = this.config.getOrThrow<string>('FORECAST_JOBS_STREAM');
    const dlqStream = this.config.getOrThrow<string>('FORECAST_DLQ_STREAM');
    const dlqMaxlen = this.config.getOrThrow<number>('FORECAST_DLQ_MAXLEN');
    const dlqAlertAt = this.config.getOrThrow<number>('FORECAST_DLQ_ALERT_AT');

    const [
      usersTotal,
      usersNew,
      usersDisabled,
      usersUnverified,
      usersDeletionRequested,
      activeSubscriptions,
      subscriptionGroups,
      expiringSubscriptions,
      paidPayments,
      refundedPayments,
      pendingPayments,
      stuckPayments,
      jobGroups,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { createdAt: { gte: last30Days } } }),
      this.prisma.user.count({ where: { disabledAt: { not: null } } }),
      this.prisma.user.count({ where: { emailVerifiedAt: null } }),
      this.prisma.user.count({ where: { deletionRequestedAt: { not: null } } }),
      this.prisma.subscription.count({
        where: { status: SubscriptionStatus.ACTIVE },
      }),
      this.prisma.subscription.groupBy({
        by: ['planId'],
        where: { status: SubscriptionStatus.ACTIVE },
        _count: { _all: true },
      }),
      this.prisma.subscription.count({
        where: {
          status: SubscriptionStatus.ACTIVE,
          currentPeriodEnd: { gt: now, lte: expiringBefore },
        },
      }),
      this.prisma.payment.aggregate({
        where: {
          status: PaymentStatus.PAID,
          paidAt: { gte: last30Days },
        },
        _count: { _all: true },
        _sum: { amountToman: true },
      }),
      this.prisma.payment.aggregate({
        where: {
          status: PaymentStatus.REFUNDED,
          refundedAt: { gte: last30Days },
        },
        _count: { _all: true },
        _sum: { amountToman: true },
      }),
      this.prisma.payment.count({ where: { status: PaymentStatus.PENDING } }),
      this.prisma.payment.count({
        where: { status: PaymentStatus.PAID, subscriptionId: null },
      }),
      this.prisma.job.groupBy({
        by: ['status'],
        where: { createdAt: { gte: last24Hours } },
        _count: { _all: true },
      }),
    ]);

    const planIds = subscriptionGroups.map((group) => group.planId);
    const plans =
      planIds.length > 0
        ? await this.prisma.plan.findMany({
            where: { id: { in: planIds } },
            select: { id: true, name: true },
          })
        : [];
    const planNames = new Map(plans.map((plan) => [plan.id, plan.name]));

    const [jobsStreamLength, dlqStreamLength] = await Promise.all([
      this.streamLength(jobsStream),
      this.streamLength(dlqStream),
    ]);

    if (dlqStreamLength !== null) {
      logDlqCapacity(
        dlqCapacityLevel(dlqStreamLength, dlqMaxlen, dlqAlertAt),
        { stream: dlqStream, maxlen: dlqMaxlen },
        this.logger,
        dlqStreamLength,
      );
    }

    return {
      users: {
        total: usersTotal,
        newLast30Days: usersNew,
        disabled: usersDisabled,
        unverified: usersUnverified,
        deletionRequested: usersDeletionRequested,
      },
      subscriptions: {
        active: activeSubscriptions,
        byPlan: subscriptionGroups.map((group) => ({
          planId: group.planId,
          name: planNames.get(group.planId) ?? group.planId,
          count: group._count._all,
        })),
        expiringIn7Days: expiringSubscriptions,
      },
      payments: {
        paidLast30DaysToman: paidPayments._sum.amountToman ?? 0,
        paidLast30DaysCount: paidPayments._count._all,
        refundedLast30DaysToman: refundedPayments._sum.amountToman ?? 0,
        refundedLast30DaysCount: refundedPayments._count._all,
        pendingCount: pendingPayments,
        stuckCount: stuckPayments,
      },
      jobs: {
        byStatus: Object.fromEntries(
          jobGroups.map((group) => [group.status, group._count._all]),
        ),
        last24h: jobGroups.reduce(
          (total, group) => total + group._count._all,
          0,
        ),
      },
      queue:
        jobsStreamLength === null && dlqStreamLength === null
          ? null
          : {
              jobsStreamLength: jobsStreamLength ?? 0,
              dlqLength: dlqStreamLength ?? 0,
            },
    };
  }

  async getQueueCounts(): Promise<{
    jobsStreamLength: number;
    dlqLength: number;
  } | null> {
    const jobsStream = this.config.getOrThrow<string>('FORECAST_JOBS_STREAM');
    const dlqStream = this.config.getOrThrow<string>('FORECAST_DLQ_STREAM');
    const dlqMaxlen = this.config.getOrThrow<number>('FORECAST_DLQ_MAXLEN');
    const dlqAlertAt = this.config.getOrThrow<number>('FORECAST_DLQ_ALERT_AT');
    const [jobsStreamLength, dlqLength] = await Promise.all([
      this.streamLength(jobsStream),
      this.streamLength(dlqStream),
    ]);

    if (dlqLength !== null) {
      logDlqCapacity(
        dlqCapacityLevel(dlqLength, dlqMaxlen, dlqAlertAt),
        { stream: dlqStream, maxlen: dlqMaxlen },
        this.logger,
        dlqLength,
      );
    }

    if (jobsStreamLength === null && dlqLength === null) {
      return null;
    }

    return {
      jobsStreamLength: jobsStreamLength ?? 0,
      dlqLength: dlqLength ?? 0,
    };
  }

  private async streamLength(stream: string): Promise<number | null> {
    try {
      return await this.redisService.getClient().xlen(stream);
    } catch (error) {
      // Queue metrics are advisory; the overview stays available without Redis.
      this.logger.warn(
        `admin_overview_xlen_failed stream=${stream} errorName=${errorName(
          error,
        )}`,
      );
      return null;
    }
  }
}
