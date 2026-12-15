import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  FORECAST_ANALYSES,
  FORECAST_MARKETS,
  FORECAST_METHODS,
  FORECAST_SESSIONS,
  FORECAST_TIMEFRAMES,
  type ForecastAnalysis,
  type ForecastMarket,
  type ForecastMethod,
  type ForecastSession,
  type ForecastTimeframe,
} from '../jobs.types';

const SYMBOL_PATTERN = /^[A-Za-z0-9._=/-]+$/;
const SYMBOL_PATTERN_SOURCE = '^[A-Za-z0-9._=/-]+$';

export class CreateForecastDto {
  @ApiProperty({
    description: 'Market the symbol belongs to.',
    enum: [...FORECAST_MARKETS],
    example: 'crypto',
  })
  @IsIn(FORECAST_MARKETS)
  market!: ForecastMarket;

  @ApiProperty({
    description:
      'Trading symbol. Allowed characters are letters, digits, dot, underscore, equals, slash and dash.',
    example: 'BTC/USDT',
    minLength: 1,
    maxLength: 32,
    pattern: SYMBOL_PATTERN_SOURCE,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  @Matches(SYMBOL_PATTERN)
  symbol!: string;

  @ApiProperty({
    description: 'Candle timeframe.',
    enum: [...FORECAST_TIMEFRAMES],
    example: '1h',
  })
  @IsIn(FORECAST_TIMEFRAMES)
  timeframe!: ForecastTimeframe;

  @ApiProperty({
    description: 'Analysis families to run. Must be unique.',
    enum: [...FORECAST_ANALYSES],
    isArray: true,
    minItems: 1,
    maxItems: 4,
    uniqueItems: true,
    example: ['technical', 'indicator'],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(4)
  @ArrayUnique()
  @IsIn(FORECAST_ANALYSES, { each: true })
  analysis!: ForecastAnalysis[];

  @ApiProperty({
    description: 'Forecast methods to run. Must be unique.',
    enum: [...FORECAST_METHODS],
    isArray: true,
    minItems: 1,
    maxItems: 2,
    uniqueItems: true,
    example: ['ml'],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @ArrayUnique()
  @IsIn(FORECAST_METHODS, { each: true })
  method!: ForecastMethod[];

  @ApiProperty({
    description: 'Number of candles to load.',
    type: 'integer',
    minimum: 100,
    maximum: 5000,
    example: 500,
  })
  @IsInt()
  @Min(100)
  @Max(5000)
  candles!: number;

  @ApiPropertyOptional({
    description: 'Market session used for session-aware analysis.',
    enum: [...FORECAST_SESSIONS],
    default: 'utc',
    example: 'utc',
  })
  @IsIn(FORECAST_SESSIONS)
  session: ForecastSession = 'utc';

  @ApiPropertyOptional({
    description:
      'Optional catalog strategy id. When present the worker runs this strategy instead of the ML forecast ensemble.',
    type: 'string',
    minLength: 1,
    maxLength: 64,
    example: 'technicalview_no_ai',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  @Matches(/^[A-Za-z0-9_-]+$/)
  strategy?: string;

  @ApiPropertyOptional({
    description:
      'Opt-in advisory LLM block (OpenAI-compatible). Numeric signal/target are unchanged.',
    type: 'boolean',
    default: false,
    example: false,
  })
  @IsOptional()
  @IsBoolean()
  includeLlm?: boolean;
}

export class ListJobsQueryDto {
  @ApiPropertyOptional({
    description: 'Maximum number of jobs to return.',
    type: 'integer',
    minimum: 1,
    maximum: 50,
    default: 20,
    example: 20,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit: number = 20;
}
