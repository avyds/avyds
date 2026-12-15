import { Controller, Get, UnauthorizedException } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiAuth } from '../../common/swagger/api-auth.decorator';
import { ApiStandardErrors } from '../../common/swagger/api-errors.decorator';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MeteringService } from './metering.service';
import { UsageSummary } from './metering.types';

const USAGE_EXAMPLE = {
  planId: 'free',
  periodStart: '2026-11-01T00:00:00.000Z',
  periodEnd: '2026-12-01T00:00:00.000Z',
  daily: {
    used: 1,
    limit: 5,
    resetsAt: '2026-11-18T00:00:00.000Z',
  },
  monthly: {
    used: 1,
    limit: 20,
  },
  concurrent: {
    used: 0,
    limit: 2,
  },
  maxCandles: 1000,
};

@ApiTags('usage')
@ApiAuth()
@Controller('me/usage')
export class UsageController {
  constructor(private readonly meteringService: MeteringService) {}

  @Get()
  @ApiOperation({
    summary: 'Get current usage',
    description:
      'Returns daily, monthly and concurrent usage plus the maximum candles allowed by the active plan.',
  })
  @ApiOkResponse({
    description: 'Usage for the active billing period.',
    schema: { example: USAGE_EXAMPLE },
  })
  @ApiStandardErrors()
  async getUsage(
    @CurrentUser() currentUser: AuthenticatedUser | undefined,
  ): Promise<UsageSummary> {
    if (!currentUser) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    return this.meteringService.getUsage(currentUser.id);
  }
}
