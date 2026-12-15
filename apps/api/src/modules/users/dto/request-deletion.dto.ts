import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export class RequestDeletionDto {
  @ApiProperty({
    description: 'Current account password.',
    format: 'password',
    minLength: 1,
    maxLength: 128,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;

  @ApiProperty({
    description: 'Explicit confirmation phrase.',
    enum: ['DELETE'],
    example: 'DELETE',
  })
  @IsIn(['DELETE'])
  confirmation!: 'DELETE';
}
