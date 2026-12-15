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

export interface SessionSummary {
  id: string;
  userAgent: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  current: boolean;
}
