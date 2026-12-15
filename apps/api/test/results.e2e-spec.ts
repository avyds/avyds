import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { JobStatus } from '@prisma/client';
import Ajv2020, { type ValidateFunction } from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';
import { ForecastResultConsumer } from '../src/modules/jobs/result-consumer.service';
import { MeteringService } from '../src/modules/metering/metering.service';

const TEST_EMAIL_PREFIX = 't26-';
const PASSWORD = 'CorrectHorse123!';
const CONTRACTS_DIR = resolve(__dirname, '../../../contracts/v1');

const VALID_REQUEST = {
  market: 'crypto',
  symbol: 'BTCUSDT',
  timeframe: '4h',
  analysis: ['technical'],
  method: ['ml'],
  candles: 300,
};

interface Envelope {
  schemaVersion: string;
  jobId: string;
  status: 'RUNNING' | 'OK' | 'ERROR';
  attempt: number;
  producedAt: string;
  durationMs: number;
  result?: Record<string, unknown>;
  error?: { code: string; message: string; retryable: boolean };
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
}

function uniqueEmail(label: string): string {
  return `${TEST_EMAIL_PREFIX}${label}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}@example.com`;
}

function buildRunningEnvelope(jobId: string): Envelope {
  return {
    ...(readJson(
      resolve(CONTRACTS_DIR, 'fixtures/result-envelope.running.json'),
    ) as unknown as Envelope),
    jobId,
  };
}

function buildOkEnvelope(jobId: string): Envelope {
  const envelope = readJson(
    resolve(CONTRACTS_DIR, 'fixtures/result-envelope.ok.json'),
  ) as unknown as Envelope;

  return {
    ...envelope,
    jobId,
    result: readJson(
      resolve(CONTRACTS_DIR, 'fixtures/forecast-result.valid.json'),
    ),
  };
}

function buildErrorEnvelope(jobId: string, retryable = true): Envelope {
  const envelope = {
    ...(readJson(
      resolve(CONTRACTS_DIR, 'fixtures/result-envelope.error.json'),
    ) as unknown as Envelope),
    jobId,
  };

  if (envelope.error) {
    envelope.error.retryable = retryable;
  }

  return envelope;
}

function loadDlqValidator(): ValidateFunction {
  const schema = readJson(resolve(CONTRACTS_DIR, 'dlq-entry.schema.json'));
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);

  return ajv.compile(schema);
}

