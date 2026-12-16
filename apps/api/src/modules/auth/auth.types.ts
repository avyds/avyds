import type { PublicUser } from '../users/users.types';

export interface AuthenticatedUser {
  id: string;
  email: string;
}

export interface AccessTokenPayload {
  sub: string;
  email: string;
  type: 'access';
}

export interface SessionResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
}

/**
 * Register outcome when REQUIRE_VERIFIED_EMAIL is on: the account exists but no
 * session is issued until the address is verified and the user logs in.
 */
export interface EmailVerificationRequiredResult {
  user: PublicUser;
  requiresEmailVerification: true;
}

export type RegisterResult = SessionResult | EmailVerificationRequiredResult;

export interface SessionSummary {
  id: string;
  userAgent: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  current: boolean;
}
