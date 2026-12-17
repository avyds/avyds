import type {
  PaymentSummary,
  PublicUser,
  SubscriptionSummary,
} from "./contracts";

export interface SessionSummary {
  id: string;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

export interface SessionsResponse {
  sessions: SessionSummary[];
}

export interface UpdateProfileRequest {
  displayName?: string | null;
}

export interface UpdateProfileResponse {
  user: PublicUser;
}

export interface RequestDeletionRequest {
  password: string;
  confirmation: "DELETE";
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}

export interface VerifyEmailRequest {
  token: string;
}

export interface ChangeEmailRequest {
  currentPassword: string;
  newEmail: string;
}

export interface AcceptedResponse {
  status: "accepted";
}

export interface SubscriptionHistoryResponse {
  subscriptions: SubscriptionSummary[];
}

export interface PaymentListResponse {
  payments: PaymentSummary[];
  nextCursor: string | null;
}

export interface PaymentResponse {
  payment: PaymentSummary;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreatedApiKey {
  id: string;
  name: string;
  prefix: string;
  key: string;
  createdAt: string;
}

export interface ApiKeyListResponse {
  apiKeys: ApiKeyRecord[];
  nextCursor: string | null;
}

export interface CreateApiKeyResponse {
  apiKey: CreatedApiKey;
}
