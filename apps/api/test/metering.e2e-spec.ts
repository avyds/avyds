import { HttpException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  Job,
  JobStatus,
  Plan,
  Prisma,
  SubscriptionStatus,
} from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';
import { MeteringService } from '../src/modules/metering/metering.service';
import { QuotaRequest } from '../src/modules/metering/metering.types';
import { SubscriptionsService } from '../src/modules/subscriptions/subscriptions.service';

const TEST_EMAIL_PREFIX = 't24-';
const TEST_PLAN_PREFIX = 't24-';
const PASSWORD = 'CorrectHorse123!';
const DAY_IN_MS = 24 * 60 * 60 * 1000;
const ALL_ANALYSES = ['technical', 'fundamental', 'candle', 'indicator'];
const ALL_METHODS = ['ml', 'dl'];

interface PlanOverrides {
  monthlyJobQuota?: number;
  dailyJobQuota?: number;
  maxCandles?: number;
  maxConcurrentJobs?: number;
  allowedAnalyses?: string[];
  allowedMethods?: string[];
}

function validRequest(overrides: Partial<QuotaRequest> = {}): QuotaRequest {
  return {
    analysis: ['technical'],
    method: ['ml'],
    candles: 500,
    ...overrides,
  };
}

function uniqueEmail(label: string): string {
  return `${TEST_EMAIL_PREFIX}${label}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}@example.com`;
}

function expectRejectedWith(reason: unknown, code: string): void {
  expect(reason).toBeInstanceOf(HttpException);
  const error = reason as HttpException;
  expect(error.getStatus()).toBe(429);
  expect(error.getResponse()).toMatchObject({ code });
}

