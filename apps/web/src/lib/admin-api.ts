import { ApiError, apiFetch } from "./api-client";
import type {
  AdminApiKeysResponse,
  AdminAuditEntry,
  AdminAuditListFilters,
  AdminBlogPostInput,
  AdminBlogPostListFilters,
  AdminBlogPostListResponse,
  AdminBlogPostResponse,
  AdminBlogTagInput,
  AdminBlogTagResponse,
  AdminCreatePlanRequest,
  AdminExtendSubscriptionRequest,
  AdminGrantSubscriptionRequest,
  AdminJob,
  AdminJobListFilters,
  AdminJobResponse,
  AdminOperationsQueueResponse,
  AdminOverview,
  AdminPayment,
  AdminPaymentListFilters,
  AdminPaymentResponse,
  AdminPlan,
  AdminPlansResponse,
  AdminProfileUpdateRequest,
  AdminReasonRequest,
  AdminRequestOptions,
  AdminRoleUpdateRequest,
  AdminSessionsResponse,
  AdminSubscription,
  AdminSubscriptionListFilters,
  AdminUpdatePlanRequest,
  AdminUsageResponse,
  AdminUserDetailResponse,
  AdminUserListFilters,
  AdminUserListItem,
  AdminUserSubscriptionsResponse,
  CursorPage,
} from "./admin-contracts";
import { adminMessages } from "./admin-messages";

type QueryValue = string | number | boolean | null | undefined;

function buildQuery(params: Record<string, QueryValue>): string {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) {
      continue;
    }

    if (typeof value === "string") {
      const trimmed = value.trim();

      if (!trimmed) {
        continue;
      }

      search.set(key, trimmed);
      continue;
    }

    search.set(key, String(value));
  }

  const query = search.toString();

  return query ? `?${query}` : "";
}

