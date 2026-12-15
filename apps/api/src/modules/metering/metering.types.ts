import type { Plan } from '@prisma/client';
import type { SubscriptionWithPlan } from '../subscriptions/subscriptions.types';

export interface QuotaRequest {
  analysis: string[];
  method: string[];
  candles: number;
  includeLlm?: boolean;
}

export interface QuotaContext {
  plan: Plan;
  subscription: SubscriptionWithPlan;
  periodStart: Date;
  periodEnd: Date;
}

export interface UsageWindow {
  used: number;
  limit: number;
}

export interface UsageSummary {
  planId: string;
  periodStart: Date;
  periodEnd: Date;
  daily: UsageWindow & { resetsAt: Date };
  monthly: UsageWindow;
  concurrent: UsageWindow;
  maxCandles: number;
}