describe('Metering and quota (e2e, real Postgres)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let metering: MeteringService;
  let subscriptions: SubscriptionsService;

  const registeredEmail = uniqueEmail('registered');
  let registeredUserId: string;
  let accessToken: string;

  async function createPlan(
    suffix: string,
    overrides: PlanOverrides = {},
  ): Promise<Plan> {
    return prisma.plan.create({
      data: {
        id: `${TEST_PLAN_PREFIX}${suffix}`,
        name: `T24 ${suffix}`,
        monthlyJobQuota: 100,
        dailyJobQuota: 100,
        maxCandles: 1000,
        maxConcurrentJobs: 10,
        allowedAnalyses: ALL_ANALYSES,
        allowedMethods: ALL_METHODS,
        priceToman: 0,
        currency: 'IRT',
        isActive: true,
        ...overrides,
      },
    });
  }

  async function createUserWithPlan(
    label: string,
    planId: string,
    periodStart = new Date(),
  ) {
    const user = await prisma.user.create({
      data: {
        email: uniqueEmail(label),
        passwordHash: 't24-test-only-password-hash',
      },
    });

    await prisma.subscription.create({
      data: {
        userId: user.id,
        planId,
        status: SubscriptionStatus.ACTIVE,
        currentPeriodStart: periodStart,
        currentPeriodEnd: new Date(periodStart.getTime() + 30 * DAY_IN_MS),
      },
    });

    return user;
  }

  async function createJob(
    userId: string,
    quotaRequest: QuotaRequest,
  ): Promise<Job> {
    return prisma.$transaction(async (tx) => {
      const quota = await metering.assertQuota(tx, userId, quotaRequest);
      const job = await tx.job.create({
        data: {
          userId,
          paramsJson: quotaRequest as unknown as Prisma.InputJsonValue,
        },
      });

      await metering.recordUsage(
        tx,
        userId,
        job.id,
        quotaRequest,
        quota.periodStart,
      );

      return job;
    });
  }

  async function getUsage(accessTokenValue: string) {
    return request(app.getHttpServer())
      .get('/api/me/usage')
      .set('Authorization', `Bearer ${accessTokenValue}`);
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RedisService)
      .useValue({
        ping: jest.fn().mockResolvedValue('PONG'),
        getClient: jest.fn(),
      })
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    app.useLogger(false);
    await app.init();

    prisma = app.get(PrismaService);
    metering = app.get(MeteringService);
    subscriptions = app.get(SubscriptionsService);

    await prisma.user.deleteMany({
      where: { email: { startsWith: TEST_EMAIL_PREFIX } },
    });
    await prisma.plan.deleteMany({
      where: { id: { startsWith: TEST_PLAN_PREFIX } },
    });
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.user.deleteMany({
        where: { email: { startsWith: TEST_EMAIL_PREFIX } },
      });
      await prisma.plan.deleteMany({
        where: { id: { startsWith: TEST_PLAN_PREFIX } },
      });
    }

    if (app) {
      await app.close();
    }
  });

  it('returns usage for the registered free user and rejects anonymous access', async () => {
    const register = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email: registeredEmail, password: PASSWORD });

    expect(register.status).toBe(201);
    expect(register.body.user.email).toBe(registeredEmail);

    registeredUserId = register.body.user.id;
    accessToken = register.body.accessToken;

    const response = await getUsage(accessToken);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      planId: 'free',
      daily: { used: 0, limit: 5 },
      monthly: { used: 0, limit: 20 },
      concurrent: { used: 0, limit: 2 },
      maxCandles: 1000,
    });

    const periodStart = new Date(response.body.periodStart);
    const periodEnd = new Date(response.body.periodEnd);
    const resetsAt = new Date(response.body.daily.resetsAt);

    expect(periodEnd.getTime() - periodStart.getTime()).toBe(30 * DAY_IN_MS);
    expect(resetsAt.getUTCHours()).toBe(0);
    expect(resetsAt.getUTCMinutes()).toBe(0);
    expect(resetsAt.getUTCSeconds()).toBe(0);
    expect(resetsAt.getUTCMilliseconds()).toBe(0);
    expect(resetsAt.getTime()).toBeGreaterThan(Date.now());

    const anonymous = await request(app.getHttpServer()).get('/api/me/usage');

    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe('UNAUTHORIZED');
  });

  it('counts a queued job in daily/monthly/concurrent and releases usage after FAILED', async () => {
    const job = await createJob(registeredUserId, validRequest());

    expect(job.status).toBe(JobStatus.QUEUED);

    const afterCreate = await getUsage(accessToken);

    expect(afterCreate.status).toBe(200);
    expect(afterCreate.body).toMatchObject({
      daily: { used: 1, limit: 5 },
      monthly: { used: 1, limit: 20 },
      concurrent: { used: 1, limit: 2 },
    });

    await prisma.$transaction(async (tx) => {
      await tx.job.update({
        where: { id: job.id },
        data: { status: JobStatus.FAILED },
      });
      await metering.releaseUsage(tx, job.id);
    });

    const afterFailure = await getUsage(accessToken);

    expect(afterFailure.status).toBe(200);
    expect(afterFailure.body).toMatchObject({
      daily: { used: 0, limit: 5 },
      monthly: { used: 0, limit: 20 },
      concurrent: { used: 0, limit: 2 },
    });
  });

  it('enforces maxCandles and the analysis/method allowlists', async () => {
    const plan = await createPlan('restricted', {
      maxCandles: 1000,
      allowedAnalyses: ['technical'],
      allowedMethods: ['ml'],
    });
    const user = await createUserWithPlan('restricted', plan.id);

    await expect(
      createJob(user.id, validRequest({ candles: 1001 })),
    ).rejects.toMatchObject({
      response: {
        code: 'PLAN_LIMIT',
        details: { field: 'candles', requested: 1001, allowed: 1000 },
      },
    });

    await expect(
      createJob(user.id, validRequest({ analysis: ['fundamental'] })),
    ).rejects.toMatchObject({
      response: {
        code: 'PLAN_LIMIT',
        details: {
          field: 'analysis',
          requested: 'fundamental',
          allowed: ['technical'],
        },
      },
    });

    await expect(
      createJob(user.id, validRequest({ method: ['dl'] })),
    ).rejects.toMatchObject({
      response: {
        code: 'PLAN_LIMIT',
        details: { field: 'method', requested: 'dl', allowed: ['ml'] },
      },
    });

    await expect(
      prisma.job.count({ where: { userId: user.id } }),
    ).resolves.toBe(0);
    await expect(
      prisma.usageLedger.count({ where: { userId: user.id } }),
    ).resolves.toBe(0);
  });

  it('serializes concurrent monthly quota checks with exactly five wins', async () => {
    const plan = await createPlan('monthly-race', {
      monthlyJobQuota: 5,
      dailyJobQuota: 100,
      maxConcurrentJobs: 10,
    });
    const user = await createUserWithPlan('monthly-race', plan.id);

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        createJob(user.id, validRequest({ candles: 100 })),
      ),
    );

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );

    expect(fulfilled).toHaveLength(5);
    expect(rejected).toHaveLength(5);

    for (const result of rejected) {
      expectRejectedWith(result.reason, 'QUOTA_EXCEEDED');
    }

    await expect(
      prisma.usageLedger.count({ where: { userId: user.id } }),
    ).resolves.toBe(5);
    await expect(
      prisma.job.count({ where: { userId: user.id } }),
    ).resolves.toBe(5);
  });

  it('serializes concurrent jobs with exactly two wins at the concurrency limit', async () => {
    const plan = await createPlan('concurrency-race', {
      monthlyJobQuota: 100,
      dailyJobQuota: 100,
      maxConcurrentJobs: 2,
    });
    const user = await createUserWithPlan('concurrency-race', plan.id);

    const results = await Promise.allSettled(
      Array.from({ length: 3 }, () =>
        createJob(user.id, validRequest({ candles: 100 })),
      ),
    );

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );

    expect(fulfilled).toHaveLength(2);
    expect(rejected).toHaveLength(1);

    for (const result of rejected) {
      expectRejectedWith(result.reason, 'CONCURRENCY_LIMIT');
    }

    await expect(
      prisma.usageLedger.count({ where: { userId: user.id } }),
    ).resolves.toBe(2);
    await expect(
      prisma.job.count({ where: { userId: user.id } }),
    ).resolves.toBe(2);
  });

  it('rolls back both job and ledger when the job transaction fails', async () => {
    const user = await createUserWithPlan('rollback', 'free');

    await expect(
      prisma.$transaction(async (tx) => {
        const quota = await metering.assertQuota(
          tx,
          user.id,
          validRequest({ candles: 100 }),
        );

        const job = await tx.job.create({
          data: {
            userId: user.id,
            paramsJson: validRequest({
              candles: 100,
            }) as unknown as Prisma.InputJsonValue,
          },
        });

        await metering.recordUsage(
          tx,
          user.id,
          job.id,
          validRequest({ candles: 100 }),
          quota.periodStart,
        );

        throw new Error('forced rollback');
      }),
    ).rejects.toThrow('forced rollback');

    await expect(
      prisma.job.count({ where: { userId: user.id } }),
    ).resolves.toBe(0);
    await expect(
      prisma.usageLedger.count({ where: { userId: user.id } }),
    ).resolves.toBe(0);
  });

  it('rejects a duplicate ledger entry for the same job with P2002', async () => {
    const user = await createUserWithPlan('unique-ledger', 'free');
    const job = await createJob(user.id, validRequest({ candles: 100 }));
    const subscription = await prisma.subscription.findFirstOrThrow({
      where: { userId: user.id, status: SubscriptionStatus.ACTIVE },
    });

    let caught: unknown;
    try {
      await prisma.$transaction(async (tx) => {
        await metering.recordUsage(
          tx,
          user.id,
          job.id,
          validRequest({ candles: 100 }),
          subscription.currentPeriodStart,
        );
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect((caught as Prisma.PrismaClientKnownRequestError).code).toBe('P2002');

    await expect(
      prisma.usageLedger.count({ where: { userId: user.id } }),
    ).resolves.toBe(1);
  });

  it('does not count old ledger rows in the new daily/monthly windows', async () => {
    const now = new Date();
    const user = await createUserWithPlan('reset-window', 'free', now);

    await prisma.usageLedger.createMany({
      data: [
        {
          userId: user.id,
          jobId: null,
          candles: 100,
          costUnits: 1,
          periodStart: new Date(now.getTime() - 60 * DAY_IN_MS),
          createdAt: new Date(now.getTime() - DAY_IN_MS),
        },
        {
          userId: user.id,
          jobId: null,
          candles: 200,
          costUnits: 1,
          periodStart: new Date(now.getTime() - 31 * DAY_IN_MS),
          createdAt: new Date(now.getTime() - 31 * DAY_IN_MS),
        },
      ],
    });

    const usage = await metering.getUsage(user.id);

    expect(usage.daily.used).toBe(0);
    expect(usage.monthly.used).toBe(0);
    expect(usage.concurrent.used).toBe(0);
  });

  it('counts monthly usage by stored periodStart, not ledger createdAt', async () => {
    const now = new Date();
    const user = await createUserWithPlan('periodstart-column', 'free', now);
    const subscription = await prisma.subscription.findFirstOrThrow({
      where: { userId: user.id, status: SubscriptionStatus.ACTIVE },
    });

    // Stamped with the current period but created (backdated) before it:
    // monthly must count it via periodStart while daily (createdAt) must not.
    await prisma.usageLedger.create({
      data: {
        userId: user.id,
        jobId: null,
        candles: 100,
        costUnits: 1,
        periodStart: subscription.currentPeriodStart,
        createdAt: new Date(now.getTime() - 31 * DAY_IN_MS),
      },
    });

    const usage = await metering.getUsage(user.id);
    expect(usage.monthly.used).toBe(1);
    expect(usage.daily.used).toBe(0);
  });

  it('resets the monthly quota on same-plan early renewal and chains the period', async () => {
    const now = new Date();
    const plan = await createPlan('early-renewal', {
      monthlyJobQuota: 2,
      dailyJobQuota: 100,
      maxConcurrentJobs: 10,
    });
    const periodStart = new Date(now.getTime() - 10 * DAY_IN_MS);
    const user = await createUserWithPlan(
      'early-renewal',
      plan.id,
      periodStart,
    );
    const before = await prisma.subscription.findFirstOrThrow({
      where: { userId: user.id, status: SubscriptionStatus.ACTIVE },
    });

    await createJob(user.id, validRequest({ candles: 100 }));
    await createJob(user.id, validRequest({ candles: 100 }));

    await expect(
      createJob(user.id, validRequest({ candles: 100 })),
    ).rejects.toMatchObject({
      response: { code: 'QUOTA_EXCEEDED' },
    });
    expect((await metering.getUsage(user.id)).monthly.used).toBe(2);

    const renewed = await prisma.$transaction((tx) =>
      subscriptions.activatePaidPlanInTransaction(tx, user.id, plan.id, 30),
    );

    expect(renewed.id).toBe(before.id);
    expect(renewed.currentPeriodStart.getTime()).toBe(
      before.currentPeriodEnd.getTime(),
    );
    expect(renewed.currentPeriodEnd.getTime()).toBe(
      before.currentPeriodEnd.getTime() + 30 * DAY_IN_MS,
    );

    const afterRenewal = await metering.getUsage(user.id);
    expect(afterRenewal.monthly.used).toBe(0);
    expect(afterRenewal.periodStart.getTime()).toBe(
      before.currentPeriodEnd.getTime(),
    );

    const job = await createJob(user.id, validRequest({ candles: 100 }));
    const ledger = await prisma.usageLedger.findUniqueOrThrow({
      where: { jobId: job.id },
    });
    expect(ledger.periodStart.getTime()).toBe(
      before.currentPeriodEnd.getTime(),
    );
    expect((await metering.getUsage(user.id)).monthly.used).toBe(1);
  });

  it('GET /api/me/usage monthly.used resets after early renewal', async () => {
    const register = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email: uniqueEmail('usage-reset'), password: PASSWORD });
    expect(register.status).toBe(201);
    const token = register.body.accessToken as string;
    const userId = register.body.user.id as string;

    const before = await prisma.subscription.findFirstOrThrow({
      where: { userId, status: SubscriptionStatus.ACTIVE },
    });

    await prisma.usageLedger.createMany({
      data: Array.from({ length: 3 }, () => ({
        userId,
        jobId: null,
        candles: 100,
        costUnits: 1,
        periodStart: before.currentPeriodStart,
      })),
    });

    const used = await getUsage(token);
    expect(used.status).toBe(200);
    expect(used.body.monthly.used).toBe(3);

    await prisma.$transaction((tx) =>
      subscriptions.activatePaidPlanInTransaction(tx, userId, 'free', 30),
    );

    const reset = await getUsage(token);
    expect(reset.status).toBe(200);
    expect(reset.body.monthly.used).toBe(0);
    expect(new Date(reset.body.periodStart).getTime()).toBe(
      before.currentPeriodEnd.getTime(),
    );
    expect(new Date(reset.body.periodEnd).getTime()).toBe(
      before.currentPeriodEnd.getTime() + 30 * DAY_IN_MS,
    );
  });

  it('applies the same chaining semantics to admin extension', async () => {
    const now = new Date();
    const plan = await createPlan('admin-extend', {
      monthlyJobQuota: 100,
      dailyJobQuota: 100,
      maxConcurrentJobs: 10,
    });
    const user = await createUserWithPlan(
      'admin-extend',
      plan.id,
      new Date(now.getTime() - 5 * DAY_IN_MS),
    );
    const before = await prisma.subscription.findFirstOrThrow({
      where: { userId: user.id, status: SubscriptionStatus.ACTIVE },
    });

    await createJob(user.id, validRequest({ candles: 100 }));
    expect((await metering.getUsage(user.id)).monthly.used).toBe(1);

    const newEnd = new Date(before.currentPeriodEnd.getTime() + 30 * DAY_IN_MS);
    const extended = await prisma.$transaction((tx) =>
      subscriptions.extendForAdmin(tx, before.id, newEnd),
    );

    expect(extended.id).toBe(before.id);
    expect(extended.currentPeriodStart.getTime()).toBe(
      before.currentPeriodEnd.getTime(),
    );
    expect(extended.currentPeriodEnd.getTime()).toBe(newEnd.getTime());
    expect((await metering.getUsage(user.id)).monthly.used).toBe(0);

    const job = await createJob(user.id, validRequest({ candles: 100 }));
    const ledger = await prisma.usageLedger.findUniqueOrThrow({
      where: { jobId: job.id },
    });
    expect(ledger.periodStart.getTime()).toBe(
      before.currentPeriodEnd.getTime(),
    );
    expect((await metering.getUsage(user.id)).monthly.used).toBe(1);
  });

  it('creates a distinct new period after expiry instead of chaining', async () => {
    const now = new Date();
    const plan = await createPlan('after-expiry', {
      monthlyJobQuota: 100,
      dailyJobQuota: 100,
      maxConcurrentJobs: 10,
    });
    const oldStart = new Date(now.getTime() - 40 * DAY_IN_MS);
    const user = await createUserWithPlan('after-expiry', plan.id, oldStart);
    const expired = await prisma.subscription.findFirstOrThrow({
      where: { userId: user.id, status: SubscriptionStatus.ACTIVE },
    });

    await prisma.usageLedger.create({
      data: {
        userId: user.id,
        jobId: null,
        candles: 100,
        costUnits: 1,
        periodStart: expired.currentPeriodStart,
      },
    });

    const renewStartedAt = Date.now();
    const created = await prisma.$transaction((tx) =>
      subscriptions.activatePaidPlanInTransaction(tx, user.id, plan.id, 30),
    );
    const renewFinishedAt = Date.now();

    expect(created.id).not.toBe(expired.id);
    expect(created.currentPeriodStart.getTime()).toBeGreaterThanOrEqual(
      renewStartedAt,
    );
    expect(created.currentPeriodStart.getTime()).toBeLessThanOrEqual(
      renewFinishedAt,
    );
    expect(created.currentPeriodStart.getTime()).not.toBe(
      expired.currentPeriodEnd.getTime(),
    );
    expect(
      created.currentPeriodEnd.getTime() - created.currentPeriodStart.getTime(),
    ).toBe(30 * DAY_IN_MS);

    const oldRow = await prisma.subscription.findUniqueOrThrow({
      where: { id: expired.id },
    });
    expect(oldRow.status).toBe(SubscriptionStatus.EXPIRED);
    expect((await metering.getUsage(user.id)).monthly.used).toBe(0);
  });
});
