import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiAuth } from '../../common/swagger/api-auth.decorator';
import {
  ApiErrorResponse,
  ApiStandardErrors,
} from '../../common/swagger/api-errors.decorator';
import { StrategiesService } from './strategies.service';
import { StrategySummary } from './strategies.types';

const STRATEGIES_EXAMPLE = {
  strategies: [
    {
      id: 'technicalview_no_ai',
      name: 'Technical View (No AI)',
      family: 'technicalview',
      description: 'Rule-based technical view without model forecasting.',
      timeframes: ['1h', '4h', '1d'],
      defaultTimeframe: '4h',
      chartProfile: 'full',
      useMl: false,
    },
  ],
};

@ApiTags('strategies')
@ApiAuth()
@Controller('strategies')
export class StrategiesController {
  constructor(private readonly strategiesService: StrategiesService) {}

  @Get()
  @ApiOperation({
    summary: 'List runnable strategies',
    description:
      'Returns the canonical strategy catalog. Strategy jobs use POST /api/forecast with the optional strategy id.',
  })
  @ApiOkResponse({
    description: 'Runnable strategies.',
    schema: { example: STRATEGIES_EXAMPLE },
  })
  @ApiErrorResponse(
    429,
    'RATE_LIMITED',
    'too many requests',
    'Rate limit exceeded.',
  )
  @ApiStandardErrors()
  list(): { strategies: StrategySummary[] } {
    return { strategies: this.strategiesService.list() };
  }
}
