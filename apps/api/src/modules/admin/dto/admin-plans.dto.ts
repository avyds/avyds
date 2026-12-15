import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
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
} from 'class-validator';
import { FORECAST_ANALYSES, FORECAST_METHODS } from '../../jobs/jobs.types';

export const PLAN_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{1,31}$/;
export const PLAN_ID_PATTERN_SOURCE = '^[a-z0-9][a-z0-9_-]{1,31}$';
export const MAX_PLAN_PRICE_TOMAN = 1_000_000_000;

export class CreatePlanDto {
  @ApiProperty({
    description:
      'Immutable plan identifier lower_snake/kebab case, 2-32 characters.',
    pattern: PLAN_ID_PATTERN_SOURCE,
    minLength: 2,
    maxLength: 32,
    example: 'pro_plus',
  })
  @IsString()
  @Matches(PLAN_ID_PATTERN)
  @MaxLength(32)
  id!: string;

  @ApiProperty({ minLength: 1, maxLength: 64, example: 'Pro Plus' })
  @IsString()
  @MaxLength(64)
  name!: string;

  @ApiProperty({ type: 'integer', minimum: 1, example: 1000 })
  @IsInt()
  @Min(1)
  monthlyJobQuota!: number;

  @ApiProperty({ type: 'integer', minimum: 1, example: 100 })
  @IsInt()
  @Min(1)
  dailyJobQuota!: number;

  @ApiProperty({ type: 'integer', minimum: 100, maximum: 5000, example: 5000 })
  @IsInt()
  @Min(100)
  @Max(5000)
  maxCandles!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: 100, example: 10 })
  @IsInt()
  @Min(1)
  @Max(100)
  maxConcurrentJobs!: number;

  @ApiProperty({
    description: 'Analysis families allowed by the plan. Must be unique.',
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
  allowedAnalyses!: string[];

  @ApiProperty({
    description: 'Forecast methods allowed by the plan. Must be unique.',
    enum: [...FORECAST_METHODS],
    isArray: true,
    minItems: 1,
    maxItems: 2,
    uniqueItems: true,
    example: ['ml', 'dl'],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @ArrayUnique()
  @IsIn(FORECAST_METHODS, { each: true })
  allowedMethods!: string[];

  @ApiProperty({
    description: 'Price in Toman (IRT). The free plan must stay at 0.',
    type: 'integer',
    minimum: 0,
    maximum: MAX_PLAN_PRICE_TOMAN,
    example: 290000,
  })
  @IsInt()
  @Min(0)
  @Max(MAX_PLAN_PRICE_TOMAN)
  priceToman!: number;

  @ApiProperty({ enum: ['IRT'], example: 'IRT' })
  @IsIn(['IRT'])
  currency!: 'IRT';

  @ApiProperty({ example: true })
  @IsBoolean()
  isActive!: boolean;
}

export class UpdatePlanDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 64 })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  name?: string;

  @ApiPropertyOptional({ type: 'integer', minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  monthlyJobQuota?: number;

  @ApiPropertyOptional({ type: 'integer', minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  dailyJobQuota?: number;

  @ApiPropertyOptional({ type: 'integer', minimum: 100, maximum: 5000 })
  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(5000)
  maxCandles?: number;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  maxConcurrentJobs?: number;

  @ApiPropertyOptional({
    enum: [...FORECAST_ANALYSES],
    isArray: true,
    minItems: 1,
    maxItems: 4,
    uniqueItems: true,
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(4)
  @ArrayUnique()
  @IsIn(FORECAST_ANALYSES, { each: true })
  allowedAnalyses?: string[];

  @ApiPropertyOptional({
    enum: [...FORECAST_METHODS],
    isArray: true,
    minItems: 1,
    maxItems: 2,
    uniqueItems: true,
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @ArrayUnique()
  @IsIn(FORECAST_METHODS, { each: true })
  allowedMethods?: string[];

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 0,
    maximum: MAX_PLAN_PRICE_TOMAN,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_PLAN_PRICE_TOMAN)
  priceToman?: number;

  @ApiPropertyOptional({ enum: ['IRT'] })
  @IsOptional()
  @IsIn(['IRT'])
  currency?: 'IRT';

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
