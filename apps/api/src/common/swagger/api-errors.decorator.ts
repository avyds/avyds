import { applyDecorators } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { ApiErrorResponseDto } from '../dto/api-error.dto';

const EXAMPLE_REQUEST_ID = '3f1c2a9e-8b7d-4c1e-9a2f-0d5e6b7c8a91';

function errorExample(
  code: string,
  message: string,
  details?: Record<string, unknown>,
): Record<string, unknown> {
  return {
    error: {
      code,
      message,
      ...(details ? { details } : {}),
      requestId: EXAMPLE_REQUEST_ID,
    },
  };
}

/**
 * Documents a single error response using the uniform v1 envelope. Examples
 * deliberately contain no stack, query string, token or secret.
 */
export function ApiErrorResponse(
  status: number,
  code: string,
  message: string,
  description: string,
  details?: Record<string, unknown>,
): MethodDecorator & ClassDecorator {
  return ApiResponse({
    status,
    description,
    type: ApiErrorResponseDto,
    example: errorExample(code, message, details),
  });
}

/**
 * Documents the statuses every protected endpoint can return. Specific
 * endpoints may add 409 or replace a description with ApiErrorResponse.
 */
export function ApiStandardErrors(): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiErrorResponse(
      400,
      'INVALID_REQUEST',
      'validation failed',
      'Invalid request body or query parameters.',
      { validation: ['candles must not be greater than 5000'] },
    ),
    ApiErrorResponse(
      401,
      'UNAUTHORIZED',
      'authentication required',
      'Missing or invalid credentials.',
    ),
    ApiErrorResponse(
      403,
      'FORBIDDEN',
      'api key authentication is not allowed for this endpoint',
      'Authenticated but not allowed to use this endpoint.',
    ),
    ApiErrorResponse(
      404,
      'NOT_FOUND',
      'not found',
      'Resource not found or not owned by the caller.',
    ),
    ApiErrorResponse(
      429,
      'RATE_LIMITED',
      'too many requests',
      'Rate limit exceeded. Retry after the window resets.',
    ),
    ApiErrorResponse(
      500,
      'INTERNAL',
      'internal server error',
      'Unexpected server error. Details are never exposed.',
    ),
  );
}
