import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';
import {
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE_PATH,
} from '../src/modules/auth/auth.constants';
import { hashRefreshToken } from '../src/modules/auth/utils/refresh-token';

const TEST_EMAIL_PREFIX = 't22-';
const PASSWORD = 'CorrectHorse123!';
const REFRESH_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

interface DecodedAccessToken {
  sub: string;
  email: string;
  type: string;
  iat: number;
  exp: number;
}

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

function extractRefreshToken(setCookies: string[]): string {
  const cookie = findRefreshCookie(setCookies);
  const pair = cookie.split(';', 1)[0] ?? '';
  return pair.slice(`${REFRESH_TOKEN_COOKIE}=`.length);
}

function decodeAccessToken(token: string): DecodedAccessToken {
  const encodedPayload = token.split('.')[1];

  if (!encodedPayload) {
    throw new Error('access token payload is missing');
  }

  return JSON.parse(
    Buffer.from(encodedPayload, 'base64url').toString('utf8'),
  ) as DecodedAccessToken;
}

function expectRefreshCookieFlags(cookie: string): void {
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toMatch(/SameSite=Strict/i);
  expect(cookie).toContain(`Path=${REFRESH_TOKEN_COOKIE_PATH}`);
  expect(cookie).toContain(`Max-Age=${REFRESH_COOKIE_MAX_AGE_SECONDS}`);
  expect(cookie).not.toContain('Secure');
}

