import type {
  ForecastAnalysis,
  ForecastMethod,
  ForecastRequestSummary,
  JobStatus,
  PaymentStatus,
  PlanSummary,
  PublicUser,
  SubscriptionStatus,
  UsageSummary,
  UserRole,
} from "./contracts";

/**
 * Shared cursor envelope used by every admin list endpoint.
 */
export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface AdminRequestOptions {
  signal?: AbortSignal;
}

export type AdminUserStatus =
  | "ACTIVE"
  | "DISABLED"
  | "DELETION_REQUESTED";

export type AdminUserStatusFilter = AdminUserStatus;

export interface AdminUser extends PublicUser {
  disabledAt: string | null;
  deletionRequestedAt: string | null;
  lastLoginAt: string | null;
}

export interface AdminUserSubscriptionRef {
  id: string;
  planId: string;
  planName: string | null;
  status: SubscriptionStatus;
  currentPeriodStart?: string;
  currentPeriodEnd: string;
}

export interface AdminUserListItem extends AdminUser {
  subscription: AdminUserSubscriptionRef | null;
}

export interface AdminUserDetailCounts {
  payments: number;
  jobs: number;
  apiKeys: number;
  sessions: number;
}

export interface AdminUserDetailResponse {
  user: AdminUser;
  subscription: AdminUserSubscriptionRef | null;
  counts: AdminUserDetailCounts;
  recentPayments: AdminPayment[];
  recentJobs: AdminJob[];
}

