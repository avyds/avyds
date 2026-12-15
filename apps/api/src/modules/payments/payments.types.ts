import type { Payment, Plan, PaymentStatus } from '@prisma/client';
import type { PlanSummary } from '../plans/plans.types';

export type PaymentWithPlan = Payment & { plan: Plan };

export interface PaymentSummary {
  id: string;
  status: PaymentStatus;
  amountToman: number;
  currency: string;
  provider: string;
  refId: string | null;
  paidAt: Date | null;
  createdAt: Date;
  planName: string;
  subscriptionId: string | null;
  plan: PlanSummary;
}

export interface CheckoutPayment {
  id: string;
  status: PaymentStatus;
  amountToman: number;
  currency: string;
  redirectUrl: string;
}

export interface CheckoutResponse {
  payment: CheckoutPayment;
}

export type PaymentCallbackOutcome =
  'success' | 'failed' | 'canceled' | 'invalid';

export interface PaymentCallbackResult {
  outcome: PaymentCallbackOutcome;
  refId?: string;
}