describe('Forecast result consumer (e2e, real Postgres and Redis)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let consumer: ForecastResultConsumer;
  let metering: MeteringService;
  let resultsStream: string;
  let dlqStream: string;
  let jobsStream: string;
  let consumerGroup: string;
  let validateDlq: ValidateFunction;

  const email = uniqueEmail('owner');
  let userId: string;
  let accessToken: string;
  let jobId: string;
  let okEnvelope: Envelope;

  async function publish(payload: string | Envelope): Promise<string> {
    const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const id = await redis.getClient().xadd(resultsStream, '*', 'payload', raw);

    if (id === null) {
      throw new Error('failed to publish result to Redis');
    }

    return id;
  }

  async function pendingCount(): Promise<number> {
    const response = await redis
      .getClient()
      .xpending(resultsStream, consumerGroup);

    return Number(response[0] ?? 0);
  }

  async function usageFor(jobId: string) {
    return prisma.usageLedger.findUnique({ where: { jobId } });
  }

  async function readLastDlq(): Promise<Record<string, unknown>> {
    const entries = await redis.getClient().xrange(dlqStream, '-', '+');
    expect(entries.length).toBeGreaterThan(0);

    const fields = entries[entries.length - 1][1];
    const payloadIndex = fields.indexOf('payload');

    expect(payloadIndex).toBeGreaterThanOrEqual(0);

    return JSON.parse(fields[payloadIndex + 1]) as Record<string, unknown>;
  }

  async function createJob(): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/forecast')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(VALID_REQUEST);

    expect(response.status).toBe(202);

    return response.body.jobId as string;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    app.useLogger(false);
    await app.init();

    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    consumer = app.get(ForecastResultConsumer);
    metering = app.get(MeteringService);

    const config = app.get(ConfigService);
    resultsStream = config.getOrThrow<string>('FORECAST_RESULTS_STREAM');
    dlqStream = config.getOrThrow<string>('FORECAST_DLQ_STREAM');
    jobsStream = config.getOrThrow<string>('FORECAST_JOBS_STREAM');
    consumerGroup = config.getOrThrow<string>(
      'FORECAST_RESULTS_CONSUMER_GROUP',
    );
    validateDlq = loadDlqValidator();

    await prisma.user.deleteMany({
      where: { email: { startsWith: TEST_EMAIL_PREFIX } },
    });
    await redis.getClient().del(resultsStream, dlqStream, jobsStream);

    const register = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password: PASSWORD });

    expect(register.status).toBe(201);

    userId = register.body.user.id as string;
    accessToken = register.body.accessToken as string;

    // Create the API consumer group on an empty stream before scenarios.
    await consumer.consumeOnce(1);
    await expect(pendingCount()).resolves.toBe(0);

    jobId = await createJob();
    okEnvelope = buildOkEnvelope(jobId);
  });

  afterAll(async () => {
    if (redis) {
      await redis.getClient().del(resultsStream, dlqStream, jobsStream);
    }

    if (prisma) {
      await prisma.user.deleteMany({
        where: { email: { startsWith: TEST_EMAIL_PREFIX } },
      });
    }

    if (app) {
      await app.close();
    }
  });

  it('applies RUNNING and ACKs it', async () => {
    await publish(buildRunningEnvelope(jobId));

    await expect(consumer.consumeOnce(1)).resolves.toBe(1);

    const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });

    expect(job.status).toBe(JobStatus.RUNNING);
    expect(job.startedAt).toEqual(
      new Date(buildRunningEnvelope(jobId).producedAt),
    );
    await expect(pendingCount()).resolves.toBe(0);
  });

  it('applies OK, persists forecast_results, and exposes the result via API', async () => {
    await publish(okEnvelope);

    await expect(consumer.consumeOnce(1)).resolves.toBe(1);

    const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });

    expect(job.status).toBe(JobStatus.DONE);
    expect(job.finishedAt).not.toBeNull();
    expect(job.errorCode).toBeNull();

    const stored = await prisma.forecastResult.findUniqueOrThrow({
      where: { jobId },
    });

    expect(stored.schemaVersion).toBe('forecast.v1');
    expect(stored.resultJson).toEqual(okEnvelope.result);

    const detail = await request(app.getHttpServer())
      .get(`/api/forecast/${jobId}`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(detail.status).toBe(200);
    expect(detail.body.job.status).toBe('DONE');
    expect(detail.body.result).toEqual(okEnvelope.result);
    await expect(usageFor(jobId)).resolves.toMatchObject({
      candles: VALID_REQUEST.candles,
      costUnits: 1,
    });

    await expect(pendingCount()).resolves.toBe(0);
  });

  it('ignores a duplicate OK without overwriting the stored result', async () => {
    const before = await prisma.forecastResult.findUniqueOrThrow({
      where: { jobId },
    });

    const modified = buildOkEnvelope(jobId);
    modified.result = {
      ...modified.result,
      price: { current: 1, target: 2, changePct: 100 },
    };

    await publish(modified);
    await expect(consumer.consumeOnce(1)).resolves.toBe(1);

    const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });
    const after = await prisma.forecastResult.findUniqueOrThrow({
      where: { jobId },
    });

    expect(job.status).toBe(JobStatus.DONE);
    expect(after.resultJson).toEqual(before.resultJson);
    expect(after.resultJson).not.toEqual(modified.result);
    await expect(pendingCount()).resolves.toBe(0);
  });

  it('applies a non-retryable ERROR as FAILED with the error details', async () => {
    const errorJobId = await createJob();
    const envelope = buildErrorEnvelope(errorJobId, false);

    await publish(envelope);
    await expect(consumer.consumeOnce(1)).resolves.toBe(1);

    const job = await prisma.job.findUniqueOrThrow({
      where: { id: errorJobId },
    });

    expect(job.status).toBe(JobStatus.FAILED);
    expect(job.errorCode).toBe('DATA_UNAVAILABLE');
    expect(job.errorMessage).toBe('market data source unavailable');
    expect(job.errorRetryable).toBe(false);
    expect(job.nextAttemptAt).toBeNull();
    expect(job.startedAt).toEqual(new Date(envelope.producedAt));
    expect(job.finishedAt).not.toBeNull();
    await expect(usageFor(errorJobId)).resolves.toBeNull();
    await expect(pendingCount()).resolves.toBe(0);
  });

  it('ignores a late OK after the job is EXPIRED', async () => {
    const lateJobId = await createJob();

    await prisma.$transaction(async (tx) => {
      await tx.job.update({
        where: { id: lateJobId },
        data: { status: JobStatus.EXPIRED, finishedAt: new Date() },
      });
      await metering.releaseUsage(tx, lateJobId);
    });

    await publish(buildOkEnvelope(lateJobId));
    await expect(consumer.consumeOnce(1)).resolves.toBe(1);

    const job = await prisma.job.findUniqueOrThrow({
      where: { id: lateJobId },
    });
    const stored = await prisma.forecastResult.findUnique({
      where: { jobId: lateJobId },
    });

    expect(job.status).toBe(JobStatus.EXPIRED);
    expect(stored).toBeNull();
    await expect(usageFor(lateJobId)).resolves.toBeNull();
    await expect(pendingCount()).resolves.toBe(0);
  });

  it('moves malformed JSON to the DLQ and ACKs it', async () => {
    const sourceId = await publish('{not-json');

    await expect(consumer.consumeOnce(1)).resolves.toBe(1);

    const entry = await readLastDlq();

    const valid = validateDlq(entry);
    expect(valid ? null : validateDlq.errors).toBeNull();
    expect(entry).toMatchObject({
      schemaVersion: 'dlq.v1',
      sourceStream: resultsStream,
      sourceId,
      reason: 'invalid_json',
      originalPayload: '{not-json',
    });
    await expect(pendingCount()).resolves.toBe(0);
  });

  it('fails a job with CONTRACT_ERROR for a wrong result version and writes DLQ', async () => {
    const wrongVersionJobId = await createJob();
    const envelope = {
      ...buildOkEnvelope(wrongVersionJobId),
      schemaVersion: 'result.v2',
    };

    await publish(envelope);
    await expect(consumer.consumeOnce(1)).resolves.toBe(1);

    const job = await prisma.job.findUniqueOrThrow({
      where: { id: wrongVersionJobId },
    });
    const entry = await readLastDlq();

    expect(job.status).toBe(JobStatus.FAILED);
    expect(job.errorCode).toBe('CONTRACT_ERROR');
    expect(job.errorMessage).toBe('invalid result contract');
    expect(job.errorRetryable).toBe(false);
    expect(entry.reason).toBe('invalid_contract');
    expect(entry.originalPayload).toMatchObject({
      schemaVersion: 'result.v2',
      jobId: wrongVersionJobId,
    });
    await expect(usageFor(wrongVersionJobId)).resolves.toBeNull();
    await expect(pendingCount()).resolves.toBe(0);
  });

  it('moves a payload larger than FORECAST_MAX_RESULT_BYTES to the DLQ', async () => {
    const config = app.get(ConfigService);
    const maxBytes = config.getOrThrow<number>('FORECAST_MAX_RESULT_BYTES');
    const raw = 'x'.repeat(maxBytes + 1);

    await publish(raw);
    await expect(consumer.consumeOnce(1)).resolves.toBe(1);

    const entry = await readLastDlq();

    expect(entry.reason).toBe('payload_too_large');
    expect(entry.originalPayload).toBe(raw);
    await expect(pendingCount()).resolves.toBe(0);
  });

  it('claims a pending result created by another consumer after restart', async () => {
    await publish(okEnvelope);

    const delivered = await redis
      .getClient()
      .xreadgroup(
        'GROUP',
        consumerGroup,
        'other-consumer',
        'COUNT',
        1,
        'STREAMS',
        resultsStream,
        '>',
      );

    expect(delivered).not.toBeNull();
    await expect(pendingCount()).resolves.toBe(1);

    await expect(consumer.consumeOnce(1)).resolves.toBe(1);
    await expect(pendingCount()).resolves.toBe(0);

    const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });

    expect(job.status).toBe(JobStatus.DONE);
    expect(userId).toBeTruthy();
  });
});
