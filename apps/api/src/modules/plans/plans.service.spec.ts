import type { Plan } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { PlansService } from './plans.service';

const PLAN: Plan = {
  id: 'free',
  name: 'Free',
  monthlyJobQuota: 20,
  dailyJobQuota: 5,
  maxCandles: 1000,
  maxConcurrentJobs: 2,
  allowedAnalyses: ['technical', 'fundamental', 'candle', 'indicator'],
  allowedMethods: ['ml', 'dl'],
  priceToman: 0,
  currency: 'IRT',
  isActive: true,
  createdAt: new Date('2026-11-12T00:00:00Z'),
  updatedAt: new Date('2026-11-12T00:00:00Z'),
};

interface PrismaMock {
  plan: {
    findMany: jest.Mock;
    findUnique: jest.Mock;
  };
}

function createPrismaMock(): PrismaMock {
  return {
    plan: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
  };
}

describe('PlansService', () => {
  let prisma: PrismaMock;
  let service: PlansService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new PlansService(prisma as unknown as PrismaService);
  });

  it('lists only active plans ordered by price ascending', async () => {
    prisma.plan.findMany.mockResolvedValue([PLAN]);

    await expect(service.listActive()).resolves.toEqual([PLAN]);
    expect(prisma.plan.findMany).toHaveBeenCalledWith({
      where: { isActive: true },
      orderBy: { priceToman: 'asc' },
    });
  });

  it('looks up a plan by id', async () => {
    prisma.plan.findUnique.mockResolvedValue(PLAN);

    await expect(service.getById('free')).resolves.toEqual(PLAN);
    expect(prisma.plan.findUnique).toHaveBeenCalledWith({
      where: { id: 'free' },
    });
  });

  it('maps a plan to the public summary without internal fields', () => {
    const summary = service.toSummary(PLAN);

    expect(summary).toEqual({
      id: 'free',
      name: 'Free',
      monthlyJobQuota: 20,
      dailyJobQuota: 5,
      maxCandles: 1000,
      maxConcurrentJobs: 2,
      allowedAnalyses: ['technical', 'fundamental', 'candle', 'indicator'],
      allowedMethods: ['ml', 'dl'],
      priceToman: 0,
      currency: 'IRT',
    });
    expect(summary).not.toHaveProperty('isActive');
    expect(summary).not.toHaveProperty('createdAt');
  });
});
