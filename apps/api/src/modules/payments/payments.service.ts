import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { PlansService } from '../plans/plans.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import {
  PAYMENT_PROVIDER,
  type PaymentProvider,
  type VerifyPaymentResult,
} from './payment-provider';
import {
  CheckoutResponse,
  PaymentCallbackResult,
  PaymentSummary,
  PaymentWithPlan,
} from './payments.types';

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

function paymentProviderNotConfigured(): HttpException {
  return new HttpException(
    {
      code: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
      message: 'payment provider is not configured',
    },
    HttpStatus.NOT_IMPLEMENTED,
  );
}

function paymentProviderError(): HttpException {
  return new HttpException(
    {
      code: 'PAYMENT_PROVIDER_ERROR',
      message: 'payment provider request failed',
    },
    HttpStatus.BAD_GATEWAY,
  );
}

function planNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'NOT_FOUND',
    message: 'plan not found',
  });
}

function paymentNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'NOT_FOUND',
    message: 'payment not found',
  });
}

function planNotPayable(): HttpException {
  return new HttpException(
    {
      code: 'PLAN_NOT_PAYABLE',
      message: 'plan does not require payment',
    },
    HttpStatus.UNPROCESSABLE_ENTITY,
  );
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly callbackUrl: string;
  private readonly webPublicUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly plansService: PlansService,
    private readonly subscriptionsService: SubscriptionsService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    config: ConfigService,
  ) {
    this.callbackUrl = config.getOrThrow<string>('ZARINPAL_CALLBACK_URL');
    this.webPublicUrl = config.getOrThrow<string>('WEB_PUBLIC_URL');
  }

  async createCheckout(
    userId: string,
    planId: string,
    email?: string,
  ): Promise<CheckoutResponse> {
    if (!this.provider.configured) {
      throw paymentProviderNotConfigured();
    }

    const plan = await this.plansService.getById(planId);

    if (!plan || !plan.isActive) {
      throw planNotFound();
    }

    if (plan.priceToman <= 0 || plan.currency !== 'IRT') {
      throw planNotPayable();
    }

    // A checkout for the currently active paid plan is a renewal: the
    // callback extends the same subscription by one billing period. There is
    // no proration when the user switches to a different plan.
    // Supersede abandoned checkouts for the same plan so repeated clicks do
    // not leave an unbounded set of PENDING rows. A late verified callback for
    // a superseded payment can still move FAILED -> PAID and activate once.
    await this.prisma.payment.updateMany({
      where: {
        userId,
        planId,
        status: PaymentStatus.PENDING,
      },
      data: { status: PaymentStatus.FAILED },
    });

    const payment = await this.prisma.payment.create({
      data: {
        userId,
        planId,
        planName: plan.name,
        provider: this.provider.name,
        amountToman: plan.priceToman,
        currency: plan.currency,
        status: PaymentStatus.PENDING,
      },
    });

    try {
      const initiation = await this.provider.initiate({
        amountToman: plan.priceToman,
        description: `خرید پلن ${plan.name}`,
        callbackUrl: this.callbackUrl,
        orderId: payment.id,
        email,
      });

      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { authority: initiation.authority },
      });

      return {
        payment: {
          id: payment.id,
          status: PaymentStatus.PENDING,
          amountToman: plan.priceToman,
          currency: plan.currency,
          redirectUrl: initiation.redirectUrl,
        },
      };
    } catch (error) {
      this.logger.warn(
        `payment initiation failed paymentId=${payment.id} provider=${
          this.provider.name
        } error=${errorName(error)}`,
      );

      await this.prisma.payment
        .update({
          where: { id: payment.id },
          data: { status: PaymentStatus.FAILED },
        })
        .catch(() => undefined);

      throw paymentProviderError();
    }
  }

  async handleCallback(
    authority: string | undefined,
    status: string | undefined,
  ): Promise<PaymentCallbackResult> {
    const normalizedAuthority =
      typeof authority === 'string' ? authority.trim() : '';

    if (normalizedAuthority.length === 0 || normalizedAuthority.length > 64) {
      return { outcome: 'invalid' };
    }

    const payment = await this.prisma.payment.findUnique({
      where: { authority: normalizedAuthority },
    });

    if (!payment) {
      return { outcome: 'invalid' };
    }

    if (payment.status === PaymentStatus.PAID) {
      if (payment.subscriptionId === null) {
        const activated = await this.activatePaidPayment(payment.id);

        if (!activated) {
          return { outcome: 'failed' };
        }
      }

      return {
        outcome: 'success',
        ...(payment.refId ? { refId: payment.refId } : {}),
      };
    }

    if (status !== 'OK') {
      if (payment.status === PaymentStatus.CANCELED) {
        return { outcome: 'canceled' };
      }

      if (payment.status === PaymentStatus.FAILED) {
        return { outcome: 'failed' };
      }

      await this.prisma.payment.updateMany({
        where: { id: payment.id, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.CANCELED },
      });

      return { outcome: 'canceled' };
    }

    let verification: VerifyPaymentResult;

    try {
      verification = await this.provider.verify({
        authority: normalizedAuthority,
        amountToman: payment.amountToman,
      });
    } catch (error) {
      this.logger.warn(
        `payment verification failed paymentId=${payment.id} provider=${
          this.provider.name
        } error=${errorName(error)}`,
      );
      await this.markFailed(payment.id);
      return { outcome: 'failed' };
    }

    if (!verification.ok) {
      this.logger.warn(
        `payment verification rejected paymentId=${payment.id} code=${verification.code}`,
      );
      await this.markFailed(payment.id);
      return { outcome: 'failed' };
    }

    // Persist the successful charge first. Activation is a separate,
    // retryable step so a subscription/plan failure can never roll the paid
    // status back and leave a charged payment looking unpaid.
    try {
      const marked = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.payment.updateMany({
          where: {
            id: payment.id,
            status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] },
          },
          data: {
            status: PaymentStatus.PAID,
            refId: verification.refId,
            paidAt: new Date(),
          },
        });

        if (updated.count === 1) {
          return { kind: 'marked' as const };
        }

        const current = await tx.payment.findUnique({
          where: { id: payment.id },
          select: { status: true },
        });

        if (current?.status === PaymentStatus.PAID) {
          return { kind: 'already_paid' as const };
        }

        return {
          kind: 'not_paid' as const,
          status: current?.status ?? null,
        };
      });

      if (marked.kind === 'not_paid') {
        return {
          outcome:
            marked.status === PaymentStatus.CANCELED ? 'canceled' : 'failed',
        };
      }

      const activated = await this.activatePaidPayment(payment.id);

      if (!activated) {
        return { outcome: 'failed' };
      }

      return {
        outcome: 'success',
        ...(verification.refId ? { refId: verification.refId } : {}),
      };
    } catch (error) {
      this.logger.error(
        `payment activation failed paymentId=${payment.id} error=${errorName(
          error,
        )}`,
      );
      return { outcome: 'failed' };
    }
  }

  /**
   * Activates or renews the plan for an already-PAID payment and links the
   * subscription back to the payment. Idempotent and serialized per payment
   * via a row lock: a payment that already has a subscription is returned
   * without extending the period again, even under concurrent callbacks.
   *
   * Public so PaymentsReconciliationSweeper can retry PAID payments whose
   * activation failed (for example while the plan was inactive). The row lock
   * makes a sweep and a callback for the same payment mutually exclusive.
   */
  async activatePaidPayment(paymentId: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // Serialize activation per payment: concurrent callbacks for the same
      // Authority block here until the first transaction commits, then
      // re-read subscriptionId under the lock and return without extending
      // the period a second time. Lock order is payment -> plan (the plan
      // row is locked inside activatePaidPlanInTransaction); no other path
      // locks a plan before its payment, so this order cannot deadlock.
      await tx.$queryRaw`
        SELECT id FROM "payments" WHERE id = ${paymentId}::uuid FOR UPDATE
      `;

      const payment = await tx.payment.findUnique({
        where: { id: paymentId },
        select: {
          id: true,
          userId: true,
          planId: true,
          status: true,
          subscriptionId: true,
        },
      });

      if (!payment || payment.status !== PaymentStatus.PAID) {
        return false;
      }

      if (payment.subscriptionId !== null) {
        const linked = await tx.subscription.findUnique({
          where: { id: payment.subscriptionId },
          select: { id: true },
        });

        if (linked) {
          return true;
        }
      }

      const subscription =
        await this.subscriptionsService.activatePaidPlanInTransaction(
          tx,
          payment.userId,
          payment.planId,
          30,
        );

      await tx.payment.update({
        where: { id: payment.id },
        data: { subscriptionId: subscription.id },
      });

      return true;
    });
  }

  async getForUser(userId: string, paymentId: string): Promise<PaymentSummary> {
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, userId },
      include: { plan: true },
    });

    if (!payment) {
      throw paymentNotFound();
    }

    return this.toSummary(payment);
  }

  async listForUser(
    userId: string,
    limit: number,
    cursor?: string,
  ): Promise<{ payments: PaymentSummary[]; nextCursor: string | null }> {
    const cursorRecord = cursor
      ? await this.prisma.payment.findFirst({
          where: { id: cursor, userId },
          select: { id: true, createdAt: true },
        })
      : null;

    const payments = await this.prisma.payment.findMany({
      where: {
        userId,
        ...(cursorRecord
          ? {
              OR: [
                { createdAt: { lt: cursorRecord.createdAt } },
                {
                  createdAt: cursorRecord.createdAt,
                  id: { lt: cursorRecord.id },
                },
              ],
            }
          : {}),
      },
      include: { plan: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = payments.length > limit;
    const items = hasMore ? payments.slice(0, limit) : payments;

    return {
      payments: items.map((payment) => this.toSummary(payment)),
      nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null,
    };
  }

  buildWebRedirect(result: PaymentCallbackResult): string {
    const base = new URL(this.webPublicUrl);

    if (!base.pathname.endsWith('/')) {
      base.pathname = `${base.pathname}/`;
    }

    const url = new URL('plans', base);
    url.searchParams.set('payment', result.outcome);

    if (result.refId) {
      url.searchParams.set('ref', result.refId);
    }

    return url.toString();
  }

  private async markFailed(paymentId: string): Promise<void> {
    await this.prisma.payment
      .updateMany({
        where: {
          id: paymentId,
          status: { in: [PaymentStatus.PENDING, PaymentStatus.FAILED] },
        },
        data: { status: PaymentStatus.FAILED },
      })
      .catch(() => undefined);
  }

  private toSummary(payment: PaymentWithPlan): PaymentSummary {
    return {
      id: payment.id,
      status: payment.status,
      amountToman: payment.amountToman,
      currency: payment.currency,
      provider: payment.provider,
      refId: payment.refId,
      paidAt: payment.paidAt,
      createdAt: payment.createdAt,
      planName: payment.planName ?? payment.plan.name,
      subscriptionId: payment.subscriptionId,
      plan: this.plansService.toSummary(payment.plan),
    };
  }
}
