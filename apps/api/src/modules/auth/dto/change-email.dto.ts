import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { NormalizeEmail } from './normalize-email';

export class ChangeEmailDto {
  @ApiProperty({
    description: 'Current account password.',
    format: 'password',
    minLength: 1,
    maxLength: 128,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;

  @ApiProperty({
    description: 'New email address. A confirmation link is sent there.',
    example: 'new@example.com',
    format: 'email',
    maxLength: 320,
  })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(320)
  newEmail!: string;
}
