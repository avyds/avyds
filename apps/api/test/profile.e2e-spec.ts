import { INestApplication, LoggerService } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AuthTokenPurpose,
  PaymentStatus,
  SubscriptionStatus,
} from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';
import {
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE_PATH,
} from '../src/modules/auth/auth.constants';
import { hashAuthToken } from '../src/modules/auth/services/auth-token.service';
import { hashRefreshToken } from '../src/modules/auth/utils/refresh-token';
import { MailService } from '../src/modules/mail/mail.service';
import type { MailMessage } from '../src/modules/mail/mail.types';
import { waitForMail } from './mail-outbox';

const TEST_EMAIL_PREFIX = 'profile-e2e-';
const PASSWORD = 'CorrectHorse123!';
const NEW_PASSWORD = 'NewCorrectHorse456!';
const REFRESH_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

interface RegisteredUser {
  id: string;
  email: string;
  accessToken: string;
  refreshToken: string;
}

interface SessionBody {
  id: string;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

function uniqueEmail(label: string): string {
  return `${TEST_EMAIL_PREFIX}${label}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}@example.com`;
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

function refreshTokenFrom(response: {
  headers: Record<string, unknown>;
}): string {
  return extractRefreshToken(getSetCookies(response));
}

function expectRefreshCookieFlags(cookie: string): void {
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toMatch(/SameSite=Strict/i);
  expect(cookie).toContain(`Path=${REFRESH_TOKEN_COOKIE_PATH}`);
  expect(cookie).toContain(`Max-Age=${REFRESH_COOKIE_MAX_AGE_SECONDS}`);
  expect(cookie).not.toContain('Secure');
}

function expectClearedRefreshCookie(cookie: string): void {
  expect(cookie.startsWith(`${REFRESH_TOKEN_COOKIE}=;`)).toBe(true);
  expect(cookie).toContain(`Path=${REFRESH_TOKEN_COOKIE_PATH}`);
  expect(cookie).toMatch(/SameSite=Strict/i);
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('Expires=Thu, 01 Jan 1970');
  expect(cookie).not.toContain('Secure');
}

function expectErrorEnvelope(
  body: unknown,
  code: string,
  message?: string,
): void {
  expect(body).toMatchObject({
    error: {
      code,
      ...(message === undefined ? {} : { message }),
      requestId: expect.any(String),
    },
  });
}

function extractToken(mail: MailMessage): string {
  const match = /token=([A-Za-z0-9_-]+)/.exec(mail.text);

  if (!match?.[1]) {
    throw new Error(`mail to ${mail.to} does not contain a token`);
  }

  return match[1];
}

describe('Profile and account security (e2e, real Postgres)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const sent: MailMessage[] = [];
  const mailService = {
    configured: true,
    sent,
    send: jest.fn((message: MailMessage): Promise<void> => {
      sent.push(message);
      return Promise.resolve();
    }),
  };

  const logLines: string[] = [];
  const logger: LoggerService = {
    log: (message: unknown) => logLines.push(String(message)),
    error: (message: unknown) => logLines.push(String(message)),
    warn: (message: unknown) => logLines.push(String(message)),
    debug: (message: unknown) => logLines.push(String(message)),
    verbose: (message: unknown) => logLines.push(String(message)),
    fatal: (message: unknown) => logLines.push(String(message)),
  };

  const responseBodies: unknown[] = [];
  const rawEmailTokens: string[] = [];
  const rawRefreshTokens: string[] = [];

  async function findMailTo(
    to: string,
    pathFragment: string,
  ): Promise<MailMessage> {
    return waitForMail(
      sent,
      (message) => message.to === to && message.text.includes(pathFragment),
      { description: `mail to ${to} containing ${pathFragment}` },
    );
  }

  async function findMailToken(
    to: string,
    pathFragment: string,
  ): Promise<string> {
    const token = extractToken(await findMailTo(to, pathFragment));
    rawEmailTokens.push(token);
    return token;
  }

  async function registerUser(
    label: string,
    password = PASSWORD,
  ): Promise<RegisteredUser> {
    const email = uniqueEmail(label);
    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password });

    responseBodies.push(response.body);
    expect(response.status).toBe(201);
    expect(response.body.user.email).toBe(email);
    expect(response.body.accessToken).toEqual(expect.any(String));

    const refreshToken = refreshTokenFrom(response);
    expectRefreshCookieFlags(findRefreshCookie(getSetCookies(response)));
    rawRefreshTokens.push(refreshToken);

    return {
      id: response.body.user.id as string,
      email,
      accessToken: response.body.accessToken as string,
      refreshToken,
    };
  }

