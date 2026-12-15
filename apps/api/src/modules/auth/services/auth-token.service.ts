import { createHash, randomBytes } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthTokenPurpose, Prisma, type AuthToken } from '@prisma/client';
import { PrismaService } from '../../../infra/prisma/prisma.service';

const TOKEN_BYTES = 32;

export function hashAuthToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function invalidToken(): BadRequestException {
  return new BadRequestException({
    code: 'INVALID_TOKEN',
    message: 'token is invalid or expired',
  });
}

@Injectable()
export class AuthTokenService {
  private readonly ttlMinutes: Record<AuthTokenPurpose, number>;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.ttlMinutes = {
      [AuthTokenPurpose.EMAIL_VERIFICATION]: config.getOrThrow<number>(
        'EMAIL_VERIFICATION_TTL_MINUTES',
      ),
      [AuthTokenPurpose.EMAIL_CHANGE]: config.getOrThrow<number>(
        'EMAIL_CHANGE_TTL_MINUTES',
      ),
      [AuthTokenPurpose.PASSWORD_RESET]: config.getOrThrow<number>(
        'PASSWORD_RESET_TTL_MINUTES',
      ),
    };
  }

  /**
   * Issues one single-use token and invalidates any previous token of the same
   * purpose for that user. Only the SHA-256 hash is persisted; the raw token is
   * returned once for the mailer.
   */
  async issue(
    userId: string,
    purpose: AuthTokenPurpose,
    options: { newEmail?: string } = {},
    tx?: Prisma.TransactionClient,
  ): Promise<string> {
    const client = tx ?? this.prisma;
    const now = new Date();
    const rawToken = randomBytes(TOKEN_BYTES).toString('base64url');
    const ttlMinutes = this.ttlMinutes[purpose];

    await client.authToken.updateMany({
      where: { userId, purpose, usedAt: null },
      data: { usedAt: now },
    });

    await client.authToken.create({
      data: {
        userId,
        purpose,
        tokenHash: hashAuthToken(rawToken),
        newEmail: options.newEmail?.trim().toLowerCase() ?? null,
        expiresAt: new Date(now.getTime() + ttlMinutes * 60_000),
      },
    });

    return rawToken;
  }

  /**
   * Atomically marks a token used. Callers must run the associated account
   * mutation in the same transaction so a failure rolls the token back.
   */
  async consume(
    tx: Prisma.TransactionClient,
    rawToken: string,
    purpose: AuthTokenPurpose,
  ): Promise<AuthToken> {
    if (!rawToken || rawToken.length > 512) {
      throw invalidToken();
    }

    const tokenHash = hashAuthToken(rawToken);
    const now = new Date();
    const record = await tx.authToken.findUnique({
      where: { tokenHash },
    });

    if (
      !record ||
      record.purpose !== purpose ||
      record.usedAt !== null ||
      record.expiresAt.getTime() <= now.getTime()
    ) {
      throw invalidToken();
    }

    const consumed = await tx.authToken.updateMany({
      where: {
        id: record.id,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: { usedAt: now },
    });

    if (consumed.count !== 1) {
      throw invalidToken();
    }

    return record;
  }

  async invalidateForUser(
    userId: string,
    purpose: AuthTokenPurpose,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const client = tx ?? this.prisma;

    await client.authToken.updateMany({
      where: { userId, purpose, usedAt: null },
      data: { usedAt: new Date() },
    });
  }

  /**
   * Best-effort cleanup of expired rows. Retained used tokens are useful for a
   * short audit window, then removed by the daily auth maintenance sweeper.
   * The cutoff is fixed at 7 days: rows whose expiresAt or usedAt is older
   * than that are stale. When batchSize/maxBatches are given (the daily
   * AuthRetentionSweeper always passes them), deletes run in bounded batches
   * of selected ids with the stale predicate re-checked on delete, mirroring
   * JobsRetentionSweeper; without options the historical single deleteMany
   * behaviour is preserved.
   */
  async deleteStale(
    now = new Date(),
    options: { batchSize?: number; maxBatches?: number } = {},
  ): Promise<number> {
    const cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const where: Prisma.AuthTokenWhereInput = {
      OR: [{ expiresAt: { lt: cutoff } }, { usedAt: { lt: cutoff } }],
    };

    if (options.batchSize === undefined || options.maxBatches === undefined) {
      const result = await this.prisma.authToken.deleteMany({ where });

      return result.count;
    }

    const { batchSize, maxBatches } = options;
    let deleted = 0;
    let batches = 0;

    while (batches < maxBatches) {
      const rows = await this.prisma.authToken.findMany({
        where,
        select: { id: true },
        orderBy: { createdAt: 'asc' },
        take: batchSize,
      });

      if (rows.length === 0) {
        break;
      }

      batches += 1;

      const result = await this.prisma.authToken.deleteMany({
        where: { id: { in: rows.map((row) => row.id) }, ...where },
      });

      deleted += result.count;

      // A concurrent writer changed at least one selected row. Stop instead
      // of spinning on the same rows; the next daily run picks up the rest.
      if (result.count < rows.length) {
        break;
      }
    }

    return deleted;
  }
}
