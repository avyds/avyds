import {
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Plan, Prisma, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { SubscriptionsService } from './subscriptions.service';
import { SubscriptionWithPlan } from './subscriptions.types';

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const USER_ID = 'user-1';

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

function makeSubscription(
  plan: Plan,
  overrides: Partial<SubscriptionWithPlan> = {},
): SubscriptionWithPlan {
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
    ...overrides,
  };
}

interface TransactionMock {
  $queryRaw: jest.Mock;
  plan: { findUnique: jest.Mock };
  subscription: {
    findFirst: jest.Mock;
    findUnique: jest.Mock;
    update: jest.Mock;
    create: jest.Mock;
  };
}

interface PrismaMock {
  subscription: {
    findFirst: jest.Mock;
    updateMany: jest.Mock;
    create: jest.Mock;
  };
  plan: { findUnique: jest.Mock };
  $transaction: jest.Mock;
}

function createTransactionMock(): TransactionMock {
  return {
    $queryRaw: jest.fn().mockResolvedValue([]),
    plan: { findUnique: jest.fn() },
    subscription: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
    },
  };
}

function createPrismaMock(tx: TransactionMock): PrismaMock {
  return {
    subscription: {
      findFirst: jest.fn(),
      updateMany: jest.fn(),
      create: jest.fn(),
    },
    plan: { findUnique: jest.fn() },
    $transaction: jest.fn((callback: (client: TransactionMock) => unknown) =>
      Promise.resolve(callback(tx)),
    ),
  };
}

function createService(
  prisma: PrismaMock,
  plansService: { getById: jest.Mock },
  billingMode: 'disabled' | 'manual',
): SubscriptionsService {
  const config = {
    getOrThrow: jest.fn().mockReturnValue(billingMode),
  };

  return new SubscriptionsService(
    prisma as unknown as PrismaService,
    plansService as unknown as PlansService,
    config as unknown as ConfigService,
  );
}

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }

  throw new Error('expected promise to reject');
}

