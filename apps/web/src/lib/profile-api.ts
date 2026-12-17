import { apiFetch, type ApiFetchOptions } from "./api-client";
import type { MeResponse } from "./contracts";
import type {
  AcceptedResponse,
  ApiKeyListResponse,
  ChangeEmailRequest,
  ChangePasswordRequest,
  CreateApiKeyResponse,
  ForgotPasswordRequest,
  PaymentListResponse,
  PaymentResponse,
  RequestDeletionRequest,
  ResetPasswordRequest,
  SessionsResponse,
  SubscriptionHistoryResponse,
  UpdateProfileRequest,
  UpdateProfileResponse,
  VerifyEmailRequest,
} from "./profile-contracts";

type RequestOptions = Pick<ApiFetchOptions, "signal" | "skipAuthRefresh">;

function jsonBody(body: unknown): Pick<ApiFetchOptions, "method" | "body"> {
  return {
    method: "POST",
    body: JSON.stringify(body),
  };
}

export function getCurrentUser(options: RequestOptions = {}) {
  return apiFetch<MeResponse>("/me", options);
}

export function updateProfile(
  body: UpdateProfileRequest,
  options: RequestOptions = {},
) {
  return apiFetch<UpdateProfileResponse>("/me", {
    ...options,
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function requestAccountDeletion(
  body: RequestDeletionRequest,
  options: RequestOptions = {},
) {
  return apiFetch<void>("/me/deletion-request", {
    ...jsonBody(body),
    ...options,
  });
}

export function changePassword(
  body: ChangePasswordRequest,
  options: RequestOptions = {},
) {
  return apiFetch<void>("/auth/password/change", {
    ...jsonBody(body),
    ...options,
  });
}

export function forgotPassword(
  body: ForgotPasswordRequest,
  options: RequestOptions = {},
) {
  return apiFetch<AcceptedResponse>("/auth/password/forgot", {
    ...jsonBody(body),
    ...options,
  });
}

export function resetPassword(
  body: ResetPasswordRequest,
  options: RequestOptions = {},
) {
  return apiFetch<void>("/auth/password/reset", {
    ...jsonBody(body),
    ...options,
  });
}

export function verifyEmail(
  body: VerifyEmailRequest,
  options: RequestOptions = {},
) {
  return apiFetch<void>("/auth/email/verify", {
    ...jsonBody(body),
    ...options,
  });
}

export function resendVerificationEmail(options: RequestOptions = {}) {
  return apiFetch<AcceptedResponse>("/auth/email/verify/resend", {
    ...options,
    method: "POST",
  });
}

export function requestEmailChange(
  body: ChangeEmailRequest,
  options: RequestOptions = {},
) {
  return apiFetch<AcceptedResponse>("/auth/email/change", {
    ...jsonBody(body),
    ...options,
  });
}

export function confirmEmailChange(
  body: VerifyEmailRequest,
  options: RequestOptions = {},
) {
  return apiFetch<void>("/auth/email/change/confirm", {
    ...jsonBody(body),
    ...options,
  });
}

export function listSessions(options: RequestOptions = {}) {
  return apiFetch<SessionsResponse>("/auth/sessions", options);
}

export function revokeSession(sessionId: string, options: RequestOptions = {}) {
  return apiFetch<void>(`/auth/sessions/${sessionId}`, {
    ...options,
    method: "DELETE",
  });
}

export function logoutAllSessions(options: RequestOptions = {}) {
  return apiFetch<void>("/auth/logout-all", {
    ...options,
    method: "POST",
  });
}

export function listSubscriptions(options: RequestOptions = {}) {
  return apiFetch<SubscriptionHistoryResponse>("/subscriptions", options);
}

export function listPayments(
  params: { limit?: number; cursor?: string | null } = {},
  options: RequestOptions = {},
) {
  const query = new URLSearchParams();
  const limit = params.limit ?? 20;

  query.set("limit", String(limit));

  if (params.cursor) {
    query.set("cursor", params.cursor);
  }

  return apiFetch<PaymentListResponse>(`/payments?${query.toString()}`, options);
}

export function getPayment(paymentId: string, options: RequestOptions = {}) {
  return apiFetch<PaymentResponse>(
    `/payments/${encodeURIComponent(paymentId)}`,
    options,
  );
}

export function listApiKeys(
  params: { limit?: number; cursor?: string | null } = {},
  options: RequestOptions = {},
) {
  const query = new URLSearchParams();

  if (params.limit) {
    query.set("limit", String(params.limit));
  }

  if (params.cursor) {
    query.set("cursor", params.cursor);
  }

  const suffix = query.toString();

  return apiFetch<ApiKeyListResponse>(
    suffix ? `/api-keys?${suffix}` : "/api-keys",
    options,
  );
}

export function createApiKey(
  name: string,
  options: RequestOptions = {},
) {
  return apiFetch<CreateApiKeyResponse>("/api-keys", {
    ...jsonBody({ name }),
    ...options,
  });
}

export function revokeApiKey(id: string, options: RequestOptions = {}) {
  return apiFetch<void>(`/api-keys/${id}`, {
    ...options,
    method: "DELETE",
  });
}
