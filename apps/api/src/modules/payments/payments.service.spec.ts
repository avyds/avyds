import { HttpException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { PaymentStatus, type Payment, type Plan } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { PaymentsService } from './payments.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PAYMENT_ID = '22222222-2222-4222-8222-222222222222';
const AUTHORITY = 'S00000000000000000000000000000000001';
const CALLBACK_URL = 'https://example.com/api/payments/callback';
const WEB_URL = 'https://example.com';

function makePlan(overrides: Partial<Plan> = {}): Plan {
  return {
    id: 'pro',
    name: 'Pro',
    monthlyJobQuota: 500,
    dailyJobQuota: 50,
    maxCandles: 5000,
    maxConcurrentJobs: 5,
    allowedAnalyses: ['technical', 'fundamental', 'candle', 'indicator'],
    allowedMethods: ['ml', 'dl'],
    priceToman: 190000,
    currency: 'IRT',
    isActive: true,
    createdAt: new Date('2026-11-17T00:00:00Z'),
    updatedAt: new Date('2026-11-17T00:00:00Z'),
    ...overrides,
  };
}

function makePayment(overrides: Partial<Payment> = {}): Payment {
  return {
    id: PAYMENT_ID,
    userId: USER_ID,
    planId: 'pro',
    planName: 'Pro',
    subscriptionId: null,
    provider: 'zarinpal',
    authority: AUTHORITY,
    refId: null,
    amountToman: 190000,
    currency: 'IRT',
    status: PaymentStatus.PENDING,
    paidAt: null,
    refundedAt: null,
    refundReason: null,
    createdAt: new Date('2026-11-17T10:00:00Z'),
    updatedAt: new Date('2026-11-17T10:00:00Z'),
    ...overrides,
  };
}

interface TxMock {
  $queryRaw: jest.Mock;
  payment: {
    updateMany: jest.Mock;
    update: jest.Mock;
    findUnique: jest.Mock;
  };
  subscription: { findUnique: jest.Mock };
}

interface PrismaMock {
  payment: {
    create: jest.Mock;
    update: jest.Mock;
    findUnique: jest.Mock;
    findFirst: jest.Mock;
    updateMany: jest.Mock;
  };
  subscription: { findFirst: jest.Mock };
  $transaction: jest.Mock;
}

interface ProviderMock {
  name: string;
  configured: boolean;
  initiate: jest.Mock;
  verify: jest.Mock;
}

async function captureHttpError(
  promise: Promise<unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    const httpError = error as HttpException;

    return {
      status: httpError.getStatus(),
      body: httpError.getResponse() as Record<string, unknown>,
    };
  }

  throw new Error('expected promise to reject');
}

