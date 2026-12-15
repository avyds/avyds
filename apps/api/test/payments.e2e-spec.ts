import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PaymentStatus, SubscriptionStatus } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';
import { PAYMENT_PROVIDER } from '../src/modules/payments/payment-provider';

const TEST_EMAIL_PREFIX = 't70-';
const PASSWORD = 'CorrectHorse123!';
const WEB_URL = 'http://localhost:3000';

describe('Zarinpal payments (e2e, real Postgres)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessToken: string;
  let userId: string;

  let authorityCounter = 0;
  const initiate = jest.fn();
  const verify = jest.fn();

  const email = `${TEST_EMAIL_PREFIX}${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}@example.com`;

  async function checkout(planId = 'pro') {
    return request(app.getHttpServer())
      .post('/api/payments/checkout')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ planId });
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
      .overrideProvider(PAYMENT_PROVIDER)
      .useValue({
        name: 'zarinpal',
        configured: true,
        initiate,
        verify,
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

    const register = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password: PASSWORD });

    expect(register.status).toBe(201);
    accessToken = register.body.accessToken as string;
    userId = register.body.user.id as string;
  });

  beforeEach(async () => {
    await prisma.subscription.updateMany({
      where: { userId, status: SubscriptionStatus.ACTIVE },
      data: { status: SubscriptionStatus.CANCELED },
    });

    initiate.mockReset();
    verify.mockReset();

    initiate.mockImplementation(() => {
      authorityCounter += 1;

      return Promise.resolve({
        authority: `S${String(authorityCounter).padStart(35, '0')}`,
        redirectUrl: `https://sandbox.zarinpal.com/pg/StartPay/S${String(
          authorityCounter,
        ).padStart(35, '0')}`,
      });
    });
    verify.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        code: 100,
        refId: `ref-${authorityCounter}`,
      }),
    );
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

  it('creates a pending Toman payment and returns the sandbox redirect', async () => {
    const response = await checkout();

    expect(response.status).toBe(201);
    expect(response.body.payment).toMatchObject({
      status: PaymentStatus.PENDING,
      amountToman: 190000,
      currency: 'IRT',
      redirectUrl: expect.stringContaining(
        'https://sandbox.zarinpal.com/pg/StartPay/S',
      ),
    });

    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: response.body.payment.id as string },
    });

    expect(payment).toMatchObject({
      planId: 'pro',
      provider: 'zarinpal',
      amountToman: 190000,
      currency: 'IRT',
      status: PaymentStatus.PENDING,
      refId: null,
    });
    expect(payment.authority).toMatch(/^S\d+$/);
    expect(initiate).toHaveBeenCalledWith(
      expect.objectContaining({
        amountToman: 190000,
        callbackUrl: 'http://localhost:3001/api/payments/callback',
        orderId: payment.id,
      }),
    );
  });

  it('verifies the callback, activates Pro once, and redirects to the web app', async () => {
    const checkoutResponse = await checkout();
    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: checkoutResponse.body.payment.id as string },
    });

    const callback = await request(app.getHttpServer())
      .get('/api/payments/callback')
      .query({ Authority: payment.authority, Status: 'OK' });

    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe(
      `${WEB_URL}/plans?payment=success&ref=ref-${authorityCounter}`,
    );
    expect(verify).toHaveBeenCalledWith({
      authority: payment.authority,
      amountToman: 190000,
    });

    const paid = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(paid).toMatchObject({
      status: PaymentStatus.PAID,
      refId: `ref-${authorityCounter}`,
    });
    expect(paid.paidAt).not.toBeNull();

    const active = await prisma.subscription.findMany({
      where: { userId: paid.userId, status: SubscriptionStatus.ACTIVE },
      include: { plan: true },
    });
    expect(active).toHaveLength(1);
    expect(active[0]?.planId).toBe('pro');

    const receipt = await request(app.getHttpServer())
      .get(`/api/payments/${payment.id}`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(receipt.status).toBe(200);
    expect(receipt.body.payment).toMatchObject({
      id: payment.id,
      status: PaymentStatus.PAID,
      refId: `ref-${authorityCounter}`,
      amountToman: 190000,
      currency: 'IRT',
      plan: { id: 'pro', priceToman: 190000, currency: 'IRT' },
    });
  });

  it('is idempotent when the callback is replayed', async () => {
    const checkoutResponse = await checkout();
    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: checkoutResponse.body.payment.id as string },
    });

    await request(app.getHttpServer())
      .get('/api/payments/callback')
      .query({ Authority: payment.authority, Status: 'OK' });

    const replay = await request(app.getHttpServer())
      .get('/api/payments/callback')
      .query({ Authority: payment.authority, Status: 'OK' });

    expect(replay.status).toBe(302);
    expect(replay.headers.location).toBe(
      `${WEB_URL}/plans?payment=success&ref=ref-${authorityCounter}`,
    );
    expect(verify).toHaveBeenCalledTimes(1);

    const active = await prisma.subscription.findMany({
      where: { userId: payment.userId, status: SubscriptionStatus.ACTIVE },
    });

    expect(active).toHaveLength(1);
  });

  it('renews the same active plan by extending the period exactly once', async () => {
    const firstCheckout = await checkout();
    const firstPayment = await prisma.payment.findUniqueOrThrow({
      where: { id: firstCheckout.body.payment.id as string },
    });

    await request(app.getHttpServer())
      .get('/api/payments/callback')
      .query({ Authority: firstPayment.authority, Status: 'OK' });

    const firstActive = await prisma.subscription.findFirstOrThrow({
      where: { userId, status: SubscriptionStatus.ACTIVE },
    });
    const firstEnd = firstActive.currentPeriodEnd.getTime();

    const renewalCheckout = await checkout();
    expect(renewalCheckout.status).toBe(201);

    const renewalPayment = await prisma.payment.findUniqueOrThrow({
      where: { id: renewalCheckout.body.payment.id as string },
    });

    const renewalCallback = await request(app.getHttpServer())
      .get('/api/payments/callback')
      .query({ Authority: renewalPayment.authority, Status: 'OK' });

    expect(renewalCallback.status).toBe(302);
    expect(renewalCallback.headers.location).toContain('payment=success');

    const active = await prisma.subscription.findMany({
      where: { userId, status: SubscriptionStatus.ACTIVE },
    });
    expect(active).toHaveLength(1);
    expect(active[0]?.id).toBe(firstActive.id);
    expect(active[0]?.currentPeriodEnd.getTime()).toBeGreaterThanOrEqual(
      firstEnd + 29 * 24 * 60 * 60 * 1000,
    );

    const paidRenewal = await prisma.payment.findUniqueOrThrow({
      where: { id: renewalPayment.id },
    });
    expect(paidRenewal.status).toBe(PaymentStatus.PAID);
    expect(paidRenewal.subscriptionId).toBe(firstActive.id);

    await request(app.getHttpServer())
      .get('/api/payments/callback')
      .query({ Authority: renewalPayment.authority, Status: 'OK' });

    const afterReplay = await prisma.subscription.findUniqueOrThrow({
      where: { id: firstActive.id },
    });
    expect(afterReplay.currentPeriodEnd.getTime()).toBe(
      active[0]?.currentPeriodEnd.getTime(),
    );
  });

  it('extends the period exactly once under five parallel callbacks for one Authority', async () => {
    const DAY_MS = 24 * 60 * 60 * 1000;
    const checkoutResponse = await checkout();
    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: checkoutResponse.body.payment.id as string },
    });

    const before = Date.now();
    const callbacks = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app.getHttpServer())
          .get('/api/payments/callback')
          .query({ Authority: payment.authority, Status: 'OK' }),
      ),
    );

    for (const callback of callbacks) {
      expect(callback.status).toBe(302);
      expect(callback.headers.location).toContain('payment=success');
    }

    const active = await prisma.subscription.findMany({
      where: { userId, status: SubscriptionStatus.ACTIVE },
    });
    expect(active).toHaveLength(1);
    expect(active[0]?.planId).toBe('pro');

    // One payment grants one 30-day period: without per-payment
    // serialization each concurrent callback would add another 30 days.
    const firstEnd = active[0]?.currentPeriodEnd.getTime() ?? 0;
    expect(firstEnd).toBeGreaterThan(before + 29 * DAY_MS);
    expect(firstEnd).toBeLessThan(before + 31 * DAY_MS);

    const paid = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(paid.status).toBe(PaymentStatus.PAID);
    expect(paid.subscriptionId).toBe(active[0]?.id);

    // A sequential replay still succeeds without re-extending.
    const replay = await request(app.getHttpServer())
      .get('/api/payments/callback')
      .query({ Authority: payment.authority, Status: 'OK' });

    expect(replay.status).toBe(302);
    expect(replay.headers.location).toContain('payment=success');

    const afterReplay = await prisma.subscription.findFirstOrThrow({
      where: { userId, status: SubscriptionStatus.ACTIVE },
    });
    expect(afterReplay.currentPeriodEnd.getTime()).toBe(firstEnd);

    // A second, distinct payment for the same plan extends again by 30 days.
    const renewalCheckout = await checkout();
    const renewalPayment = await prisma.payment.findUniqueOrThrow({
      where: { id: renewalCheckout.body.payment.id as string },
    });

    await request(app.getHttpServer())
      .get('/api/payments/callback')
      .query({ Authority: renewalPayment.authority, Status: 'OK' });

    const renewed = await prisma.subscription.findFirstOrThrow({
      where: { userId, status: SubscriptionStatus.ACTIVE },
    });
    expect(renewed.id).toBe(active[0]?.id);
    expect(renewed.currentPeriodEnd.getTime()).toBeGreaterThanOrEqual(
      firstEnd + 29 * DAY_MS,
    );
    expect(renewed.currentPeriodEnd.getTime()).toBeLessThanOrEqual(
      firstEnd + 31 * DAY_MS,
    );
  });

  it('marks a NOK callback canceled without activating a plan', async () => {
    const checkoutResponse = await checkout();
    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: checkoutResponse.body.payment.id as string },
    });

    const callback = await request(app.getHttpServer())
      .get('/api/payments/callback')
      .query({ Authority: payment.authority, Status: 'NOK' });

    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe(`${WEB_URL}/plans?payment=canceled`);

    const canceled = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(canceled.status).toBe(PaymentStatus.CANCELED);
    expect(verify).not.toHaveBeenCalled();
  });

  it('redirects invalid authorities to the generic failure state', async () => {
    const callback = await request(app.getHttpServer())
      .get('/api/payments/callback')
      .query({ Authority: 'S-does-not-exist', Status: 'OK' });

    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe(`${WEB_URL}/plans?payment=invalid`);
  });

  it('does not expose another user payment receipt', async () => {
    const checkoutResponse = await checkout();
    const paymentId = checkoutResponse.body.payment.id as string;
    const otherEmail = `${TEST_EMAIL_PREFIX}other-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}@example.com`;
    const register = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email: otherEmail, password: PASSWORD });

    expect(register.status).toBe(201);

    const response = await request(app.getHttpServer())
      .get(`/api/payments/${paymentId}`)
      .set('Authorization', `Bearer ${register.body.accessToken as string}`);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('rejects checkout for the free plan and for unauthenticated users', async () => {
    const free = await checkout('free');
    expect(free.status).toBe(422);
    expect(free.body.error.code).toBe('PLAN_NOT_PAYABLE');

    const anonymous = await request(app.getHttpServer())
      .post('/api/payments/checkout')
      .send({ planId: 'pro' });

    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe('UNAUTHORIZED');
  });
});
