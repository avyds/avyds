import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiErrorResponse } from '../../common/swagger/api-errors.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { PlansService } from './plans.service';
import { PlanSummary } from './plans.types';

const PLANS_EXAMPLE = {
  plans: [
    {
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
    },
    {
      id: 'pro',
      name: 'Pro',
      monthlyJobQuota: 500,
      dailyJobQuota: 50,
      maxCandles: 5000,
      maxConcurrentJobs: 5,
      allowedAnalyses: ['technical', 'fundamental', 'candle', 'indicator'],
      allowedMethods: ['ml', 'dl'],
      priceToman: 190000,
      currency: 'IRT',
    },
  ],
};

@ApiTags('plans')
@Controller('plans')
@Public()
export class PlansController {
  constructor(private readonly plansService: PlansService) {}

  @Get()
  @ApiOperation({
    summary: 'List plans',
    description: 'Returns active plans ordered by price. Public endpoint.',
  })
  @ApiOkResponse({
    description: 'Active plans.',
    schema: { example: PLANS_EXAMPLE },
  })
  @ApiErrorResponse(
    429,
    'RATE_LIMITED',
    'too many requests',
    'Rate limit exceeded.',
  )
  @ApiErrorResponse(
    500,
    'INTERNAL',
    'internal server error',
    'Unexpected server error.',
  )
  async list(): Promise<{ plans: PlanSummary[] }> {
    const plans = await this.plansService.listActive();

    return {
      plans: plans.map((plan) => this.plansService.toSummary(plan)),
    };
  }
}
