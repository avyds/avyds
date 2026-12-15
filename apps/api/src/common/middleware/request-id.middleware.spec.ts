import type { Request, Response } from 'express';
import { isValidRequestId, requestIdMiddleware } from './request-id.middleware';

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface TestResponse {
  response: Response;
  headers: Map<string, string>;
}

function createResponse(): TestResponse {
  const headers = new Map<string, string>();
  const response = {
    setHeader: (name: string, value: string) => {
      headers.set(name.toLowerCase(), value);
    },
  } as unknown as Response;

  return { response, headers };
}

function runMiddleware(headerValue?: string): {
  requestId: string | undefined;
  headers: Map<string, string>;
  next: jest.Mock;
} {
  const request = {
    headers: headerValue === undefined ? {} : { 'x-request-id': headerValue },
  } as unknown as Request;
  const { response, headers } = createResponse();
  const next = jest.fn();

  requestIdMiddleware(request, response, next);

  return { requestId: request.requestId, headers, next };
}

describe('requestIdMiddleware', () => {
  it('keeps a valid x-request-id header', () => {
    const requestId = 'req-12345.Abc:def';

    const result = runMiddleware(requestId);

    expect(result.requestId).toBe(requestId);
    expect(result.headers.get('x-request-id')).toBe(requestId);
    expect(result.next).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['invalid characters', 'bad request id'],
    ['too long', 'a'.repeat(129)],
    ['empty', ''],
  ])('replaces an invalid header (%s) with a UUID', (_label, value) => {
    const result = runMiddleware(value);

    expect(result.requestId).toMatch(UUID_V4_PATTERN);
    expect(result.headers.get('x-request-id')).toBe(result.requestId);
  });

  it('creates a UUID when the header is absent', () => {
    const result = runMiddleware();

    expect(result.requestId).toMatch(UUID_V4_PATTERN);
    expect(result.headers.get('x-request-id')).toBe(result.requestId);
  });

  it('accepts boundary lengths and rejects non-string values', () => {
    expect(isValidRequestId('a')).toBe(true);
    expect(isValidRequestId('a'.repeat(128))).toBe(true);
    expect(isValidRequestId('a'.repeat(129))).toBe(false);
    expect(isValidRequestId(['a'])).toBe(false);
    expect(isValidRequestId(undefined)).toBe(false);
  });
});
