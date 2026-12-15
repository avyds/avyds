import { Injectable, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { PasswordHasher } from '../auth/services/password-hasher.service';
import { AuthUserRecord, CreateUserInput, PublicUser } from './users.types';

const PUBLIC_USER_SELECT = {
  id: true,
  email: true,
  displayName: true,
  role: true,
  emailVerifiedAt: true,
  createdAt: true,
} as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  /**
   * Auth-only lookup. The returned record includes passwordHash and must never
   * be returned from a controller.
   */
  findAuthByEmail(email: string): Promise<AuthUserRecord | null> {
    return this.prisma.user.findUnique({
      where: { email },
    });
  }

  findPublicById(id: string): Promise<PublicUser | null> {
    return this.prisma.user.findUnique({
      where: { id },
      select: PUBLIC_USER_SELECT,
    });
  }

  findAccessById(id: string): Promise<{
    disabledAt: Date | null;
    deletionRequestedAt: Date | null;
  } | null> {
    return this.prisma.user.findUnique({
      where: { id },
      select: { disabledAt: true, deletionRequestedAt: true },
    });
  }

  async updateDisplayName(
    id: string,
    displayName: string | null,
    tx?: Prisma.TransactionClient,
  ): Promise<PublicUser> {
    const normalized =
      displayName === null || displayName.trim().length === 0
        ? null
        : displayName.trim();
    const client = tx ?? this.prisma;

    return client.user.update({
      where: { id },
      data: { displayName: normalized },
      select: PUBLIC_USER_SELECT,
    });
  }

  /**
   * Self-service deletion request. Financial history is preserved; the account
   * is disabled immediately and an administrator can cancel the request later.
   * Hard deletion/anonymization is intentionally out of scope.
   */
  async requestDeletion(userId: string, password: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || user.disabledAt !== null) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    const matches = await this.passwordHasher.verify(
      user.passwordHash,
      password,
    );

    if (!matches) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'invalid email or password',
      });
    }

    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          disabledAt: now,
          deletionRequestedAt: now,
        },
      });

      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });

      await tx.authToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: now },
      });
    });
  }

  create(
    input: CreateUserInput,
    tx?: Prisma.TransactionClient,
  ): Promise<PublicUser> {
    const client = tx ?? this.prisma;

    return client.user.create({
      data: {
        email: input.email,
        passwordHash: input.passwordHash,
      },
      select: PUBLIC_USER_SELECT,
    });
  }

  toPublicUser(user: PublicUser): PublicUser {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      emailVerifiedAt: user.emailVerifiedAt,
      createdAt: user.createdAt,
    };
  }
}
