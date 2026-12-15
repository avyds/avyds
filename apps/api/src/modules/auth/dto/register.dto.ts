import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { NormalizeEmail } from './normalize-email';

export class RegisterDto {
  @ApiProperty({
    description: 'Account email. Normalized to lowercase before storage.',
    example: 'user@example.com',
    format: 'email',
    maxLength: 320,
  })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @ApiProperty({
    description: 'Account password.',
    example: 'correct-horse-battery-staple',
    format: 'password',
    minLength: 8,
    maxLength: 128,
  })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;
}
