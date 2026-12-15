import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import {
  API_KEY_CREATE_ATTEMPTS,
  API_KEY_PATTERN,
  API_KEY_PREFIX_BYTES,
  API_KEY_SECRET_BYTES,
  type ApiKeyRecord,
  type CreatedApiKey,
} from './api-keys.types';

const API_KEY_SELECT = {
  id: true,
  name: true,
  prefix: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
} as const;

function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

function safeEqualHashes(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left, 'hex');
  const rightBytes = Buffer.from(right, 'hex');

  if (leftBytes.length !== rightBytes.length || leftBytes.length === 0) {
    return false;
  }

  return timingSafeEqual(leftBytes, rightBytes);
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

@Injectable()
export class ApiKeysService {
  private readonly logger = new Logger(ApiKeysService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Creates a key and returns the only copy of the full secret. The database
   * receives the public prefix and the SHA-256 hash of the secret, never the
   * raw key. A prefix collision is retried a bounded number of times.
   */
  async create(userId: string, name: string): Promise<CreatedApiKey> {
    for (let attempt = 0; attempt < API_KEY_CREATE_ATTEMPTS; attempt += 1) {
      const prefix = randomBytes(API_KEY_PREFIX_BYTES).toString('hex');
      const secret = randomBytes(API_KEY_SECRET_BYTES).toString('hex');

      try {
        const record = await this.prisma.apiKey.create({
          data: {
            userId,
            name,
            prefix,
            secretHash: hashSecret(secret),
          },
          select: API_KEY_SELECT,
        });

        return {
          record,
          key: `sgk_${prefix}_${secret}`,
        };
      } catch (error) {
        if (!isUniqueConstraintError(error)) {
          throw error;
        }

        if (attempt === API_KEY_CREATE_ATTEMPTS - 1) {
          throw new InternalServerErrorException({
            code: 'API_KEY_CREATION_FAILED',
            message: 'could not create api key',
          });
        }
      }
    }

    throw new InternalServerErrorException({
      code: 'API_KEY_CREATION_FAILED',
      message: 'could not create api key',
    });
  }

  list(userId: string): Promise<ApiKeyRecord[]> {
    return this.prisma.apiKey.findMany({
      where: { userId },
      select: API_KEY_SELECT,
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Idempotent revoke scoped to the owner. A key belonging to another user is
   * indistinguishable from a missing key and yields 404.
   */
  async revoke(userId: string, id: string): Promise<void> {
    const record = await this.prisma.apiKey.findFirst({
      where: { id, userId },
      select: { id: true, revokedAt: true },
    });

    if (!record) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'api key not found',
      });
    }

    if (record.revokedAt !== null) {
      return;
    }

    await this.prisma.apiKey.updateMany({
      where: { id: record.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * Validates a raw key and returns the owning user. The raw key and secret
   * are never logged or included in errors. Updating lastUsedAt is best effort
   * and never fails authentication.
   */
  async authenticate(rawKey: string): Promise<AuthenticatedUser | null> {
    const match = API_KEY_PATTERN.exec(rawKey);

    if (!match) {
      return null;
    }

    const prefix = match[1];
    const secret = match[2];

    if (!prefix || !secret) {
      return null;
    }

    const record = await this.prisma.apiKey.findUnique({
      where: { prefix },
      select: {
        id: true,
        secretHash: true,
        revokedAt: true,
        user: {
          select: {
            id: true,
            email: true,
            disabledAt: true,
            deletionRequestedAt: true,
          },
        },
      },
    });

    if (
      !record ||
      record.revokedAt !== null ||
      record.user.disabledAt !== null ||
      record.user.deletionRequestedAt !== null
    ) {
      return null;
    }

    if (!safeEqualHashes(hashSecret(secret), record.secretHash)) {
      return null;
    }

    try {
      await this.prisma.apiKey.update({
        where: { id: record.id },
        data: { lastUsedAt: new Date() },
      });
    } catch {
      this.logger.warn(`api key ${record.id} lastUsedAt update failed`);
    }

    return {
      id: record.user.id,
      email: record.user.email,
    };
  }
}
