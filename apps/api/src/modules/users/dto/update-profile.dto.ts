import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateProfileDto {
  @ApiPropertyOptional({
    description:
      'Display name shown in the app. Send null or an empty string to clear it.',
    maxLength: 80,
    nullable: true,
    example: 'محمد',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  displayName?: string | null;
}
