import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JobStatus } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';
import { JobsTimeoutSweeper } from '../src/modules/jobs/jobs-timeout.sweeper';

const TEST_EMAIL_PREFIX = 't27-';
const PASSWORD = 'CorrectHorse123!';

const VALID_REQUEST = {
  market: 'crypto',
  symbol: 'BTCUSDT',
  timeframe: '4h',
  analysis: ['technical'],
  method: ['ml'],
  candles: 300,
};

function uniqueEmail(label: string): string {
  return `${TEST_EMAIL_PREFIX}${label}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}@example.com`;
}

describe('Forecast job timeout sweeper (e2e, real Postgres)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sweeper: JobsTimeoutSweeper;

  const email = uniqueEmail('owner');
  let userId: string;

  const now = new Date();
  const oldCreatedAt = new Date(now.getTime() - 1000 * 1000);
  const freshCreatedAt = new Date(now.getTime() - 10 * 1000);

  let queuedJobId: string;
  let runningJobId: string;
  let freshJobId: string;
  let doneJobId: string;
  let retryJobId: string;
  let backlogJobId: string;

  async function createJob(
    label: string,
    status: JobStatus,
    createdAt: Date,
    overrides: {
      nextAttemptAt?: Date | null;
      startedAt?: Date | null;
    } = {},
  ): Promise<string> {
    const job = await prisma.job.create({
      data: {
        userId,
        paramsJson: {
          ...VALID_REQUEST,
          symbol: `T27${label}USDT`,
        },
        status,
        createdAt,
        startedAt:
          overrides.startedAt !== undefined
            ? overrides.startedAt
            : status === JobStatus.RUNNING || status === JobStatus.DONE
              ? createdAt
              : null,
        nextAttemptAt: overrides.nextAttemptAt ?? null,
        finishedAt: status === JobStatus.DONE ? createdAt : null,
      },
    });

    await prisma.usageLedger.create({
      data: {
        userId,
        jobId: job.id,
        candles: VALID_REQUEST.candles,
        costUnits: 1,
        periodStart: createdAt,
      },
    });

    return job.id;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RedisService)
      .useValue({
        ping: jest.fn().mockResolvedValue('PONG'),
        getClient: jest.fn(),
      })
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    app.useLogger(false);
    await app.init();

    prisma = app.get(PrismaService);
    sweeper = app.get(JobsTimeoutSweeper);

    await prisma.user.deleteMany({
      where: { email: { startsWith: TEST_EMAIL_PREFIX } },
    });

    const register = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password: PASSWORD });

    expect(register.status).toBe(201);

    userId = register.body.user.id as string;

    queuedJobId = await createJob('QUEUED', JobStatus.QUEUED, oldCreatedAt);
    runningJobId = await createJob('RUNNING', JobStatus.RUNNING, oldCreatedAt);
    freshJobId = await createJob('FRESH', JobStatus.QUEUED, freshCreatedAt);
    doneJobId = await createJob('DONE', JobStatus.DONE, oldCreatedAt);
    retryJobId = await createJob('RETRY', JobStatus.QUEUED, oldCreatedAt, {
      nextAttemptAt: new Date(now.getTime() + 60_000),
    });
    backlogJobId = await createJob('BACKLOG', JobStatus.RUNNING, oldCreatedAt, {
      startedAt: new Date(now.getTime() - 10_000),
    });
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.user.deleteMany({
        where: { email: { startsWith: TEST_EMAIL_PREFIX } },
      });
    }

    if (app) {
      await app.close();
    }
  });

  it('expires only stale QUEUED/RUNNING jobs and is idempotent', async () => {
    await expect(sweeper.sweepOnce(now)).resolves.toBe(2);

    const queued = await prisma.job.findUniqueOrThrow({
      where: { id: queuedJobId },
    });
    const running = await prisma.job.findUniqueOrThrow({
      where: { id: runningJobId },
    });

    for (const job of [queued, running]) {
      expect(job.status).toBe(JobStatus.EXPIRED);
      expect(job.errorCode).toBe('JOB_TIMEOUT');
      expect(job.errorMessage).toBe('job exceeded time limit');
      expect(job.errorRetryable).toBe(false);
      expect(job.finishedAt).toEqual(now);
    }

    const fresh = await prisma.job.findUniqueOrThrow({
      where: { id: freshJobId },
    });

    expect(fresh.status).toBe(JobStatus.QUEUED);
    expect(fresh.errorCode).toBeNull();
    expect(fresh.errorMessage).toBeNull();
    expect(fresh.finishedAt).toBeNull();

    const done = await prisma.job.findUniqueOrThrow({
      where: { id: doneJobId },
    });

    expect(done.status).toBe(JobStatus.DONE);
    expect(done.errorCode).toBeNull();
    expect(done.errorMessage).toBeNull();
    expect(done.finishedAt).toEqual(oldCreatedAt);

    const retry = await prisma.job.findUniqueOrThrow({
      where: { id: retryJobId },
    });

    expect(retry.status).toBe(JobStatus.QUEUED);
    expect(retry.errorCode).toBeNull();
    expect(retry.nextAttemptAt).toEqual(new Date(now.getTime() + 60_000));

    const backlog = await prisma.job.findUniqueOrThrow({
      where: { id: backlogJobId },
    });

    expect(backlog.status).toBe(JobStatus.RUNNING);
    expect(backlog.errorCode).toBeNull();
    expect(backlog.startedAt).toEqual(new Date(now.getTime() - 10_000));

    const usageAfterSweep = await prisma.usageLedger.findMany({
      where: {
        jobId: {
          in: [
            queuedJobId,
            runningJobId,
            freshJobId,
            doneJobId,
            retryJobId,
            backlogJobId,
          ],
        },
      },
      select: { jobId: true },
    });

    expect(usageAfterSweep.map((row) => row.jobId).sort()).toEqual(
      [freshJobId, doneJobId, retryJobId, backlogJobId].sort(),
    );

    await expect(sweeper.sweepOnce(now)).resolves.toBe(0);

    const afterSecondSweep = await prisma.job.findMany({
      where: {
        id: {
          in: [
            queuedJobId,
            runningJobId,
            freshJobId,
            doneJobId,
            retryJobId,
            backlogJobId,
          ],
        },
      },
      orderBy: { id: 'asc' },
    });

    expect(afterSecondSweep.find((job) => job.id === queuedJobId)?.status).toBe(
      JobStatus.EXPIRED,
    );
    expect(
      afterSecondSweep.find((job) => job.id === runningJobId)?.status,
    ).toBe(JobStatus.EXPIRED);
    expect(afterSecondSweep.find((job) => job.id === freshJobId)?.status).toBe(
      JobStatus.QUEUED,
    );
    expect(afterSecondSweep.find((job) => job.id === doneJobId)?.status).toBe(
      JobStatus.DONE,
    );
    expect(afterSecondSweep.find((job) => job.id === retryJobId)?.status).toBe(
      JobStatus.QUEUED,
    );
    expect(
      afterSecondSweep.find((job) => job.id === backlogJobId)?.status,
    ).toBe(JobStatus.RUNNING);
  });
});
