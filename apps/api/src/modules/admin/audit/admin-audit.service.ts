import { Injectable } from '@nestjs/common';
import {
  Prisma,
  type AdminAuditAction,
  type AdminAuditTarget,
} from '@prisma/client';
import { PrismaService } from '../../../infra/prisma/prisma.service';

export interface AuditActor {
  /**
   * Null for system actors with no user row (e.g. the DLQ replay operator
   * script); `admin_audit_logs.actor_user_id` is nullable for this case.
   */
  id: string | null;
  email: string;
}

export interface AuditRecordInput {
  actor: AuditActor;
  action: AdminAuditAction;
  targetType: AdminAuditTarget;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
  requestId?: string;
}

const MAX_METADATA_BYTES = 8192;

function boundedMetadata(
  metadata: Record<string, unknown> | undefined,
): Prisma.InputJsonValue | undefined {
  if (!metadata) {
    return undefined;
  }

  const serialized = JSON.stringify(metadata);

  if (Buffer.byteLength(serialized, 'utf8') > MAX_METADATA_BYTES) {
    return {
      truncated: true,
      note: 'metadata exceeded the audit size limit',
    };
  }

  return metadata as Prisma.InputJsonValue;
}

/**
 * Append-only audit trail for admin mutations. There is deliberately no
 * update or delete API. The actor email is snapshotted so history survives an
 * account rename or removal.
 */
@Injectable()
export class AdminAuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(
    input: AuditRecordInput,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const client = tx ?? this.prisma;

    await client.adminAuditLog.create({
      data: {
        actorUserId: input.actor.id,
        actorEmail: input.actor.email,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        metadata: boundedMetadata(input.metadata) ?? Prisma.JsonNull,
        requestId: input.requestId ?? null,
      },
    });
  }
}
