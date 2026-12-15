import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SubscriptionStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { AdminPageQueryDto } from './admin-page-query.dto';

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class AdminListSubscriptionsQueryDto extends AdminPageQueryDto {
  @ApiPropertyOptional({ enum: SubscriptionStatus })
  @IsOptional()
  @IsEnum(SubscriptionStatus)
  status?: SubscriptionStatus;

  @ApiPropertyOptional({ maxLength: 32, example: 'pro' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  planId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  userId?: string;
}

export class AdminGrantSubscriptionDto {
  @ApiProperty({ maxLength: 32, example: 'pro' })
  @IsString()
  @MaxLength(32)
  planId!: string;

  @ApiProperty({
    description:
      'Exclusive end of the granted period. Must be in the future and at most 365 days away.',
    format: 'date-time',
    example: '2026-12-19T00:00:00.000Z',
  })
  @IsISO8601()
  currentPeriodEnd!: string;

  @ApiProperty({
    description: 'Operator-facing reason stored in the audit trail.',
    minLength: 1,
    maxLength: 500,
    example: 'Manual upgrade after support escalation',
  })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

export class AdminExtendSubscriptionDto {
  @ApiProperty({
    description:
      'New exclusive end of the current period. Must be in the future and at most 365 days away.',
    format: 'date-time',
    example: '2027-01-19T00:00:00.000Z',
  })
  @IsISO8601()
  currentPeriodEnd!: string;

  @ApiProperty({
    description: 'Operator-facing reason stored in the audit trail.',
    minLength: 1,
    maxLength: 500,
    example: 'Goodwill extension',
  })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

export class AdminCancelSubscriptionDto {
  @ApiProperty({
    description: 'Operator-facing reason stored in the audit trail.',
    minLength: 1,
    maxLength: 500,
    example: 'Chargeback settlement',
  })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}
