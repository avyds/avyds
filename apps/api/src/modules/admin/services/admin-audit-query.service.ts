import { Injectable } from '@nestjs/common';
import { AdminAuditTarget, Prisma } from '@prisma/client';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { AdminListAuditQueryDto } from '../dto/admin-audit.dto';
import type { AdminAuditView } from '../types/admin.types';
import { adminDateRange } from '../utils/admin-dates';
import { adminNotFound } from '../utils/admin-errors';
import {
  adminCursorWhere,
  decodeAdminCursor,
  toAdminPage,
  type AdminPage,
} from '../utils/admin-pagination';

@Injectable()
export class AdminAuditQueryService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    query: AdminListAuditQueryDto,
  ): Promise<AdminPage<AdminAuditView>> {
    const cursor = decodeAdminCursor(query.cursor);
    const range = adminDateRange(query.from, query.to);
    const filters: Prisma.AdminAuditLogWhereInput[] = [];

    if (cursor) {
      filters.push(adminCursorWhere(cursor));
    }

    const where: Prisma.AdminAuditLogWhereInput = {
      ...(query.action ? { action: query.action } : {}),
      ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
      ...(query.targetType ? { targetType: query.targetType } : {}),
      ...(query.targetId ? { targetId: query.targetId } : {}),
      ...(range ? { createdAt: range } : {}),
      ...(filters.length > 0 ? { AND: filters } : {}),
    };

    const rows = await this.prisma.adminAuditLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });

    return toAdminPage(
      rows.map((row) => ({
        id: row.id,
        actorUserId: row.actorUserId,
        actorEmail: row.actorEmail,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        metadata: row.metadata,
        requestId: row.requestId,
        createdAt: row.createdAt,
      })),
      query.limit,
    );
  }

  async listForUser(
    userId: string,
    query: AdminListAuditQueryDto,
  ): Promise<AdminPage<AdminAuditView>> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!user) {
      throw adminNotFound('user not found');
    }

    return this.list({
      ...query,
      targetType: AdminAuditTarget.USER,
      targetId: userId,
    });
  }
}
