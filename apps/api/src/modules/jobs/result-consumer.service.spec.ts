import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { JobStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RedisService } from '../../infra/redis/redis.service';
import { MeteringService } from '../metering/metering.service';
import {
  ForecastResultConsumer,
  type StreamMessage,
} from './result-consumer.service';
import {
  ResultContractValidator,
  type ResultEnvelopePayload,
} from './result-contract.validator';

const JOB_ID = '11111111-1111-4111-8111-111111111111';
const PRODUCED_AT = '2026-11-12T12:00:10Z';

function buildConfig(
  overrides: Partial<Record<string, unknown>> = {},
): ConfigService {
  const values: Record<string, unknown> = {
    FORECAST_RESULTS_STREAM: 'forecast:results',
    FORECAST_DLQ_STREAM: 'forecast:dlq',
    FORECAST_RESULTS_CONSUMER_GROUP: 'forecast-api',
    FORECAST_RESULTS_CONSUMER_NAME: 'api-test',
    FORECAST_RESULTS_CONSUMER_ENABLED: false,
    FORECAST_RESULTS_BLOCK_MS: 100,
    FORECAST_RESULTS_CLAIM_IDLE_MS: 0,
    FORECAST_MAX_RESULT_BYTES: 1024,
    FORECAST_RETRY_ENABLED: true,
    FORECAST_MAX_ATTEMPTS: 3,
    FORECAST_RETRY_BASE_SECONDS: 5,
    FORECAST_RETRY_MAX_SECONDS: 300,
    FORECAST_RESULTS_TRIM_ENABLED: false,
    FORECAST_RESULTS_TRIM_EVERY: 100,
    FORECAST_DLQ_MAXLEN: 10000,
    FORECAST_DLQ_ALERT_AT: 8000,
    ...overrides,
  };

  return {
    getOrThrow: (key: string) => values[key],
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

function okEnvelope(
  overrides: Partial<ResultEnvelopePayload> = {},
): ResultEnvelopePayload {
  return {
    schemaVersion: 'result.v1',
    jobId: JOB_ID,
    status: 'OK',
    attempt: 0,
    producedAt: PRODUCED_AT,
    durationMs: 1000,
    result: {
      schemaVersion: 'forecast.v1',
      meta: { symbol: 'BTCUSDT' },
    },
    ...overrides,
  };
}

function errorEnvelope(
  overrides: Partial<ResultEnvelopePayload> = {},
): ResultEnvelopePayload {
  return {
    schemaVersion: 'result.v1',
    jobId: JOB_ID,
    status: 'ERROR',
    attempt: 0,
    producedAt: PRODUCED_AT,
    durationMs: 1000,
    error: {
      code: 'DATA_UNAVAILABLE',
      message: 'market data source unavailable',
      retryable: true,
    },
    ...overrides,
  };
}

function message(payload: string | null, id = '1-0'): StreamMessage {
  return { id, payload };
}

function readDlqPayload(xadd: jest.Mock): Record<string, unknown> {
  const call = xadd.mock.calls[0] as [
    string,
    string,
    string,
    number,
    string,
    string,
    string,
  ];

  expect(call[0]).toBe('forecast:dlq');
  expect(call[1]).toBe('MAXLEN');
  expect(call[2]).toBe('~');
  expect(call[3]).toBe(10000);
  expect(call[4]).toBe('*');
  expect(call[5]).toBe('payload');

  return JSON.parse(call[6]) as Record<string, unknown>;
}

describe('ForecastResultConsumer', () => {
  let service: ForecastResultConsumer;
  let prisma: {
    job: { findUnique: jest.Mock; update: jest.Mock; updateMany: jest.Mock };
    forecastResult: { upsert: jest.Mock };
    $transaction: jest.Mock;
  };
  let tx: {
    job: { findUnique: jest.Mock; update: jest.Mock; updateMany: jest.Mock };
    forecastResult: { upsert: jest.Mock };
  };
  let xadd: jest.Mock;
  let xack: jest.Mock;
  let xlen: jest.Mock;
  let validate: jest.Mock;
  let extractJobId: jest.Mock;
  let logger: Logger;
  let warn: jest.Mock;
  let error: jest.Mock;
  let releaseUsage: jest.Mock;

  function createService(
    overrides: Partial<Record<string, unknown>> = {},
  ): ForecastResultConsumer {
    const redisService = {
      getClient: () => ({ xadd, xack, xlen }),
    };
    const validator = {
      validate,
      extractJobId,
    } as unknown as ResultContractValidator;

    return new ForecastResultConsumer(
      prisma as unknown as PrismaService,
      redisService as unknown as RedisService,
      buildConfig(overrides),
      validator,
      { releaseUsage } as unknown as MeteringService,
      logger,
    );
  }

  function jobState(overrides: Record<string, unknown> = {}): void {
    tx.job.findUnique.mockResolvedValue({
      id: JOB_ID,
      status: JobStatus.QUEUED,
      startedAt: null,
      attempt: 0,
      ...overrides,
    });
  }

  beforeEach(() => {
    tx = {
      job: {
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      forecastResult: {
        upsert: jest.fn().mockResolvedValue({}),
      },
    };
    jobState();

    prisma = {
      job: {
        findUnique: jest.fn().mockResolvedValue({ id: JOB_ID }),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      forecastResult: {
        upsert: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };

    xadd = jest.fn().mockResolvedValue('1-0');
    xack = jest.fn().mockResolvedValue(1);
    xlen = jest.fn().mockResolvedValue(0);

    validate = jest.fn();
    extractJobId = jest.fn();
    warn = jest.fn();
    error = jest.fn();
    releaseUsage = jest.fn().mockResolvedValue(undefined);
    logger = { warn, error } as unknown as Logger;

    service = createService();
  });

  it('moves malformed JSON to the DLQ and ACKs it', async () => {
    await expect(service.processMessage(message('{bad-json'))).resolves.toBe(
      true,
    );

    const entry = readDlqPayload(xadd);

    expect(entry).toMatchObject({
      schemaVersion: 'dlq.v1',
      sourceStream: 'forecast:results',
      sourceId: '1-0',
      reason: 'invalid_json',
      originalPayload: '{bad-json',
    });
    expect(typeof entry.failedAt).toBe('string');
    expect(xack).toHaveBeenCalledWith(
      'forecast:results',
      'forecast-api',
      '1-0',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('caps the DLQ with an approximate MAXLEN from the env policy', async () => {
    service = createService({ FORECAST_DLQ_MAXLEN: 250 });

    await service.processMessage(message('{bad-json'));

    const call = xadd.mock.calls[0] as unknown[];
    expect(call.slice(0, 5)).toEqual(['forecast:dlq', 'MAXLEN', '~', 250, '*']);
  });

  it('warns near the DLQ cap and errors once it is reached', async () => {
    service = createService({
      FORECAST_DLQ_MAXLEN: 100,
      FORECAST_DLQ_ALERT_AT: 80,
    });

    xlen.mockResolvedValue(79);
    await service.processMessage(message('{bad-json'));
    expect(warn).not.toHaveBeenCalledWith(
      expect.stringContaining('dlq_near_capacity'),
    );

    xlen.mockResolvedValue(80);
    await service.processMessage(message('{bad-json'));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('dlq_near_capacity'),
    );

    xlen.mockResolvedValue(100);
    await service.processMessage(message('{bad-json'));
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('dlq_capacity_reached'),
    );
  });

  it('does not fail the DLQ write or ACK when the length check fails', async () => {
    xlen.mockRejectedValue(new Error('xlen down'));

    await expect(service.processMessage(message('{bad-json'))).resolves.toBe(
      true,
    );

    expect(xadd).toHaveBeenCalled();
    expect(xack).toHaveBeenCalledWith(
      'forecast:results',
      'forecast-api',
      '1-0',
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('dlq_length_check_failed'),
    );
  });

  it('moves an oversized payload to the DLQ and ACKs it', async () => {
    const raw = 'x'.repeat(1025);

    await expect(service.processMessage(message(raw))).resolves.toBe(true);

    const entry = readDlqPayload(xadd);

    expect(entry.reason).toBe('payload_too_large');
    expect(entry.originalPayload).toBe(raw);
    expect(xack).toHaveBeenCalled();
    expect(validate).not.toHaveBeenCalled();
  });

  it('moves a missing payload to the DLQ and ACKs it without touching a job', async () => {
    await expect(service.processMessage(message(null))).resolves.toBe(true);

    const entry = readDlqPayload(xadd);

    expect(entry.reason).toBe('missing_payload');
    expect(entry.originalPayload).toBeNull();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(xack).toHaveBeenCalled();
  });

  it('fails an oversized result promptly when jobId and attempt are extractable', async () => {
    const raw = `{"schemaVersion":"result.v1","jobId":"${JOB_ID}","attempt":1,"result":{${'x'.repeat(2048)}`;

    await expect(service.processMessage(message(raw))).resolves.toBe(true);

    expect(tx.job.updateMany).toHaveBeenCalledWith({
      where: {
        id: JOB_ID,
        status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
        attempt: 1,
      },
      data: expect.objectContaining({
        status: JobStatus.FAILED,
        errorCode: 'CONTRACT_ERROR',
        errorMessage: 'invalid result contract',
        errorRetryable: false,
        finishedAt: expect.any(Date),
      }),
    });
    expect(releaseUsage).toHaveBeenCalledWith(tx, JOB_ID);
    expect(validate).not.toHaveBeenCalled();

    const entry = readDlqPayload(xadd);

    expect(entry.reason).toBe('payload_too_large');
    expect(entry.originalPayload).toBe(raw);
    expect(xack).toHaveBeenCalledWith(
      'forecast:results',
      'forecast-api',
      '1-0',
    );
  });

  it('does not fail a retried job from a stale oversized result', async () => {
    const raw = `{"jobId":"${JOB_ID}","attempt":0,${'x'.repeat(2048)}`;
    // The job was retried: only the current attempt may transition it.
    tx.job.updateMany.mockImplementation(
      ({ where }: { where: { attempt?: number } }) => ({
        count: where.attempt === 1 ? 1 : 0,
      }),
    );

    await expect(service.processMessage(message(raw))).resolves.toBe(true);

    expect(tx.job.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: JOB_ID, attempt: 0 }),
      }),
    );
    expect(releaseUsage).not.toHaveBeenCalled();
    expect(xack).toHaveBeenCalled();
  });

  it('fails the job for a malformed envelope with an extractable jobId', async () => {
    const raw = `{"schemaVersion":"result.v1","jobId":"${JOB_ID}","attempt":0,"result":{not-json}`;

    await expect(service.processMessage(message(raw))).resolves.toBe(true);

    expect(tx.job.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: JOB_ID, attempt: 0 }),
      }),
    );
    expect(releaseUsage).toHaveBeenCalledWith(tx, JOB_ID);

    const entry = readDlqPayload(xadd);

    expect(entry.reason).toBe('invalid_json');
    expect(xack).toHaveBeenCalled();
  });

  it('leaves payloads without an extractable jobId to the timeout sweeper', async () => {
    // Nothing identifies the job, so the message is only DLQ+ACKed and the
    // job (if any) still expires through the 900s timeout as before.
    await expect(
      service.processMessage(message('{"schemaVersion":"result.v1"')),
    ).resolves.toBe(true);

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(readDlqPayload(xadd).reason).toBe('invalid_json');
    expect(xack).toHaveBeenCalled();
  });

  it('does not scan for a jobId beyond the bounded prefix of a hostile payload', async () => {
    const raw = `${'x'.repeat(10_000)}"jobId":"${JOB_ID}"`;

    await expect(service.processMessage(message(raw))).resolves.toBe(true);

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(readDlqPayload(xadd).reason).toBe('payload_too_large');
    expect(xack).toHaveBeenCalled();
  });

  it('ignores a non-uuid jobId hint instead of poisoning the consumer', async () => {
    const raw = `{"jobId":"not-a-uuid",${'x'.repeat(2048)}`;

    await expect(service.processMessage(message(raw))).resolves.toBe(true);

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(readDlqPayload(xadd).reason).toBe('payload_too_large');
    expect(xack).toHaveBeenCalled();
  });

  it('fails a job with CONTRACT_ERROR and sends invalid contracts to the DLQ', async () => {
    validate.mockReturnValue({ ok: false, errors: ['/status is invalid'] });
    extractJobId.mockReturnValue(JOB_ID);

    await expect(
      service.processMessage(
        message(JSON.stringify({ schemaVersion: 'result.v2', jobId: JOB_ID })),
      ),
    ).resolves.toBe(true);

    expect(tx.job.updateMany).toHaveBeenCalledWith({
      where: {
        id: JOB_ID,
        status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
      },
      data: expect.objectContaining({
        status: JobStatus.FAILED,
        errorCode: 'CONTRACT_ERROR',
        errorMessage: 'invalid result contract',
        errorRetryable: false,
        finishedAt: expect.any(Date),
      }),
    });
    expect(releaseUsage).toHaveBeenCalledWith(tx, JOB_ID);

    const entry = readDlqPayload(xadd);

    expect(entry.reason).toBe('invalid_contract');
    expect(entry.originalPayload).toEqual({
      schemaVersion: 'result.v2',
      jobId: JOB_ID,
    });
    expect(xack).toHaveBeenCalled();
  });

  it('does not release usage when an invalid contract cannot fail the job', async () => {
    validate.mockReturnValue({ ok: false, errors: ['/status is invalid'] });
    extractJobId.mockReturnValue(JOB_ID);
    tx.job.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.processMessage(
        message(JSON.stringify({ schemaVersion: 'result.v2', jobId: JOB_ID })),
      ),
    ).resolves.toBe(true);

    expect(releaseUsage).not.toHaveBeenCalled();
  });

  it('fails the current attempt for an invalid contract with a matching attempt', async () => {
    validate.mockReturnValue({ ok: false, errors: ['/status is invalid'] });
    extractJobId.mockReturnValue(JOB_ID);

    await expect(
      service.processMessage(
        message(
          JSON.stringify({
            schemaVersion: 'result.v2',
            jobId: JOB_ID,
            attempt: 1,
          }),
        ),
      ),
    ).resolves.toBe(true);

    expect(tx.job.updateMany).toHaveBeenCalledWith({
      where: {
        id: JOB_ID,
        status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
        attempt: 1,
      },
      data: expect.objectContaining({
        status: JobStatus.FAILED,
        errorCode: 'CONTRACT_ERROR',
      }),
    });
    expect(releaseUsage).toHaveBeenCalledWith(tx, JOB_ID);
  });

  it('does not fail a retried job from a stale-attempt invalid contract', async () => {
    validate.mockReturnValue({ ok: false, errors: ['/status is invalid'] });
    extractJobId.mockReturnValue(JOB_ID);
    // The job was retried: a stale attempt-0 envelope must not match.
    tx.job.updateMany.mockImplementation(
      ({ where }: { where: { attempt?: number } }) => ({
        count: where.attempt === 1 ? 1 : 0,
      }),
    );

    await expect(
      service.processMessage(
        message(
          JSON.stringify({
            schemaVersion: 'result.v2',
            jobId: JOB_ID,
            attempt: 0,
          }),
        ),
      ),
    ).resolves.toBe(true);

    expect(tx.job.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: JOB_ID, attempt: 0 }),
      }),
    );
    expect(releaseUsage).not.toHaveBeenCalled();
    expect(xack).toHaveBeenCalled();
  });

  it('keeps the attempt-less guard when the invalid contract has no numeric attempt', async () => {
    validate.mockReturnValue({ ok: false, errors: ['/status is invalid'] });
    extractJobId.mockReturnValue(JOB_ID);

    await expect(
      service.processMessage(
        message(
          JSON.stringify({
            schemaVersion: 'result.v2',
            jobId: JOB_ID,
            attempt: '0',
          }),
        ),
      ),
    ).resolves.toBe(true);

    const where = (
      tx.job.updateMany.mock.calls[0][0] as { where: Record<string, unknown> }
    ).where;

    expect(where).not.toHaveProperty('attempt');
    expect(releaseUsage).toHaveBeenCalledWith(tx, JOB_ID);
  });

  it('ignores an out-of-range attempt instead of sending it to the query', async () => {
    validate.mockReturnValue({ ok: false, errors: ['/status is invalid'] });
    extractJobId.mockReturnValue(JOB_ID);

    await expect(
      service.processMessage(
        message(
          JSON.stringify({
            schemaVersion: 'result.v2',
            jobId: JOB_ID,
            attempt: 4_294_967_296,
          }),
        ),
      ),
    ).resolves.toBe(true);

    const where = (
      tx.job.updateMany.mock.calls[0][0] as { where: Record<string, unknown> }
    ).where;

    expect(where).not.toHaveProperty('attempt');
    expect(releaseUsage).toHaveBeenCalledWith(tx, JOB_ID);
  });

  it('does not ACK when the DB transaction fails', async () => {
    validate.mockReturnValue({ ok: true, value: okEnvelope() });
    prisma.$transaction.mockRejectedValueOnce(new Error('db down'));

    await expect(
      service.processMessage(message(JSON.stringify(okEnvelope()))),
    ).rejects.toThrow('db down');

    expect(xack).not.toHaveBeenCalled();
    expect(xadd).not.toHaveBeenCalled();
  });

  it('does not ACK when DLQ publishing fails', async () => {
    xadd.mockRejectedValueOnce(new Error('dlq down'));

    await expect(service.processMessage(message('{bad-json'))).rejects.toThrow(
      'dlq down',
    );

    expect(xack).not.toHaveBeenCalled();
  });

  it('ignores and ACKs a duplicate OK for a terminal job without writing', async () => {
    validate.mockReturnValue({ ok: true, value: okEnvelope() });
    jobState({ status: JobStatus.DONE, startedAt: new Date(PRODUCED_AT) });

    await expect(
      service.processMessage(message(JSON.stringify(okEnvelope()))),
    ).resolves.toBe(true);

    expect(tx.forecastResult.upsert).not.toHaveBeenCalled();
    expect(tx.job.updateMany).not.toHaveBeenCalled();
    expect(releaseUsage).not.toHaveBeenCalled();
    expect(xadd).not.toHaveBeenCalled();
    expect(xack).toHaveBeenCalledWith(
      'forecast:results',
      'forecast-api',
      '1-0',
    );
  });

  it('sends a result for a missing job to the DLQ and ACKs it', async () => {
    validate.mockReturnValue({ ok: true, value: okEnvelope() });
    tx.job.findUnique.mockResolvedValue(null);

    await expect(
      service.processMessage(message(JSON.stringify(okEnvelope()))),
    ).resolves.toBe(true);

    const entry = readDlqPayload(xadd);

    expect(entry.reason).toBe('job_not_found');
    expect(xack).toHaveBeenCalled();
    expect(tx.forecastResult.upsert).not.toHaveBeenCalled();
  });

  it('persists an OK result before ACKing and clears retry state', async () => {
    validate.mockReturnValue({ ok: true, value: okEnvelope() });

    await expect(
      service.processMessage(message(JSON.stringify(okEnvelope()))),
    ).resolves.toBe(true);

    expect(tx.forecastResult.upsert).toHaveBeenCalledWith({
      where: { jobId: JOB_ID },
      create: {
        jobId: JOB_ID,
        schemaVersion: 'forecast.v1',
        resultJson: okEnvelope().result,
      },
      update: {
        schemaVersion: 'forecast.v1',
        resultJson: okEnvelope().result,
      },
    });
    expect(tx.job.updateMany).toHaveBeenCalledWith({
      where: {
        id: JOB_ID,
        status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
        attempt: 0,
      },
      data: expect.objectContaining({
        status: JobStatus.DONE,
        finishedAt: expect.any(Date),
        nextAttemptAt: null,
      }),
    });
    expect(releaseUsage).not.toHaveBeenCalled();
    expect(xack).toHaveBeenCalled();
  });

  it('does not persist an OK result lost to a concurrent terminal transition', async () => {
    validate.mockReturnValue({ ok: true, value: okEnvelope() });
    tx.job.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.processMessage(message(JSON.stringify(okEnvelope()))),
    ).resolves.toBe(true);

    expect(tx.forecastResult.upsert).not.toHaveBeenCalled();
    expect(releaseUsage).not.toHaveBeenCalled();
    expect(xack).toHaveBeenCalled();
  });

  it('does not release usage for a failure lost to a concurrent terminal transition', async () => {
    const envelope = errorEnvelope();
    envelope.error = {
      code: 'INVALID_DATA',
      message: 'candles are incomplete',
      retryable: false,
    };
    validate.mockReturnValue({ ok: true, value: envelope });
    tx.job.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.processMessage(message(JSON.stringify(envelope))),
    ).resolves.toBe(true);

    expect(releaseUsage).not.toHaveBeenCalled();
    expect(xack).toHaveBeenCalled();
  });

  it('reschedules a retryable ERROR with attempt+1 and a backoff timestamp', async () => {
    validate.mockReturnValue({ ok: true, value: errorEnvelope() });
    const before = Date.now();

    await expect(
      service.processMessage(message(JSON.stringify(errorEnvelope()))),
    ).resolves.toBe(true);

    expect(tx.job.updateMany).toHaveBeenCalledWith({
      where: {
        id: JOB_ID,
        status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
        attempt: 0,
      },
      data: expect.objectContaining({
        status: JobStatus.QUEUED,
        attempt: 1,
        publishedAt: null,
        startedAt: null,
        finishedAt: null,
        errorCode: 'DATA_UNAVAILABLE',
        errorMessage: 'market data source unavailable',
        errorRetryable: true,
      }),
    });

    const data = tx.job.updateMany.mock.calls[0][0].data as {
      nextAttemptAt: Date;
    };
    expect(data.nextAttemptAt).toBeInstanceOf(Date);
    expect(data.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + 5_000);
    expect(data.nextAttemptAt.getTime()).toBeLessThanOrEqual(
      Date.now() + 5_000,
    );
    expect(releaseUsage).not.toHaveBeenCalled();
    expect(xack).toHaveBeenCalled();
    expect(xadd).not.toHaveBeenCalled();

    const logMessage = warn.mock.calls[0][0] as string;
    expect(logMessage).toContain(`jobId=${JOB_ID}`);
    expect(logMessage).toContain('attempt=1');
    expect(logMessage).toContain('nextAttemptAt=');
    expect(logMessage).toContain('errorCode=DATA_UNAVAILABLE');
  });

  it('fails a retryable ERROR when it is the last allowed attempt', async () => {
    validate.mockReturnValue({
      ok: true,
      value: errorEnvelope({ attempt: 2 }),
    });
    jobState({ attempt: 2 });

    await expect(
      service.processMessage(
        message(JSON.stringify(errorEnvelope({ attempt: 2 }))),
      ),
    ).resolves.toBe(true);

    expect(tx.job.updateMany).toHaveBeenCalledWith({
      where: {
        id: JOB_ID,
        status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
        attempt: 2,
      },
      data: expect.objectContaining({
        status: JobStatus.FAILED,
        errorCode: 'DATA_UNAVAILABLE',
        errorRetryable: true,
        nextAttemptAt: null,
        finishedAt: expect.any(Date),
      }),
    });
    expect(releaseUsage).toHaveBeenCalledWith(tx, JOB_ID);
    expect(xack).toHaveBeenCalled();
  });

  it('fails a non-retryable ERROR without scheduling another attempt', async () => {
    const envelope = errorEnvelope();
    envelope.error = {
      code: 'INVALID_DATA',
      message: 'candles are incomplete',
      retryable: false,
    };
    validate.mockReturnValue({ ok: true, value: envelope });

    await expect(
      service.processMessage(message(JSON.stringify(envelope))),
    ).resolves.toBe(true);

    expect(tx.job.updateMany).toHaveBeenCalledWith({
      where: {
        id: JOB_ID,
        status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
        attempt: 0,
      },
      data: expect.objectContaining({
        status: JobStatus.FAILED,
        errorCode: 'INVALID_DATA',
        errorRetryable: false,
      }),
    });
    expect(releaseUsage).toHaveBeenCalledWith(tx, JOB_ID);
    expect(xack).toHaveBeenCalled();
  });

  it('fails instead of retrying when retries are disabled', async () => {
    const disabled = createService({ FORECAST_RETRY_ENABLED: false });
    validate.mockReturnValue({ ok: true, value: errorEnvelope() });

    await expect(
      disabled.processMessage(message(JSON.stringify(errorEnvelope()))),
    ).resolves.toBe(true);

    expect(tx.job.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: JobStatus.FAILED }),
      }),
    );
    expect(releaseUsage).toHaveBeenCalledWith(tx, JOB_ID);
  });

  it('ignores and ACKs a late ERROR from a previous attempt', async () => {
    validate.mockReturnValue({ ok: true, value: errorEnvelope() });
    jobState({ attempt: 1 });

    await expect(
      service.processMessage(message(JSON.stringify(errorEnvelope()))),
    ).resolves.toBe(true);

    expect(tx.job.updateMany).not.toHaveBeenCalled();
    expect(releaseUsage).not.toHaveBeenCalled();
    expect(xadd).not.toHaveBeenCalled();
    expect(xack).toHaveBeenCalled();
  });

  it('ignores a duplicate ERROR after the job was retried', async () => {
    validate.mockReturnValue({ ok: true, value: errorEnvelope() });
    jobState({ attempt: 1 });

    await service.processMessage(message(JSON.stringify(errorEnvelope())));
    await service.processMessage(
      message(JSON.stringify(errorEnvelope()), '2-0'),
    );

    expect(tx.job.updateMany).not.toHaveBeenCalled();
    expect(xack).toHaveBeenCalledTimes(2);
  });

  it('applies RUNNING only for the current attempt', async () => {
    validate.mockReturnValue({
      ok: true,
      value: {
        ...okEnvelope(),
        status: 'RUNNING',
        result: undefined,
      },
    });

    await service.processMessage(
      message(JSON.stringify({ ...okEnvelope(), status: 'RUNNING' })),
    );

    expect(prisma.job.updateMany).toHaveBeenCalledWith({
      where: {
        id: JOB_ID,
        status: JobStatus.QUEUED,
        attempt: 0,
      },
      data: {
        status: JobStatus.RUNNING,
        startedAt: new Date(PRODUCED_AT),
      },
    });
    expect(xack).toHaveBeenCalled();
  });

  it('ignores a stale RUNNING attempt without DLQ or job changes', async () => {
    validate.mockReturnValue({
      ok: true,
      value: {
        ...okEnvelope(),
        status: 'RUNNING',
        result: undefined,
      },
    });
    prisma.job.updateMany.mockResolvedValue({ count: 0 });
    prisma.job.findUnique.mockResolvedValue({ id: JOB_ID });

    await service.processMessage(
      message(JSON.stringify({ ...okEnvelope(), status: 'RUNNING' })),
    );

    expect(prisma.job.findUnique).toHaveBeenCalledWith({
      where: { id: JOB_ID },
      select: { id: true },
    });
    expect(xadd).not.toHaveBeenCalled();
    expect(xack).toHaveBeenCalled();
  });
});
