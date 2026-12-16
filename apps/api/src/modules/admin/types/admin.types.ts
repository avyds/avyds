import type {
  AdminAuditAction,
  AdminAuditTarget,
  JobStatus,
  PaymentStatus,
  SubscriptionStatus,
  UserRole,
} from '@prisma/client';
import type { PlanSummary } from '../../plans/plans.types';

export type { AdminPage } from '../utils/admin-pagination';

export interface AdminUserProfile {
  id: string;
  email: string;
  displayName: string | null;
  role: UserRole;
  emailVerifiedAt: Date | null;
  lastLoginAt: Date | null;
  disabledAt: Date | null;
  deletionRequestedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminSubscriptionView {
  id: string;
  userId: string;
  planId: string;
  planName: string;
  status: SubscriptionStatus;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  createdAt: Date;
  plan: PlanSummary;
}

export interface AdminSubscriptionListItem extends AdminSubscriptionView {
  userEmail: string;
}

export interface AdminUserListItem extends AdminUserProfile {
  subscription: AdminSubscriptionView | null;
}

export interface AdminUserDetail {
  user: AdminUserProfile;
  subscription: AdminSubscriptionView | null;
  counts: {
    payments: number;
    jobs: number;
    apiKeys: number;
    sessions: number;
  };
  recentPayments: AdminPaymentView[];
  recentJobs: AdminJobListItem[];
}

export interface AdminApiKeyView {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface AdminPaymentView {
  id: string;
  userId: string;
  userEmail: string;
  planId: string;
  planName: string;
  provider: string;
  authority: string | null;
  refId: string | null;
  amountToman: number;
  currency: string;
  status: PaymentStatus;
  paidAt: Date | null;
  refundedAt: Date | null;
  refundReason: string | null;
  subscriptionId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminPlanView {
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
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminJobListItem {
  id: string;
  userId: string;
  userEmail: string;
  status: JobStatus;
  symbol: string | null;
  timeframe: string | null;
  strategy: string | null;
  errorCode: string | null;
  attempt: number;
  publishedAt: Date | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

export interface AdminJobDetail {
  id: string;
  userId: string;
  userEmail: string;
  status: JobStatus;
  request: unknown;
  errorCode: string | null;
  errorMessage: string | null;
  errorRetryable: boolean;
  attempt: number;
  publishedAt: Date | null;
  nextAttemptAt: Date | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  updatedAt: Date;
  result: unknown;
}

export interface AdminAuditView {
  id: string;
  actorUserId: string | null;
  actorEmail: string;
  action: AdminAuditAction;
  targetType: AdminAuditTarget;
  targetId: string | null;
  metadata: unknown;
  requestId: string | null;
  createdAt: Date;
}

export interface AdminOverview {
  users: {
    total: number;
    newLast30Days: number;
    disabled: number;
    unverified: number;
    deletionRequested: number;
  };
  subscriptions: {
    active: number;
    byPlan: Array<{ planId: string; name: string; count: number }>;
    expiringIn7Days: number;
  };
  payments: {
    paidLast30DaysToman: number;
    paidLast30DaysCount: number;
    refundedLast30DaysToman: number;
    refundedLast30DaysCount: number;
    pendingCount: number;
    /** PAID payments that never linked a subscription (reconciliation backlog). */
    stuckCount: number;
  };
  jobs: {
    byStatus: Partial<Record<JobStatus, number>>;
    last24h: number;
  };
  queue: {
    jobsStreamLength: number;
    dlqLength: number;
  } | null;
}
