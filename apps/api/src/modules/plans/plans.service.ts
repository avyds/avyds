import { Injectable } from '@nestjs/common';
import type { Plan } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { PlanSummary } from './plans.types';

@Injectable()
export class PlansService {
  constructor(private readonly prisma: PrismaService) {}

  listActive(): Promise<Plan[]> {
    return this.prisma.plan.findMany({
      where: { isActive: true },
      orderBy: { priceToman: 'asc' },
    });
  }

  getById(planId: string): Promise<Plan | null> {
    return this.prisma.plan.findUnique({
      where: { id: planId },
    });
  }

  toSummary(plan: Plan): PlanSummary {
    return {
      id: plan.id,
      name: plan.name,
      monthlyJobQuota: plan.monthlyJobQuota,
      dailyJobQuota: plan.dailyJobQuota,
      maxCandles: plan.maxCandles,
      maxConcurrentJobs: plan.maxConcurrentJobs,
      allowedAnalyses: plan.allowedAnalyses,
      allowedMethods: plan.allowedMethods,
      priceToman: plan.priceToman,
      currency: plan.currency,
    };
  }
}