function request<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH";
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  return apiFetch<T>(path, {
    ...(options.method ? { method: options.method } : {}),
    ...(options.body !== undefined
      ? { body: JSON.stringify(options.body) }
      : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

function userIdPath(userId: string, suffix: string): string {
  return `/admin/users/${encodeURIComponent(userId)}${suffix}`;
}

export function isAdminForbidden(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 403 || error.code === "FORBIDDEN")
  );
}

export function getAdminErrorMessage(
  error: unknown,
  fallback: string = adminMessages.errorGeneric,
): string {
  if (error instanceof ApiError) {
    if (error.status === 403 || error.code === "FORBIDDEN") {
      return adminMessages.forbidden;
    }

    if (error.status === 401 || error.code === "UNAUTHORIZED") {
      return adminMessages.unauthorized;
    }

    if (error.status === 0 || error.code === "NETWORK_ERROR") {
      return adminMessages.networkError;
    }

    if (error.status === 429 || error.code === "QUOTA_EXCEEDED") {
      return adminMessages.tooManyRequests;
    }

    if (error.status === 400 || error.status === 422) {
      return adminMessages.invalidRequest;
    }

    if (error.status === 409) {
      return adminMessages.conflict;
    }
  }

  return fallback;
}

export const adminApi = {
  getOverview(options: AdminRequestOptions = {}): Promise<AdminOverview> {
    return request<AdminOverview>("/admin/overview", {
      signal: options.signal,
    });
  },

  listUsers(
    filters: AdminUserListFilters = {},
    options: AdminRequestOptions = {},
  ): Promise<CursorPage<AdminUserListItem>> {
    return request<CursorPage<AdminUserListItem>>(
      `/admin/users${buildQuery({
        query: filters.query,
        role: filters.role,
        status: filters.status,
        verified: filters.verified,
        planId: filters.planId,
        cursor: filters.cursor,
        limit: filters.limit,
      })}`,
      { signal: options.signal },
    );
  },

  getUser(
    userId: string,
    options: AdminRequestOptions = {},
  ): Promise<AdminUserDetailResponse> {
    return request<AdminUserDetailResponse>(
      `/admin/users/${encodeURIComponent(userId)}`,
      { signal: options.signal },
    );
  },

  updateUserProfile(
    userId: string,
    body: AdminProfileUpdateRequest,
  ): Promise<{ user: AdminUserDetailResponse["user"] }> {
    return request(userIdPath(userId, "/profile"), {
      method: "PATCH",
      body,
    });
  },

  updateUserRole(
    userId: string,
    body: AdminRoleUpdateRequest,
  ): Promise<{ user: AdminUserDetailResponse["user"] }> {
    return request(userIdPath(userId, "/role"), {
      method: "PATCH",
      body,
    });
  },

  disableUser(userId: string, body: AdminReasonRequest): Promise<void> {
    return request(userIdPath(userId, "/disable"), {
      method: "POST",
      body,
    });
  },

  enableUser(userId: string): Promise<void> {
    return request(userIdPath(userId, "/enable"), { method: "POST" });
  },

  listUserSessions(
    userId: string,
    options: AdminRequestOptions = {},
  ): Promise<AdminSessionsResponse> {
    return request(userIdPath(userId, "/sessions"), {
      signal: options.signal,
    });
  },

  revokeUserSessions(userId: string): Promise<void> {
    return request(userIdPath(userId, "/sessions/revoke"), {
      method: "POST",
    });
  },

  listUserApiKeys(
    userId: string,
    params: { limit?: number; cursor?: string } = {},
    options: AdminRequestOptions = {},
  ): Promise<AdminApiKeysResponse> {
    const query = new URLSearchParams();

    if (params.limit) {
      query.set("limit", String(params.limit));
    }

    if (params.cursor) {
      query.set("cursor", params.cursor);
    }

    const suffix = query.toString();

    return request(
      `${userIdPath(userId, "/api-keys")}${suffix ? `?${suffix}` : ""}`,
      {
        signal: options.signal,
      },
    );
  },

  revokeUserApiKeys(userId: string): Promise<void> {
    return request(userIdPath(userId, "/api-keys/revoke"), {
      method: "POST",
    });
  },

  resendUserVerification(userId: string): Promise<void> {
    return request(userIdPath(userId, "/verification/resend"), {
      method: "POST",
    });
  },

  sendUserPasswordReset(userId: string): Promise<void> {
    return request(userIdPath(userId, "/password-reset"), {
      method: "POST",
    });
  },

  cancelUserDeletion(userId: string): Promise<void> {
    return request(userIdPath(userId, "/deletion/cancel"), {
      method: "POST",
    });
  },

  listUserSubscriptions(
    userId: string,
    options: AdminRequestOptions = {},
  ): Promise<AdminUserSubscriptionsResponse> {
    return request(userIdPath(userId, "/subscriptions"), {
      signal: options.signal,
    });
  },

  grantUserSubscription(
    userId: string,
    body: AdminGrantSubscriptionRequest,
  ): Promise<{ subscription: AdminSubscription }> {
    return request(userIdPath(userId, "/subscription/grant"), {
      method: "POST",
      body,
    });
  },

  extendUserSubscription(
    userId: string,
    body: AdminExtendSubscriptionRequest,
  ): Promise<{ subscription: AdminSubscription }> {
    return request(userIdPath(userId, "/subscription/extend"), {
      method: "POST",
      body,
    });
  },

  cancelUserSubscription(
    userId: string,
    body: AdminReasonRequest,
  ): Promise<void> {
    return request(userIdPath(userId, "/subscription/cancel"), {
      method: "POST",
      body,
    });
  },

  listUserPayments(
    userId: string,
    filters: { cursor?: string; limit?: number } = {},
    options: AdminRequestOptions = {},
  ): Promise<CursorPage<AdminPayment>> {
    return request<CursorPage<AdminPayment>>(
      userIdPath(
        userId,
        `/payments${buildQuery({
          cursor: filters.cursor,
          limit: filters.limit,
        })}`,
      ),
      { signal: options.signal },
    );
  },

  listUserJobs(
    userId: string,
    filters: { cursor?: string; limit?: number } = {},
    options: AdminRequestOptions = {},
  ): Promise<CursorPage<AdminJob>> {
    return request<CursorPage<AdminJob>>(
      userIdPath(
        userId,
        `/jobs${buildQuery({
          cursor: filters.cursor,
          limit: filters.limit,
        })}`,
      ),
      { signal: options.signal },
    );
  },

  getUserUsage(
    userId: string,
    options: AdminRequestOptions = {},
  ): Promise<AdminUsageResponse> {
    return request(userIdPath(userId, "/usage"), {
      signal: options.signal,
    });
  },

  listUserAudit(
    userId: string,
    filters: { cursor?: string; limit?: number } = {},
    options: AdminRequestOptions = {},
  ): Promise<CursorPage<AdminAuditEntry>> {
    return request<CursorPage<AdminAuditEntry>>(
      userIdPath(
        userId,
        `/audit${buildQuery({
          cursor: filters.cursor,
          limit: filters.limit,
        })}`,
      ),
      { signal: options.signal },
    );
  },

  listSubscriptions(
    filters: AdminSubscriptionListFilters = {},
    options: AdminRequestOptions = {},
  ): Promise<CursorPage<AdminSubscription>> {
    return request<CursorPage<AdminSubscription>>(
      `/admin/subscriptions${buildQuery({
        status: filters.status,
        planId: filters.planId,
        userId: filters.userId,
        cursor: filters.cursor,
        limit: filters.limit,
      })}`,
      { signal: options.signal },
    );
  },

  listPayments(
    filters: AdminPaymentListFilters = {},
    options: AdminRequestOptions = {},
  ): Promise<CursorPage<AdminPayment>> {
    return request<CursorPage<AdminPayment>>(
      `/admin/payments${buildQuery({
        status: filters.status,
        provider: filters.provider,
        planId: filters.planId,
        userId: filters.userId,
        query: filters.query,
        from: filters.from,
        to: filters.to,
        cursor: filters.cursor,
        limit: filters.limit,
      })}`,
      { signal: options.signal },
    );
  },

  getPayment(
    paymentId: string,
    options: AdminRequestOptions = {},
  ): Promise<AdminPaymentResponse> {
    return request(`/admin/payments/${encodeURIComponent(paymentId)}`, {
      signal: options.signal,
    });
  },

  refundPayment(
    paymentId: string,
    body: AdminReasonRequest,
  ): Promise<AdminPaymentResponse> {
    return request(`/admin/payments/${encodeURIComponent(paymentId)}/refund`, {
      method: "POST",
      body,
    });
  },

  listPlans(options: AdminRequestOptions = {}): Promise<AdminPlansResponse> {
    return request<AdminPlansResponse>("/admin/plans", {
      signal: options.signal,
    });
  },

  createPlan(body: AdminCreatePlanRequest): Promise<{ plan: AdminPlan }> {
    return request("/admin/plans", { method: "POST", body });
  },

  updatePlan(
    planId: string,
    body: AdminUpdatePlanRequest,
  ): Promise<{ plan: AdminPlan }> {
    return request(`/admin/plans/${encodeURIComponent(planId)}`, {
      method: "PATCH",
      body,
    });
  },

  listJobs(
    filters: AdminJobListFilters = {},
    options: AdminRequestOptions = {},
  ): Promise<CursorPage<AdminJob>> {
    return request<CursorPage<AdminJob>>(
      `/admin/jobs${buildQuery({
        status: filters.status,
        userId: filters.userId,
        from: filters.from,
        to: filters.to,
        cursor: filters.cursor,
        limit: filters.limit,
      })}`,
      { signal: options.signal },
    );
  },

  getJob(
    jobId: string,
    options: AdminRequestOptions = {},
  ): Promise<AdminJobResponse> {
    return request(`/admin/jobs/${encodeURIComponent(jobId)}`, {
      signal: options.signal,
    });
  },

  retryJob(jobId: string, body: AdminReasonRequest): Promise<void> {
    return request(`/admin/jobs/${encodeURIComponent(jobId)}/retry`, {
      method: "POST",
      body,
    });
  },

  listAudit(
    filters: AdminAuditListFilters = {},
    options: AdminRequestOptions = {},
  ): Promise<CursorPage<AdminAuditEntry>> {
    return request<CursorPage<AdminAuditEntry>>(
      `/admin/audit${buildQuery({
        action: filters.action,
        actorUserId: filters.actorUserId,
        targetType: filters.targetType,
        targetId: filters.targetId,
        from: filters.from,
        to: filters.to,
        cursor: filters.cursor,
        limit: filters.limit,
      })}`,
      { signal: options.signal },
    );
  },

  getOperationsQueue(
    options: AdminRequestOptions = {},
  ): Promise<AdminOperationsQueueResponse> {
    return request<AdminOperationsQueueResponse>("/admin/operations/queue", {
      signal: options.signal,
    });
  },
};

/**
 * Admin blog endpoints. DELETE goes through `apiFetch` directly because the
 * shared `request()` helper only types GET/POST/PATCH.
 */
export const adminBlogApi = {
  listPosts(
    filters: AdminBlogPostListFilters = {},
    options: AdminRequestOptions = {},
  ): Promise<AdminBlogPostListResponse> {
    return request<AdminBlogPostListResponse>(
      `/admin/blog/posts${buildQuery({
        limit: filters.limit,
        offset: filters.offset,
        status: filters.status,
      })}`,
      { signal: options.signal },
    );
  },

  getPost(
    postId: string,
    options: AdminRequestOptions = {},
  ): Promise<AdminBlogPostResponse> {
    return request<AdminBlogPostResponse>(
      `/admin/blog/posts/${encodeURIComponent(postId)}`,
      { signal: options.signal },
    );
  },

  createPost(body: AdminBlogPostInput): Promise<AdminBlogPostResponse> {
    return request("/admin/blog/posts", { method: "POST", body });
  },

  updatePost(
    postId: string,
    body: Partial<AdminBlogPostInput>,
  ): Promise<AdminBlogPostResponse> {
    return request(`/admin/blog/posts/${encodeURIComponent(postId)}`, {
      method: "PATCH",
      body,
    });
  },

  deletePost(postId: string): Promise<void> {
    return apiFetch<void>(
      `/admin/blog/posts/${encodeURIComponent(postId)}`,
      { method: "DELETE" },
    );
  },

  createTag(body: AdminBlogTagInput): Promise<AdminBlogTagResponse> {
    return request("/admin/blog/tags", { method: "POST", body });
  },

  deleteTag(tagId: string): Promise<void> {
    return apiFetch<void>(`/admin/blog/tags/${encodeURIComponent(tagId)}`, {
      method: "DELETE",
    });
  },
};
