import { Injectable } from '@nestjs/common';
import { Prisma, SubscriptionStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { AuthService } from '../../auth/auth.service';
import type { SessionSummary } from '../../auth/auth.types';
import { MeteringService } from '../../metering/metering.service';
import type { UsageSummary } from '../../metering/metering.types';
import { SubscriptionsService } from '../../subscriptions/subscriptions.service';
import type { SubscriptionWithPlan } from '../../subscriptions/subscriptions.types';
import { UsersService } from '../../users/users.service';
import {
  AdminAuditService,
  type AuditActor,
} from '../audit/admin-audit.service';
import { AdminJobsService } from './admin-jobs.service';
import { AdminPaymentsService } from './admin-payments.service';
import type {
  AdminDisableUserDto,
  AdminListUsersQueryDto,
  AdminRevokeApiKeysDto,
  AdminUpdateProfileDto,
  AdminUpdateRoleDto,
} from '../dto/admin-users.dto';
import type { AdminPageQueryDto } from '../dto/admin-page-query.dto';
import type {
  AdminApiKeyView,
  AdminSubscriptionView,
  AdminUserDetail,
  AdminUserListItem,
  AdminUserProfile,
} from '../types/admin.types';
import {
  adminConflict,
  adminNotFound,
  cannotModifySelf,
  emailNotConfigured,
  lastAdmin,
} from '../utils/admin-errors';
import {
  adminCursorWhere,
  decodeAdminCursor,
  toAdminPage,
  type AdminPage,
} from '../utils/admin-pagination';

const ADMIN_USER_SELECT = {
  id: true,
  email: true,
  displayName: true,
  role: true,
  emailVerifiedAt: true,
  lastLoginAt: true,
  disabledAt: true,
  deletionRequestedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const API_KEY_SELECT = {
  id: true,
  name: true,
  prefix: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
} as const;

function statusFilter(
  status: AdminListUsersQueryDto['status'],
): Prisma.UserWhereInput {
  switch (status) {
    case 'active':
      return { disabledAt: null, deletionRequestedAt: null };
    case 'disabled':
      return { disabledAt: { not: null } };
    case 'deletion_requested':
      return { deletionRequestedAt: { not: null } };
    default:
      return {};
  }
}

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly usersService: UsersService,
    private readonly authService: AuthService,
    private readonly subscriptionsService: SubscriptionsService,
    private readonly meteringService: MeteringService,
    private readonly paymentsService: AdminPaymentsService,
    private readonly jobsService: AdminJobsService,
    private readonly audit: AdminAuditService,
  ) {}

  async list(
    query: AdminListUsersQueryDto,
  ): Promise<AdminPage<AdminUserListItem>> {
    const cursor = decodeAdminCursor(query.cursor);
    const filters: Prisma.UserWhereInput[] = [];
    const search = query.query?.trim();

    if (cursor) {
      filters.push(adminCursorWhere(cursor));
    }

    if (search) {
      filters.push({
        OR: [
          { email: { contains: search, mode: 'insensitive' } },
          { displayName: { contains: search, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.UserWhereInput = {
      ...statusFilter(query.status),
      ...(query.role ? { role: query.role } : {}),
      ...(query.verified === 'true'
        ? { emailVerifiedAt: { not: null } }
        : query.verified === 'false'
          ? { emailVerifiedAt: null }
          : {}),
      ...(query.planId
        ? {
            subscriptions: {
              some: {
                planId: query.planId,
                status: SubscriptionStatus.ACTIVE,
              },
            },
          }
        : {}),
      ...(filters.length > 0 ? { AND: filters } : {}),
    };

    const rows = await this.prisma.user.findMany({
      where,
      select: {
        ...ADMIN_USER_SELECT,
        subscriptions: {
          where: { status: SubscriptionStatus.ACTIVE },
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: { plan: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });

    return toAdminPage(
      rows.map((row) => {
        const { subscriptions, ...user } = row;

        return {
          ...user,
          subscription: subscriptions[0]
            ? this.toSubscriptionView(subscriptions[0])
            : null,
        };
      }),
      query.limit,
    );
  }

  getDetail(userId: string): Promise<AdminUserDetail> {
    return this.detail(userId);
  }

  async updateProfile(
    actor: AuditActor,
    userId: string,
    dto: AdminUpdateProfileDto,
    requestId?: string,
  ): Promise<AdminUserDetail> {
    await this.requireUser(userId);

    await this.prisma.$transaction(async (tx) => {
      const updated = await this.usersService.updateDisplayName(
        userId,
        dto.displayName ?? null,
        tx,
      );

      await this.audit.record(
        {
          actor,
          action: 'USER_PROFILE_UPDATED',
          targetType: 'USER',
          targetId: userId,
          metadata: { displayName: updated.displayName },
          requestId,
        },
        tx,
      );
    });

    return this.detail(userId);
  }

  async updateRole(
    actor: AuditActor,
    userId: string,
    dto: AdminUpdateRoleDto,
    requestId?: string,
  ): Promise<AdminUserDetail> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockAdministrators(tx);

      const target = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true, disabledAt: true },
      });

      if (!target) {
        throw adminNotFound('user not found');
      }

      if (target.id === actor.id && dto.role !== target.role) {
        throw cannotModifySelf();
      }

      if (target.role === dto.role) {
        return;
      }

      if (
        target.role === UserRole.ADMIN &&
        target.disabledAt === null &&
        dto.role === UserRole.USER
      ) {
        const admins = await tx.user.count({
          where: { role: UserRole.ADMIN, disabledAt: null },
        });

        if (admins <= 1) {
          throw lastAdmin();
        }
      }

      await tx.user.update({
        where: { id: userId },
        data: { role: dto.role },
      });

      await this.audit.record(
        {
          actor,
          action: 'USER_ROLE_CHANGED',
          targetType: 'USER',
          targetId: userId,
          metadata: { from: target.role, to: dto.role },
          requestId,
        },
        tx,
      );
    });

    return this.detail(userId);
  }

  async disable(
    actor: AuditActor,
    userId: string,
    dto: AdminDisableUserDto,
    requestId?: string,
  ): Promise<AdminUserDetail> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockAdministrators(tx);

      const target = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true, disabledAt: true },
      });

      if (!target) {
        throw adminNotFound('user not found');
      }

      if (target.id === actor.id) {
        throw cannotModifySelf();
      }

      if (target.role === UserRole.ADMIN && target.disabledAt === null) {
        const admins = await tx.user.count({
          where: { role: UserRole.ADMIN, disabledAt: null },
        });

        if (admins <= 1) {
          throw lastAdmin();
        }
      }

      const now = new Date();

      await tx.user.update({
        where: { id: userId },
        data: { disabledAt: now },
      });

      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });

      await this.audit.record(
        {
          actor,
          action: 'USER_DISABLED',
          targetType: 'USER',
          targetId: userId,
          metadata: {
            reason: dto.reason,
            alreadyDisabled: target.disabledAt !== null,
          },
          requestId,
        },
        tx,
      );
    });

    return this.detail(userId);
  }

  async enable(
    actor: AuditActor,
    userId: string,
    requestId?: string,
  ): Promise<AdminUserDetail> {
    await this.requireUser(userId);

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { disabledAt: null, deletionRequestedAt: null },
      });

      await this.audit.record(
        {
          actor,
          action: 'USER_ENABLED',
          targetType: 'USER',
          targetId: userId,
          requestId,
        },
        tx,
      );
    });

    return this.detail(userId);
  }

  async revokeSessions(
    actor: AuditActor,
    userId: string,
    requestId?: string,
  ): Promise<void> {
    await this.requireUser(userId);

    await this.prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await this.audit.record(
        {
          actor,
          action: 'USER_SESSIONS_REVOKED',
          targetType: 'USER',
          targetId: userId,
          requestId,
        },
        tx,
      );
    });
  }

  async listSessions(userId: string): Promise<SessionSummary[]> {
    await this.requireUser(userId);
    return this.authService.listSessions(userId);
  }

  async listApiKeys(
    userId: string,
    query: AdminPageQueryDto,
  ): Promise<AdminPage<AdminApiKeyView>> {
    await this.requireUser(userId);

    const cursor = decodeAdminCursor(query.cursor);
    const rows = await this.prisma.apiKey.findMany({
      where: { userId, ...adminCursorWhere(cursor) },
      select: API_KEY_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });

    return toAdminPage(rows, query.limit);
  }

  async revokeApiKeys(
    actor: AuditActor,
    userId: string,
    dto: AdminRevokeApiKeysDto | undefined,
    requestId?: string,
  ): Promise<void> {
    await this.requireUser(userId);

    const apiKeyId = dto?.apiKeyId;

    await this.prisma.$transaction(async (tx) => {
      let count: number;

      if (apiKeyId) {
        const record = await tx.apiKey.findFirst({
          where: { id: apiKeyId, userId },
          select: { id: true },
        });

        if (!record) {
          throw adminNotFound('api key not found');
        }

        const result = await tx.apiKey.updateMany({
          where: { id: record.id, userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });

        count = result.count;
      } else {
        const result = await tx.apiKey.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });

        count = result.count;
      }

      await this.audit.record(
        {
          actor,
          action: 'USER_API_KEYS_REVOKED',
          targetType: 'USER',
          targetId: userId,
          metadata: {
            apiKeyId: apiKeyId ?? null,
            revokedCount: count,
          },
          requestId,
        },
        tx,
      );
    });
  }

  async resendVerification(
    actor: AuditActor,
    userId: string,
    requestId?: string,
  ): Promise<void> {
    await this.requireUser(userId);

    if (!this.authService.canDeliverEmail()) {
      throw emailNotConfigured();
    }

    // Audit-first intent: if this insert fails the request fails before any
    // mail is sent, so a retry sends exactly one email. If delivery fails
    // afterwards the requested row is kept on purpose (the operator sees the
    // attempt); mail delivery is at-least-once, see SAAS_ADMIN_FA.md.
    await this.audit.record({
      actor,
      action: 'USER_VERIFICATION_RESENT',
      targetType: 'USER',
      targetId: userId,
      metadata: { mail: 'requested' },
      requestId,
    });

    await this.authService.requestEmailVerification(userId);
  }

  async sendPasswordReset(
    actor: AuditActor,
    userId: string,
    requestId?: string,
  ): Promise<void> {
    const target = await this.requireUser(userId);

    if (!this.authService.canDeliverEmail()) {
      throw emailNotConfigured();
    }

    // Same intent-first ordering as resendVerification. Note that
    // requestPasswordReset swallows delivery errors by design (the public
    // endpoint must not reveal whether an account exists), so this action
    // cannot report a failed send; the requested row is the durable record.
    await this.audit.record({
      actor,
      action: 'USER_PASSWORD_RESET_SENT',
      targetType: 'USER',
      targetId: userId,
      metadata: { mail: 'requested' },
      requestId,
    });

    await this.authService.requestPasswordReset(target.email);
  }

  async cancelDeletion(
    actor: AuditActor,
    userId: string,
    requestId?: string,
  ): Promise<AdminUserDetail> {
    const target = await this.requireUser(userId);

    if (target.deletionRequestedAt === null) {
      throw adminConflict('CONFLICT', 'no deletion request is pending');
    }

    const deletionDisabled =
      target.deletionRequestedAt !== null &&
      (target.disabledAt === null ||
        target.disabledAt.getTime() === target.deletionRequestedAt.getTime());

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          deletionRequestedAt: null,
          // Do not undo an independent abuse disable. Only re-enable when the
          // disable timestamp came from the deletion request itself.
          ...(deletionDisabled ? { disabledAt: null } : {}),
        },
      });

      await this.audit.record(
        {
          actor,
          action: 'USER_DELETION_CANCELED',
          targetType: 'USER',
          targetId: userId,
          requestId,
        },
        tx,
      );
    });

    return this.detail(userId);
  }

  async getUsage(userId: string): Promise<UsageSummary> {
    await this.requireUser(userId);
    return this.meteringService.getUsageForAdmin(userId);
  }

  private async requireUser(userId: string): Promise<AdminUserProfile> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: ADMIN_USER_SELECT,
    });

    if (!user) {
      throw adminNotFound('user not found');
    }

    return user;
  }

  private async detail(userId: string): Promise<AdminUserDetail> {
    const now = new Date();
    const row = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        ...ADMIN_USER_SELECT,
        subscriptions: {
          where: { status: SubscriptionStatus.ACTIVE },
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: { plan: true },
        },
      },
    });

    if (!row) {
      throw adminNotFound('user not found');
    }

    const { subscriptions, ...user } = row;

    const [
      paymentsCount,
      jobsCount,
      apiKeysCount,
      sessions,
      recentPayments,
      recentJobs,
    ] = await Promise.all([
      this.prisma.payment.count({ where: { userId } }),
      this.prisma.job.count({ where: { userId } }),
      this.prisma.apiKey.count({ where: { userId } }),
      this.prisma.refreshToken.findMany({
        where: {
          userId,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        select: { sessionId: true },
        distinct: ['sessionId'],
      }),
      this.paymentsService.listForUser(userId, { limit: 5 }),
      this.jobsService.listForUser(userId, { limit: 5 }),
    ]);

    return {
      user,
      subscription: subscriptions[0]
        ? this.toSubscriptionView(subscriptions[0])
        : null,
      counts: {
        payments: paymentsCount,
        jobs: jobsCount,
        apiKeys: apiKeysCount,
        sessions: sessions.length,
      },
      recentPayments: recentPayments.items,
      recentJobs: recentJobs.items,
    };
  }

  private toSubscriptionView(
    subscription: SubscriptionWithPlan,
  ): AdminSubscriptionView {
    return {
      ...this.subscriptionsService.toSummary(subscription),
      userId: subscription.userId,
      planId: subscription.planId,
      createdAt: subscription.createdAt,
    };
  }

  /**
   * Serializes admin demotions/disables. Role changes are rare, so locking the
   * current administrator rows inside the transaction prevents two requests
   * from each observing two admins and removing both.
   */
  private lockAdministrators(tx: Prisma.TransactionClient): Promise<unknown> {
    return tx.$queryRaw`
      SELECT id FROM "users" WHERE role = 'ADMIN'::"UserRole" FOR UPDATE
    `;
  }
}
