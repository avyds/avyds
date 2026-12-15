import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { AdminPageQueryDto } from './admin-page-query.dto';

const USER_STATUSES = ['active', 'disabled', 'deletion_requested'] as const;

export type AdminUserStatus = (typeof USER_STATUSES)[number];

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class AdminListUsersQueryDto extends AdminPageQueryDto {
  @ApiPropertyOptional({
    description: 'Case-insensitive search over email and display name.',
    maxLength: 320,
    example: 'user@example.com',
  })
  @IsOptional()
  @IsString()
  @MaxLength(320)
  query?: string;

  @ApiPropertyOptional({ enum: UserRole })
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  @ApiPropertyOptional({
    description:
      'active = enabled and no deletion request; disabled = disabledAt set; deletion_requested = pending deletion.',
    enum: [...USER_STATUSES],
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.toLowerCase() : value,
  )
  @IsIn(USER_STATUSES)
  status?: AdminUserStatus;

  @ApiPropertyOptional({
    description: 'Filter by email verification state.',
    enum: ['true', 'false'],
  })
  @IsOptional()
  @IsIn(['true', 'false'])
  verified?: 'true' | 'false';

  @ApiPropertyOptional({
    description: 'Only users with an ACTIVE subscription on this plan.',
    maxLength: 32,
    example: 'pro',
  })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  planId?: string;
}

export class AdminUpdateProfileDto {
  @ApiPropertyOptional({
    description:
      'Display name shown in the app. Send null or an empty string to clear it.',
    maxLength: 80,
    nullable: true,
    example: 'Support Team',
  })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(80)
  displayName?: string | null;
}

export class AdminUpdateRoleDto {
  @ApiProperty({ enum: UserRole, example: UserRole.ADMIN })
  @IsEnum(UserRole)
  role!: UserRole;
}

export class AdminDisableUserDto {
  @ApiProperty({
    description: 'Operator-facing reason stored in the audit trail.',
    minLength: 1,
    maxLength: 500,
    example: 'Suspected account takeover',
  })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

export class AdminRevokeApiKeysDto {
  @ApiPropertyOptional({
    description:
      'Specific key to revoke. Omit to revoke every non-revoked key owned by the user.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  apiKeyId?: string;
}
