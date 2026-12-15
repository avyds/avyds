import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SubscriptionStatus } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';
import { REFRESH_TOKEN_COOKIE } from '../src/modules/auth/auth.constants';

const TEST_EMAIL_PREFIX = 't23-';
const PASSWORD = 'CorrectHorse123!';
const DAY_IN_MS = 24 * 60 * 60 * 1000;

interface PlanSummaryBody {
  id: string;
  name: string;
  monthlyJobQuota: number;
  dailyJobQuota: number;
  maxCandles: number;
  maxConcurrentJobs: number;
  allowedAnalyses: string[];
  allowedMethods: string[];
  priceToman: number;
  currency: string;
}

interface SubscriptionBody {
  id: string;
  status: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  plan: PlanSummaryBody;
}

function getRefreshToken(setCookies: unknown): string | undefined {
  const cookieHeaders = Array.isArray(setCookies)
    ? setCookies.filter((item): item is string => typeof item === 'string')
    : typeof setCookies === 'string'
      ? [setCookies]
      : [];
  const prefix = `${REFRESH_TOKEN_COOKIE}=`;
  const cookie = cookieHeaders.find((item) => item.startsWith(prefix));

  return cookie?.split(';', 1)[0]?.slice(prefix.length);
}

describe('Plans and subscriptions (e2e, real Postgres)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const email = `${TEST_EMAIL_PREFIX}${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}@example.com`;

  let userId: string;
  let accessToken: string;
  let refreshToken: string | undefined;
  let initialSubscriptionId: string;
  let expiredSubscriptionId: string;

  const responseBodies: unknown[] = [];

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

    await prisma.user.deleteMany({
      where: { email: { startsWith: TEST_EMAIL_PREFIX } },
    });
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.user.deleteMany({
        where: { email: { startsWith: TEST_EMAIL_PREFIX } },
      });
    }

    if (app) {
      await app.close();
    }
  });

  it('GET /api/plans is public and returns the seeded free and pro plans', async () => {
    const response = await request(app.getHttpServer()).get('/api/plans');

    responseBodies.push(response.body);

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body.plans)).toBe(true);

    const plans = response.body.plans as PlanSummaryBody[];
    const free = plans.find((plan) => plan.id === 'free');
    const pro = plans.find((plan) => plan.id === 'pro');

    expect(free).toEqual({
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
    });
    expect(pro).toEqual(
      expect.objectContaining({
        id: 'pro',
        priceToman: 190000,
        currency: 'IRT',
      }),
    );

    const planIds = plans.map((plan) => plan.id);
    expect(planIds.indexOf('free')).toBeLessThan(planIds.indexOf('pro'));

    for (const plan of plans) {
      expect(plan).not.toHaveProperty('isActive');
      expect(plan).not.toHaveProperty('createdAt');
    }
  });

  it('registers a user and issues an access token', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password: PASSWORD });

    responseBodies.push(response.body);

    expect(response.status).toBe(201);
    expect(response.body.user.email).toBe(email);
    expect(response.body.accessToken).toEqual(expect.any(String));

    userId = response.body.user.id;
    accessToken = response.body.accessToken;
    refreshToken = getRefreshToken(response.headers['set-cookie']);

    expect(userId).toEqual(expect.any(String));
    expect(refreshToken).toEqual(expect.any(String));
  });

  it('GET /api/me returns the user with an active free subscription period', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/me')
      .set('Authorization', `Bearer ${accessToken}`);

    responseBodies.push(response.body);

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({
      id: userId,
      email,
    });

    const subscription = response.body.subscription as SubscriptionBody;

    expect(subscription).toMatchObject({
      id: expect.any(String),
      status: SubscriptionStatus.ACTIVE,
      plan: expect.objectContaining({
        id: 'free',
        priceToman: 0,
      }),
    });
    expect(subscription).not.toHaveProperty('userId');
    expect(subscription).not.toHaveProperty('planId');

    const periodStart = new Date(subscription.currentPeriodStart);
    const periodEnd = new Date(subscription.currentPeriodEnd);

    expect(Number.isNaN(periodStart.getTime())).toBe(false);
    expect(Number.isNaN(periodEnd.getTime())).toBe(false);
    expect(periodEnd.getTime() - periodStart.getTime()).toBe(30 * DAY_IN_MS);

    initialSubscriptionId = subscription.id;
  });

  it('stores exactly one ACTIVE subscription for the registered user', async () => {
    const active = await prisma.subscription.findMany({
      where: { userId, status: SubscriptionStatus.ACTIVE },
    });

    expect(active).toHaveLength(1);
    expect(active[0]?.planId).toBe('free');
    expect(active[0]?.id).toBe(initialSubscriptionId);
  });

  it('POST /api/subscriptions {planId:free} keeps the same active subscription', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ planId: 'free' });

    responseBodies.push(response.body);

    expect(response.status).toBe(200);
    expect(response.body.subscription).toMatchObject({
      id: initialSubscriptionId,
      status: SubscriptionStatus.ACTIVE,
      plan: expect.objectContaining({ id: 'free' }),
    });

    const active = await prisma.subscription.findMany({
      where: { userId, status: SubscriptionStatus.ACTIVE },
    });
    expect(active).toHaveLength(1);
  });

  it('POST /api/subscriptions {planId:pro} returns 501 when billing is disabled', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ planId: 'pro' });

    responseBodies.push(response.body);

    expect(response.status).toBe(501);
    expect(response.body.error.code).toBe('PAYMENT_PROVIDER_NOT_CONFIGURED');
    expect(response.body.subscription).toBeUndefined();
  });

  it('keeps the active subscription on free after a rejected paid activation', async () => {
    const active = await prisma.subscription.findMany({
      where: { userId, status: SubscriptionStatus.ACTIVE },
      include: { plan: true },
    });

    expect(active).toHaveLength(1);
    expect(active[0]?.id).toBe(initialSubscriptionId);
    expect(active[0]?.planId).toBe('free');
    expect(active[0]?.plan.isActive).toBe(true);
  });

  it('POST /api/subscriptions with an unknown plan returns 404 NOT_FOUND', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ planId: 'missing' });

    responseBodies.push(response.body);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.body.error.message).toBe('plan not found');
  });

  it('POST /api/subscriptions without a token returns 401', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/subscriptions')
      .send({ planId: 'free' });

    responseBodies.push(response.body);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('falls back to a fresh free subscription when the active period expired', async () => {
    expiredSubscriptionId = initialSubscriptionId;

    await prisma.subscription.update({
      where: { id: expiredSubscriptionId },
      data: {
        currentPeriodStart: new Date(Date.now() - 31 * DAY_IN_MS),
        currentPeriodEnd: new Date(Date.now() - DAY_IN_MS),
      },
    });

    const response = await request(app.getHttpServer())
      .get('/api/me')
      .set('Authorization', `Bearer ${accessToken}`);

    responseBodies.push(response.body);

    expect(response.status).toBe(200);

    const subscription = response.body.subscription as SubscriptionBody;

    expect(subscription.id).not.toBe(expiredSubscriptionId);
    expect(subscription.status).toBe(SubscriptionStatus.ACTIVE);
    expect(subscription.plan.id).toBe('free');
    expect(new Date(subscription.currentPeriodEnd).getTime()).toBeGreaterThan(
      Date.now(),
    );
    expect(
      new Date(subscription.currentPeriodEnd).getTime() -
        new Date(subscription.currentPeriodStart).getTime(),
    ).toBe(30 * DAY_IN_MS);

    const expired = await prisma.subscription.findUnique({
      where: { id: expiredSubscriptionId },
    });
    expect(expired?.status).toBe(SubscriptionStatus.EXPIRED);

    const active = await prisma.subscription.findMany({
      where: { userId, status: SubscriptionStatus.ACTIVE },
    });
    expect(active).toHaveLength(1);
    expect(active[0]?.id).toBe(subscription.id);
    expect(active[0]?.planId).toBe('free');
  });

  it('never exposes password hashes, refresh tokens, or token hashes', () => {
    const serialized = JSON.stringify(responseBodies);

    for (const sensitive of [
      PASSWORD,
      refreshToken ?? 'missing-refresh-token',
      'passwordHash',
      'password_hash',
      'refreshToken',
      'refresh_token',
      'tokenHash',
      'token_hash',
    ]) {
      expect(serialized).not.toContain(sensitive);
    }
  });
});