  async function loginUser(
    email: string,
    password: string,
  ): Promise<RegisteredUser> {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password });

    responseBodies.push(response.body);
    expect(response.status).toBe(200);
    expect(response.body.accessToken).toEqual(expect.any(String));

    const refreshToken = refreshTokenFrom(response);
    expectRefreshCookieFlags(findRefreshCookie(getSetCookies(response)));
    rawRefreshTokens.push(refreshToken);

    return {
      id: response.body.user.id as string,
      email: response.body.user.email as string,
      accessToken: response.body.accessToken as string,
      refreshToken,
    };
  }

  async function refreshWithToken(refreshToken: string) {
    const response = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${refreshToken}`);

    responseBodies.push(response.body);

    if (response.status === 200) {
      rawRefreshTokens.push(refreshTokenFrom(response));
    }

    return response;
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
      .overrideProvider(MailService)
      .useValue(mailService)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    app.useLogger(logger);
    await app.init();

    prisma = app.get(PrismaService);
    expect(app.get(MailService)).toBe(mailService);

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

  describe('registration, free subscription, and email verification', () => {
    it('creates a free subscription and queues a verification email without storing raw tokens', async () => {
      const user = await registerUser('register');
      const verifyMail = await findMailTo(user.email, 'verify-email');
      const token = extractToken(verifyMail);
      rawEmailTokens.push(token);

      expect(verifyMail.subject).toContain('تأیید ایمیل');

      const stored = await prisma.authToken.findUnique({
        where: { tokenHash: hashAuthToken(token) },
      });

      expect(stored).not.toBeNull();
      expect(stored).toMatchObject({
        userId: user.id,
        purpose: AuthTokenPurpose.EMAIL_VERIFICATION,
        newEmail: null,
        usedAt: null,
      });
      expect(stored?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(stored?.tokenHash).not.toBe(token);

      const rawStored = await prisma.authToken.findFirst({
        where: { tokenHash: token },
      });
      expect(rawStored).toBeNull();

      const subscription = await prisma.subscription.findFirst({
        where: { userId: user.id, status: SubscriptionStatus.ACTIVE },
        include: { plan: true },
      });

      expect(subscription).not.toBeNull();
      expect(subscription).toMatchObject({
        planId: 'free',
        planName: 'Free',
      });
      expect(subscription?.plan.isActive).toBe(true);

      const me = await request(app.getHttpServer())
        .get('/api/me')
        .set('Authorization', `Bearer ${user.accessToken}`);

      responseBodies.push(me.body);

      expect(me.status).toBe(200);
      expect(me.body.user).toEqual({
        id: user.id,
        email: user.email,
        displayName: null,
        role: 'USER',
        emailVerifiedAt: null,
        createdAt: expect.any(String),
      });
      expect(me.body.subscription).toMatchObject({
        id: subscription?.id,
        status: 'ACTIVE',
        planName: 'Free',
        plan: expect.objectContaining({
          id: 'free',
          name: 'Free',
          priceToman: 0,
          currency: 'IRT',
        }),
      });

      const serialized = JSON.stringify(me.body);
      expect(serialized).not.toContain('passwordHash');
      expect(serialized).not.toContain('password_hash');
      expect(serialized).not.toContain(token);
    });

    it('consumes a verification token once and marks emailVerifiedAt', async () => {
      const user = await registerUser('verify');
      const token = await findMailToken(user.email, 'verify-email');

      const first = await request(app.getHttpServer())
        .post('/api/auth/email/verify')
        .send({ token });

      responseBodies.push(first.body);

      expect(first.status).toBe(204);
      expect(first.text).toBe('');

      const me = await request(app.getHttpServer())
        .get('/api/me')
        .set('Authorization', `Bearer ${user.accessToken}`);

      responseBodies.push(me.body);

      expect(me.status).toBe(200);
      expect(me.body.user.emailVerifiedAt).toEqual(expect.any(String));
      expect(
        new Date(me.body.user.emailVerifiedAt as string).toISOString(),
      ).toBe(me.body.user.emailVerifiedAt);

      const stored = await prisma.authToken.findUnique({
        where: { tokenHash: hashAuthToken(token) },
      });
      expect(stored?.usedAt).toBeInstanceOf(Date);

      const second = await request(app.getHttpServer())
        .post('/api/auth/email/verify')
        .send({ token });

      responseBodies.push(second.body);

      expect(second.status).toBe(400);
      expectErrorEnvelope(
        second.body,
        'INVALID_TOKEN',
        'token is invalid or expired',
      );
    });

    it('resend invalidates the previous verification token', async () => {
      const user = await registerUser('resend');
      const firstToken = await findMailToken(user.email, 'verify-email');

      const beforeResend = sent.filter(
        (message) =>
          message.to === user.email && message.text.includes('verify-email'),
      ).length;

      const resend = await request(app.getHttpServer())
        .post('/api/auth/email/verify/resend')
        .set('Authorization', `Bearer ${user.accessToken}`);

      responseBodies.push(resend.body);

      expect(resend.status).toBe(202);
      expect(resend.body).toEqual({ status: 'accepted' });

      const secondToken = await findMailToken(user.email, 'verify-email');
      expect(secondToken).not.toBe(firstToken);

      const afterResend = sent.filter(
        (message) =>
          message.to === user.email && message.text.includes('verify-email'),
      ).length;
      expect(afterResend).toBe(beforeResend + 1);

      const firstUse = await request(app.getHttpServer())
        .post('/api/auth/email/verify')
        .send({ token: firstToken });

      responseBodies.push(firstUse.body);

      expect(firstUse.status).toBe(400);
      expectErrorEnvelope(
        firstUse.body,
        'INVALID_TOKEN',
        'token is invalid or expired',
      );

      const secondUse = await request(app.getHttpServer())
        .post('/api/auth/email/verify')
        .send({ token: secondToken });

      responseBodies.push(secondUse.body);

      expect(secondUse.status).toBe(204);

      const firstStored = await prisma.authToken.findUnique({
        where: { tokenHash: hashAuthToken(firstToken) },
      });
      const secondStored = await prisma.authToken.findUnique({
        where: { tokenHash: hashAuthToken(secondToken) },
      });

      expect(firstStored?.usedAt).toBeInstanceOf(Date);
      expect(secondStored?.usedAt).toBeInstanceOf(Date);
    });
  });

  describe('PATCH /api/me', () => {
    it('updates, trims, and clears displayName', async () => {
      const user = await registerUser('profile');

      const updated = await request(app.getHttpServer())
        .patch('/api/me')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ displayName: '  Alice Example  ' });

      responseBodies.push(updated.body);

      expect(updated.status).toBe(200);
      expect(updated.body.user).toMatchObject({
        id: user.id,
        email: user.email,
        displayName: 'Alice Example',
        role: 'USER',
      });
      expect(updated.body.user).not.toHaveProperty('passwordHash');

      const stored = await prisma.user.findUnique({
        where: { id: user.id },
        select: { displayName: true },
      });
      expect(stored?.displayName).toBe('Alice Example');

      const empty = await request(app.getHttpServer())
        .patch('/api/me')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ displayName: '' });

      responseBodies.push(empty.body);

      expect(empty.status).toBe(200);
      expect(empty.body.user.displayName).toBeNull();

      const nullValue = await request(app.getHttpServer())
        .patch('/api/me')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ displayName: null });

      responseBodies.push(nullValue.body);

      expect(nullValue.status).toBe(200);
      expect(nullValue.body.user.displayName).toBeNull();

      const whitespace = await request(app.getHttpServer())
        .patch('/api/me')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ displayName: '   ' });

      responseBodies.push(whitespace.body);

      expect(whitespace.status).toBe(200);
      expect(whitespace.body.user.displayName).toBeNull();

      const maxLength = 'x'.repeat(80);
      const accepted = await request(app.getHttpServer())
        .patch('/api/me')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ displayName: maxLength });

      responseBodies.push(accepted.body);

      expect(accepted.status).toBe(200);
      expect(accepted.body.user.displayName).toBe(maxLength);
    });

    it('rejects displayName longer than 80 characters', async () => {
      const user = await registerUser('profile-limit');
      const tooLong = 'a'.repeat(81);

      const response = await request(app.getHttpServer())
        .patch('/api/me')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ displayName: tooLong });

      responseBodies.push(response.body);

      expect(response.status).toBe(400);
      expectErrorEnvelope(
        response.body,
        'INVALID_REQUEST',
        'validation failed',
      );
      expect(response.body.error.details.validation).toEqual(
        expect.arrayContaining([expect.stringContaining('displayName')]),
      );

      const stored = await prisma.user.findUnique({
        where: { id: user.id },
        select: { displayName: true },
      });
      expect(stored?.displayName).toBeNull();
    });

    it('rejects X-API-Key authentication with 403 while a JWT succeeds', async () => {
      const user = await registerUser('profile-apikey');

      const created = await request(app.getHttpServer())
        .post('/api/api-keys')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ name: 'profile-e2e-key' });

      responseBodies.push(created.body);

      expect(created.status).toBe(201);
      const apiKey = created.body.apiKey.key as string;
      expect(apiKey).toEqual(expect.any(String));

      const apiKeyRead = await request(app.getHttpServer())
        .get('/api/me')
        .set('X-API-Key', apiKey);

      responseBodies.push(apiKeyRead.body);

      expect(apiKeyRead.status).toBe(200);
      expect(apiKeyRead.body.user.id).toBe(user.id);

      const response = await request(app.getHttpServer())
        .patch('/api/me')
        .set('X-API-Key', apiKey)
        .send({ displayName: 'api-key-write' });

      responseBodies.push(response.body);

      expect(response.status).toBe(403);
      expectErrorEnvelope(
        response.body,
        'FORBIDDEN',
        'api key authentication is not allowed for this endpoint',
      );

      const stored = await prisma.user.findUnique({
        where: { id: user.id },
        select: { displayName: true },
      });
      expect(stored?.displayName).toBeNull();
    });
  });

  describe('password reset', () => {
    it('returns 202 for an unknown email without sending mail', async () => {
      const unknownEmail = uniqueEmail('no-account');
      const before = sent.length;

      const response = await request(app.getHttpServer())
        .post('/api/auth/password/forgot')
        .send({ email: unknownEmail });

      responseBodies.push(response.body);

      expect(response.status).toBe(202);
      expect(response.body).toEqual({ status: 'accepted' });
      expect(sent.length).toBe(before);
      await expect(
        prisma.user.count({ where: { email: unknownEmail } }),
      ).resolves.toBe(0);
    });

    it('sends a reset link, consumes it once, revokes sessions and API keys, and changes the password', async () => {
      const user = await registerUser('reset');
      const beforePassword = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { passwordHash: true },
      });

      const apiKeyResponse = await request(app.getHttpServer())
        .post('/api/api-keys')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ name: 'reset-test' });

      responseBodies.push(apiKeyResponse.body);
      expect(apiKeyResponse.status).toBe(201);
      const oldApiKey = apiKeyResponse.body.apiKey.key as string;

      // A pending email-change link and a second live reset row (the race a
      // concurrent forgot request can produce) must not survive the reset.
      const pendingEmail = uniqueEmail('reset-pending-email');
      const emailChangeRequest = await request(app.getHttpServer())
        .post('/api/auth/email/change')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ currentPassword: PASSWORD, newEmail: pendingEmail });

      responseBodies.push(emailChangeRequest.body);
      expect(emailChangeRequest.status).toBe(202);
      const pendingEmailToken = await findMailToken(
        pendingEmail,
        'confirm-email-change',
      );

      const extraResetToken = `extra-reset-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 10)}`;
      rawEmailTokens.push(extraResetToken);
      await prisma.authToken.create({
        data: {
          userId: user.id,
          purpose: AuthTokenPurpose.PASSWORD_RESET,
          tokenHash: hashAuthToken(extraResetToken),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });

      const before = sent.length;

      const forgot = await request(app.getHttpServer())
        .post('/api/auth/password/forgot')
        .send({ email: user.email });

      responseBodies.push(forgot.body);

      expect(forgot.status).toBe(202);
      expect(forgot.body).toEqual({ status: 'accepted' });

      // Delivery is detached from the response (issue #70): wait for the
      // reset mail before counting it.
      const token = await findMailToken(user.email, 'reset-password');
      expect(sent.length).toBe(before + 1);

      const stored = await prisma.authToken.findUnique({
        where: { tokenHash: hashAuthToken(token) },
      });

      expect(stored).toMatchObject({
        userId: user.id,
        purpose: AuthTokenPurpose.PASSWORD_RESET,
        usedAt: null,
      });
      expect(stored?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(stored?.tokenHash).not.toBe(token);

      const reset = await request(app.getHttpServer())
        .post('/api/auth/password/reset')
        .send({ token, newPassword: NEW_PASSWORD });

      responseBodies.push(reset.body);

      expect(reset.status).toBe(204);
      expect(reset.text).toBe('');
      expectClearedRefreshCookie(findRefreshCookie(getSetCookies(reset)));

      const afterPassword = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { passwordHash: true },
      });
      expect(afterPassword.passwordHash).not.toBe(beforePassword.passwordHash);
      expect(afterPassword.passwordHash).not.toBe(NEW_PASSWORD);
      expect(afterPassword.passwordHash).not.toContain(NEW_PASSWORD);

      const activeSessions = await prisma.refreshToken.count({
        where: { userId: user.id, revokedAt: null },
      });
      expect(activeSessions).toBe(0);

      const apiKeyRow = await prisma.apiKey.findFirst({
        where: { userId: user.id },
        select: { revokedAt: true },
      });
      expect(apiKeyRow?.revokedAt).toBeInstanceOf(Date);

      const oldApiKeyAuth = await request(app.getHttpServer())
        .get('/api/me')
        .set('X-API-Key', oldApiKey);

      responseBodies.push(oldApiKeyAuth.body);

      expect(oldApiKeyAuth.status).toBe(401);
      expectErrorEnvelope(
        oldApiKeyAuth.body,
        'UNAUTHORIZED',
        'authentication required',
      );

      const extraReset = await request(app.getHttpServer())
        .post('/api/auth/password/reset')
        .send({ token: extraResetToken, newPassword: 'AnotherPassword789!' });

      responseBodies.push(extraReset.body);

      expect(extraReset.status).toBe(400);
      expectErrorEnvelope(
        extraReset.body,
        'INVALID_TOKEN',
        'token is invalid or expired',
      );

      const pendingEmailConfirm = await request(app.getHttpServer())
        .post('/api/auth/email/change/confirm')
        .send({ token: pendingEmailToken });

      responseBodies.push(pendingEmailConfirm.body);

      expect(pendingEmailConfirm.status).toBe(400);
      expectErrorEnvelope(
        pendingEmailConfirm.body,
        'INVALID_TOKEN',
        'token is invalid or expired',
      );

      const reuse = await request(app.getHttpServer())
        .post('/api/auth/password/reset')
        .send({ token, newPassword: NEW_PASSWORD });

      responseBodies.push(reuse.body);

      expect(reuse.status).toBe(400);
      expectErrorEnvelope(
        reuse.body,
        'INVALID_TOKEN',
        'token is invalid or expired',
      );

      const refresh = await refreshWithToken(user.refreshToken);
      expect(refresh.status).toBe(401);
      expectErrorEnvelope(
        refresh.body,
        'UNAUTHORIZED',
        'invalid refresh token',
      );

      const oldLogin = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: user.email, password: PASSWORD });

      responseBodies.push(oldLogin.body);

      expect(oldLogin.status).toBe(401);
      expectErrorEnvelope(
        oldLogin.body,
        'UNAUTHORIZED',
        'invalid email or password',
      );

      const newLogin = await loginUser(user.email, NEW_PASSWORD);
      expect(newLogin.id).toBe(user.id);

      const newKeyResponse = await request(app.getHttpServer())
        .post('/api/api-keys')
        .set('Authorization', `Bearer ${newLogin.accessToken}`)
        .send({ name: 'after-reset' });

      responseBodies.push(newKeyResponse.body);

      expect(newKeyResponse.status).toBe(201);

      const newKeyAuth = await request(app.getHttpServer())
        .get('/api/me')
        .set('X-API-Key', newKeyResponse.body.apiKey.key as string);

      expect(newKeyAuth.status).toBe(200);

      expect(
        sent.some(
          (message) =>
            message.to === user.email && message.subject.includes('تغییر کرد'),
        ),
      ).toBe(true);
    });
  });

  describe('password change', () => {
    it('rejects a wrong current password with 401', async () => {
      const user = await registerUser('change-wrong');

      const response = await request(app.getHttpServer())
        .post('/api/auth/password/change')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${user.refreshToken}`)
        .send({
          currentPassword: 'WrongPassword123!',
          newPassword: NEW_PASSWORD,
        });

      responseBodies.push(response.body);

      expect(response.status).toBe(401);
      expectErrorEnvelope(
        response.body,
        'UNAUTHORIZED',
        'invalid email or password',
      );
    });

    it('changes the password, revokes other sessions, and keeps the current refresh cookie valid', async () => {
      const user = await registerUser('change-ok');
      const second = await loginUser(user.email, PASSWORD);

      expect(second.id).toBe(user.id);
      expect(second.refreshToken).not.toBe(user.refreshToken);

      const apiKeyResponse = await request(app.getHttpServer())
        .post('/api/api-keys')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ name: 'password-change' });

      responseBodies.push(apiKeyResponse.body);
      expect(apiKeyResponse.status).toBe(201);
      const apiKey = apiKeyResponse.body.apiKey.key as string;

      const pendingResetToken = `pending-reset-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 10)}`;
      rawEmailTokens.push(pendingResetToken);
      await prisma.authToken.create({
        data: {
          userId: user.id,
          purpose: AuthTokenPurpose.PASSWORD_RESET,
          tokenHash: hashAuthToken(pendingResetToken),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });

      const response = await request(app.getHttpServer())
        .post('/api/auth/password/change')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${user.refreshToken}`)
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });

      responseBodies.push(response.body);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      expect(getSetCookies(response)).toHaveLength(0);

      const currentStored = await prisma.refreshToken.findUnique({
        where: { tokenHash: hashRefreshToken(user.refreshToken) },
        select: { revokedAt: true },
      });
      const otherStored = await prisma.refreshToken.findUnique({
        where: { tokenHash: hashRefreshToken(second.refreshToken) },
        select: { revokedAt: true },
      });

      expect(currentStored?.revokedAt).toBeNull();
      expect(otherStored?.revokedAt).toBeInstanceOf(Date);

      const otherRefresh = await refreshWithToken(second.refreshToken);
      expect(otherRefresh.status).toBe(401);

      const currentRefresh = await refreshWithToken(user.refreshToken);
      expect(currentRefresh.status).toBe(200);
      expect(currentRefresh.body.accessToken).toEqual(expect.any(String));

      const pendingReset = await prisma.authToken.findUnique({
        where: { tokenHash: hashAuthToken(pendingResetToken) },
        select: { usedAt: true },
      });
      expect(pendingReset?.usedAt).toBeInstanceOf(Date);

      const resetWithPending = await request(app.getHttpServer())
        .post('/api/auth/password/reset')
        .send({ token: pendingResetToken, newPassword: 'AnotherPassword789!' });

      responseBodies.push(resetWithPending.body);

      expect(resetWithPending.status).toBe(400);
      expectErrorEnvelope(
        resetWithPending.body,
        'INVALID_TOKEN',
        'token is invalid or expired',
      );

      // API keys are not sessions: the product copy only promises that other
      // sessions close, so the key stays usable after a password change.
      const apiKeyStored = await prisma.apiKey.findFirst({
        where: { userId: user.id },
        select: { revokedAt: true },
      });
      expect(apiKeyStored?.revokedAt).toBeNull();

      const apiKeyAuth = await request(app.getHttpServer())
        .get('/api/me')
        .set('X-API-Key', apiKey);
      expect(apiKeyAuth.status).toBe(200);

      const oldLogin = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: user.email, password: PASSWORD });

      responseBodies.push(oldLogin.body);

      expect(oldLogin.status).toBe(401);
      expectErrorEnvelope(
        oldLogin.body,
        'UNAUTHORIZED',
        'invalid email or password',
      );

      const newLogin = await loginUser(user.email, NEW_PASSWORD);
      expect(newLogin.id).toBe(user.id);

      expect(
        sent.some(
          (message) =>
            message.to === user.email && message.subject.includes('تغییر کرد'),
        ),
      ).toBe(true);
    });

    it('rejects reusing the current password', async () => {
      const user = await registerUser('change-same');

      const response = await request(app.getHttpServer())
        .post('/api/auth/password/change')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${user.refreshToken}`)
        .send({ currentPassword: PASSWORD, newPassword: PASSWORD });

      responseBodies.push(response.body);

      expect(response.status).toBe(400);
      expectErrorEnvelope(
        response.body,
        'PASSWORD_UNCHANGED',
        'new password must be different',
      );
    });
  });

  describe('email change', () => {
    it('rejects a wrong current password with 401', async () => {
      const user = await registerUser('email-change-wrong');
      const newEmail = uniqueEmail('email-change-target');

      const response = await request(app.getHttpServer())
        .post('/api/auth/email/change')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({
          currentPassword: 'WrongPassword123!',
          newEmail,
        });

      responseBodies.push(response.body);

      expect(response.status).toBe(401);
      expectErrorEnvelope(
        response.body,
        'UNAUTHORIZED',
        'invalid email or password',
      );
      await expect(
        prisma.authToken.count({
          where: { userId: user.id, purpose: AuthTokenPurpose.EMAIL_CHANGE },
        }),
      ).resolves.toBe(0);
    });

    it('rejects an email already owned by another account with 409 EMAIL_TAKEN', async () => {
      const user = await registerUser('email-change-owner');
      const other = await registerUser('email-change-taken');

      const response = await request(app.getHttpServer())
        .post('/api/auth/email/change')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({
          currentPassword: PASSWORD,
          newEmail: other.email,
        });

      responseBodies.push(response.body);

      expect(response.status).toBe(409);
      expectErrorEnvelope(
        response.body,
        'EMAIL_TAKEN',
        'email is already registered',
      );
    });

    it('confirms an email change, verifies the new email, revokes sessions, and rejects token reuse', async () => {
      const user = await registerUser('email-change');
      const newEmail = uniqueEmail('email-changed');

      const requestChange = await request(app.getHttpServer())
        .post('/api/auth/email/change')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ currentPassword: PASSWORD, newEmail });

      responseBodies.push(requestChange.body);

      expect(requestChange.status).toBe(202);
      expect(requestChange.body).toEqual({ status: 'accepted' });

      const token = await findMailToken(newEmail, 'confirm-email-change');

      const unchanged = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { email: true, emailVerifiedAt: true },
      });
      expect(unchanged.email).toBe(user.email);
      expect(unchanged.emailVerifiedAt).toBeNull();

      const stored = await prisma.authToken.findUnique({
        where: { tokenHash: hashAuthToken(token) },
      });
      expect(stored).toMatchObject({
        userId: user.id,
        purpose: AuthTokenPurpose.EMAIL_CHANGE,
        newEmail,
        usedAt: null,
      });
      expect(stored?.tokenHash).not.toBe(token);

      // A sibling pending link (e.g. a second requested target) must die when
      // one email change is confirmed.
      const siblingEmail = uniqueEmail('email-change-sibling');
      const siblingToken = `sibling-email-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 10)}`;
      rawEmailTokens.push(siblingToken);
      await prisma.authToken.create({
        data: {
          userId: user.id,
          purpose: AuthTokenPurpose.EMAIL_CHANGE,
          newEmail: siblingEmail,
          tokenHash: hashAuthToken(siblingToken),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });

      const clearBeforeConfirm = await prisma.refreshToken.count({
        where: { userId: user.id, revokedAt: null },
      });
      expect(clearBeforeConfirm).toBeGreaterThan(0);

      const confirm = await request(app.getHttpServer())
        .post('/api/auth/email/change/confirm')
        .send({ token });

      responseBodies.push(confirm.body);

      expect(confirm.status).toBe(204);
      expect(confirm.text).toBe('');
      expectClearedRefreshCookie(findRefreshCookie(getSetCookies(confirm)));

      const changed = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { email: true, emailVerifiedAt: true },
      });
      expect(changed.email).toBe(newEmail);
      expect(changed.emailVerifiedAt).toBeInstanceOf(Date);

      const activeSessions = await prisma.refreshToken.count({
        where: { userId: user.id, revokedAt: null },
      });
      expect(activeSessions).toBe(0);

      const refresh = await refreshWithToken(user.refreshToken);
      expect(refresh.status).toBe(401);
      expectErrorEnvelope(
        refresh.body,
        'UNAUTHORIZED',
        'invalid refresh token',
      );

      const oldLogin = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: user.email, password: PASSWORD });

      responseBodies.push(oldLogin.body);

      expect(oldLogin.status).toBe(401);
      expectErrorEnvelope(
        oldLogin.body,
        'UNAUTHORIZED',
        'invalid email or password',
      );

      const newLogin = await loginUser(newEmail, PASSWORD);
      expect(newLogin.id).toBe(user.id);

      const reuse = await request(app.getHttpServer())
        .post('/api/auth/email/change/confirm')
        .send({ token });

      responseBodies.push(reuse.body);

      expect(reuse.status).toBe(400);
      expectErrorEnvelope(
        reuse.body,
        'INVALID_TOKEN',
        'token is invalid or expired',
      );

      const siblingStored = await prisma.authToken.findUnique({
        where: { tokenHash: hashAuthToken(siblingToken) },
        select: { usedAt: true },
      });
      expect(siblingStored?.usedAt).toBeInstanceOf(Date);

      const siblingConfirm = await request(app.getHttpServer())
        .post('/api/auth/email/change/confirm')
        .send({ token: siblingToken });

      responseBodies.push(siblingConfirm.body);

      expect(siblingConfirm.status).toBe(400);
      expectErrorEnvelope(
        siblingConfirm.body,
        'INVALID_TOKEN',
        'token is invalid or expired',
      );

      expect(
        sent.some(
          (message) =>
            message.to === user.email && message.text.includes(newEmail),
        ),
      ).toBe(true);
    });
  });

  describe('sessions', () => {
    it('lists sessions with one current session and revokes another session', async () => {
      const user = await registerUser('sessions-list');
      const second = await loginUser(user.email, PASSWORD);

      const list = await request(app.getHttpServer())
        .get('/api/auth/sessions')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${user.refreshToken}`);

      responseBodies.push(list.body);

      expect(list.status).toBe(200);

      const sessions = list.body.sessions as SessionBody[];
      expect(sessions).toHaveLength(2);

      const currentSessions = sessions.filter((session) => session.current);
      expect(currentSessions).toHaveLength(1);

      const currentToken = await prisma.refreshToken.findUniqueOrThrow({
        where: { tokenHash: hashRefreshToken(user.refreshToken) },
        select: { sessionId: true },
      });
      expect(currentSessions[0]?.id).toBe(currentToken.sessionId);

      const other = sessions.find((session) => !session.current);
      expect(other).toBeDefined();
      expect(other?.id).toEqual(expect.any(String));
      expect(other?.id).not.toBe(currentToken.sessionId);

      const revoke = await request(app.getHttpServer())
        .delete(`/api/auth/sessions/${other?.id ?? ''}`)
        .set('Authorization', `Bearer ${user.accessToken}`);

      responseBodies.push(revoke.body);

      expect(revoke.status).toBe(204);
      expect(revoke.text).toBe('');

      const otherRefresh = await refreshWithToken(second.refreshToken);
      expect(otherRefresh.status).toBe(401);

      const currentRefresh = await refreshWithToken(user.refreshToken);
      expect(currentRefresh.status).toBe(200);

      const remaining = await prisma.refreshToken.count({
        where: { userId: user.id, revokedAt: null },
      });
      expect(remaining).toBe(1);
    });

    it('logout-all revokes every session and clears the refresh cookie', async () => {
      const user = await registerUser('logout-all');
      const second = await loginUser(user.email, PASSWORD);

      const apiKeyResponse = await request(app.getHttpServer())
        .post('/api/api-keys')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ name: 'logout-all' });

      responseBodies.push(apiKeyResponse.body);
      expect(apiKeyResponse.status).toBe(201);
      const apiKey = apiKeyResponse.body.apiKey.key as string;

      const pendingResetToken = `logout-reset-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 10)}`;
      const pendingEmailToken = `logout-email-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 10)}`;
      rawEmailTokens.push(pendingResetToken, pendingEmailToken);
      await prisma.authToken.createMany({
        data: [
          {
            userId: user.id,
            purpose: AuthTokenPurpose.PASSWORD_RESET,
            tokenHash: hashAuthToken(pendingResetToken),
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          },
          {
            userId: user.id,
            purpose: AuthTokenPurpose.EMAIL_CHANGE,
            newEmail: uniqueEmail('logout-pending-email'),
            tokenHash: hashAuthToken(pendingEmailToken),
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          },
        ],
      });

      const response = await request(app.getHttpServer())
        .post('/api/auth/logout-all')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${user.refreshToken}`);

      responseBodies.push(response.body);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      expectClearedRefreshCookie(findRefreshCookie(getSetCookies(response)));

      const firstRefresh = await refreshWithToken(user.refreshToken);
      expect(firstRefresh.status).toBe(401);
      expectErrorEnvelope(
        firstRefresh.body,
        'UNAUTHORIZED',
        'invalid refresh token',
      );

      const secondRefresh = await refreshWithToken(second.refreshToken);
      expect(secondRefresh.status).toBe(401);

      const activeSessions = await prisma.refreshToken.count({
        where: { userId: user.id, revokedAt: null },
      });
      expect(activeSessions).toBe(0);

      const pendingTokens = await prisma.authToken.findMany({
        where: {
          tokenHash: {
            in: [
              hashAuthToken(pendingResetToken),
              hashAuthToken(pendingEmailToken),
            ],
          },
        },
        select: { usedAt: true },
      });
      expect(pendingTokens).toHaveLength(2);
      expect(pendingTokens.every((row) => row.usedAt !== null)).toBe(true);

      // "Log out everywhere" is scoped to sessions; API keys are managed in
      // their own section and stay valid.
      const apiKeyAuth = await request(app.getHttpServer())
        .get('/api/me')
        .set('X-API-Key', apiKey);
      expect(apiKeyAuth.status).toBe(200);
    });
  });

  describe('subscription history and payments', () => {
    it('returns subscription history with planName snapshots', async () => {
      const user = await registerUser('subscriptions');

      const proHistory = await prisma.subscription.create({
        data: {
          userId: user.id,
          planId: 'pro',
          planName: 'Pro',
          status: SubscriptionStatus.CANCELED,
          currentPeriodStart: new Date(Date.now() - 40 * DAY_IN_MS),
          currentPeriodEnd: new Date(Date.now() - 10 * DAY_IN_MS),
          createdAt: new Date(Date.now() + 1_000),
        },
      });

      const response = await request(app.getHttpServer())
        .get('/api/subscriptions')
        .set('Authorization', `Bearer ${user.accessToken}`);

      responseBodies.push(response.body);

      expect(response.status).toBe(200);

      const subscriptions = response.body.subscriptions as Array<{
        id: string;
        status: string;
        planName: string;
        plan: { id: string; name: string };
      }>;

      expect(subscriptions).toHaveLength(2);
      expect(subscriptions[0]).toMatchObject({
        id: proHistory.id,
        status: 'CANCELED',
        planName: 'Pro',
        plan: expect.objectContaining({ id: 'pro', name: 'Pro' }),
      });

      const free = subscriptions.find(
        (subscription) => subscription.plan.id === 'free',
      );
      expect(free).toMatchObject({
        status: 'ACTIVE',
        planName: 'Free',
      });

      expect(JSON.stringify(response.body)).not.toContain('passwordHash');
      expect(JSON.stringify(response.body)).not.toContain('password_hash');
    });

    it('paginates seeded payments and never exposes refundReason', async () => {
      const user = await registerUser('payments');
      const refundReason = 'profile-e2e-refund-reason-should-not-leak';
      const base = Date.now() - 60_000;

      const failed = await prisma.payment.create({
        data: {
          userId: user.id,
          planId: 'pro',
          planName: 'Pro',
          provider: 'zarinpal',
          amountToman: 190000,
          currency: 'IRT',
          status: PaymentStatus.FAILED,
          createdAt: new Date(base),
        },
      });

      const refunded = await prisma.payment.create({
        data: {
          userId: user.id,
          planId: 'pro',
          planName: 'Pro',
          provider: 'zarinpal',
          refId: 'profile-ref-2',
          amountToman: 190000,
          currency: 'IRT',
          status: PaymentStatus.REFUNDED,
          paidAt: new Date(base + 1_000),
          refundedAt: new Date(base + 2_000),
          refundReason,
          createdAt: new Date(base + 1_000),
        },
      });

      const paid = await prisma.payment.create({
        data: {
          userId: user.id,
          planId: 'pro',
          planName: 'Pro',
          provider: 'zarinpal',
          refId: 'profile-ref-3',
          amountToman: 190000,
          currency: 'IRT',
          status: PaymentStatus.PAID,
          paidAt: new Date(base + 2_000),
          createdAt: new Date(base + 2_000),
        },
      });

      const firstPage = await request(app.getHttpServer())
        .get('/api/payments?limit=2')
        .set('Authorization', `Bearer ${user.accessToken}`);

      responseBodies.push(firstPage.body);

      expect(firstPage.status).toBe(200);
      expect(firstPage.body).toEqual({
        payments: expect.any(Array),
        nextCursor: expect.any(String),
      });

      const firstPayments = firstPage.body.payments as Array<{
        id: string;
        planName: string;
        plan: { id: string };
      }>;

      expect(firstPayments.map((payment) => payment.id)).toEqual([
        paid.id,
        refunded.id,
      ]);
      expect(firstPayments[0]).toMatchObject({
        planName: 'Pro',
        plan: expect.objectContaining({ id: 'pro' }),
      });
      expect(firstPage.body.nextCursor).toBe(refunded.id);

      const firstSerialized = JSON.stringify(firstPage.body);
      expect(firstSerialized).not.toContain('refundReason');
      expect(firstSerialized).not.toContain('refund_reason');
      expect(firstSerialized).not.toContain('refundedAt');
      expect(firstSerialized).not.toContain(refundReason);

      const secondPage = await request(app.getHttpServer())
        .get(
          `/api/payments?limit=2&cursor=${encodeURIComponent(
            firstPage.body.nextCursor as string,
          )}`,
        )
        .set('Authorization', `Bearer ${user.accessToken}`);

      responseBodies.push(secondPage.body);

      expect(secondPage.status).toBe(200);

      const secondPayments = secondPage.body.payments as Array<{
        id: string;
      }>;
      expect(secondPayments.map((payment) => payment.id)).toEqual([failed.id]);
      expect(secondPage.body.nextCursor).toBeNull();

      const receipt = await request(app.getHttpServer())
        .get(`/api/payments/${paid.id}`)
        .set('Authorization', `Bearer ${user.accessToken}`);

      responseBodies.push(receipt.body);

      expect(receipt.status).toBe(200);
      expect(receipt.body.payment).toMatchObject({
        id: paid.id,
        status: 'PAID',
        amountToman: 190000,
        currency: 'IRT',
        provider: 'zarinpal',
        refId: 'profile-ref-3',
        planName: 'Pro',
        subscriptionId: null,
        plan: expect.objectContaining({
          id: 'pro',
          name: 'Pro',
          priceToman: 190000,
          currency: 'IRT',
        }),
      });

      const receiptSerialized = JSON.stringify(receipt.body);
      expect(receiptSerialized).not.toContain('refundReason');
      expect(receiptSerialized).not.toContain('refund_reason');
      expect(receiptSerialized).not.toContain(refundReason);

      const invalidLimit = await request(app.getHttpServer())
        .get('/api/payments?limit=0')
        .set('Authorization', `Bearer ${user.accessToken}`);

      responseBodies.push(invalidLimit.body);

      expect(invalidLimit.status).toBe(400);
      expectErrorEnvelope(
        invalidLimit.body,
        'INVALID_REQUEST',
        'validation failed',
      );
    });
  });

  describe('account deletion request', () => {
    it('rejects a wrong password and requires the literal DELETE confirmation', async () => {
      const user = await registerUser('deletion-guard');

      const wrongPassword = await request(app.getHttpServer())
        .post('/api/me/deletion-request')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ password: 'WrongPassword123!', confirmation: 'DELETE' });

      responseBodies.push(wrongPassword.body);

      expect(wrongPassword.status).toBe(401);
      expectErrorEnvelope(
        wrongPassword.body,
        'UNAUTHORIZED',
        'invalid email or password',
      );

      const wrongConfirmation = await request(app.getHttpServer())
        .post('/api/me/deletion-request')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ password: PASSWORD, confirmation: 'delete' });

      responseBodies.push(wrongConfirmation.body);

      expect(wrongConfirmation.status).toBe(400);
      expectErrorEnvelope(
        wrongConfirmation.body,
        'INVALID_REQUEST',
        'validation failed',
      );
      expect(wrongConfirmation.body.error.details.validation).toEqual(
        expect.arrayContaining([expect.stringContaining('confirmation')]),
      );

      const missingConfirmation = await request(app.getHttpServer())
        .post('/api/me/deletion-request')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ password: PASSWORD });

      responseBodies.push(missingConfirmation.body);

      expect(missingConfirmation.status).toBe(400);
      expectErrorEnvelope(
        missingConfirmation.body,
        'INVALID_REQUEST',
        'validation failed',
      );

      const stored = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { disabledAt: true, deletionRequestedAt: true },
      });
      expect(stored.disabledAt).toBeNull();
      expect(stored.deletionRequestedAt).toBeNull();
    });

    it('disables the account, revokes sessions, and blocks login with 403 ACCOUNT_DISABLED', async () => {
      const user = await registerUser('deletion');
      const verificationToken = await findMailToken(user.email, 'verify-email');

      const response = await request(app.getHttpServer())
        .post('/api/me/deletion-request')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ password: PASSWORD, confirmation: 'DELETE' });

      responseBodies.push(response.body);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');

      const stored = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: {
          disabledAt: true,
          deletionRequestedAt: true,
          passwordHash: true,
        },
      });
      expect(stored.disabledAt).toBeInstanceOf(Date);
      expect(stored.deletionRequestedAt).toBeInstanceOf(Date);
      expect(stored.passwordHash).not.toBe(PASSWORD);
      expect(stored.passwordHash).not.toContain(PASSWORD);

      const activeSessions = await prisma.refreshToken.count({
        where: { userId: user.id, revokedAt: null },
      });
      expect(activeSessions).toBe(0);

      const verification = await prisma.authToken.findUnique({
        where: { tokenHash: hashAuthToken(verificationToken) },
      });
      expect(verification?.usedAt).toBeInstanceOf(Date);

      const refresh = await refreshWithToken(user.refreshToken);
      expect(refresh.status).toBe(401);
      expectErrorEnvelope(
        refresh.body,
        'UNAUTHORIZED',
        'invalid refresh token',
      );

      const login = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: user.email, password: PASSWORD });

      responseBodies.push(login.body);

      expect(login.status).toBe(403);
      expectErrorEnvelope(
        login.body,
        'ACCOUNT_DISABLED',
        'account is disabled',
      );
      expect(login.body.accessToken).toBeUndefined();

      const me = await request(app.getHttpServer())
        .get('/api/me')
        .set('Authorization', `Bearer ${user.accessToken}`);

      responseBodies.push(me.body);

      expect(me.status).toBe(403);
      expectErrorEnvelope(me.body, 'ACCOUNT_DISABLED', 'account is disabled');
    });
  });

  it('never exposes password hashes or raw auth tokens in responses, logs, or storage', async () => {
    const serializedResponses = JSON.stringify(responseBodies);

    expect(serializedResponses).not.toContain('passwordHash');
    expect(serializedResponses).not.toContain('password_hash');

    for (const token of [...rawEmailTokens, ...rawRefreshTokens]) {
      expect(token.length).toBeGreaterThan(10);
      expect(serializedResponses).not.toContain(token);
    }

    const logText = logLines.join('\n');
    expect(logText).not.toContain('passwordHash');
    expect(logText).not.toContain('password_hash');

    for (const secret of [
      PASSWORD,
      NEW_PASSWORD,
      ...rawEmailTokens,
      ...rawRefreshTokens,
    ]) {
      expect(logText).not.toContain(secret);
    }

    const users = await prisma.user.findMany({
      where: { email: { startsWith: TEST_EMAIL_PREFIX } },
      select: { passwordHash: true },
    });

    expect(users.length).toBeGreaterThan(0);

    for (const user of users) {
      expect(user.passwordHash).not.toBe(PASSWORD);
      expect(user.passwordHash).not.toBe(NEW_PASSWORD);
      expect(user.passwordHash).not.toContain(PASSWORD);
      expect(user.passwordHash).not.toContain(NEW_PASSWORD);
      expect(user.passwordHash).toMatch(/^\$argon2/);
    }

    for (const token of rawEmailTokens) {
      await expect(
        prisma.authToken.findFirst({ where: { tokenHash: token } }),
      ).resolves.toBeNull();
    }

    for (const token of rawRefreshTokens) {
      await expect(
        prisma.refreshToken.findFirst({ where: { tokenHash: token } }),
      ).resolves.toBeNull();
    }
  });
});
