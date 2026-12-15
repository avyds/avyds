import { BadRequestException, HttpException } from '@nestjs/common';
import { toErrorEnvelope } from './api-exception.filter';

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('toErrorEnvelope', () => {
  it('maps validation arrays to details.validation', () => {
    const result = toErrorEnvelope(
      new BadRequestException({
        message: ['name should not be empty', 'extra should not exist'],
        error: 'Bad Request',
        statusCode: 400,
      }),
      'request-1',
    );

    expect(result.status).toBe(400);
    expect(result.body).toEqual({
      error: {
        code: 'INVALID_REQUEST',
        message: 'validation failed',
        details: {
          validation: ['name should not be empty', 'extra should not exist'],
        },
        requestId: 'request-1',
      },
    });
  });

  it('uses a valid code supplied by an HttpException body', () => {
    const result = toErrorEnvelope(
      new HttpException(
        {
          code: 'PLAN_LIMIT',
          message: 'candles exceed the active plan',
          details: { limit: 1000 },
        },
        422,
      ),
      'request-2',
    );

    expect(result.status).toBe(422);
    expect(result.body.error).toEqual({
      code: 'PLAN_LIMIT',
      message: 'candles exceed the active plan',
      details: { limit: 1000 },
      requestId: 'request-2',
    });
  });

  it('ignores an invalid code supplied by an HttpException body', () => {
    const result = toErrorEnvelope(
      new HttpException({ code: 'not-valid', message: 'bad' }, 422),
      'request-3',
    );

    expect(result.body.error.code).toBe('INVALID_REQUEST');
  });

  it('never exposes internal error messages or stack for 5xx', () => {
    const result = toErrorEnvelope(
      new Error('postgresql://signalo:secret@db:5432/signalo failed'),
      'request-4',
    );

    expect(result.status).toBe(500);
    expect(result.body).toEqual({
      error: {
        code: 'INTERNAL',
        message: 'internal server error',
        requestId: 'request-4',
      },
    });
    expect(JSON.stringify(result.body)).not.toContain('secret');
  });

  it('truncates long messages to 500 characters', () => {
    const result = toErrorEnvelope(
      new BadRequestException('x'.repeat(600)),
      'request-5',
    );

    expect(result.body.error.message).toHaveLength(500);
  });

  it('replaces an invalid request id with a UUID', () => {
    const result = toErrorEnvelope(
      new BadRequestException('bad input'),
      'invalid request id',
    );

    expect(result.body.error.requestId).toMatch(UUID_V4_PATTERN);
  });
});
