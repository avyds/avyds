import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthTokenPurpose } from '@prisma/client';
import request from 'supertest';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';
import {
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE_PATH,
} from '../src/modules/auth/auth.constants';
import { AuthTokenService } from '../src/modules/auth/services/auth-token.service';

const TEST_EMAIL_PREFIX = 't22-';
const PASSWORD = 'CorrectHorse123!';

function getSetCookies(response: {
  headers: Record<string, unknown>;
}): string[] {
  const raw = response.headers['set-cookie'];

  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === 'string');
  }

  return typeof raw === 'string' ? [raw] : [];
}

function findRefreshCookie(setCookies: string[]): string {
  const prefix = `${REFRESH_TOKEN_COOKIE}=`;
  const cookie = setCookies.find((item) => item.startsWith(prefix));

  if (!cookie) {
    throw new Error('refresh cookie was not set');
  }

  return cookie;
}

function expectRefreshCookieFlags(cookie: string): void {
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toMatch(/SameSite=Strict/i);
  expect(cookie).toContain(`Path=${REFRESH_TOKEN_COOKIE_PATH}`);
  expect(cookie).not.toContain('Secure');
}

/**
 * Issue #38: with REQUIRE_VERIFIED_EMAIL=true, register must not hand out a
 * session; the user verifies the email and only then logs in. This lives in its
 * own spec because ConfigModule validates and caches env when AppModule is
 * imported, so the flag has to be on before the dynamic import below.
 */
describe('Auth with REQUIRE_VERIFIED_EMAIL=true (e2e, real Postgres)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let authTokenService: AuthTokenService;

  const email = `${TEST_EMAIL_PREFIX}verified-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}@example.com`;

  beforeAll(async () => {
    process.env.REQUIRE_VERIFIED_EMAIL = 'true';
    const { AppModule } = await import('../src/app.module');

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
    authTokenService = app.get(AuthTokenService);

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

    delete process.env.REQUIRE_VERIFIED_EMAIL;
  });

  it('registers without a session, rejects login until verified, then issues tokens', async () => {
    const register = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password: PASSWORD });

    expect(register.status).toBe(201);
    expect(register.body.user.email).toBe(email);
    expect(register.body.requiresEmailVerification).toBe(true);
    expect(register.body.accessToken).toBeUndefined();
    expect(register.body.refreshToken).toBeUndefined();
    expect(getSetCookies(register)).toHaveLength(0);

    const blocked = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: PASSWORD });

    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    expect(getSetCookies(blocked)).toHaveLength(0);

    const verificationToken = await authTokenService.issue(
      register.body.user.id as string,
      AuthTokenPurpose.EMAIL_VERIFICATION,
    );
    const verified = await request(app.getHttpServer())
      .post('/api/auth/email/verify')
      .send({ token: verificationToken });

    expect(verified.status).toBe(204);

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: PASSWORD });

    expect(login.status).toBe(200);
    expect(login.body.accessToken).toEqual(expect.any(String));
    expectRefreshCookieFlags(findRefreshCookie(getSetCookies(login)));
  });
});
