import { HttpException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import {
  JobStatus,
  SubscriptionStatus,
  type Job,
  type Plan,
} from '@prisma/client';
import type { PrismaService } from '../../../infra/prisma/prisma.service';
import type { JobPublisherService } from '../../jobs/job-publisher.service';
import type { SubscriptionWithPlan } from '../../subscriptions/subscriptions.types';
import type { SubscriptionsService } from '../../subscriptions/subscriptions.service';
import type {
  AdminAuditService,
  AuditActor,
} from '../audit/admin-audit.service';
import type { AdminRetryJobDto } from '../dto/admin-jobs.dto';
import { AdminJobsService } from './admin-jobs.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const JOB_ID = '22222222-2222-4222-8222-222222222222';
const ACTOR: AuditActor = {
  id: '33333333-3333-4333-8333-333333333333',
  email: 'admin@example.com',
};
const PERIOD_START = new Date('2026-12-01T00:00:00.000Z');
const PERIOD_END = new Date('2027-01-01T00:00:00.000Z');
const DAY_IN_MS = 24 * 60 * 60 * 1000;

const PARAMS = {
  market: 'crypto',
  symbol: 'ETHUSDT',
  timeframe: '1h',
  analysis: ['technical'],
  method: ['ml'],
  candles: 500,
  session: 'utc',
};

function makePlan(overrides: Partial<Plan> = {}): Plan {
  return {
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
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function makeSubscription(plan: Plan): SubscriptionWithPlan {
  const now = new Date();

  return {
    id: 'subscription-1',
    userId: USER_ID,
    planId: plan.id,
    planName: plan.name,
    status: SubscriptionStatus.ACTIVE,
    currentPeriodStart: PERIOD_START,
    currentPeriodEnd: PERIOD_END,
    createdAt: now,
    updatedAt: now,
    plan,
  };
}

function makeExistingJob(overrides: Record<string, unknown> = {}) {
  return {
    id: JOB_ID,
    userId: USER_ID,
    status: JobStatus.FAILED,
    createdAt: new Date(),
    paramsJson: PARAMS,
    ...overrides,
  };
}

function makeJobRow(overrides: Partial<Job> = {}): Job {
  const now = new Date();

  return {
    id: JOB_ID,
    userId: USER_ID,
    paramsJson: PARAMS,
    status: JobStatus.QUEUED,
    errorCode: null,
    errorMessage: null,
    errorRetryable: false,
    attempt: 0,
    publishedAt: null,
    nextAttemptAt: null,
    createdAt: now,
    startedAt: null,
    finishedAt: null,
    updatedAt: now,
    ...overrides,
  };
}

function retryDto(reason = 'worker incident resolved'): AdminRetryJobDto {
  return { reason };
}

interface TxMock {
  $queryRaw: jest.Mock;
  job: {
    updateMany: jest.Mock;
    findUniqueOrThrow: jest.Mock;
  };
  usageLedger: {
    findUnique: jest.Mock;
    create: jest.Mock;
  };
}

function createTxMock(): TxMock {
  return {
    $queryRaw: jest.fn().mockResolvedValue([
      {
        id: USER_ID,
        disabled_at: null,
        deletion_requested_at: null,
      },
    ]),
    job: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn(),
    },
    usageLedger: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
    },
  };
}

async function captureHttpError(
  promise: Promise<unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    const httpError = error as HttpException;
    const response = httpError.getResponse();

    return {
      status: httpError.getStatus(),
      body:
        typeof response === 'string'
          ? { message: response }
          : (response as Record<string, unknown>),
    };
  }

  throw new Error('expected promise to reject');
}

