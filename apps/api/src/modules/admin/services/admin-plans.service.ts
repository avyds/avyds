import { Injectable } from '@nestjs/common';
import { Prisma, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import {
  AdminAuditService,
  type AuditActor,
} from '../audit/admin-audit.service';
import type { CreatePlanDto, UpdatePlanDto } from '../dto/admin-plans.dto';
import type { AdminPlanView } from '../types/admin.types';
import {
  adminConflict,
  adminInvalidRequest,
  adminNotFound,
  planHasActiveSubscriptions,
} from '../utils/admin-errors';

const FREE_PLAN_ID = 'free';

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

function sameStringArray(left: string[], right: string[]): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

@Injectable()
export class AdminPlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  list(): Promise<AdminPlanView[]> {
    return this.prisma.plan.findMany({
      orderBy: [{ priceToman: 'asc' }, { id: 'asc' }],
    });
  }

  async create(
    actor: AuditActor,
    dto: CreatePlanDto,
    requestId?: string,
  ): Promise<AdminPlanView> {
    this.assertFreeInvariants(dto.id, dto.isActive, dto.priceToman);

    try {
      const plan = await this.prisma.$transaction(async (tx) => {
        const created = await tx.plan.create({
          data: {
            id: dto.id,
            name: dto.name,
            monthlyJobQuota: dto.monthlyJobQuota,
            dailyJobQuota: dto.dailyJobQuota,
            maxCandles: dto.maxCandles,
            maxConcurrentJobs: dto.maxConcurrentJobs,
            allowedAnalyses: dto.allowedAnalyses,
            allowedMethods: dto.allowedMethods,
            priceToman: dto.priceToman,
            currency: dto.currency,
            isActive: dto.isActive,
          },
        });

        await this.audit.record(
          {
            actor,
            action: 'PLAN_CREATED',
            targetType: 'PLAN',
            targetId: created.id,
            metadata: {
              name: created.name,
              priceToman: created.priceToman,
              isActive: created.isActive,
            },
            requestId,
          },
          tx,
        );

        return created;
      });

      return plan;
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw adminConflict('CONFLICT', 'plan already exists');
      }

      throw error;
    }
  }

  async update(
    actor: AuditActor,
    planId: string,
    dto: UpdatePlanDto,
    requestId?: string,
  ): Promise<AdminPlanView> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "plans" WHERE id = ${planId} FOR UPDATE
      `;

      if (locked.length === 0) {
        throw adminNotFound('plan not found');
      }

      const existing = await tx.plan.findUniqueOrThrow({
        where: { id: planId },
      });

      if (planId === FREE_PLAN_ID) {
        this.assertFreeInvariants(
          planId,
          dto.isActive ?? existing.isActive,
          dto.priceToman ?? existing.priceToman,
        );
      }

      if (
        dto.isActive === false &&
        existing.isActive &&
        planId !== FREE_PLAN_ID
      ) {
        const activeSubscriptions = await tx.subscription.count({
          where: { planId, status: SubscriptionStatus.ACTIVE },
        });

        if (activeSubscriptions > 0) {
          throw planHasActiveSubscriptions();
        }
      }

      const data: Prisma.PlanUpdateInput = {};
      const changes: Record<string, { from: unknown; to: unknown }> = {};

      if (dto.name !== undefined && dto.name !== existing.name) {
        data.name = dto.name;
        changes.name = { from: existing.name, to: dto.name };
      }

      if (
        dto.monthlyJobQuota !== undefined &&
        dto.monthlyJobQuota !== existing.monthlyJobQuota
      ) {
        data.monthlyJobQuota = dto.monthlyJobQuota;
        changes.monthlyJobQuota = {
          from: existing.monthlyJobQuota,
          to: dto.monthlyJobQuota,
        };
      }

      if (
        dto.dailyJobQuota !== undefined &&
        dto.dailyJobQuota !== existing.dailyJobQuota
      ) {
        data.dailyJobQuota = dto.dailyJobQuota;
        changes.dailyJobQuota = {
          from: existing.dailyJobQuota,
          to: dto.dailyJobQuota,
        };
      }

      if (
        dto.maxCandles !== undefined &&
        dto.maxCandles !== existing.maxCandles
      ) {
        data.maxCandles = dto.maxCandles;
        changes.maxCandles = {
          from: existing.maxCandles,
          to: dto.maxCandles,
        };
      }

      if (
        dto.maxConcurrentJobs !== undefined &&
        dto.maxConcurrentJobs !== existing.maxConcurrentJobs
      ) {
        data.maxConcurrentJobs = dto.maxConcurrentJobs;
        changes.maxConcurrentJobs = {
          from: existing.maxConcurrentJobs,
          to: dto.maxConcurrentJobs,
        };
      }

      if (
        dto.allowedAnalyses !== undefined &&
        !sameStringArray(dto.allowedAnalyses, existing.allowedAnalyses)
      ) {
        data.allowedAnalyses = dto.allowedAnalyses;
        changes.allowedAnalyses = {
          from: existing.allowedAnalyses,
          to: dto.allowedAnalyses,
        };
      }

      if (
        dto.allowedMethods !== undefined &&
        !sameStringArray(dto.allowedMethods, existing.allowedMethods)
      ) {
        data.allowedMethods = dto.allowedMethods;
        changes.allowedMethods = {
          from: existing.allowedMethods,
          to: dto.allowedMethods,
        };
      }

      if (
        dto.priceToman !== undefined &&
        dto.priceToman !== existing.priceToman
      ) {
        data.priceToman = dto.priceToman;
        changes.priceToman = {
          from: existing.priceToman,
          to: dto.priceToman,
        };
      }

      if (dto.currency !== undefined && dto.currency !== existing.currency) {
        data.currency = dto.currency;
        changes.currency = {
          from: existing.currency,
          to: dto.currency,
        };
      }

      if (dto.isActive !== undefined && dto.isActive !== existing.isActive) {
        data.isActive = dto.isActive;
        changes.isActive = {
          from: existing.isActive,
          to: dto.isActive,
        };
      }

      if (Object.keys(changes).length === 0) {
        return existing;
      }

      const updated = await tx.plan.update({
        where: { id: planId },
        data,
      });

      await this.audit.record(
        {
          actor,
          action: 'PLAN_UPDATED',
          targetType: 'PLAN',
          targetId: planId,
          metadata: { changes },
          requestId,
        },
        tx,
      );

      return updated;
    });
  }

  private assertFreeInvariants(
    planId: string,
    isActive: boolean,
    priceToman: number,
  ): void {
    if (planId !== FREE_PLAN_ID) {
      return;
    }

    if (!isActive) {
      throw adminInvalidRequest('free plan must remain active');
    }

    if (priceToman !== 0) {
      throw adminInvalidRequest('free plan price must remain 0');
    }
  }
}
