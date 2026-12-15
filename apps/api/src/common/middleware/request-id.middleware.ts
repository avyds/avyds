import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { MAX_REQUEST_ID_LENGTH } from '../dto/api-error.dto';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]+$/;

export function isValidRequestId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= MAX_REQUEST_ID_LENGTH &&
    REQUEST_ID_PATTERN.test(value)
  );
}

export function requestIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const candidate = req.headers['x-request-id'];
  const requestId = isValidRequestId(candidate) ? candidate : randomUUID();

  req.requestId = requestId;
  res.setHeader('x-request-id', requestId);
  next();
}
