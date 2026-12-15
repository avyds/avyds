import type { UserRole } from '@prisma/client';

export interface PublicUser {
  id: string;
  email: string;
  displayName: string | null;
  role: UserRole;
  emailVerifiedAt: Date | null;
  createdAt: Date;
}

export interface AuthUserRecord extends PublicUser {
  passwordHash: string;
  disabledAt: Date | null;
  deletionRequestedAt: Date | null;
}

export interface CreateUserInput {
  email: string;
  passwordHash: string;
}
