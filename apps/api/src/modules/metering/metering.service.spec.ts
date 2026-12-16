import { HttpException } from '@nestjs/common';
import type { Plan } from '@prisma/client';
import { SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { SubscriptionWithPlan } from '../subscriptions/subscriptions.types';
import { MeteringService, nextUtcDay, startOfUtcDay } from './metering.service';
import { QuotaRequest } from './metering.types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const DAY_IN_MS = 24 * 60 * 60 * 1000;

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
    createdAt: new Date('2026-11-12T00:00:00Z'),
    updatedAt: new Date('2026-11-12T00:00:00Z'),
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
    currentPeriodStart: new Date(now.getTime() - DAY_IN_MS),
    currentPeriodEnd: new Date(now.getTime() + 29 * DAY_IN_MS),
    createdAt: now,
    updatedAt: now,
    plan,
  };
}

function validRequest(overrides: Partial<QuotaRequest> = {}): QuotaRequest {
  return {
    analysis: ['technical'],
    method: ['ml'],
    candles: 500,
    ...overrides,
  };
}

interface TxMock {
  $queryRaw: jest.Mock;
  usageLedger: {
    count: jest.Mock;
    create: jest.Mock;
    deleteMany: jest.Mock;
  };
  job: {
    count: jest.Mock;
  };
}

interface PrismaMock {
  user: { findUnique: jest.Mock };
  usageLedger: { count: jest.Mock };
  job: { count: jest.Mock };
}

interface SubscriptionsMock {
  ensureActiveSubscriptionInTransaction: jest.Mock;
  ensureActiveSubscription: jest.Mock;
}

