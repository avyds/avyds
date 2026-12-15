import type { Plan, Subscription, SubscriptionStatus } from '@prisma/client';
import type { PlanSummary } from '../plans/plans.types';

export type SubscriptionWithPlan = Subscription & { plan: Plan };

export interface SubscriptionSummary {
  id: string;
  status: SubscriptionStatus;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  planName: string;
  plan: PlanSummary;
}
