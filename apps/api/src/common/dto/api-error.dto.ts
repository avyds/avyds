import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export const API_ERROR_CODE_PATTERN = /^[A-Z][A-Z0-9_]*$/;
export const MAX_ERROR_CODE_LENGTH = 64;
export const MAX_ERROR_MESSAGE_LENGTH = 500;
export const MAX_REQUEST_ID_LENGTH = 128;

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: Record<string, unknown>;
  requestId: string;
}

export interface ApiErrorResponse {
  error: ApiErrorBody;
}

export function isValidApiErrorCode(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_ERROR_CODE_LENGTH &&
    API_ERROR_CODE_PATTERN.test(value)
  );
}

/**
 * OpenAPI representation of the v1 error envelope. The filter still builds the
 * response from the interfaces above; these classes exist only for schema
 * generation so the documented shape stays aligned with contracts/v1.
 */
export class ApiErrorBodyDto {
  @ApiProperty({
    description: 'Stable machine-readable error code.',
    example: 'INVALID_REQUEST',
    pattern: '^[A-Z][A-Z0-9_]*$',
    maxLength: MAX_ERROR_CODE_LENGTH,
  })
  code!: string;

  @ApiProperty({
    description: 'Safe human-readable message. Never contains internals.',
    example: 'validation failed',
    minLength: 1,
    maxLength: MAX_ERROR_MESSAGE_LENGTH,
  })
  message!: string;

  @ApiPropertyOptional({
    description: 'Error-code-specific details; absent for 5xx responses.',
    type: 'object',
    additionalProperties: true,
    example: { validation: ['email must be an email'] },
  })
  details?: Record<string, unknown>;

  @ApiProperty({
    description: 'Request correlation id, also returned as X-Request-Id.',
    example: '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91',
    minLength: 1,
    maxLength: MAX_REQUEST_ID_LENGTH,
  })
  requestId!: string;
}

export class ApiErrorResponseDto {
  @ApiProperty({ type: ApiErrorBodyDto })
  error!: ApiErrorBodyDto;
}