function createTxMock(): TxMock {
  return {
    $queryRaw: jest.fn().mockResolvedValue([{ id: USER_ID }]),
    usageLedger: {
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    job: {
      count: jest.fn().mockResolvedValue(0),
    },
  };
}

function createPrismaMock(): PrismaMock {
  return {
    user: {
      findUnique: jest.fn().mockResolvedValue({ disabledAt: null }),
    },
    usageLedger: { count: jest.fn().mockResolvedValue(0) },
    job: { count: jest.fn().mockResolvedValue(0) },
  };
}

function createSubscriptionsMock(
  subscription: SubscriptionWithPlan,
): SubscriptionsMock {
  return {
    ensureActiveSubscriptionInTransaction: jest
      .fn()
      .mockResolvedValue(subscription),
    ensureActiveSubscription: jest.fn().mockResolvedValue(subscription),
  };
}

function createService(
  prisma: PrismaMock,
  subscriptions: SubscriptionsMock,
): MeteringService {
  return new MeteringService(
    prisma as unknown as PrismaService,
    subscriptions as unknown as SubscriptionsService,
  );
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

describe('MeteringService', () => {
  let tx: TxMock;
  let prisma: PrismaMock;
  let subscriptions: SubscriptionsMock;
  let service: MeteringService;
  let plan: Plan;
  let subscription: SubscriptionWithPlan;

  beforeEach(() => {
    plan = makePlan();
    subscription = makeSubscription(plan);
    tx = createTxMock();
    prisma = createPrismaMock();
    subscriptions = createSubscriptionsMock(subscription);
    service = createService(prisma, subscriptions);
  });

  describe('UTC helpers', () => {
    it('returns UTC midnight for the given instant', () => {
      expect(startOfUtcDay(new Date('2026-11-13T23:59:59.999Z'))).toEqual(
        new Date('2026-11-13T00:00:00.000Z'),
      );
    });

    it('uses the UTC day, not the process local day', () => {
      expect(startOfUtcDay(new Date('2026-01-01T00:30:00+03:30'))).toEqual(
        new Date('2025-12-31T00:00:00.000Z'),
      );
    });

    it('returns the next UTC midnight, including across a year boundary', () => {
      expect(nextUtcDay(new Date('2026-11-13T12:00:00Z'))).toEqual(
        new Date('2026-11-14T00:00:00.000Z'),
      );
      expect(nextUtcDay(new Date('2026-12-31T12:00:00Z'))).toEqual(
        new Date('2027-01-01T00:00:00.000Z'),
      );
    });
  });

  describe('assertQuota', () => {
    it('rejects an unknown or missing user with 401', async () => {
      tx.$queryRaw.mockResolvedValue([]);

      const error = await captureHttpError(
        service.assertQuota(tx as never, USER_ID, validRequest()),
      );

      expect(error.status).toBe(401);
      expect(error.body).toMatchObject({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    });

    it('rejects candles above the plan limit with PLAN_LIMIT before writes', async () => {
      plan = makePlan({ maxCandles: 1000 });
      subscription = makeSubscription(plan);
      subscriptions.ensureActiveSubscriptionInTransaction.mockResolvedValue(
        subscription,
      );

      const error = await captureHttpError(
        service.assertQuota(
          tx as never,
          USER_ID,
          validRequest({ candles: 1001 }),
        ),
      );

      expect(error.status).toBe(422);
      expect(error.body).toMatchObject({
        code: 'PLAN_LIMIT',
        details: { field: 'candles', requested: 1001, allowed: 1000 },
      });
      expect(tx.usageLedger.count).not.toHaveBeenCalled();
      expect(tx.job.count).not.toHaveBeenCalled();
    });

    it('rejects an analysis outside the plan allowlist', async () => {
      plan = makePlan({ allowedAnalyses: ['technical'] });
      subscription = makeSubscription(plan);
      subscriptions.ensureActiveSubscriptionInTransaction.mockResolvedValue(
        subscription,
      );

      const error = await captureHttpError(
        service.assertQuota(
          tx as never,
          USER_ID,
          validRequest({ analysis: ['fundamental'] }),
        ),
      );

      expect(error.status).toBe(422);
      expect(error.body).toMatchObject({
        code: 'PLAN_LIMIT',
        details: {
          field: 'analysis',
          requested: 'fundamental',
          allowed: ['technical'],
        },
      });
      expect(tx.usageLedger.count).not.toHaveBeenCalled();
    });

    it('rejects a method outside the plan allowlist', async () => {
      plan = makePlan({ allowedMethods: ['ml'] });
      subscription = makeSubscription(plan);
      subscriptions.ensureActiveSubscriptionInTransaction.mockResolvedValue(
        subscription,
      );

      const error = await captureHttpError(
        service.assertQuota(
          tx as never,
          USER_ID,
          validRequest({ method: ['dl'] }),
        ),
      );

      expect(error.status).toBe(422);
      expect(error.body).toMatchObject({
        code: 'PLAN_LIMIT',
        details: { field: 'method', requested: 'dl', allowed: ['ml'] },
      });
      expect(tx.usageLedger.count).not.toHaveBeenCalled();
    });

    it('rejects when the daily quota is exhausted', async () => {
      tx.usageLedger.count.mockResolvedValueOnce(5);

      const error = await captureHttpError(
        service.assertQuota(tx as never, USER_ID, validRequest()),
      );

      expect(error.status).toBe(429);
      expect(error.body).toMatchObject({
        code: 'QUOTA_EXCEEDED',
        details: { period: 'daily', used: 5, limit: 5 },
      });
      expect(tx.job.count).not.toHaveBeenCalled();
    });

    it('rejects when the monthly quota is exhausted', async () => {
      tx.usageLedger.count.mockResolvedValueOnce(0).mockResolvedValueOnce(20);

      const error = await captureHttpError(
        service.assertQuota(tx as never, USER_ID, validRequest()),
      );

      expect(error.status).toBe(429);
      expect(error.body).toMatchObject({
        code: 'QUOTA_EXCEEDED',
        details: { period: 'monthly', used: 20, limit: 20 },
      });
      expect(tx.job.count).not.toHaveBeenCalled();
    });

    it('rejects when the concurrent job limit is reached', async () => {
      tx.usageLedger.count.mockResolvedValue(0);
      tx.job.count.mockResolvedValueOnce(2);

      const error = await captureHttpError(
        service.assertQuota(tx as never, USER_ID, validRequest()),
      );

      expect(error.status).toBe(429);
      expect(error.body).toMatchObject({
        code: 'CONCURRENCY_LIMIT',
        details: { used: 2, limit: 2 },
      });
    });

    it('counts monthly usage by the stored periodStart window, not createdAt', async () => {
      tx.usageLedger.count.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
      tx.job.count.mockResolvedValueOnce(1);

      await service.assertQuota(tx as never, USER_ID, validRequest());

      expect(tx.usageLedger.count).toHaveBeenCalledTimes(2);
      // Daily stays on createdAt...
      expect(tx.usageLedger.count.mock.calls[0][0]).toMatchObject({
        where: { userId: USER_ID, createdAt: { gte: expect.any(Date) } },
      });
      // ...while monthly uses the periodStart stamped at reservation time.
      expect(tx.usageLedger.count.mock.calls[1][0]).toEqual({
        where: {
          userId: USER_ID,
          periodStart: {
            gte: subscription.currentPeriodStart,
            lt: subscription.currentPeriodEnd,
          },
        },
      });
    });

    it('returns the resolved plan, subscription, and period when within quota', async () => {
      tx.usageLedger.count.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
      tx.job.count.mockResolvedValueOnce(1);

      await expect(
        service.assertQuota(tx as never, USER_ID, validRequest()),
      ).resolves.toEqual({
        plan,
        subscription,
        periodStart: subscription.currentPeriodStart,
        periodEnd: subscription.currentPeriodEnd,
      });
    });
  });

  describe('recordUsage', () => {
    it('writes a ledger row with costUnits=1 and the subscription period', async () => {
      const periodStart = subscription.currentPeriodStart;

      await service.recordUsage(
        tx as never,
        USER_ID,
        'job-1',
        validRequest({ candles: 750 }),
        periodStart,
      );

      expect(tx.usageLedger.create).toHaveBeenCalledWith({
        data: {
          userId: USER_ID,
          jobId: 'job-1',
          candles: 750,
          costUnits: 1,
          periodStart,
        },
      });
    });
  });

  describe('releaseUsage', () => {
    it('deletes the ledger row for a failed job so quota is released', async () => {
      await service.releaseUsage(tx as never, 'job-1');

      expect(tx.usageLedger.deleteMany).toHaveBeenCalledWith({
        where: { jobId: 'job-1' },
      });
    });
  });

  describe('getUsage', () => {
    it('maps current usage and UTC reset boundaries', async () => {
      prisma.usageLedger.count
        .mockResolvedValueOnce(2)
        .mockResolvedValueOnce(3);
      prisma.job.count.mockResolvedValueOnce(1);

      const usage = await service.getUsage(USER_ID);

      expect(usage).toMatchObject({
        planId: 'free',
        periodStart: subscription.currentPeriodStart,
        periodEnd: subscription.currentPeriodEnd,
        daily: { used: 2, limit: 5 },
        monthly: { used: 3, limit: 20 },
        concurrent: { used: 1, limit: 2 },
        maxCandles: 1000,
      });

      expect(usage.daily.resetsAt.getUTCHours()).toBe(0);
      expect(usage.daily.resetsAt.getUTCMinutes()).toBe(0);
      expect(usage.daily.resetsAt.getUTCSeconds()).toBe(0);
      expect(usage.daily.resetsAt.getUTCMilliseconds()).toBe(0);
      expect(usage.daily.resetsAt.getTime()).toBeGreaterThan(Date.now());
    });

    it('counts monthly usage by the stored periodStart window for /me/usage', async () => {
      prisma.usageLedger.count
        .mockResolvedValueOnce(2)
        .mockResolvedValueOnce(3);
      prisma.job.count.mockResolvedValueOnce(1);

      await service.getUsage(USER_ID);

      expect(prisma.usageLedger.count).toHaveBeenCalledTimes(2);
      expect(prisma.usageLedger.count.mock.calls[0][0]).toMatchObject({
        where: { userId: USER_ID, createdAt: { gte: expect.any(Date) } },
      });
      expect(prisma.usageLedger.count.mock.calls[1][0]).toEqual({
        where: {
          userId: USER_ID,
          periodStart: {
            gte: subscription.currentPeriodStart,
            lt: subscription.currentPeriodEnd,
          },
        },
      });
    });
  });
});
