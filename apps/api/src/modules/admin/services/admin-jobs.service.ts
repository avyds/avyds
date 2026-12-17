import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JobStatus, Prisma, type Job } from '@prisma/client';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { JobPublisherService } from '../../jobs/job-publisher.service';
import {
  normalizeForecastRequest,
  readJobRequestSummary,
} from '../../jobs/jobs.types';
import { SubscriptionsService } from '../../subscriptions/subscriptions.service';
import {
  AdminAuditService,
  type AuditActor,
} from '../audit/admin-audit.service';
import type { AdminPageQueryDto } from '../dto/admin-page-query.dto';
import type {
  AdminListJobsQueryDto,
  AdminRetryJobDto,
} from '../dto/admin-jobs.dto';
import type { AdminJobDetail, AdminJobListItem } from '../types/admin.types';
import { adminDateRange } from '../utils/admin-dates';
import {
  adminNotFound,
  jobNotRetryable,
  userDeletionRequested,
  userDisabled,
} from '../utils/admin-errors';
import {
  adminCursorWhere,
  decodeAdminCursor,
  toAdminPage,
  type AdminPage,
} from '../utils/admin-pagination';

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const RETRYABLE_STATUSES: JobStatus[] = [JobStatus.FAILED, JobStatus.EXPIRED];

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

@Injectable()
export class AdminJobsService {
  private readonly logger = new Logger(AdminJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptionsService: SubscriptionsService,
    private readonly publisher: JobPublisherService,
    private readonly config: ConfigService,
    private readonly audit: AdminAuditService,
  ) {}

  async list(
    query: AdminListJobsQueryDto,
  ): Promise<AdminPage<AdminJobListItem>> {
    const cursor = decodeAdminCursor(query.cursor);
    const range = adminDateRange(query.from, query.to);
    const filters: Prisma.JobWhereInput[] = [];

    if (cursor) {
      filters.push(adminCursorWhere(cursor));
    }

    return this.queryPage(
      {
        ...(query.status ? { status: query.status } : {}),
        ...(query.userId ? { userId: query.userId } : {}),
        ...(range ? { createdAt: range } : {}),
        ...(filters.length > 0 ? { AND: filters } : {}),
      },
      query.limit,
    );
  }