describe('PaymentsService', () => {
  let tx: TxMock;
  let prisma: PrismaMock;
  let plansService: { getById: jest.Mock; toSummary: jest.Mock };
  let subscriptionsService: {
    activatePaidPlanInTransaction: jest.Mock;
  };
  let provider: ProviderMock;
  let service: PaymentsService;

  beforeEach(() => {
    tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: PAYMENT_ID }]),
      payment: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn().mockResolvedValue({
          id: PAYMENT_ID,
          userId: USER_ID,
          planId: 'pro',
          status: PaymentStatus.PAID,
          subscriptionId: null,
          refId: '201',
        }),
      },
      subscription: {
        findUnique: jest.fn().mockResolvedValue({ id: 'subscription-1' }),
      },
    };

    prisma = {
      payment: {
        create: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      subscription: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback: (client: TxMock) => unknown) =>
        Promise.resolve(callback(tx)),
      ),
    };

    plansService = {
      getById: jest.fn(),
      toSummary: jest.fn((plan: Plan) => ({
        id: plan.id,
        name: plan.name,
        monthlyJobQuota: plan.monthlyJobQuota,
        dailyJobQuota: plan.dailyJobQuota,
        maxCandles: plan.maxCandles,
        maxConcurrentJobs: plan.maxConcurrentJobs,
        allowedAnalyses: plan.allowedAnalyses,
        allowedMethods: plan.allowedMethods,
        priceToman: plan.priceToman,
        currency: plan.currency,
      })),
    };

    subscriptionsService = {
      activatePaidPlanInTransaction: jest
        .fn()
        .mockResolvedValue({ id: 'subscription-1' }),
    };

    provider = {
      name: 'zarinpal',
      configured: true,
      initiate: jest.fn().mockResolvedValue({
        authority: AUTHORITY,
        redirectUrl: `https://sandbox.zarinpal.com/pg/StartPay/${AUTHORITY}`,
      }),
      verify: jest.fn().mockResolvedValue({
        ok: true,
        code: 100,
        refId: '201',
      }),
    };

    const config = {
      getOrThrow: (key: string) => {
        if (key === 'ZARINPAL_CALLBACK_URL') {
          return CALLBACK_URL;
        }

        if (key === 'WEB_PUBLIC_URL') {
          return WEB_URL;
        }

        throw new Error(`unexpected config key ${key}`);
      },
    };

    service = new PaymentsService(
      prisma as unknown as PrismaService,
      plansService as unknown as PlansService,
      subscriptionsService as unknown as SubscriptionsService,
      provider,
      config as unknown as ConfigService,
    );
  });

  describe('createCheckout', () => {
    it('rejects checkout when the provider is not configured', async () => {
      provider.configured = false;

      const error = await captureHttpError(
        service.createCheckout(USER_ID, 'pro'),
      );

      expect(error.status).toBe(501);
      expect(error.body).toMatchObject({
        code: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
      });
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('rejects a missing plan with 404', async () => {
      plansService.getById.mockResolvedValue(null);

      const error = await captureHttpError(
        service.createCheckout(USER_ID, 'missing'),
      );

      expect(error.status).toBe(404);
      expect(error.body).toMatchObject({ code: 'NOT_FOUND' });
    });

    it('rejects a free plan as not payable', async () => {
      plansService.getById.mockResolvedValue(
        makePlan({ id: 'free', name: 'Free', priceToman: 0 }),
      );

      const error = await captureHttpError(
        service.createCheckout(USER_ID, 'free'),
      );

      expect(error.status).toBe(422);
      expect(error.body).toMatchObject({ code: 'PLAN_NOT_PAYABLE' });
    });

    it('rejects an active plan that is not priced in Toman', async () => {
      plansService.getById.mockResolvedValue(
        makePlan({ currency: 'USD', priceToman: 1900 }),
      );

      const error = await captureHttpError(
        service.createCheckout(USER_ID, 'pro'),
      );

      expect(error.status).toBe(422);
      expect(error.body).toMatchObject({ code: 'PLAN_NOT_PAYABLE' });
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('allows a checkout for the same active paid plan as a renewal', async () => {
      plansService.getById.mockResolvedValue(makePlan());
      prisma.payment.create.mockResolvedValue(makePayment({ authority: null }));

      await expect(
        service.createCheckout(USER_ID, 'pro'),
      ).resolves.toMatchObject({
        payment: { status: PaymentStatus.PENDING, amountToman: 190000 },
      });

      expect(prisma.payment.create).toHaveBeenCalled();
    });

    it('creates a pending payment and returns the provider redirect', async () => {
      const payment = makePayment({ authority: null });

      plansService.getById.mockResolvedValue(makePlan());
      prisma.payment.create.mockResolvedValue(payment);

      await expect(
        service.createCheckout(USER_ID, 'pro', 'user@example.com'),
      ).resolves.toEqual({
        payment: {
          id: PAYMENT_ID,
          status: PaymentStatus.PENDING,
          amountToman: 190000,
          currency: 'IRT',
          redirectUrl: `https://sandbox.zarinpal.com/pg/StartPay/${AUTHORITY}`,
        },
      });

      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: {
          userId: USER_ID,
          planId: 'pro',
          status: PaymentStatus.PENDING,
        },
        data: { status: PaymentStatus.FAILED },
      });
      expect(prisma.payment.create).toHaveBeenCalledWith({
        data: {
          userId: USER_ID,
          planId: 'pro',
          planName: 'Pro',
          provider: 'zarinpal',
          amountToman: 190000,
          currency: 'IRT',
          status: PaymentStatus.PENDING,
        },
      });
      expect(provider.initiate).toHaveBeenCalledWith({
        amountToman: 190000,
        description: 'خرید پلن Pro',
        callbackUrl: CALLBACK_URL,
        orderId: PAYMENT_ID,
        email: 'user@example.com',
      });
      expect(prisma.payment.update).toHaveBeenCalledWith({
        where: { id: PAYMENT_ID },
        data: { authority: AUTHORITY },
      });
    });

    it('marks the payment failed when the provider rejects the request', async () => {
      plansService.getById.mockResolvedValue(makePlan());
      prisma.payment.create.mockResolvedValue(makePayment({ authority: null }));
      provider.initiate.mockRejectedValue(new Error('provider down'));

      const error = await captureHttpError(
        service.createCheckout(USER_ID, 'pro'),
      );

      expect(error.status).toBe(502);
      expect(error.body).toMatchObject({ code: 'PAYMENT_PROVIDER_ERROR' });
      expect(prisma.payment.update).toHaveBeenCalledWith({
        where: { id: PAYMENT_ID },
        data: { status: PaymentStatus.FAILED },
      });
    });
  });

  describe('handleCallback', () => {
    it.each([undefined, '', '   '])(
      'returns invalid for a missing authority: %s',
      async (authority) => {
        await expect(service.handleCallback(authority, 'OK')).resolves.toEqual({
          outcome: 'invalid',
        });
        expect(prisma.payment.findUnique).not.toHaveBeenCalled();
      },
    );

    it('returns invalid for an oversized authority without a lookup', async () => {
      await expect(
        service.handleCallback('S'.repeat(65), 'OK'),
      ).resolves.toEqual({ outcome: 'invalid' });
      expect(prisma.payment.findUnique).not.toHaveBeenCalled();
    });

    it('returns invalid for an unknown authority', async () => {
      prisma.payment.findUnique.mockResolvedValue(null);

      await expect(service.handleCallback(AUTHORITY, 'OK')).resolves.toEqual({
        outcome: 'invalid',
      });
    });

    it('returns success for an already-paid payment without verifying again', async () => {
      prisma.payment.findUnique.mockResolvedValue(
        makePayment({
          status: PaymentStatus.PAID,
          refId: '201',
          subscriptionId: 'subscription-1',
        }),
      );

      await expect(service.handleCallback(AUTHORITY, 'OK')).resolves.toEqual({
        outcome: 'success',
        refId: '201',
      });
      expect(provider.verify).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('marks a PENDING payment canceled when Zarinpal returns NOK', async () => {
      prisma.payment.findUnique.mockResolvedValue(makePayment());

      await expect(service.handleCallback(AUTHORITY, 'NOK')).resolves.toEqual({
        outcome: 'canceled',
      });
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { id: PAYMENT_ID, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.CANCELED },
      });
      expect(provider.verify).not.toHaveBeenCalled();
    });

    it('does not turn an already-FAILED payment into CANCELED on NOK', async () => {
      prisma.payment.findUnique.mockResolvedValue(
        makePayment({ status: PaymentStatus.FAILED }),
      );

      await expect(service.handleCallback(AUTHORITY, 'NOK')).resolves.toEqual({
        outcome: 'failed',
      });
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
    });

    it('marks the payment failed when verification is rejected', async () => {
      prisma.payment.findUnique.mockResolvedValue(makePayment());
      provider.verify.mockResolvedValue({
        ok: false,
        code: -51,
        refId: null,
      });

      await expect(service.handleCallback(AUTHORITY, 'OK')).resolves.toEqual({
        outcome: 'failed',
      });
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: {
          id: PAYMENT_ID,
          status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] },
        },
        data: { status: PaymentStatus.FAILED },
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('marks the payment failed on a provider network error', async () => {
      prisma.payment.findUnique.mockResolvedValue(makePayment());
      provider.verify.mockRejectedValue(new Error('socket hang up'));

      await expect(service.handleCallback(AUTHORITY, 'OK')).resolves.toEqual({
        outcome: 'failed',
      });
      expect(prisma.payment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: PaymentStatus.FAILED },
        }),
      );
    });

    it('marks PAID and activates the plan exactly once after verification', async () => {
      prisma.payment.findUnique.mockResolvedValue(makePayment());

      await expect(service.handleCallback(AUTHORITY, 'OK')).resolves.toEqual({
        outcome: 'success',
        refId: '201',
      });

      expect(provider.verify).toHaveBeenCalledWith({
        authority: AUTHORITY,
        amountToman: 190000,
      });
      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: {
          id: PAYMENT_ID,
          status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] },
        },
        data: expect.objectContaining({
          status: PaymentStatus.PAID,
          refId: '201',
          paidAt: expect.any(Date),
        }),
      });
      expect(
        subscriptionsService.activatePaidPlanInTransaction,
      ).toHaveBeenCalledWith(tx, USER_ID, 'pro', 30);
      expect(tx.payment.update).toHaveBeenCalledWith({
        where: { id: PAYMENT_ID },
        data: { subscriptionId: 'subscription-1' },
      });
    });

    it('does not activate twice for a concurrent duplicate callback', async () => {
      prisma.payment.findUnique.mockResolvedValue(makePayment());
      tx.payment.updateMany.mockResolvedValue({ count: 0 });
      tx.payment.findUnique.mockResolvedValue({
        id: PAYMENT_ID,
        userId: USER_ID,
        planId: 'pro',
        status: PaymentStatus.PAID,
        subscriptionId: 'subscription-1',
        refId: '201',
      });

      await expect(service.handleCallback(AUTHORITY, 'OK')).resolves.toEqual({
        outcome: 'success',
        refId: '201',
      });
      expect(
        subscriptionsService.activatePaidPlanInTransaction,
      ).not.toHaveBeenCalled();
      // Activation re-reads the payment only after taking its row lock, so
      // the loser of the race observes the winner's subscriptionId.
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        tx.payment.findUnique.mock.invocationCallOrder.at(-1) ?? 0,
      );
    });

    it('locks the payment row before activating a PAID payment that was never linked', async () => {
      prisma.payment.findUnique.mockResolvedValue(
        makePayment({
          status: PaymentStatus.PAID,
          refId: '201',
          subscriptionId: null,
        }),
      );

      await expect(service.handleCallback(AUTHORITY, 'OK')).resolves.toEqual({
        outcome: 'success',
        refId: '201',
      });

      expect(provider.verify).not.toHaveBeenCalled();
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);

      const [strings, ...values] = tx.$queryRaw.mock.calls[0] as [
        TemplateStringsArray,
        ...unknown[],
      ];
      expect(strings.join('')).toContain('"payments"');
      expect(strings.join('')).toContain('FOR UPDATE');
      expect(values).toEqual([PAYMENT_ID]);
      expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        tx.payment.findUnique.mock.invocationCallOrder[0] ?? 0,
      );
      expect(
        subscriptionsService.activatePaidPlanInTransaction,
      ).toHaveBeenCalledTimes(1);
      expect(tx.payment.update).toHaveBeenCalledWith({
        where: { id: PAYMENT_ID },
        data: { subscriptionId: 'subscription-1' },
      });
    });

    it('extends exactly once under five parallel callbacks and again for a second payment', async () => {
      // Stateful fake: the payment row is shared mutable state and the
      // activation transaction's SELECT ... FOR UPDATE is a FIFO mutex, so
      // a concurrent loser only re-reads subscriptionId after the winner
      // commits — exactly like Postgres row locking. Without the lock in
      // activatePaidPayment, all five callbacks would read null and each
      // would call activatePaidPlanInTransaction.
      const state = {
        status: PaymentStatus.PENDING as PaymentStatus,
        subscriptionId: null as string | null,
        refId: null as string | null,
      };
      let nextSubscriptionId = 'subscription-1';
      let lockAcquisitions = 0;

      let lockTail: Promise<void> = Promise.resolve();
      const acquirePaymentLock = (): Promise<() => void> => {
        let release: () => void = () => undefined;
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        const acquired = lockTail.then(() => release);
        lockTail = lockTail.then(() => held);
        return acquired;
      };

      const makeTx = (): { tx: TxMock; releaseLock: () => void } => {
        let releaseLock: (() => void) | null = null;
        const tx: TxMock = {
          $queryRaw: jest.fn(async () => {
            lockAcquisitions += 1;
            releaseLock = await acquirePaymentLock();
            return [{ id: PAYMENT_ID }];
          }),
          payment: {
            updateMany: jest.fn(
              (args: {
                where: {
                  status?: PaymentStatus | { in: PaymentStatus[] };
                };
                data: {
                  status?: PaymentStatus;
                  refId?: string | null;
                };
              }) => {
                const wanted = args.where.status;
                const allowed = wanted
                  ? typeof wanted === 'object'
                    ? wanted.in
                    : [wanted]
                  : undefined;

                if (allowed?.includes(state.status)) {
                  if (args.data.status) {
                    state.status = args.data.status;
                  }
                  if ('refId' in args.data) {
                    state.refId = args.data.refId ?? null;
                  }
                  return Promise.resolve({ count: 1 });
                }

                return Promise.resolve({ count: 0 });
              },
            ),
            update: jest.fn((args: { data: { subscriptionId?: string } }) => {
              if (args.data.subscriptionId) {
                state.subscriptionId = args.data.subscriptionId;
              }
              return Promise.resolve({});
            }),
            findUnique: jest.fn(() =>
              Promise.resolve({
                id: PAYMENT_ID,
                userId: USER_ID,
                planId: 'pro',
                status: state.status,
                subscriptionId: state.subscriptionId,
                refId: state.refId,
              }),
            ),
          },
          subscription: {
            findUnique: jest.fn(() =>
              Promise.resolve(
                state.subscriptionId ? { id: state.subscriptionId } : null,
              ),
            ),
          },
        };

        return {
          tx,
          releaseLock: () => {
            releaseLock?.();
            releaseLock = null;
          },
        };
      };

      prisma.$transaction.mockImplementation(
        async (callback: (client: TxMock) => unknown) => {
          const { tx: fakeTx, releaseLock } = makeTx();

          try {
            return await callback(fakeTx);
          } finally {
            releaseLock();
          }
        },
      );
      prisma.payment.findUnique.mockImplementation(() =>
        Promise.resolve({
          ...makePayment(),
          status: state.status,
          subscriptionId: state.subscriptionId,
          refId: state.refId,
        }),
      );
      // Code 101 (already verified) is treated as success by the provider.
      provider.verify.mockResolvedValue({
        ok: true,
        code: 101,
        refId: '201',
      });
      subscriptionsService.activatePaidPlanInTransaction.mockImplementation(
        async () => {
          // Widen the race window: without the payment row lock, every
          // concurrent callback would pass the subscriptionId check.
          await new Promise((resolve) => setTimeout(resolve, 10));
          return { id: nextSubscriptionId };
        },
      );

      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          service.handleCallback(AUTHORITY, 'OK'),
        ),
      );

      expect(results).toEqual(
        Array.from({ length: 5 }, () => ({
          outcome: 'success',
          refId: '201',
        })),
      );
      expect(
        subscriptionsService.activatePaidPlanInTransaction,
      ).toHaveBeenCalledTimes(1);
      expect(lockAcquisitions).toBe(5);
      expect(state.subscriptionId).toBe('subscription-1');

      // Sequential replay still succeeds without re-extending.
      await expect(service.handleCallback(AUTHORITY, 'OK')).resolves.toEqual({
        outcome: 'success',
        refId: '201',
      });
      expect(
        subscriptionsService.activatePaidPlanInTransaction,
      ).toHaveBeenCalledTimes(1);

      // A second, distinct payment for the same plan extends again.
      state.status = PaymentStatus.PENDING;
      state.subscriptionId = null;
      state.refId = null;
      nextSubscriptionId = 'subscription-2';

      await expect(service.handleCallback(AUTHORITY, 'OK')).resolves.toEqual({
        outcome: 'success',
        refId: '201',
      });
      expect(
        subscriptionsService.activatePaidPlanInTransaction,
      ).toHaveBeenCalledTimes(2);
      expect(state.subscriptionId).toBe('subscription-2');
    });

    it('does not resurrect a CANCELED payment from an OK replay', async () => {
      prisma.payment.findUnique.mockResolvedValue(
        makePayment({ status: PaymentStatus.CANCELED }),
      );
      tx.payment.updateMany.mockResolvedValue({ count: 0 });
      tx.payment.findUnique.mockResolvedValue({
        status: PaymentStatus.CANCELED,
        refId: null,
      });

      await expect(service.handleCallback(AUTHORITY, 'OK')).resolves.toEqual({
        outcome: 'canceled',
      });
      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: {
          id: PAYMENT_ID,
          status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] },
        },
        data: expect.objectContaining({ status: PaymentStatus.PAID }),
      });
      expect(
        subscriptionsService.activatePaidPlanInTransaction,
      ).not.toHaveBeenCalled();
    });

    it('returns failed without activating when the transaction rolls back', async () => {
      prisma.payment.findUnique.mockResolvedValue(makePayment());
      prisma.$transaction.mockRejectedValue(new Error('db down'));

      await expect(service.handleCallback(AUTHORITY, 'OK')).resolves.toEqual({
        outcome: 'failed',
      });
    });
  });

  describe('receipts and redirects', () => {
    it('returns a payment owned by the user with its plan summary', async () => {
      const plan = makePlan();
      prisma.payment.findFirst.mockResolvedValue({
        ...makePayment({ status: PaymentStatus.PAID, refId: '201' }),
        plan,
      });

      await expect(
        service.getForUser(USER_ID, PAYMENT_ID),
      ).resolves.toMatchObject({
        id: PAYMENT_ID,
        status: PaymentStatus.PAID,
        refId: '201',
        amountToman: 190000,
        currency: 'IRT',
        plan: { id: 'pro', priceToman: 190000, currency: 'IRT' },
      });
    });

    it('hides payments owned by another user', async () => {
      prisma.payment.findFirst.mockResolvedValue(null);

      await expect(
        service.getForUser(USER_ID, PAYMENT_ID),
      ).rejects.toMatchObject({
        response: { code: 'NOT_FOUND' },
      });
    });

    it('builds the web redirect with outcome and reference', () => {
      expect(
        service.buildWebRedirect({ outcome: 'success', refId: '201' }),
      ).toBe(`${WEB_URL}/plans?payment=success&ref=201`);

      expect(service.buildWebRedirect({ outcome: 'canceled' })).toBe(
        `${WEB_URL}/plans?payment=canceled`,
      );
    });
  });
});