describe('AdminJobsService.retry', () => {
  let tx: TxMock;
  let prisma: {
    job: { findUnique: jest.Mock };
    $transaction: jest.Mock;
  };
  let subscriptions: { ensureActiveSubscriptionInTransaction: jest.Mock };
  let publisher: { publish: jest.Mock };
  let audit: { record: jest.Mock };
  let service: AdminJobsService;
  let plan: Plan;
  let subscription: SubscriptionWithPlan;
  let jobRow: Job;

  beforeEach(() => {
    plan = makePlan();
    subscription = makeSubscription(plan);
    jobRow = makeJobRow();
    tx = createTxMock();
    tx.job.findUniqueOrThrow.mockResolvedValue(jobRow);

    prisma = {
      job: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce(makeExistingJob())
          .mockResolvedValueOnce({
            ...jobRow,
            user: { email: 'user@example.com' },
            result: null,
          }),
      },
      $transaction: jest.fn((callback: (client: TxMock) => unknown) =>
        callback(tx),
      ),
    };

    subscriptions = {
      ensureActiveSubscriptionInTransaction: jest
        .fn()
        .mockResolvedValue(subscription),
    };
    publisher = { publish: jest.fn().mockResolvedValue(undefined) };
    audit = { record: jest.fn().mockResolvedValue(undefined) };

    service = new AdminJobsService(
      prisma as unknown as PrismaService,
      subscriptions as unknown as SubscriptionsService,
      publisher as unknown as JobPublisherService,
      {
        getOrThrow: jest.fn().mockReturnValue(30),
      } as unknown as ConfigService,
      audit as unknown as AdminAuditService,
    );
  });

  it('rejects a retry for a disabled user with 409 after locking the user row', async () => {
    tx.$queryRaw.mockResolvedValue([
      {
        id: USER_ID,
        disabled_at: new Date(),
        deletion_requested_at: null,
      },
    ]);

    const error = await captureHttpError(
      service.retry(ACTOR, JOB_ID, retryDto()),
    );

    expect(error.status).toBe(409);
    expect(error.body).toMatchObject({
      code: 'USER_DISABLED',
      message: 'cannot retry jobs for a disabled user',
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.job.updateMany).not.toHaveBeenCalled();
    expect(tx.usageLedger.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('rejects a retry for a user pending deletion with 409', async () => {
    tx.$queryRaw.mockResolvedValue([
      {
        id: USER_ID,
        disabled_at: null,
        deletion_requested_at: new Date(),
      },
    ]);

    const error = await captureHttpError(
      service.retry(ACTOR, JOB_ID, retryDto()),
    );

    expect(error.status).toBe(409);
    expect(error.body).toMatchObject({
      code: 'USER_DELETION_REQUESTED',
      message: 'cannot retry jobs for a user pending deletion',
    });
    expect(tx.job.updateMany).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('stamps the quota override and plan snapshot into the JOB_RETRIED audit metadata', async () => {
    await service.retry(ACTOR, JOB_ID, retryDto('incident resolved'), 'req-1');

    expect(
      subscriptions.ensureActiveSubscriptionInTransaction,
    ).toHaveBeenCalledTimes(1);
    expect(tx.usageLedger.create).toHaveBeenCalledWith({
      data: {
        userId: USER_ID,
        jobId: JOB_ID,
        candles: PARAMS.candles,
        costUnits: 1,
        periodStart: PERIOD_START,
      },
    });

    expect(audit.record).toHaveBeenCalledTimes(1);
    const input = audit.record.mock.calls[0][0];
    expect(input).toMatchObject({
      actor: ACTOR,
      action: 'JOB_RETRIED',
      targetType: 'JOB',
      targetId: JOB_ID,
      requestId: 'req-1',
    });
    expect(input.metadata).toMatchObject({
      reason: 'incident resolved',
      previousStatus: JobStatus.FAILED,
      quotaOverride: true,
      planSnapshot: {
        planId: 'free',
        planName: 'Free',
        dailyJobQuota: 5,
        monthlyJobQuota: 20,
        maxCandles: 1000,
        maxConcurrentJobs: 2,
        allowedAnalyses: ['technical', 'fundamental', 'candle', 'indicator'],
        allowedMethods: ['ml', 'dl'],
      },
      subscriptionPeriodStart: PERIOD_START.toISOString(),
      request: {
        candles: PARAMS.candles,
        analysis: PARAMS.analysis,
        method: PARAMS.method,
      },
      planExceeded: false,
      usageLedger: 'minted',
    });
    expect(publisher.publish).toHaveBeenCalledWith(jobRow);
  });

  it('allows a retry that exceeds the current plan and flags it in the audit trail', async () => {
    plan = makePlan({
      maxCandles: 100,
      allowedAnalyses: ['technical'],
      allowedMethods: ['ml'],
    });
    subscription = makeSubscription(plan);
    subscriptions.ensureActiveSubscriptionInTransaction.mockResolvedValue(
      subscription,
    );
    prisma.job.findUnique.mockReset();
    prisma.job.findUnique
      .mockResolvedValueOnce(
        makeExistingJob({
          paramsJson: {
            ...PARAMS,
            candles: 5000,
            analysis: ['fundamental'],
            method: ['dl'],
          },
        }),
      )
      .mockResolvedValueOnce({
        ...jobRow,
        user: { email: 'user@example.com' },
        result: null,
      });

    await service.retry(ACTOR, JOB_ID, retryDto());

    const { metadata } = audit.record.mock.calls[0][0];
    expect(metadata.planExceeded).toBe(true);
    expect(metadata.planSnapshot).toMatchObject({
      maxCandles: 100,
      allowedAnalyses: ['technical'],
      allowedMethods: ['ml'],
    });
  });

  it('keeps an existing ledger reservation and records that in the audit metadata', async () => {
    tx.usageLedger.findUnique.mockResolvedValue({ id: 'ledger-1' });

    await service.retry(ACTOR, JOB_ID, retryDto());

    expect(tx.usageLedger.create).not.toHaveBeenCalled();
    const { metadata } = audit.record.mock.calls[0][0];
    expect(metadata.usageLedger).toBe('retained');
  });

  it('rejects a job outside the retention window before opening a transaction', async () => {
    prisma.job.findUnique.mockReset();
    prisma.job.findUnique.mockResolvedValueOnce(
      makeExistingJob({ createdAt: new Date(Date.now() - 31 * DAY_IN_MS) }),
    );

    const error = await captureHttpError(
      service.retry(ACTOR, JOB_ID, retryDto()),
    );

    expect(error.status).toBe(409);
    expect(error.body).toMatchObject({ code: 'JOB_NOT_RETRYABLE' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a non-retryable job before opening a transaction', async () => {
    prisma.job.findUnique.mockReset();
    prisma.job.findUnique.mockResolvedValueOnce(
      makeExistingJob({ status: JobStatus.DONE }),
    );

    const error = await captureHttpError(
      service.retry(ACTOR, JOB_ID, retryDto()),
    );

    expect(error.status).toBe(409);
    expect(error.body).toMatchObject({ code: 'JOB_NOT_RETRYABLE' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