  async listForUser(
    userId: string,
    query: AdminPageQueryDto,
  ): Promise<AdminPage<AdminJobListItem>> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!user) {
      throw adminNotFound('user not found');
    }

    const cursor = decodeAdminCursor(query.cursor);
    const filters: Prisma.JobWhereInput[] = [];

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

  async get(jobId: string): Promise<AdminJobDetail> {
    const job = await this.prisma.job.findUnique({
      where: { id: jobId },
      include: {
        user: { select: { email: true } },
        result: true,
      },
    });

    if (!job) {
      throw adminNotFound('job not found');
    }

    return this.toDetail(job);
  }

  async retry(
    actor: AuditActor,
    jobId: string,
    dto: AdminRetryJobDto,
    requestId?: string,
  ): Promise<AdminJobDetail> {
    const existing = await this.prisma.job.findUnique({
      where: { id: jobId },
      select: {
        id: true,
        userId: true,
        status: true,
        createdAt: true,
        paramsJson: true,
      },
    });

    if (!existing) {
      throw adminNotFound('job not found');
    }

    if (!RETRYABLE_STATUSES.includes(existing.status)) {
      throw jobNotRetryable();
    }

    const retentionDays = this.config.getOrThrow<number>(
      'FORECAST_RETENTION_DAYS',
    );

    if (existing.createdAt.getTime() < Date.now() - retentionDays * DAY_IN_MS) {
      throw jobNotRetryable();
    }

    const job = await this.prisma.$transaction(async (tx) => {
      // Same user row lock as MeteringService.assertQuota: serializes retries,
      // quota reservations and account state changes for the same user.
      const locked = await tx.$queryRaw<
        Array<{
          id: string;
          disabled_at: Date | null;
          deletion_requested_at: Date | null;
        }>
      >`
        SELECT id, disabled_at, deletion_requested_at
        FROM "users"
        WHERE id = ${existing.userId}::uuid
        FOR UPDATE
      `;

      if (locked.length === 0) {
        throw adminNotFound('user not found');
      }

      if (locked[0]?.disabled_at) {
        throw userDisabled();
      }

      if (locked[0]?.deletion_requested_at) {
        throw userDeletionRequested();
      }

      const updated = await tx.job.updateMany({
        where: {
          id: jobId,
          status: { in: RETRYABLE_STATUSES },
        },
        data: {
          status: JobStatus.QUEUED,
          attempt: 0,
          errorCode: null,
          errorMessage: null,
          errorRetryable: false,
          startedAt: null,
          finishedAt: null,
          publishedAt: null,
          nextAttemptAt: null,
        },
      });

      if (updated.count === 0) {
        throw jobNotRetryable();
      }

      const request = normalizeForecastRequest(existing.paramsJson);

      // Admin retry deliberately bypasses MeteringService.assertQuota. The
      // override is recorded in the audit metadata below: enforcing quotas
      // would block exactly the incident-recovery retries this endpoint
      // exists for, and a job that still holds its ledger row would be
      // rejected for usage the user already paid for. The subscription is
      // still resolved under the user lock so a minted ledger row always
      // carries real counts and a paid period.
      const subscription =
        await this.subscriptionsService.ensureActiveSubscriptionInTransaction(
          tx,
          existing.userId,
        );

      const ledger = await tx.usageLedger.findUnique({
        where: { jobId },
        select: { id: true },
      });

      if (!ledger) {
        await tx.usageLedger.create({
          data: {
            userId: existing.userId,
            jobId,
            candles: request.candles,
            costUnits: 1,
            periodStart: subscription.currentPeriodStart,
          },
        });
      }

      const plan = subscription.plan;
      const planExceeded =
        request.candles > plan.maxCandles ||
        request.analysis.some((item) => !plan.allowedAnalyses.includes(item)) ||
        request.method.some((item) => !plan.allowedMethods.includes(item));

      await this.audit.record(
        {
          actor,
          action: 'JOB_RETRIED',
          targetType: 'JOB',
          targetId: jobId,
          metadata: {
            reason: dto.reason,
            previousStatus: existing.status,
            quotaOverride: true,
            planSnapshot: {
              planId: subscription.planId,
              planName: plan.name,
              dailyJobQuota: plan.dailyJobQuota,
              monthlyJobQuota: plan.monthlyJobQuota,
              maxCandles: plan.maxCandles,
              maxConcurrentJobs: plan.maxConcurrentJobs,
              allowedAnalyses: plan.allowedAnalyses,
              allowedMethods: plan.allowedMethods,
            },
            subscriptionPeriodStart:
              subscription.currentPeriodStart.toISOString(),
            request: {
              candles: request.candles,
              analysis: request.analysis,
              method: request.method,
            },
            planExceeded,
            usageLedger: ledger ? 'retained' : 'minted',
          },
          requestId,
        },
        tx,
      );

      return tx.job.findUniqueOrThrow({ where: { id: jobId } });
    });

    try {
      await this.publisher.publish(job);
    } catch (error) {
      // The database is authoritative; the publisher sweeper retries rows with
      // publishedAt = null. Never log the payload.
      this.logger.warn(
        `admin_job_retry_publish_deferred jobId=${jobId} errorName=${errorName(
          error,
        )}`,
      );
    }

    return this.get(jobId);
  }

  private async queryPage(
    where: Prisma.JobWhereInput,
    limit: number,
  ): Promise<AdminPage<AdminJobListItem>> {
    const rows = await this.prisma.job.findMany({
      where,
      include: { user: { select: { email: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    return toAdminPage(
      rows.map((row) => {
        const summary = readJobRequestSummary(row.paramsJson);

        return {
          id: row.id,
          userId: row.userId,
          userEmail: row.user.email,
          status: row.status,
          symbol: summary.symbol,
          timeframe: summary.timeframe,
          strategy: summary.strategy,
          errorCode: row.errorCode,
          attempt: row.attempt,
          publishedAt: row.publishedAt,
          createdAt: row.createdAt,
          startedAt: row.startedAt,
          finishedAt: row.finishedAt,
        };
      }),
      limit,
    );
  }

  private toDetail(
    job: Job & {
      user: { email: string };
      result: { resultJson: Prisma.JsonValue } | null;
    },
  ): AdminJobDetail {
    return {
      id: job.id,
      userId: job.userId,
      userEmail: job.user.email,
      status: job.status,
      request: job.paramsJson,
      errorCode: job.errorCode,
      errorMessage: job.errorMessage,
      errorRetryable: job.errorRetryable,
      attempt: job.attempt,
      publishedAt: job.publishedAt,
      nextAttemptAt: job.nextAttemptAt,
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      updatedAt: job.updatedAt,
      result: job.result?.resultJson ?? null,
    };
  }
}