describe('SubscriptionsService', () => {
  const freePlan = makePlan();
  const proPlan = makePlan({
    id: 'pro',
    name: 'Pro',
    monthlyJobQuota: 500,
    dailyJobQuota: 50,
    maxCandles: 5000,
    maxConcurrentJobs: 5,
    priceToman: 190000,
  });

  let tx: TransactionMock;
  let prisma: PrismaMock;
  let plansService: { getById: jest.Mock };

  beforeEach(() => {
    tx = createTransactionMock();
    prisma = createPrismaMock(tx);
    plansService = { getById: jest.fn() };
  });

  it('rejects a paid plan with 501 when billing is disabled without writing', async () => {
    plansService.getById.mockResolvedValue(proPlan);
    const service = createService(prisma, plansService, 'disabled');

    const error = await captureError(service.activatePlan(USER_ID, 'pro'));

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(501);
    expect((error as HttpException).getResponse()).toMatchObject({
      code: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.subscription.create).not.toHaveBeenCalled();
    expect(tx.subscription.update).not.toHaveBeenCalled();
  });

  it('activates a paid plan in manual billing mode inside a transaction', async () => {
    const now = new Date();
    const created = makeSubscription(proPlan, {
      id: 'subscription-pro',
      currentPeriodStart: now,
      currentPeriodEnd: new Date(now.getTime() + 30 * DAY_IN_MS),
    });

    plansService.getById.mockResolvedValue(proPlan);
    tx.subscription.findFirst.mockResolvedValue(null);
    tx.subscription.create.mockResolvedValue(created);

    const service = createService(prisma, plansService, 'manual');

    await expect(service.activatePlan(USER_ID, 'pro')).resolves.toEqual(
      created,
    );

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.subscription.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: USER_ID,
        planId: 'pro',
        status: SubscriptionStatus.ACTIVE,
      }),
      include: { plan: true },
    });

    const data = tx.subscription.create.mock.calls[0][0].data as {
      currentPeriodStart: Date;
      currentPeriodEnd: Date;
    };
    expect(
      data.currentPeriodEnd.getTime() - data.currentPeriodStart.getTime(),
    ).toBe(30 * DAY_IN_MS);
  });

  it('rejects an unknown plan with 404 before opening a transaction', async () => {
    plansService.getById.mockResolvedValue(null);
    const service = createService(prisma, plansService, 'manual');

    const error = await captureError(service.activatePlan(USER_ID, 'missing'));

    expect(error).toBeInstanceOf(NotFoundException);
    expect((error as NotFoundException).getResponse()).toMatchObject({
      code: 'NOT_FOUND',
      message: 'plan not found',
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns a valid active subscription without creating another one', async () => {
    const active = makeSubscription(freePlan);
    prisma.subscription.findFirst.mockResolvedValue(active);

    const service = createService(prisma, plansService, 'disabled');

    await expect(service.ensureActiveSubscription(USER_ID)).resolves.toBe(
      active,
    );
    expect(prisma.subscription.updateMany).not.toHaveBeenCalled();
    expect(prisma.subscription.create).not.toHaveBeenCalled();
    expect(prisma.plan.findUnique).not.toHaveBeenCalled();
  });

  it('creates a free subscription when the user has none', async () => {
    const created = makeSubscription(freePlan, {
      id: 'subscription-new',
    });

    prisma.subscription.findFirst.mockResolvedValue(null);
    prisma.plan.findUnique.mockResolvedValue(freePlan);
    prisma.subscription.create.mockResolvedValue(created);

    const service = createService(prisma, plansService, 'disabled');

    await expect(service.ensureActiveSubscription(USER_ID)).resolves.toBe(
      created,
    );
    expect(prisma.plan.findUnique).toHaveBeenCalledWith({
      where: { id: 'free' },
    });
    expect(prisma.subscription.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: USER_ID,
        planId: 'free',
        status: SubscriptionStatus.ACTIVE,
      }),
      include: { plan: true },
    });
  });

  it('returns the concurrently created subscription after a P2002 race', async () => {
    const raced = makeSubscription(freePlan, {
      id: 'subscription-raced',
    });

    prisma.subscription.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(raced);
    prisma.plan.findUnique.mockResolvedValue(freePlan);
    prisma.subscription.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('unique constraint', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );

    const service = createService(prisma, plansService, 'disabled');

    await expect(service.ensureActiveSubscription(USER_ID)).resolves.toBe(
      raced,
    );
    expect(prisma.subscription.findFirst).toHaveBeenCalledTimes(2);
  });

  it('expires an outdated subscription and creates a fresh free one', async () => {
    const expired = makeSubscription(freePlan, {
      currentPeriodEnd: new Date(Date.now() - DAY_IN_MS),
    });
    const replacement = makeSubscription(freePlan, {
      id: 'subscription-2',
    });

    prisma.subscription.findFirst.mockResolvedValue(expired);
    prisma.subscription.updateMany.mockResolvedValue({ count: 1 });
    prisma.plan.findUnique.mockResolvedValue(freePlan);
    prisma.subscription.create.mockResolvedValue(replacement);

    const service = createService(prisma, plansService, 'disabled');

    await expect(service.ensureActiveSubscription(USER_ID)).resolves.toBe(
      replacement,
    );

    expect(prisma.subscription.updateMany).toHaveBeenCalledWith({
      where: { id: expired.id, status: SubscriptionStatus.ACTIVE },
      data: { status: SubscriptionStatus.EXPIRED },
    });
    expect(prisma.plan.findUnique).toHaveBeenCalledWith({
      where: { id: 'free' },
    });
    expect(prisma.subscription.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: USER_ID,
        planId: 'free',
        status: SubscriptionStatus.ACTIVE,
      }),
      include: { plan: true },
    });
  });

  it('cancels a different active plan before activating the requested one', async () => {
    const active = makeSubscription(freePlan);
    const created = makeSubscription(proPlan, {
      id: 'subscription-pro',
    });

    tx.subscription.findFirst.mockResolvedValue(active);
    tx.subscription.update.mockResolvedValue({
      ...active,
      status: SubscriptionStatus.CANCELED,
    });
    tx.subscription.create.mockResolvedValue(created);
    plansService.getById.mockResolvedValue(proPlan);

    const service = createService(prisma, plansService, 'manual');

    await expect(service.activatePlan(USER_ID, 'pro')).resolves.toBe(created);

    expect(tx.subscription.update).toHaveBeenCalledWith({
      where: { id: active.id },
      data: { status: SubscriptionStatus.CANCELED },
    });
  });

  it('expires and replaces an outdated subscription for the same plan', async () => {
    const expired = makeSubscription(freePlan, {
      currentPeriodEnd: new Date(Date.now() - DAY_IN_MS),
    });
    const created = makeSubscription(freePlan, {
      id: 'subscription-fresh',
    });

    tx.subscription.findFirst.mockResolvedValue(expired);
    tx.subscription.update.mockResolvedValue({
      ...expired,
      status: SubscriptionStatus.EXPIRED,
    });
    tx.subscription.create.mockResolvedValue(created);
    plansService.getById.mockResolvedValue(freePlan);

    const service = createService(prisma, plansService, 'disabled');

    await expect(service.activatePlan(USER_ID, 'free')).resolves.toBe(created);

    expect(tx.subscription.update).toHaveBeenCalledWith({
      where: { id: expired.id },
      data: { status: SubscriptionStatus.EXPIRED },
    });
  });

  it('chains the period on a paid same-plan early renewal', async () => {
    const now = new Date();
    const previousStart = new Date(now.getTime() - 20 * DAY_IN_MS);
    const previousEnd = new Date(now.getTime() + 10 * DAY_IN_MS);
    const active = makeSubscription(proPlan, {
      currentPeriodStart: previousStart,
      currentPeriodEnd: previousEnd,
    });
    const renewed = makeSubscription(proPlan, {
      currentPeriodStart: previousEnd,
      currentPeriodEnd: new Date(previousEnd.getTime() + 30 * DAY_IN_MS),
    });

    tx.plan.findUnique.mockResolvedValue(proPlan);
    tx.subscription.findFirst.mockResolvedValue(active);
    tx.subscription.update.mockResolvedValue(renewed);

    const service = createService(prisma, plansService, 'manual');

    await expect(
      service.activatePaidPlanInTransaction(tx as never, USER_ID, 'pro', 30),
    ).resolves.toBe(renewed);

    // The payment -> plan lock order from the caller is preserved: the plan
    // row lock is taken inside activatePaidPlanInTransaction before writes.
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.subscription.update).toHaveBeenCalledWith({
      where: { id: active.id },
      data: {
        currentPeriodStart: previousEnd,
        currentPeriodEnd: new Date(previousEnd.getTime() + 30 * DAY_IN_MS),
        planName: proPlan.name,
      },
      include: { plan: true },
    });
    expect(tx.subscription.create).not.toHaveBeenCalled();
  });

  it('does not chain or extend on a same-plan activation without renewal days', async () => {
    const active = makeSubscription(proPlan);

    tx.plan.findUnique.mockResolvedValue(proPlan);
    tx.subscription.findFirst.mockResolvedValue(active);

    const service = createService(prisma, plansService, 'manual');

    await expect(
      service.activatePaidPlanInTransaction(tx as never, USER_ID, 'pro'),
    ).resolves.toBe(active);

    expect(tx.subscription.update).not.toHaveBeenCalled();
    expect(tx.subscription.create).not.toHaveBeenCalled();
  });

  it('creates a distinct new period after expiry instead of chaining', async () => {
    const now = new Date();
    const previousEnd = new Date(now.getTime() - DAY_IN_MS);
    const expired = makeSubscription(proPlan, {
      currentPeriodStart: new Date(now.getTime() - 31 * DAY_IN_MS),
      currentPeriodEnd: previousEnd,
    });
    const created = makeSubscription(proPlan, {
      id: 'subscription-fresh-pro',
    });

    tx.plan.findUnique.mockResolvedValue(proPlan);
    tx.subscription.findFirst.mockResolvedValue(expired);
    tx.subscription.update.mockResolvedValue({
      ...expired,
      status: SubscriptionStatus.EXPIRED,
    });
    tx.subscription.create.mockResolvedValue(created);

    const service = createService(prisma, plansService, 'manual');

    const before = Date.now();
    await expect(
      service.activatePaidPlanInTransaction(tx as never, USER_ID, 'pro', 30),
    ).resolves.toBe(created);
    const after = Date.now();

    expect(tx.subscription.update).toHaveBeenCalledWith({
      where: { id: expired.id },
      data: { status: SubscriptionStatus.EXPIRED },
    });

    const data = tx.subscription.create.mock.calls[0][0].data as {
      currentPeriodStart: Date;
      currentPeriodEnd: Date;
    };
    expect(data.currentPeriodStart.getTime()).toBeGreaterThanOrEqual(before);
    expect(data.currentPeriodStart.getTime()).toBeLessThanOrEqual(after);
    expect(data.currentPeriodStart.getTime()).not.toBe(previousEnd.getTime());
    expect(
      data.currentPeriodEnd.getTime() - data.currentPeriodStart.getTime(),
    ).toBe(30 * DAY_IN_MS);
  });

  it('chains the period on admin extension of an ACTIVE subscription', async () => {
    const now = new Date();
    const previousEnd = new Date(now.getTime() + 10 * DAY_IN_MS);
    const newEnd = new Date(now.getTime() + 40 * DAY_IN_MS);
    const extended = makeSubscription(proPlan, {
      currentPeriodStart: previousEnd,
      currentPeriodEnd: newEnd,
    });

    tx.subscription.findUnique.mockResolvedValue({
      id: 'subscription-1',
      status: SubscriptionStatus.ACTIVE,
      currentPeriodStart: new Date(now.getTime() - 20 * DAY_IN_MS),
      currentPeriodEnd: previousEnd,
    });
    tx.subscription.update.mockResolvedValue(extended);

    const service = createService(prisma, plansService, 'manual');

    await expect(
      service.extendForAdmin(tx as never, 'subscription-1', newEnd),
    ).resolves.toBe(extended);

    expect(tx.subscription.update).toHaveBeenCalledWith({
      where: { id: 'subscription-1' },
      data: {
        currentPeriodStart: previousEnd,
        currentPeriodEnd: newEnd,
      },
      include: { plan: true },
    });
  });

  it('returns a 409 conflict when a concurrent activation wins for another plan', async () => {
    plansService.getById.mockResolvedValue(proPlan);
    prisma.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('unique constraint', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    prisma.subscription.findFirst.mockResolvedValue(makeSubscription(freePlan));

    const service = createService(prisma, plansService, 'manual');

    const error = await captureError(service.activatePlan(USER_ID, 'pro'));

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'CONFLICT',
    });
  });
});
