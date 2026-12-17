import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';

const TEST_EMAIL_PREFIX = 't61-';
const PASSWORD = 'CorrectHorse123!';
const WRONG_PASSWORD = 'WrongHorse123!';
const INVALID_FORECAST = { market: 'crypto' } as const;

/**
 * Each run gets a fresh block inside the documented TEST-NET-2 range so
 * repeated runs do not inherit counters from the previous minute.
 */
const IP_BASE = 10 + Math.floor(Math.random() * 180);

const IP = {
  loginOwnerRegister: `198.51.100.${IP_BASE + 1}`,
  loginBurst: `198.51.100.${IP_BASE + 2}`,
  loginOther: `198.51.100.${IP_BASE + 3}`,
  loginAllowed: `198.51.100.${IP_BASE + 4}`,
  registerBurst: `198.51.100.${IP_BASE + 10}`,
  registerOther: `198.51.100.${IP_BASE + 11}`,
  forecastUserA: `198.51.100.${IP_BASE + 20}`,
  forecastUserB: `198.51.100.${IP_BASE + 21}`,
  forecastShared: `198.51.100.${IP_BASE + 22}`,
  apiKeyUser: `198.51.100.${IP_BASE + 30}`,
  apiKeyShared: `198.51.100.${IP_BASE + 31}`,
} as const;

interface RegisteredUser {
  id: string;
  email: string;
  accessToken: string;
}

function uniqueEmail(label: string): string {
  return `${TEST_EMAIL_PREFIX}${label}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}@example.com`;
}

function expectRateLimited(body: unknown): void {
  expect(body).toMatchObject({
    error: {
      code: 'RATE_LIMITED',
      message: 'too many requests',
      requestId: expect.any(String),
    },
  });
}

