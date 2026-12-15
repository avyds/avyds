import { randomUUID } from 'node:crypto';
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  MAX_ERROR_MESSAGE_LENGTH,
  type ApiErrorResponse,
  isValidApiErrorCode,
} from '../dto/api-error.dto';
import { isValidRequestId } from '../middleware/request-id.middleware';

const STATUS_ERROR_CODES: Readonly<Record<number, string>> = {
  400: 'INVALID_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'INVALID_REQUEST',
  429: 'RATE_LIMITED',
  500: 'INTERNAL',
  503: 'SERVICE_UNAVAILABLE',
};

interface ErrorEnvelopeResult {
  status: number;
  body: ApiErrorResponse;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readDetails(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

function codeForStatus(status: number): string {
  return (
    STATUS_ERROR_CODES[status] ??
    (status >= 500 ? 'INTERNAL' : 'INVALID_REQUEST')
  );
}

function publicMessageForStatus(status: number): string {
  if (status === 501) {
    return 'not implemented';
  }
  if (status === 502 || status === 503 || status === 504) {
    return 'service unavailable';
  }
  return 'internal server error';
}

function defaultMessageForStatus(status: number): string {
  switch (status) {
    case 400:
    case 422:
      return 'invalid request';
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 404:
      return 'not found';
    case 409:
      return 'conflict';
    case 429:
      return 'too many requests';
    default:
      return status >= 500 ? publicMessageForStatus(status) : 'request failed';
  }
}

function truncate(value: string, maxLength: number): string {
  return value.length > maxLength ? value.slice(0, maxLength) : value;
}

export function toErrorEnvelope(
  exception: unknown,
  requestId: string,
): ErrorEnvelopeResult {
  const status =
    exception instanceof HttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;

  const exceptionResponse =
    exception instanceof HttpException ? exception.getResponse() : undefined;
  const responseObject = isRecord(exceptionResponse)
    ? exceptionResponse
    : undefined;

  const bodyCode = responseObject?.['code'];
  const code = isValidApiErrorCode(bodyCode) ? bodyCode : codeForStatus(status);

  let details = readDetails(responseObject?.['details']);
  let message = defaultMessageForStatus(status);

  const responseMessage = responseObject?.['message'];

  if (Array.isArray(responseMessage)) {
    const validation = responseMessage.filter(
      (item): item is string => typeof item === 'string' && item.length > 0,
    );
    details = {
      ...(details ?? {}),
      validation,
    };
    message = 'validation failed';
  } else if (
    typeof responseMessage === 'string' &&
    responseMessage.trim().length > 0
  ) {
    message = responseMessage;
  } else if (typeof exceptionResponse === 'string') {
    message = exceptionResponse;
  }

  if (status >= 500) {
    // Never expose internals (stack, driver messages, secrets) for server errors.
    message = publicMessageForStatus(status);
    details = undefined;
  }

  if (details !== undefined && Object.keys(details).length === 0) {
    details = undefined;
  }

  const safeRequestId = isValidRequestId(requestId) ? requestId : randomUUID();
  const safeMessage = truncate(
    message.trim().length > 0 ? message.trim() : 'request failed',
    MAX_ERROR_MESSAGE_LENGTH,
  );

  const error: ApiErrorResponse['error'] = {
    code,
    message: safeMessage,
    requestId: safeRequestId,
  };

  if (details !== undefined) {
    error.details = details;
  }

  return {
    status,
    body: { error },
  };
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<Request>();
    const response = context.getResponse<Response>();

    const requestId = isValidRequestId(request.requestId)
      ? request.requestId
      : randomUUID();

    response.setHeader('x-request-id', requestId);

    const { status, body } = toErrorEnvelope(exception, requestId);

    if (response.headersSent) {
      return;
    }

    if (status >= 500) {
      // The response body is generic; keep server-side diagnostics minimal.
      this.logger.error(`Unhandled API error (requestId=${requestId})`);
    }

    response.status(status).json(body);
  }
}
