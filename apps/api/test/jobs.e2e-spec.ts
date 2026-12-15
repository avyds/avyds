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
import { JobPublisherSweeper } from '../src/modules/jobs/job-publisher.sweeper';
import type { JobMessagePayload } from '../src/modules/jobs/jobs.types';

const TEST_EMAIL_PREFIX = 't25-';
const PASSWORD = 'CorrectHorse123!';
const CONTRACTS_DIR = resolve(__dirname, '../../../contracts/v1');

const VALID_REQUEST = {
  market: 'crypto',
  symbol: 'BTCUSDT',
  timeframe: '4h',
  analysis: ['technical'],
  method: ['ml'],
  candles: 300,
} as const;

function loadJobMessageValidator(): ValidateFunction {
  const forecastRequest = JSON.parse(
    readFileSync(
      resolve(CONTRACTS_DIR, 'forecast-request.schema.json'),
      'utf8',
    ),
  ) as Record<string, unknown> & { $id: string };
  const jobMessage = JSON.parse(
    readFileSync(resolve(CONTRACTS_DIR, 'job-message.schema.json'), 'utf8'),
  ) as Record<string, unknown>;

  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  ajv.addSchema(forecastRequest, forecastRequest.$id);

  return ajv.compile(jobMessage);
}

function uniqueEmail(label: string): string {
  return `${TEST_EMAIL_PREFIX}${label}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}@example.com`;
}

function readStreamPayload(fields: string[]): JobMessagePayload {
  const payloadIndex = fields.indexOf('payload');

  if (payloadIndex === -1 || payloadIndex + 1 >= fields.length) {
    throw new Error('payload field is missing from the stream entry');
  }

  return JSON.parse(fields[payloadIndex + 1]) as JobMessagePayload;
}

