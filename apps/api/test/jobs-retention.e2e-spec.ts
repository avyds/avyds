import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JobStatus } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';
import { JobsRetentionSweeper } from '../src/modules/jobs/jobs-retention.sweeper';

const TEST_EMAIL_PREFIX = 't64-';
const PASSWORD = 'CorrectHorse123!';
const DAY_MS = 24 * 60 * 60 * 1000;

const VALID_REQUEST = {
  market: 'crypto',
  symbol: 'BTCUSDT',
  timeframe: '4h',
  analysis: ['technical'],
  method: ['ml'],
  candles: 300,
} as const;

function uniqueEmail(label: string): string {
  return `${TEST_EMAIL_PREFIX}${label}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}@example.com`;
}

describe('Forecast job database retention (e2e, real Postgres)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sweeper: JobsRetentionSweeper;

  const email = uniqueEmail('owner');
  let userId: string;
  let accessToken: string;

  const now = new Date('2026-11-14T12:00:00Z');
  const oldCreatedAt = new Date(now.getTime() - 40 * DAY_MS);
  const freshCreatedAt = new Date(now.getTime() - 5 * DAY_MS);
  const periodStart = new Date('2026-09-01T00:00:00Z');

  let oldDoneJobId: string;
  let oldFailedJobId: string;
  let oldExpiredJobId: string;
  let freshDoneJobId: string;
  let oldQueuedJobId: string;
  let oldRunningJobId: string;

  async function createJob(
    label: string,
    status: JobStatus,
    createdAt: Date,
  ): Promise<string> {
    const terminal =
      status === JobStatus.DONE ||
      status === JobStatus.FAILED ||
      status === JobStatus.EXPIRED;

    const job = await prisma.job.create({
      data: {
        userId,
        paramsJson: {
          ...VALID_REQUEST,
          symbol: `T64${label}USDT`,
        },
        status,
        createdAt,
        startedAt: status === JobStatus.RUNNING || terminal ? createdAt : null,
        finishedAt: terminal ? createdAt : null,
        errorCode:
          status === JobStatus.FAILED
            ? 'COMPUTE_ERROR'
            : status === JobStatus.EXPIRED
              ? 'JOB_TIMEOUT'
              : null,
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
    sweeper = app.get(JobsRetentionSweeper);

    await prisma.user.deleteMany({
      where: { email: { startsWith: TEST_EMAIL_PREFIX } },
    });

    const register = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password: PASSWORD });

    expect(register.status).toBe(201);

    userId = register.body.user.id as string;
    accessToken = register.body.accessToken as string;

    oldDoneJobId = await createJob('OLDDONE', JobStatus.DONE, oldCreatedAt);
    oldFailedJobId = await createJob(
      'OLDFAILED',
      JobStatus.FAILED,
      oldCreatedAt,
    );
    oldExpiredJobId = await createJob(
      'OLDEXPIRED',
      JobStatus.EXPIRED,
      oldCreatedAt,
    );
    freshDoneJobId = await createJob(
      'FRESHDONE',
      JobStatus.DONE,
      freshCreatedAt,
    );
    oldQueuedJobId = await createJob(
      'OLDQUEUED',
      JobStatus.QUEUED,
      oldCreatedAt,
    );
    oldRunningJobId = await createJob(
      'OLDRUNNING',
      JobStatus.RUNNING,
      oldCreatedAt,
    );

    await prisma.forecastResult.create({
      data: {
        jobId: oldDoneJobId,
        schemaVersion: 'forecast.v1',
        resultJson: {
          schemaVersion: 'forecast.v1',
          marker: 't64-retention',
        },
        createdAt: oldCreatedAt,
      },
    });

    await prisma.usageLedger.create({
      data: {
        userId,
        jobId: oldDoneJobId,
        candles: 500,
        costUnits: 3,
        periodStart,
        createdAt: oldCreatedAt,
      },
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

  it('deletes only old terminal jobs and preserves ledger rows', async () => {
    await expect(sweeper.sweepOnce(now)).resolves.toBe(3);

    await expect(
      prisma.job.findUnique({ where: { id: oldDoneJobId } }),
    ).resolves.toBeNull();
    await expect(
      prisma.job.findUnique({ where: { id: oldFailedJobId } }),
    ).resolves.toBeNull();
    await expect(
      prisma.job.findUnique({ where: { id: oldExpiredJobId } }),
    ).resolves.toBeNull();

    await expect(
      prisma.forecastResult.findUnique({ where: { jobId: oldDoneJobId } }),
    ).resolves.toBeNull();

    const ledger = await prisma.usageLedger.findFirstOrThrow({
      where: { userId, jobId: null },
    });

    expect(ledger).toMatchObject({
      userId,
      jobId: null,
      candles: 500,
      costUnits: 3,
      periodStart,
    });

    for (const id of [freshDoneJobId, oldQueuedJobId, oldRunningJobId]) {
      const job = await prisma.job.findUniqueOrThrow({ where: { id } });
      expect(job.userId).toBe(userId);
    }

    expect(
      (await prisma.job.findUniqueOrThrow({ where: { id: freshDoneJobId } }))
        .status,
    ).toBe(JobStatus.DONE);
    expect(
      (await prisma.job.findUniqueOrThrow({ where: { id: oldQueuedJobId } }))
        .status,
    ).toBe(JobStatus.QUEUED);
    expect(
      (await prisma.job.findUniqueOrThrow({ where: { id: oldRunningJobId } }))
        .status,
    ).toBe(JobStatus.RUNNING);
  });

  it('is idempotent when run again', async () => {
    await expect(sweeper.sweepOnce(now)).resolves.toBe(0);

    await expect(prisma.usageLedger.count({ where: { userId } })).resolves.toBe(
      1,
    );
    await expect(
      prisma.job.count({
        where: {
          id: { in: [oldDoneJobId, oldFailedJobId, oldExpiredJobId] },
        },
      }),
    ).resolves.toBe(0);
  });

  it('hides deleted jobs from the API list and detail endpoints', async () => {
    const list = await request(app.getHttpServer())
      .get('/api/forecast?limit=20')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(list.status).toBe(200);

    const ids = (list.body.jobs as Array<{ id: string }>).map((job) => job.id);
    expect(ids).not.toContain(oldDoneJobId);
    expect(ids).not.toContain(oldFailedJobId);
    expect(ids).not.toContain(oldExpiredJobId);
    expect(ids).toEqual(
      expect.arrayContaining([freshDoneJobId, oldQueuedJobId, oldRunningJobId]),
    );

    const detail = await request(app.getHttpServer())
      .get(`/api/forecast/${oldDoneJobId}`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(detail.status).toBe(404);
    expect(detail.body.error.code).toBe('NOT_FOUND');
  });

  it('keeps old active jobs in the database after the sweep', async () => {
    const active = await prisma.job.findMany({
      where: { id: { in: [oldQueuedJobId, oldRunningJobId] } },
      orderBy: { id: 'asc' },
    });

    expect(active).toHaveLength(2);
    expect(active.map((job) => job.status).sort()).toEqual(
      [JobStatus.QUEUED, JobStatus.RUNNING].sort(),
    );
  });
});
