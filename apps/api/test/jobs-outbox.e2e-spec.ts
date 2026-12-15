import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JobStatus } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';

const TEST_EMAIL_PREFIX = 't25-outbox-';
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

describe('Forecast jobs outbox with Redis down (e2e, real Postgres)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let xadd: jest.Mock;

  const email = uniqueEmail('owner');
  let userId: string;
  let accessToken: string;
  let jobId: string;

  beforeAll(async () => {
    xadd = jest.fn().mockRejectedValue(new Error('redis down'));

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RedisService)
      .useValue({
        ping: jest.fn().mockResolvedValue('PONG'),
        getClient: jest.fn().mockReturnValue({ xadd }),
      })
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    app.useLogger(false);
    await app.init();

    prisma = app.get(PrismaService);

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

    if (app) {
      await app.close();
    }
  });

  it('keeps the job durable and unpublished when Redis is down', async () => {
    const register = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password: PASSWORD });

    expect(register.status).toBe(201);

    userId = register.body.user.id as string;
    accessToken = register.body.accessToken as string;

    const response = await request(app.getHttpServer())
      .post('/api/forecast')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(VALID_REQUEST);

    expect(response.status).toBe(202);
    expect(response.body).toMatchObject({
      status: 'QUEUED',
      pollAfterMs: 1500,
    });

    jobId = response.body.jobId as string;

    expect(xadd).toHaveBeenCalledTimes(1);
    expect(xadd).toHaveBeenCalledWith(
      'forecast:jobs',
      '*',
      'payload',
      expect.any(String),
    );

    const job = await prisma.job.findUniqueOrThrow({
      where: { id: jobId },
      include: { usageLedger: true },
    });

    expect(job.userId).toBe(userId);
    expect(job.status).toBe(JobStatus.QUEUED);
    expect(job.publishedAt).toBeNull();
    expect(job.usageLedger).toMatchObject({
      userId,
      jobId,
      candles: 300,
      costUnits: 1,
    });
  });

  it('still lists the unpublished job for its owner', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/forecast')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(response.status).toBe(200);
    expect(response.body.jobs).toHaveLength(1);
    expect(response.body.jobs[0]).toMatchObject({
      id: jobId,
      status: 'QUEUED',
      symbol: 'BTCUSDT',
      timeframe: '4h',
    });
    expect(response.body.jobs[0]).not.toHaveProperty('result');
  });
});