describe('Forecast jobs (e2e, real Postgres and Redis)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let config: ConfigService;
  let sweeper: JobPublisherSweeper;
  let streamName: string;
  let validate: ValidateFunction;

  const emailA = uniqueEmail('owner');
  const emailB = uniqueEmail('other');
  let userIdA: string;
  let accessTokenA: string;
  let accessTokenB: string;
  let jobId: string;

  async function registerUser(email: string): Promise<{
    userId: string;
    accessToken: string;
  }> {
    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password: PASSWORD });

    expect(response.status).toBe(201);

    return {
      userId: response.body.user.id as string,
      accessToken: response.body.accessToken as string,
    };
  }

  async function countUserRows(userId: string): Promise<{
    jobs: number;
    ledger: number;
    streamEntries: number;
  }> {
    const [jobs, ledger, streamEntries] = await Promise.all([
      prisma.job.count({ where: { userId } }),
      prisma.usageLedger.count({ where: { userId } }),
      redis.getClient().xlen(streamName),
    ]);

    return { jobs, ledger, streamEntries };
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
    config = app.get(ConfigService);
    sweeper = app.get(JobPublisherSweeper);
    streamName = config.getOrThrow<string>('FORECAST_JOBS_STREAM');
    validate = loadJobMessageValidator();

    await redis.getClient().del(streamName);
    await prisma.user.deleteMany({
      where: { email: { startsWith: TEST_EMAIL_PREFIX } },
    });
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.user.deleteMany({
        where: { email: { startsWith: TEST_EMAIL_PREFIX } },
      });
    }

    if (redis) {
      await redis.getClient().del(streamName);
    }

    if (app) {
      await app.close();
    }
  });

  it('registers the two test users', async () => {
    const owner = await registerUser(emailA);
    const other = await registerUser(emailB);

    userIdA = owner.userId;
    accessTokenA = owner.accessToken;
    accessTokenB = other.accessToken;
  });

  it('creates a durable QUEUED job, records ledger usage, and publishes JobMessage v1', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/forecast')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send(VALID_REQUEST);

    expect(response.status).toBe(202);
    expect(response.body).toEqual({
      jobId: expect.any(String),
      status: 'QUEUED',
      pollAfterMs: 1500,
    });

    jobId = response.body.jobId as string;

    const job = await prisma.job.findUniqueOrThrow({
      where: { id: jobId },
      include: { usageLedger: true },
    });

    expect(job.userId).toBe(userIdA);
    expect(job.status).toBe(JobStatus.QUEUED);
    expect(job.publishedAt).not.toBeNull();
    expect(job.attempt).toBe(0);
    expect(job.paramsJson).toEqual({
      ...VALID_REQUEST,
      session: 'utc',
      includeLlm: false,
    });
    expect(job.usageLedger).not.toBeNull();
    expect(job.usageLedger).toMatchObject({
      userId: userIdA,
      jobId,
      candles: 300,
      costUnits: 1,
    });

    const entries = await redis.getClient().xrange(streamName, '-', '+');

    expect(entries).toHaveLength(1);

    const [, fields] = entries[0];
    expect(fields).toHaveLength(2);
    expect(fields[0]).toBe('payload');

    const payload = readStreamPayload(fields);

    const valid = validate(payload);
    expect(valid ? null : validate.errors).toBeNull();
    expect(payload).toMatchObject({
      schemaVersion: 'job.v1',
      jobId,
      userId: userIdA,
      planTier: 'free',
      request: { ...VALID_REQUEST, session: 'utc' },
      attempt: 0,
    });
    expect(new Date(payload.requestedAt).toISOString()).toBe(
      payload.requestedAt,
    );
    expect(payload.requestedAt).toBe(job.createdAt.toISOString());
  });

  it('lists jobs without results and returns job detail with result=null', async () => {
    const list = await request(app.getHttpServer())
      .get('/api/forecast')
      .set('Authorization', `Bearer ${accessTokenA}`);

    expect(list.status).toBe(200);
    expect(list.body.jobs).toHaveLength(1);
    expect(list.body.jobs[0]).toMatchObject({
      id: jobId,
      status: 'QUEUED',
      symbol: 'BTCUSDT',
      timeframe: '4h',
      finishedAt: null,
      errorCode: null,
    });
    expect(list.body.jobs[0]).not.toHaveProperty('result');

    const detail = await request(app.getHttpServer())
      .get(`/api/forecast/${jobId}`)
      .set('Authorization', `Bearer ${accessTokenA}`);

    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({
      job: {
        id: jobId,
        status: 'QUEUED',
        request: { ...VALID_REQUEST, session: 'utc' },
        startedAt: null,
        finishedAt: null,
        error: null,
      },
      result: null,
    });
  });

  it('returns 404 for a job owned by another user', async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/forecast/${jobId}`)
      .set('Authorization', `Bearer ${accessTokenB}`);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.body.error.message).toBe('job not found');
  });

  it('rejects unknown fields and over-limit candles without creating jobs or ledger rows', async () => {
    const before = await countUserRows(userIdA);

    const forbiddenFields: Array<Record<string, unknown>> = [
      { raw_csv: 'a,b\n1,2' },
      { output_dir: '/tmp/output' },
      { futures: true },
      { leverage: 10 },
    ];

    for (const forbidden of forbiddenFields) {
      const response = await request(app.getHttpServer())
        .post('/api/forecast')
        .set('Authorization', `Bearer ${accessTokenA}`)
        .send({ ...VALID_REQUEST, ...forbidden });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_REQUEST');
      expect(response.body.error.message).toBe('validation failed');
    }

    const overLimit = await request(app.getHttpServer())
      .post('/api/forecast')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ ...VALID_REQUEST, candles: 1001 });

    expect(overLimit.status).toBe(422);
    expect(overLimit.body.error.code).toBe('PLAN_LIMIT');
    expect(overLimit.body.error.details).toMatchObject({
      field: 'candles',
      requested: 1001,
      allowed: 1000,
    });

    const belowContract = await request(app.getHttpServer())
      .post('/api/forecast')
      .set('Authorization', `Bearer ${accessTokenA}`)
      .send({ ...VALID_REQUEST, candles: 99 });

    expect(belowContract.status).toBe(400);
    expect(belowContract.body.error.code).toBe('INVALID_REQUEST');

    await expect(countUserRows(userIdA)).resolves.toEqual(before);
  });

  it('republishes an unpublished queued job through the outbox sweeper', async () => {
    const createdAt = new Date(Date.now() - 10_000);
    const staleJob = await prisma.job.create({
      data: {
        userId: userIdA,
        status: JobStatus.QUEUED,
        paramsJson: {
          ...VALID_REQUEST,
          session: 'utc',
        },
        createdAt,
      },
    });

    expect(staleJob.publishedAt).toBeNull();

    const published = await sweeper.sweepOnce(new Date());

    expect(published).toBe(1);

    const refreshed = await prisma.job.findUniqueOrThrow({
      where: { id: staleJob.id },
    });

    expect(refreshed.publishedAt).not.toBeNull();

    const entries = await redis.getClient().xrange(streamName, '-', '+');

    expect(entries).toHaveLength(2);

    const [, fields] = entries[1];
    const payload = readStreamPayload(fields);

    const valid = validate(payload);
    expect(valid ? null : validate.errors).toBeNull();
    expect(payload.jobId).toBe(staleJob.id);
    expect(payload.request).toEqual({
      ...VALID_REQUEST,
      session: 'utc',
      includeLlm: false,
    });
  });
});
