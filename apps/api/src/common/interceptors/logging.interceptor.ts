import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

interface RequestLog {
  event: 'http_request';
  method: string;
  path: string;
  status: number;
  outcome: 'success' | 'client_error' | 'server_error';
  durationMs: number;
  requestId: string;
}

function statusFromError(error: unknown): number {
  return error instanceof HttpException ? error.getStatus() : 500;
}

function outcomeForStatus(status: number): RequestLog['outcome'] {
  if (status >= 500) {
    return 'server_error';
  }
  if (status >= 400) {
    return 'client_error';
  }
  return 'success';
}

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger(LoggingInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const startedAt = Date.now();
    const method = request.method;
    const path = request.originalUrl.split('?')[0] ?? request.path;

    const writeLog = (status: number): void => {
      const entry: RequestLog = {
        event: 'http_request',
        method,
        path,
        status,
        outcome: outcomeForStatus(status),
        durationMs: Date.now() - startedAt,
        requestId: request.requestId ?? 'unknown',
      };
      const payload = JSON.stringify(entry);

      if (status >= 500) {
        this.logger.error(payload);
      } else if (status >= 400) {
        this.logger.warn(payload);
      } else {
        this.logger.log(payload);
      }
    };

    return next.handle().pipe(
      tap({
        next: () => writeLog(response.statusCode),
        error: (error: unknown) => writeLog(statusFromError(error)),
      }),
    );
  }
}