describe('Auth (e2e, real Postgres)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  const email = `${TEST_EMAIL_PREFIX}${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}@example.com`;

  let userId: string;
  let registerAccessToken: string;
  let registerRefreshToken: string;
  let loginAccessToken: string;
  let loginRefreshToken: string;
  let rotatedRefreshToken: string;
  let finalRefreshToken: string;
  let familyReplayToken: string;
  let familySuccessorToken: string;

  const responseBodies: unknown[] = [];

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
    jwtService = app.get(JwtService);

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

  it('registers a user, normalizes email, and sets an HttpOnly refresh cookie', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email: email.toUpperCase(), password: PASSWORD });

    responseBodies.push(response.body);

    expect(response.status).toBe(201);
    expect(response.body.user.email).toBe(email);
    expect(response.body.user.id).toEqual(expect.any(String));
    expect(response.body.user.createdAt).toEqual(expect.any(String));
    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(response.body.refreshToken).toBeUndefined();
    expect(response.body.user.passwordHash).toBeUndefined();
    expect(response.body.user.password_hash).toBeUndefined();

    userId = response.body.user.id;
    registerAccessToken = response.body.accessToken;

    const cookies = getSetCookies(response);
    const cookie = findRefreshCookie(cookies);
    expectRefreshCookieFlags(cookie);

    registerRefreshToken = extractRefreshToken(cookies);
    expect(registerRefreshToken.length).toBeGreaterThan(30);
    expect(JSON.stringify(response.body)).not.toContain(registerRefreshToken);

    const payload = decodeAccessToken(registerAccessToken);
    expect(payload.sub).toBe(userId);
    expect(payload.email).toBe(email);
    expect(payload.type).toBe('access');
    expect(payload.exp - payload.iat).toBe(900);
  });

  it('rejects a duplicate email with 409 CONFLICT regardless of casing', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email: email.toUpperCase(), password: PASSWORD });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('CONFLICT');
    expect(response.body.error.message).toBe('email already registered');

    const count = await prisma.user.count({
      where: { email },
    });
    expect(count).toBe(1);
  });

  it('uses the same 401 message for a wrong password and an unknown email', async () => {
    const wrongPassword = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: 'WrongPassword123!' });

    const unknownEmail = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: `${TEST_EMAIL_PREFIX}missing-${Date.now()}@example.com`,
        password: PASSWORD,
      });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe('UNAUTHORIZED');
    expect(unknownEmail.body.error.code).toBe('UNAUTHORIZED');
    expect(wrongPassword.body.error.message).toBe('invalid email or password');
    expect(unknownEmail.body.error.message).toBe(
      wrongPassword.body.error.message,
    );
    expect(getSetCookies(wrongPassword)).toHaveLength(0);
    expect(getSetCookies(unknownEmail)).toHaveLength(0);
  });

  it('logs in with valid credentials and sets a new refresh cookie', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: email.toUpperCase(), password: PASSWORD });

    responseBodies.push(response.body);

    expect(response.status).toBe(200);
    expect(response.body.user.id).toBe(userId);
    expect(response.body.user.email).toBe(email);
    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(response.body.refreshToken).toBeUndefined();

    loginAccessToken = response.body.accessToken;

    const cookies = getSetCookies(response);
    expectRefreshCookieFlags(findRefreshCookie(cookies));
    loginRefreshToken = extractRefreshToken(cookies);

    expect(loginRefreshToken).not.toBe(registerRefreshToken);
  });

  it('returns the current user from GET /api/me without password fields', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/me')
      .set('Authorization', `Bearer ${loginAccessToken}`);

    responseBodies.push(response.body);

    expect(response.status).toBe(200);
    expect(response.body.user).toEqual({
      id: userId,
      email,
      displayName: null,
      role: 'USER',
      emailVerifiedAt: null,
      createdAt: expect.any(String),
    });
    expect(response.body.subscription).toEqual({
      id: expect.any(String),
      planName: 'Free',
      status: 'ACTIVE',
      currentPeriodStart: expect.any(String),
      currentPeriodEnd: expect.any(String),
      plan: expect.objectContaining({
        id: 'free',
      }),
    });

    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('password_hash');
    expect(serialized).not.toContain(PASSWORD);
  });

  it('rejects GET /api/me without a token', async () => {
    const response = await request(app.getHttpServer()).get('/api/me');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(response.body.error.message).toBe('authentication required');
  });

  it('rejects GET /api/me with an expired access token', async () => {
    const expiredToken = jwtService.sign(
      {
        sub: userId,
        email,
        type: 'access',
      },
      { expiresIn: '-1s' },
    );

    const response = await request(app.getHttpServer())
      .get('/api/me')
      .set('Authorization', `Bearer ${expiredToken}`);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rotates a refresh token and rejects reuse of the old token', async () => {
    const firstRotation = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${loginRefreshToken}`);

    responseBodies.push(firstRotation.body);

    expect(firstRotation.status).toBe(200);
    expect(firstRotation.body.accessToken).toEqual(expect.any(String));
    expect(firstRotation.body.refreshToken).toBeUndefined();

    const firstCookies = getSetCookies(firstRotation);
    expectRefreshCookieFlags(findRefreshCookie(firstCookies));
    rotatedRefreshToken = extractRefreshToken(firstCookies);
    expect(rotatedRefreshToken).not.toBe(loginRefreshToken);

    const reuse = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${loginRefreshToken}`);

    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('UNAUTHORIZED');
  });

  it('accepts the newly rotated refresh token and rotates it again', async () => {
    const secondRotation = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${rotatedRefreshToken}`);

    responseBodies.push(secondRotation.body);

    expect(secondRotation.status).toBe(200);

    const cookies = getSetCookies(secondRotation);
    finalRefreshToken = extractRefreshToken(cookies);
    expect(finalRefreshToken).not.toBe(rotatedRefreshToken);
  });

  it('stores only the SHA-256 hash of refresh tokens in Postgres', async () => {
    const hash = hashRefreshToken(finalRefreshToken);
    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash: hash },
    });

    expect(stored).not.toBeNull();
    expect(stored?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored?.tokenHash).not.toBe(finalRefreshToken);
    expect(stored?.revokedAt).toBeNull();

    const rawStored = await prisma.refreshToken.findFirst({
      where: { tokenHash: finalRefreshToken },
    });
    expect(rawStored).toBeNull();

    const oldStored = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(loginRefreshToken) },
    });
    expect(oldStored?.revokedAt).toBeInstanceOf(Date);
    expect(JSON.stringify(responseBodies)).not.toContain(finalRefreshToken);
  });

  it('logs out by revoking the refresh token and clearing the cookie', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/logout')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${finalRefreshToken}`);

    expect(response.status).toBe(204);
    expect(response.text).toBe('');

    const clearedCookie = findRefreshCookie(getSetCookies(response));
    expect(clearedCookie.startsWith(`${REFRESH_TOKEN_COOKIE}=;`)).toBe(true);
    expect(clearedCookie).toContain(`Path=${REFRESH_TOKEN_COOKIE_PATH}`);
    expect(clearedCookie).toMatch(/SameSite=Strict/i);
    expect(clearedCookie).toContain('HttpOnly');
    expect(clearedCookie).toContain('Expires=Thu, 01 Jan 1970');
    expect(clearedCookie).not.toContain('Secure');
  });

  it('rejects a refresh attempt with the token used for logout', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${finalRefreshToken}`);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('revokes the whole session family when a rotated token is replayed after the grace window', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: PASSWORD });

    expect(login.status).toBe(200);
    familyReplayToken = extractRefreshToken(getSetCookies(login));

    const rotation = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${familyReplayToken}`);

    expect(rotation.status).toBe(200);
    familySuccessorToken = extractRefreshToken(getSetCookies(rotation));

    const rotatedRow = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(familyReplayToken) },
    });

    expect(rotatedRow?.revokedAt).toBeInstanceOf(Date);

    // Simulate a replay well after the legitimate rotation (default grace is
    // 10s), so the presented token counts as stolen rather than concurrent.
    await prisma.refreshToken.update({
      where: { id: rotatedRow!.id },
      data: { revokedAt: new Date(Date.now() - 11_000) },
    });

    const replay = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${familyReplayToken}`);

    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('UNAUTHORIZED');

    const successorRow = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(familySuccessorToken) },
    });
    expect(successorRow?.revokedAt).toBeInstanceOf(Date);

    // The successor minted by the rotation is dead too: the family is gone.
    const successorRefresh = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${familySuccessorToken}`);

    expect(successorRefresh.status).toBe(401);
    expect(successorRefresh.body.error.code).toBe('UNAUTHORIZED');
  });

  it('never returns refresh tokens, hashes, or passwords in response bodies', () => {
    const serialized = JSON.stringify(responseBodies);

    for (const sensitive of [
      PASSWORD,
      registerRefreshToken,
      loginRefreshToken,
      rotatedRefreshToken,
      finalRefreshToken,
      familyReplayToken,
      familySuccessorToken,
    ]) {
      expect(serialized).not.toContain(sensitive);
    }

    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('password_hash');
  });
});