export interface AdminSubscription {
  id: string;
  userId?: string;
  userEmail?: string | null;
  user?: { id: string; email: string } | null;
  planId: string;
  planName: string | null;
  status: SubscriptionStatus;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminPayment {
  id: string;
  userId?: string;
  userEmail?: string | null;
  user?: { id: string; email: string } | null;
  planId: string;
  planName: string | null;
  subscriptionId: string | null;
  provider: string;
  refId: string | null;
  amountToman: number;
  currency: string;
  status: PaymentStatus;
  paidAt: string | null;
  refundedAt?: string | null;
  refundReason?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface AdminPlan extends PlanSummary {
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminJob {
  id: string;
  userId?: string;
  userEmail?: string | null;
  user?: { id: string; email: string } | null;
  status: JobStatus;
  symbol: string | null;
  timeframe: string | null;
  errorCode: string | null;
  errorMessage?: string | null;
  attempt?: number;
  createdAt: string;
  startedAt?: string | null;
  finishedAt: string | null;
  request?: ForecastRequestSummary | null;
  error?: {
    code: string;
    message: string | null;
    retryable: boolean;
  } | null;
}

export interface AdminUserSession {
  id: string;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  current: boolean;
}

export interface AdminApiKey {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export const ADMIN_AUDIT_ACTIONS = [
  "USER_ROLE_CHANGED",
  "USER_DISABLED",
  "USER_ENABLED",
  "USER_PROFILE_UPDATED",
  "USER_VERIFICATION_RESENT",
  "USER_PASSWORD_RESET_SENT",
  "USER_SESSIONS_REVOKED",
  "USER_API_KEYS_REVOKED",
  "USER_DELETION_CANCELED",
  "SUBSCRIPTION_GRANTED",
  "SUBSCRIPTION_EXTENDED",
  "SUBSCRIPTION_CANCELED",
  "PAYMENT_REFUNDED",
  "PLAN_CREATED",
  "PLAN_UPDATED",
  "JOB_RETRIED",
  "DLQ_REPLAYED",
  "BLOG_POST_CREATED",
  "BLOG_POST_UPDATED",
  "BLOG_POST_PUBLISHED",
  "BLOG_POST_DELETED",
  "BLOG_TAG_CREATED",
  "BLOG_TAG_DELETED",
] as const;

export type AdminAuditAction = (typeof ADMIN_AUDIT_ACTIONS)[number];

export const ADMIN_AUDIT_TARGET_TYPES = [
  "USER",
  "SUBSCRIPTION",
  "PAYMENT",
  "PLAN",
  "JOB",
  "QUEUE",
  "BLOG",
] as const;

export type AdminAuditTargetType =
  (typeof ADMIN_AUDIT_TARGET_TYPES)[number];

export interface AdminAuditEntry {
  id: string;
  actorUserId: string | null;
  actorEmail: string;
  action: AdminAuditAction;
  targetType: AdminAuditTargetType;
  targetId: string | null;
  metadata: unknown;
  requestId?: string | null;
  createdAt: string;
}

export interface AdminQueueCounts {
  jobsStreamLength: number;
  dlqLength: number;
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
    expiringIn7Days: number;
    byPlan: Array<{ planId: string; name: string; count: number }>;
  };
  payments: {
    paidLast30DaysToman: number;
    paidLast30DaysCount: number;
    refundedLast30DaysToman: number;
    refundedLast30DaysCount: number;
    pendingCount: number;
    stuckCount: number;
  };
  jobs: {
    byStatus: Partial<Record<JobStatus, number>>;
    last24h: number;
  };
  queue: AdminQueueCounts | null;
}

/**
 * The optional operations endpoint may return the counts directly or wrapped
 * in a `queue` object. Normalisation lives in the operations page.
 */
export type AdminOperationsQueueResponse =
  | AdminQueueCounts
  | { queue: AdminQueueCounts | null };

export interface AdminUserListFilters {
  query?: string;
  role?: UserRole;
  status?: AdminUserStatusFilter;
  verified?: boolean;
  planId?: string;
  cursor?: string;
  limit?: number;
}

export interface AdminSubscriptionListFilters {
  status?: SubscriptionStatus;
  planId?: string;
  userId?: string;
  cursor?: string;
  limit?: number;
}

export interface AdminPaymentListFilters {
  status?: PaymentStatus;
  provider?: string;
  planId?: string;
  userId?: string;
  query?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
}

export interface AdminJobListFilters {
  status?: JobStatus;
  userId?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
}

export interface AdminAuditListFilters {
  action?: AdminAuditAction;
  actorUserId?: string;
  targetType?: AdminAuditTargetType;
  targetId?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
}

export interface AdminCursorListFilters {
  cursor?: string;
  limit?: number;
}

export interface AdminProfileUpdateRequest {
  displayName: string | null;
}

export interface AdminRoleUpdateRequest {
  role: UserRole;
}

export interface AdminReasonRequest {
  reason: string;
}

export interface AdminGrantSubscriptionRequest {
  planId: string;
  currentPeriodEnd: string;
  reason: string;
}

export interface AdminExtendSubscriptionRequest {
  currentPeriodEnd: string;
  reason: string;
}

export interface AdminPlanInput {
  name: string;
  monthlyJobQuota: number;
  dailyJobQuota: number;
  maxCandles: number;
  maxConcurrentJobs: number;
  allowedAnalyses: ForecastAnalysis[];
  allowedMethods: ForecastMethod[];
  priceToman: number;
  currency: string;
  isActive: boolean;
}

export interface AdminCreatePlanRequest extends AdminPlanInput {
  id: string;
}

export type AdminUpdatePlanRequest = AdminPlanInput;

export type AdminUsageResponse = UsageSummary;

export interface AdminUserSubscriptionsResponse {
  subscriptions: AdminSubscription[];
}

export interface AdminSessionsResponse {
  sessions: AdminUserSession[];
}

export interface AdminApiKeysResponse {
  apiKeys: AdminApiKey[];
  nextCursor: string | null;
}

export interface AdminPaymentResponse {
  payment: AdminPayment;
}

export interface AdminPlansResponse {
  plans: AdminPlan[];
}

export interface AdminJobResponse {
  job: AdminJob;
}

export type AdminBlogPostStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";

export interface AdminBlogTag {
  id: string;
  slug: string;
  name: string;
}

export interface AdminBlogPost {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  content: string;
  coverImageUrl: string | null;
  authorId: string | null;
  authorName: string | null;
  status: AdminBlogPostStatus;
  publishedAt: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  createdAt: string;
  updatedAt: string;
  tags: AdminBlogTag[];
}

/** List responses omit the full Markdown body; fetch the detail for it. */
export type AdminBlogPostListItem = Omit<AdminBlogPost, "content">;

export interface AdminBlogPostListResponse {
  posts: AdminBlogPostListItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminBlogPostResponse {
  post: AdminBlogPost;
}

export interface AdminBlogPostListFilters {
  status?: AdminBlogPostStatus;
  limit?: number;
  offset?: number;
}

export interface AdminBlogPostInput {
  title: string;
  /** Required on create; immutable and omitted on update. */
  slug?: string;
  excerpt?: string | null;
  content: string;
  coverImageUrl?: string | null;
  authorName?: string | null;
  status?: AdminBlogPostStatus;
  tags?: string[];
  seoTitle?: string | null;
  seoDescription?: string | null;
}

export interface AdminBlogTagInput {
  name: string;
  slug: string;
}

export interface AdminBlogTagResponse {
  tag: AdminBlogTag;
}