describe('Rate limiting (e2e, real Postgres and Redis)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const emailA = uniqueEmail('a');
  const emailB = uniqueEmail('b');
  const emailC = uniqueEmail('c');
  let userA: RegisteredUser;
  let userB: RegisteredUser;
  let userC: RegisteredUser;

  const publicErrorBodies: unknown[] = [];

  function server(): ReturnType<INestApplication['getHttpServer']> {
    return app.getHttpServer();
  }

  function register(email: string, forwardedFor: string) {
    return request(server())
      .post('/api/auth/register')
      .set('X-Forwarded-For', forwardedFor)
      .send({ email, password: PASSWORD });
  }

  function login(email: string, password: string, forwardedFor: string) {
    return request(server())
      .post('/api/auth/login')
      .set('X-Forwarded-For', forwardedFor)
      .send({ email, password });
  }

  function forecastWithToken(
    accessToken: string,
    forwardedFor: string,
    body: Record<string, unknown> = INVALID_FORECAST,
  ) {
    return request(server())
      .post('/api/forecast')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('X-Forwarded-For', forwardedFor)
      .send(body);
  }

  function forecastWithApiKey(
    apiKey: string,
    forwardedFor: string,
    body: Record<string, unknown> = INVALID_FORECAST,
  ) {
    return request(server())
      .post('/api/forecast')
      .set('X-API-Key', apiKey)
      .set('X-Forwarded-For', forwardedFor)
      .send(body);
  }

  beforeAll(async () => {
    // ConfigModule validates and caches env at import time, so load AppModule
    // only after enabling throttling for this suite.
    process.env.THROTTLE_ENABLED = 'true';
    const { AppModule } = await import('../src/app.module');

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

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

  it('registers the login test user from a dedicated IP', async () => {
    const response = await register(emailA, IP.loginOwnerRegister);

    expect(response.status).toBe(201);
    userA = {
      id: response.body.user.id as string,
      email: emailA,
      accessToken: response.body.accessToken as string,
    };
  });

  it('rate limits login per IP and keeps a dedicated health policy', async () => {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const response = await login(emailA, WRONG_PASSWORD, IP.loginBurst);

      expect(response.status).toBe(401);
      expect(response.headers['x-ratelimit-limit']).toBe('5');
      expect(Number(response.headers['x-ratelimit-remaining'])).toBe(
        5 - attempt,
      );
      publicErrorBodies.push(response.body);
    }

    const blocked = await login(emailA, WRONG_PASSWORD, IP.loginBurst);

    expect(blocked.status).toBe(429);
    expectRateLimited(blocked.body);
    expect(blocked.body.error.requestId).toBe(blocked.headers['x-request-id']);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(blocked.headers['x-ratelimit-limit']).toBe('5');
    expect(blocked.headers['x-ratelimit-remaining']).toBe('0');
    expect(Number(blocked.headers['x-ratelimit-reset'])).toBeGreaterThan(0);
    publicErrorBodies.push(blocked.body);

    const otherIp = await login(emailA, WRONG_PASSWORD, IP.loginOther);
    expect(otherIp.status).toBe(401);
    publicErrorBodies.push(otherIp.body);

    const health = await request(server())
      .get('/api/health')
      .set('X-Forwarded-For', IP.loginBurst);

    expect(health.status).toBe(200);
    expect(health.headers['x-ratelimit-limit']).toBeUndefined();
    expect(health.headers['x-ratelimit-remaining']).toBeUndefined();
    expect(health.headers['x-ratelimit-reset']).toBeUndefined();
    expect(health.headers['retry-after']).toBeUndefined();

    const readiness = await request(server())
      .get('/api/health/ready')
      .set('X-Forwarded-For', IP.loginBurst);

    expect([200, 503]).toContain(readiness.status);
    // Readiness keeps its own generous limit (#68) instead of being skipped,
    // so a login burst on the same IP does not consume or block it.
    expect(readiness.headers['x-ratelimit-limit']).toBe('60');
    expect(
      Number(readiness.headers['x-ratelimit-remaining']),
    ).toBeGreaterThanOrEqual(0);
    expect(readiness.headers['retry-after']).toBeUndefined();
  });

  it('returns standard rate-limit headers on an allowed login', async () => {
    const response = await login(emailA, PASSWORD, IP.loginAllowed);

    expect(response.status).toBe(200);
    expect(response.headers['x-ratelimit-limit']).toBe('5');
    expect(Number(response.headers['x-ratelimit-remaining'])).toBe(4);
    expect(Number(response.headers['x-ratelimit-reset'])).toBeGreaterThan(0);
    expect(response.headers['retry-after']).toBeUndefined();
  });

  it('rate limits registration per IP', async () => {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const response = await register(
        uniqueEmail(`register-${attempt}`),
        IP.registerBurst,
      );

      expect(response.status).toBe(201);
    }

    const blocked = await register(
      uniqueEmail('register-blocked'),
      IP.registerBurst,
    );

    expect(blocked.status).toBe(429);
    expectRateLimited(blocked.body);
    expect(blocked.headers['retry-after']).toBeDefined();
    publicErrorBodies.push(blocked.body);

    const otherIp = await register(
      uniqueEmail('register-other'),
      IP.registerOther,
    );
    expect(otherIp.status).toBe(201);
  });

  it('rate limits forecast per user rather than per IP', async () => {
    const otherUser = await register(emailB, IP.forecastUserA);
    expect(otherUser.status).toBe(201);
    userB = {
      id: otherUser.body.user.id as string,
      email: emailB,
      accessToken: otherUser.body.accessToken as string,
    };

    expect(userA.id).not.toBe(userB.id);

    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const response = await forecastWithToken(
        userA.accessToken,
        IP.forecastShared,
      );

      // The throttler guard runs before validation, so invalid bodies count.
      expect(response.status).toBe(400);
    }

    const blocked = await forecastWithToken(
      userA.accessToken,
      IP.forecastShared,
    );

    expect(blocked.status).toBe(429);
    expectRateLimited(blocked.body);
    expect(blocked.headers['retry-after']).toBeDefined();
    publicErrorBodies.push(blocked.body);

    const sameIpOtherUser = await forecastWithToken(
      userB.accessToken,
      IP.forecastShared,
    );

    expect(sameIpOtherUser.status).toBe(400);
  });

  it('shares one tracker for JWT and API key credentials of the same user', async () => {
    const registered = await register(emailC, IP.apiKeyUser);
    expect(registered.status).toBe(201);
    userC = {
      id: registered.body.user.id as string,
      email: emailC,
      accessToken: registered.body.accessToken as string,
    };

    const created = await request(server())
      .post('/api/api-keys')
      .set('Authorization', `Bearer ${userC.accessToken}`)
      .set('X-Forwarded-For', IP.apiKeyShared)
      .send({ name: 't61' });

    expect(created.status).toBe(201);
    const apiKey = created.body.apiKey.key as string;
    expect(apiKey).toEqual(expect.any(String));

    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const response =
        attempt % 2 === 1
          ? await forecastWithToken(userC.accessToken, IP.apiKeyShared)
          : await forecastWithApiKey(apiKey, IP.apiKeyShared);

      expect(response.status).toBe(400);
    }

    const blocked = await forecastWithApiKey(apiKey, IP.apiKeyShared);

    expect(blocked.status).toBe(429);
    expectRateLimited(blocked.body);
    expect(blocked.headers['retry-after']).toBeDefined();
    publicErrorBodies.push(blocked.body);
  });

  it('never exposes IPs, trackers, credentials, or API keys in error bodies', () => {
    const serialized = JSON.stringify(publicErrorBodies);

    expect(serialized).not.toContain('198.51.100.');
    expect(serialized).not.toContain('Bearer');
    expect(serialized).not.toContain('sgk_');
    expect(serialized).not.toContain(WRONG_PASSWORD);
    expect(serialized).not.toContain('rate-limit');
  });
});
