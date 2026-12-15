import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { AuthTokenService } from './services/auth-token.service';

const DAY_MS = 24 * 60 * 60 * 1000;

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

@Injectable()
export class AuthRetentionSweeper {
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly logger: Logger,
    private readonly authTokenService: AuthTokenService,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_3AM, { timeZone: 'UTC' })
  async handleInterval(): Promise<void> {
    if (!this.config.getOrThrow<boolean>('AUTH_RETENTION_ENABLED')) {
      return;
    }

    if (this.running) {
      return;
    }

    this.running = true;
    const startedAt = Date.now();

    try {
      await this.sweepOnce();
    } catch (error) {
      this.logger.error(
        `auth_retention_sweep_failed errorName=${errorName(error)} durationMs=${
          Date.now() - startedAt
        }`,
      );
    } finally {
      this.running = false;
    }
  }

  /**
   * Deletes stale auth rows in bounded batches, mirroring JobsRetentionSweeper.
   * AuthToken rows go through AuthTokenService.deleteStale (fixed 7-day cutoff
   * on expiresAt/usedAt). A RefreshToken row is deleted only when it was
   * revoked more than REFRESH_TOKEN_RETENTION_DAYS ago, or when it was never
   * revoked and expired more than that long ago; an active session
   * (revokedAt=null and expiresAt in the future) never matches, and a recently
   * revoked token is kept for the full grace window even if its expiresAt is
   * already older than the cutoff. The default 30-day grace equals the default
   * REFRESH_TOKEN_TTL_DAYS, so a revoked token stays around for at least its
   * full would-be validity window after revocation — long enough for the
   * future refresh-token-reuse detection (#34) to spot a replayed rotated
   * token. Do not set REFRESH_TOKEN_RETENTION_DAYS below
   * REFRESH_TOKEN_TTL_DAYS if reuse detection is planned.
   */
  async sweepOnce(
    now = new Date(),
  ): Promise<{ deletedAuthTokens: number; deletedRefreshTokens: number }> {
    const retentionDays = this.config.getOrThrow<number>(
      'REFRESH_TOKEN_RETENTION_DAYS',
    );
    const batchSize = this.config.getOrThrow<number>(
      'AUTH_RETENTION_BATCH_SIZE',
    );
    const maxBatches = this.config.getOrThrow<number>(
      'AUTH_RETENTION_MAX_BATCHES',
    );
    const cutoff = new Date(now.getTime() - retentionDays * DAY_MS);
    const startedAt = Date.now();

    const deletedAuthTokens = await this.authTokenService.deleteStale(now, {
      batchSize,
      maxBatches,
    });

    const where: Prisma.RefreshTokenWhereInput = {
      OR: [
        { revokedAt: { lt: cutoff } },
        { revokedAt: null, expiresAt: { lt: cutoff } },
      ],
    };

    let deletedRefreshTokens = 0;
    let batches = 0;

    while (batches < maxBatches) {
      const rows = await this.prisma.refreshToken.findMany({
        where,
        select: { id: true },
        orderBy: { createdAt: 'asc' },
        take: batchSize,
      });

      if (rows.length === 0) {
        break;
      }

      batches += 1;

      const deleted = await this.prisma.refreshToken.deleteMany({
        where: { id: { in: rows.map((row) => row.id) }, ...where },
      });

      deletedRefreshTokens += deleted.count;

      // A concurrent writer changed at least one selected row (for example a
      // token was revoked or rotated). Stop instead of spinning on the same
      // rows; the next daily run will pick up whatever is still eligible.
      if (deleted.count < rows.length) {
        break;
      }
    }

    this.logger.log(
      `auth_retention_sweep deletedAuthTokens=${deletedAuthTokens} deletedRefreshTokens=${deletedRefreshTokens} batches=${batches} durationMs=${
        Date.now() - startedAt
      } cutoff=${cutoff.toISOString()}`,
    );

    return { deletedAuthTokens, deletedRefreshTokens };
  }
}
