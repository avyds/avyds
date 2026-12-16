import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AdminAuditAction,
  JobStatus,
  PaymentStatus,
  SubscriptionStatus,
  UserRole,
} from '@prisma/client';
import * as argon2 from 'argon2';
import request, { type Response as SupertestResponse } from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';
import { REFRESH_TOKEN_COOKIE } from '../src/modules/auth/auth.constants';

const TEST_EMAIL_PREFIX = 'admin-e2e-';
const PASSWORD = 'CorrectHorse123!';
const DAY_IN_MS = 24 * 60 * 60 * 1000;

const PASSWORD_HASH_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

const FORECAST_PARAMS = {
  market: 'crypto',
  symbol: 'ETHUSDT',
  timeframe: '1h',
  analysis: ['technical'],
  method: ['ml'],
  candles: 500,
  session: 'utc',
};

interface FixtureUser {
  id: string;
  email: string;
}

interface LoginResult {
  accessToken: string;
  refreshToken: string;
}

function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, PASSWORD_HASH_OPTIONS);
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

function extractRefreshToken(setCookies: string[]): string {
  const prefix = `${REFRESH_TOKEN_COOKIE}=`;
  const cookie = setCookies.find((item) => item.startsWith(prefix));

  if (!cookie) {
    throw new Error('refresh cookie was not set');
  }

  return (cookie.split(';', 1)[0] ?? '').slice(prefix.length);
}

function isoInDays(days: number): string {
  return new Date(Date.now() + days * DAY_IN_MS).toISOString();
}

function expectError(
  response: SupertestResponse,
  status: number,
  code: string,
): void {
  expect(response.status).toBe(status);
  expect(response.body.error).toMatchObject({
    code,
    message: expect.any(String),
    requestId: expect.any(String),
  });
}

function expectPageShape(body: {
  items: unknown[];
  nextCursor: string | null;
}): void {
  expect(Array.isArray(body.items)).toBe(true);
  expect(body.nextCursor === null || typeof body.nextCursor === 'string').toBe(
    true,
  );
}

describe('Admin API (e2e, real Postgres)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let admin: FixtureUser;
  let adminTwo: FixtureUser;
  let userA: FixtureUser;
  let userB: FixtureUser;
  let userC: FixtureUser;
  let userDisable: FixtureUser;
  let userGrant: FixtureUser;
  let userPlan: FixtureUser;
  let userJob: FixtureUser;

  let adminToken: string;
  let adminTwoToken: string;
  let userAToken: string;
  let userDisableToken: string;
  let userDisableRefreshToken: string;

  let userAPaymentId: string;
  let userAJobId: string;
  let adminApiKey: string;

  async function login(email: string): Promise<LoginResult> {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: PASSWORD });

    if (response.status !== 200) {
      throw new Error(
        `login failed for ${email}: ${response.status} ${JSON.stringify(
          response.body,
        )}`,
      );
    }

    const accessToken = response.body.accessToken;

    if (typeof accessToken !== 'string') {
      throw new Error(`login did not return an access token for ${email}`);
    }

    return {
      accessToken,
      refreshToken: extractRefreshToken(getSetCookies(response)),
    };
  }

  async function createTestUser(options: {
    label: string;
    role?: UserRole;
    verified?: boolean;
    disabledAt?: Date | null;
    displayName?: string | null;
  }): Promise<FixtureUser> {
    const email = `${TEST_EMAIL_PREFIX}${options.label}-${runId}@example.com`;
    const passwordHash = await hashPassword(PASSWORD);
    const now = new Date();

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        role: options.role ?? UserRole.USER,
        emailVerifiedAt: options.verified === false ? null : new Date(),
        disabledAt: options.disabledAt ?? null,
        displayName:
          options.displayName === undefined
            ? `${options.label} E2E`
            : options.displayName,
      },
      select: { id: true, email: true },
    });

    await prisma.subscription.create({
      data: {
        userId: user.id,
        planId: 'free',
        planName: 'Free',
        status: SubscriptionStatus.ACTIVE,
        currentPeriodStart: now,
        currentPeriodEnd: new Date(now.getTime() + 30 * DAY_IN_MS),
      },
    });

    return user;
  }

  async function cleanup(): Promise<void> {
    await prisma.adminAuditLog.deleteMany({
      where: { actorEmail: { startsWith: TEST_EMAIL_PREFIX } },
    });

    await prisma.user.deleteMany({
      where: { email: { startsWith: TEST_EMAIL_PREFIX } },
    });

    await prisma.subscription.deleteMany({
      where: { planId: { startsWith: 'admin-e2e-' } },
    });

    await prisma.plan.deleteMany({
      where: { id: { startsWith: 'admin-e2e-' } },
    });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RedisService)
      .useValue({
        ping: jest.fn().mockResolvedValue('PONG'),
        getClient: jest.fn(() => ({
          xlen: jest.fn().mockResolvedValue(0),
        })),
      })
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    app.useLogger(false);
    await app.init();

    prisma = app.get(PrismaService);
    await cleanup();

    admin = await createTestUser({
      label: 'admin',
      role: UserRole.ADMIN,
    });
    adminTwo = await createTestUser({
      label: 'admin-two',
      role: UserRole.ADMIN,
    });
    userA = await createTestUser({
      label: 'alpha',
      displayName: 'Alpha E2E',
    });
    userB = await createTestUser({
      label: 'disabled-at-create',
      disabledAt: new Date(),
    });
    userC = await createTestUser({
      label: 'unverified',
      verified: false,
      displayName: null,
    });
    userDisable = await createTestUser({ label: 'disable-flow' });
    userGrant = await createTestUser({ label: 'grant-flow' });
    userPlan = await createTestUser({ label: 'plan-flow' });
    userJob = await createTestUser({ label: 'job-flow' });

    const payment = await prisma.payment.create({
      data: {
        userId: userA.id,
        planId: 'pro',
        planName: 'Pro',
        provider: 'zarinpal',
        authority: `admin-e2e-${runId}`,
        refId: `admin-e2e-ref-${runId}`,
        amountToman: 190000,
        currency: 'IRT',
        status: PaymentStatus.PAID,
        paidAt: new Date(),
      },
      select: { id: true },
    });
    userAPaymentId = payment.id;

    const job = await prisma.job.create({
      data: {
        userId: userA.id,
        paramsJson: { ...FORECAST_PARAMS, symbol: 'BTCUSDT', timeframe: '4h' },
        status: JobStatus.FAILED,
        attempt: 1,
        errorCode: 'WORKER_ERROR',
        errorMessage: 'fixture failure',
        errorRetryable: true,
      },
      select: { id: true },
    });
    userAJobId = job.id;

    adminToken = (await login(admin.email)).accessToken;
    adminTwoToken = (await login(adminTwo.email)).accessToken;
    userAToken = (await login(userA.email)).accessToken;

    const disabledLogin = await login(userDisable.email);
    userDisableToken = disabledLogin.accessToken;
    userDisableRefreshToken = disabledLogin.refreshToken;
  });

  afterAll(async () => {
    if (prisma) {
      await cleanup();
    }

    if (app) {
      await app.close();
    }
  });

  describe('authorization', () => {
    it('returns 401 without credentials, 403 for USER, 403 for API keys and 200 for ADMIN', async () => {
      const anonymous = await request(app.getHttpServer()).get(
        '/api/admin/overview',
      );
      expectError(anonymous, 401, 'UNAUTHORIZED');
      expect(anonymous.body.error.message).toBe('authentication required');

      const regularUser = await request(app.getHttpServer())
        .get('/api/admin/overview')
        .set('Authorization', `Bearer ${userAToken}`);
      expectError(regularUser, 403, 'FORBIDDEN');
      expect(regularUser.body.error.message).toBe('admin access required');

      const createdKey = await request(app.getHttpServer())
        .post('/api/api-keys')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'admin-e2e-key' });
      expect(createdKey.status).toBe(201);
      adminApiKey = createdKey.body.apiKey.key as string;
      expect(adminApiKey).toEqual(expect.any(String));

      const apiKeyRequest = await request(app.getHttpServer())
        .get('/api/admin/overview')
        .set('X-API-Key', adminApiKey);
      expectError(apiKeyRequest, 403, 'FORBIDDEN');
      expect(apiKeyRequest.body.error.message).toBe(
        'api key authentication is not allowed for this endpoint',
      );

      const adminRequest = await request(app.getHttpServer())
        .get('/api/admin/overview')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminRequest.status).toBe(200);
      expect(adminRequest.body.users).toBeDefined();
      expect(JSON.stringify(adminRequest.body)).not.toContain('secretHash');
    });
  });

  describe('users directory', () => {
    it('searches, filters and paginates users without exposing password hashes', async () => {
      const firstPage = await request(app.getHttpServer())
        .get('/api/admin/users')
        .query({ query: TEST_EMAIL_PREFIX, limit: 2 })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(firstPage.status).toBe(200);
      expectPageShape(firstPage.body);
      expect(firstPage.body.items).toHaveLength(2);
      expect(firstPage.body.nextCursor).toEqual(expect.any(String));
      expect(firstPage.body.items[0].email.startsWith(TEST_EMAIL_PREFIX)).toBe(
        true,
      );

      const firstIds = firstPage.body.items.map(
        (item: { id: string }) => item.id,
      );
      const secondPage = await request(app.getHttpServer())
        .get('/api/admin/users')
        .query({
          query: TEST_EMAIL_PREFIX,
          limit: 2,
          cursor: firstPage.body.nextCursor,
        })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(secondPage.status).toBe(200);
      expect(secondPage.body.items).toHaveLength(2);
      for (const item of secondPage.body.items) {
        expect(firstIds).not.toContain(item.id);
        expect(item.email.startsWith(TEST_EMAIL_PREFIX)).toBe(true);
      }
      expect(JSON.stringify(firstPage.body)).not.toContain('passwordHash');
      expect(JSON.stringify(firstPage.body)).not.toContain('password_hash');

      const admins = await request(app.getHttpServer())
        .get('/api/admin/users')
        .query({ query: TEST_EMAIL_PREFIX, role: UserRole.ADMIN, limit: 100 })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(admins.status).toBe(200);
      expect(admins.body.items.length).toBeGreaterThanOrEqual(2);
      for (const item of admins.body.items) {
        expect(item.role).toBe(UserRole.ADMIN);
      }
      expect(admins.body.items.map((item: { id: string }) => item.id)).toEqual(
        expect.arrayContaining([admin.id, adminTwo.id]),
      );

      const disabled = await request(app.getHttpServer())
        .get('/api/admin/users')
        .query({
          query: TEST_EMAIL_PREFIX,
          status: 'disabled',
          limit: 100,
        })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(disabled.status).toBe(200);
      expect(disabled.body.items.length).toBeGreaterThanOrEqual(1);
      for (const item of disabled.body.items) {
        expect(item.disabledAt).toEqual(expect.any(String));
      }
      expect(
        disabled.body.items.map((item: { id: string }) => item.id),
      ).toContain(userB.id);

      const unverified = await request(app.getHttpServer())
        .get('/api/admin/users')
        .query({
          query: TEST_EMAIL_PREFIX,
          verified: 'false',
          limit: 100,
        })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(unverified.status).toBe(200);
      for (const item of unverified.body.items) {
        expect(item.emailVerifiedAt).toBeNull();
      }
      expect(
        unverified.body.items.map((item: { id: string }) => item.id),
      ).toContain(userC.id);

      const freeUsers = await request(app.getHttpServer())
        .get('/api/admin/users')
        .query({
          query: TEST_EMAIL_PREFIX,
          planId: 'free',
          limit: 100,
        })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(freeUsers.status).toBe(200);
      expect(freeUsers.body.items.length).toBeGreaterThanOrEqual(9);
      for (const item of freeUsers.body.items) {
        expect(item.subscription).not.toBeNull();
        expect(item.subscription.planId).toBe('free');
      }

      const users = await request(app.getHttpServer())
        .get('/api/admin/users')
        .query({ query: TEST_EMAIL_PREFIX, limit: 100 })
        .set('Authorization', `Bearer ${adminToken}`);
      expect(users.status).toBe(200);
      expect(users.body.items.length).toBeGreaterThanOrEqual(2);
      expect(users.body.nextCursor).toBeNull();
    });

    it('returns user detail with subscription, counts and recent activity', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/admin/users/${userA.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(200);
      expect(response.body.user).toMatchObject({
        id: userA.id,
        email: userA.email,
        displayName: 'Alpha E2E',
        role: UserRole.USER,
        disabledAt: null,
      });
      expect(response.body.subscription).toMatchObject({
        userId: userA.id,
        planId: 'free',
        status: SubscriptionStatus.ACTIVE,
        plan: expect.objectContaining({ id: 'free', name: 'Free' }),
      });
      expect(response.body.counts).toEqual({
        payments: 1,
        jobs: 1,
        apiKeys: 0,
        sessions: 1,
      });
      expect(response.body.recentPayments).toHaveLength(1);
      expect(response.body.recentPayments[0]).toMatchObject({
        id: userAPaymentId,
        userId: userA.id,
        userEmail: userA.email,
        planId: 'pro',
        status: PaymentStatus.PAID,
      });
      expect(response.body.recentJobs).toHaveLength(1);
      expect(response.body.recentJobs[0]).toMatchObject({
        id: userAJobId,
        userId: userA.id,
        userEmail: userA.email,
        status: JobStatus.FAILED,
        symbol: 'BTCUSDT',
        timeframe: '4h',
      });

      const serialized = JSON.stringify(response.body);
      expect(serialized).not.toContain('passwordHash');
      expect(serialized).not.toContain('password_hash');
    });
  });

  describe('role management', () => {
    it('promotes and demotes a user and rejects self-demotion', async () => {
      const promoted = await request(app.getHttpServer())
        .patch(`/api/admin/users/${userA.id}/role`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: UserRole.ADMIN });

      expect(promoted.status).toBe(200);
      expect(promoted.body.user.role).toBe(UserRole.ADMIN);
      expect(JSON.stringify(promoted.body)).not.toContain('passwordHash');

      const existingTokenAfterPromotion = await request(app.getHttpServer())
        .get('/api/admin/overview')
        .set('Authorization', `Bearer ${userAToken}`);
      expect(existingTokenAfterPromotion.status).toBe(200);

      const demoted = await request(app.getHttpServer())
        .patch(`/api/admin/users/${userA.id}/role`)
        .set('Authorization', `Bearer ${adminTwoToken}`)
        .send({ role: UserRole.USER });

      expect(demoted.status).toBe(200);
      expect(demoted.body.user.role).toBe(UserRole.USER);

      const existingTokenAfterDemotion = await request(app.getHttpServer())
        .get('/api/admin/overview')
        .set('Authorization', `Bearer ${userAToken}`);
      expectError(existingTokenAfterDemotion, 403, 'FORBIDDEN');
      expect(existingTokenAfterDemotion.body.error.message).toBe(
        'admin access required',
      );

      const selfDemotion = await request(app.getHttpServer())
        .patch(`/api/admin/users/${admin.id}/role`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: UserRole.USER });
      expectError(selfDemotion, 409, 'CANNOT_MODIFY_SELF');
      expect(selfDemotion.body.error.message).toBe(
        'cannot modify your own account',
      );

      const audit = await prisma.adminAuditLog.findMany({
        where: {
          action: AdminAuditAction.USER_ROLE_CHANGED,
          targetType: 'USER',
          targetId: userA.id,
        },
        orderBy: { createdAt: 'asc' },
      });
      expect(audit.length).toBeGreaterThanOrEqual(2);
      expect(audit[0].metadata).toMatchObject({
        from: UserRole.USER,
        to: UserRole.ADMIN,
      });
    });

    it('allows demoting an already-disabled administrator without changing active admins', async () => {
      const disabled = await request(app.getHttpServer())
        .post(`/api/admin/users/${adminTwo.id}/disable`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'temporarily disabled for last-admin coverage' });

      expect(disabled.status).toBe(201);
      expect(disabled.body.user.disabledAt).toEqual(expect.any(String));

      const demotion = await request(app.getHttpServer())
        .patch(`/api/admin/users/${adminTwo.id}/role`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: UserRole.USER });

      expect(demotion.status).toBe(200);
      expect(demotion.body.user.role).toBe(UserRole.USER);

      const stored = await prisma.user.findUniqueOrThrow({
        where: { id: adminTwo.id },
        select: { role: true },
      });
      expect(stored.role).toBe(UserRole.USER);
    });
  });

  describe('account disable and enable', () => {
    it('revokes refresh sessions, blocks login and API keys, then restores login', async () => {
      const keyResponse = await request(app.getHttpServer())
        .post('/api/api-keys')
        .set('Authorization', `Bearer ${userDisableToken}`)
        .send({ name: 'disable-flow-key' });
      expect(keyResponse.status).toBe(201);
      const disableFlowApiKey = keyResponse.body.apiKey.key as string;

      const disabled = await request(app.getHttpServer())
        .post(`/api/admin/users/${userDisable.id}/disable`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'abuse investigation' });

      expect(disabled.status).toBe(201);
      expect(disabled.body.user.disabledAt).toEqual(expect.any(String));

      const revokedTokens = await prisma.refreshToken.findMany({
        where: { userId: userDisable.id },
        select: { revokedAt: true },
      });
      expect(revokedTokens.length).toBeGreaterThanOrEqual(1);
      for (const token of revokedTokens) {
        expect(token.revokedAt).toEqual(expect.any(Date));
      }

      const refreshAfterDisable = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${userDisableRefreshToken}`);
      expectError(refreshAfterDisable, 401, 'UNAUTHORIZED');

      const loginAfterDisable = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: userDisable.email, password: PASSWORD });
      expectError(loginAfterDisable, 403, 'ACCOUNT_DISABLED');
      expect(loginAfterDisable.body.error.message).toBe('account is disabled');

      const accessAfterDisable = await request(app.getHttpServer())
        .get('/api/me')
        .set('Authorization', `Bearer ${userDisableToken}`);
      expectError(accessAfterDisable, 403, 'ACCOUNT_DISABLED');

      const apiKeyAfterDisable = await request(app.getHttpServer())
        .get('/api/me')
        .set('X-API-Key', disableFlowApiKey);
      expectError(apiKeyAfterDisable, 401, 'UNAUTHORIZED');

      const enabled = await request(app.getHttpServer())
        .post(`/api/admin/users/${userDisable.id}/enable`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(enabled.status).toBe(201);
      expect(enabled.body.user.disabledAt).toBeNull();

      const loginAfterEnable = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: userDisable.email, password: PASSWORD });
      expect(loginAfterEnable.status).toBe(200);
      expect(loginAfterEnable.body.accessToken).toEqual(expect.any(String));

      const staleRefreshAfterEnable = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', `${REFRESH_TOKEN_COOKIE}=${userDisableRefreshToken}`);
      expectError(staleRefreshAfterEnable, 401, 'UNAUTHORIZED');

      const apiKeyAfterEnable = await request(app.getHttpServer())
        .get('/api/me')
        .set('X-API-Key', disableFlowApiKey);
      expect(apiKeyAfterEnable.status).toBe(200);
      expect(apiKeyAfterEnable.body.user.id).toBe(userDisable.id);
    });

    it('rejects self-disable and allows disabling a peer administrator', async () => {
      const selfDisable = await request(app.getHttpServer())
        .post(`/api/admin/users/${admin.id}/disable`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'self disable attempt' });
      expectError(selfDisable, 409, 'CANNOT_MODIFY_SELF');
      expect(selfDisable.body.error.message).toBe(
        'cannot modify your own account',
      );

      await request(app.getHttpServer())
        .patch(`/api/admin/users/${adminTwo.id}/role`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: UserRole.ADMIN })
        .expect(200);

      const peerDisable = await request(app.getHttpServer())
        .post(`/api/admin/users/${adminTwo.id}/disable`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'peer admin disable attempt' });
      expect(peerDisable.status).toBe(201);
      expect(peerDisable.body.user.disabledAt).toEqual(expect.any(String));

      await request(app.getHttpServer())
        .post(`/api/admin/users/${adminTwo.id}/enable`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(201);
    });
  });

  describe('subscription administration', () => {
    it('validates the period, grants, extends and cancels with audit history', async () => {
      const before = await prisma.subscription.findMany({
        where: { userId: userGrant.id, status: SubscriptionStatus.ACTIVE },
        select: { planId: true },
      });
      expect(before).toEqual([{ planId: 'free' }]);

      const past = await request(app.getHttpServer())
        .post(`/api/admin/users/${userGrant.id}/subscription/grant`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          planId: 'pro',
          currentPeriodEnd: new Date(Date.now() - DAY_IN_MS).toISOString(),
          reason: 'past date must fail',
        });
      expectError(past, 400, 'INVALID_REQUEST');
      expect(past.body.error.message).toBe(
        'currentPeriodEnd must be in the future',
      );

      const tooFar = await request(app.getHttpServer())
        .post(`/api/admin/users/${userGrant.id}/subscription/grant`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          planId: 'pro',
          currentPeriodEnd: isoInDays(400),
          reason: 'too far date must fail',
        });
      expectError(tooFar, 400, 'INVALID_REQUEST');
      expect(tooFar.body.error.message).toBe(
        'currentPeriodEnd must be at most 365 days from now',
      );

      const afterInvalid = await prisma.subscription.findMany({
        where: { userId: userGrant.id, status: SubscriptionStatus.ACTIVE },
        select: { planId: true },
      });
      expect(afterInvalid).toEqual([{ planId: 'free' }]);

      const firstEnd = isoInDays(30);
      const granted = await request(app.getHttpServer())
        .post(`/api/admin/users/${userGrant.id}/subscription/grant`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          planId: 'pro',
          currentPeriodEnd: firstEnd,
          reason: 'manual support upgrade',
        });

      expect(granted.status).toBe(201);
      expect(granted.body.subscription).toMatchObject({
        userId: userGrant.id,
        planId: 'pro',
        status: SubscriptionStatus.ACTIVE,
        plan: expect.objectContaining({ id: 'pro', name: 'Pro' }),
      });
      expect(granted.body.subscription.currentPeriodEnd).toEqual(firstEnd);
      const grantedId = granted.body.subscription.id as string;

      const activeAfterGrant = await prisma.subscription.findMany({
        where: { userId: userGrant.id, status: SubscriptionStatus.ACTIVE },
        select: { id: true, planId: true },
      });
      expect(activeAfterGrant).toHaveLength(1);
      expect(activeAfterGrant[0].planId).toBe('pro');

      const historyAfterGrant = await request(app.getHttpServer())
        .get(`/api/admin/users/${userGrant.id}/subscriptions`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(historyAfterGrant.status).toBe(200);
      expect(historyAfterGrant.body.subscriptions).toHaveLength(2);
      expect(
        historyAfterGrant.body.subscriptions.map(
          (item: { planId: string; status: SubscriptionStatus }) => ({
            planId: item.planId,
            status: item.status,
          }),
        ),
      ).toEqual(
        expect.arrayContaining([
          { planId: 'free', status: SubscriptionStatus.CANCELED },
          { planId: 'pro', status: SubscriptionStatus.ACTIVE },
        ]),
      );

      const secondEnd = isoInDays(60);
      const shortening = await request(app.getHttpServer())
        .post(`/api/admin/users/${userGrant.id}/subscription/extend`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          currentPeriodEnd: new Date(
            new Date(firstEnd).getTime() - DAY_IN_MS,
          ).toISOString(),
          reason: 'shortening must fail',
        });
      expectError(shortening, 400, 'INVALID_REQUEST');
      expect(shortening.body.error.message).toBe(
        'currentPeriodEnd must be later than the current period end',
      );

      const extended = await request(app.getHttpServer())
        .post(`/api/admin/users/${userGrant.id}/subscription/extend`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          currentPeriodEnd: secondEnd,
          reason: 'goodwill extension',
        });

      expect(extended.status).toBe(201);
      expect(extended.body.subscription.id).toBe(grantedId);
      expect(extended.body.subscription.currentPeriodEnd).toEqual(secondEnd);
      expect(extended.body.subscription.currentPeriodEnd).not.toEqual(firstEnd);

      const grantAudit = await prisma.adminAuditLog.findMany({
        where: {
          action: AdminAuditAction.SUBSCRIPTION_GRANTED,
          targetType: 'SUBSCRIPTION',
          targetId: grantedId,
        },
      });
      expect(grantAudit).toHaveLength(1);
      expect(grantAudit[0].actorEmail).toBe(admin.email);

      const extendAudit = await prisma.adminAuditLog.findMany({
        where: {
          action: AdminAuditAction.SUBSCRIPTION_EXTENDED,
          targetType: 'SUBSCRIPTION',
          targetId: grantedId,
        },
      });
      expect(extendAudit).toHaveLength(1);

      const canceled = await request(app.getHttpServer())
        .post(`/api/admin/users/${userGrant.id}/subscription/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'chargeback settlement' });

      expect(canceled.status).toBe(201);
      expect(canceled.body.subscription).toMatchObject({
        userId: userGrant.id,
        planId: 'free',
        status: SubscriptionStatus.ACTIVE,
      });

      const activeAfterCancel = await prisma.subscription.findMany({
        where: { userId: userGrant.id, status: SubscriptionStatus.ACTIVE },
        select: { planId: true },
      });
      expect(activeAfterCancel).toEqual([{ planId: 'free' }]);

      const proAfterCancel = await prisma.subscription.findUniqueOrThrow({
        where: { id: grantedId },
        select: { status: true },
      });
      expect(proAfterCancel.status).toBe(SubscriptionStatus.CANCELED);

      const cancelAudit = await prisma.adminAuditLog.findMany({
        where: {
          action: AdminAuditAction.SUBSCRIPTION_CANCELED,
          targetType: 'SUBSCRIPTION',
          targetId: canceled.body.subscription.id as string,
        },
      });
      expect(cancelAudit).toHaveLength(1);
      expect(cancelAudit[0].actorEmail).toBe(admin.email);
    });
  });

  describe('payments administration', () => {
    it('lists and reads payments, refunds once and hides refund details from users', async () => {
      const list = await request(app.getHttpServer())
        .get('/api/admin/payments')
        .query({ userId: userA.id, status: PaymentStatus.PAID, limit: 10 })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(list.status).toBe(200);
      expectPageShape(list.body);
      expect(list.body.items).toHaveLength(1);
      expect(list.body.items[0]).toMatchObject({
        id: userAPaymentId,
        userId: userA.id,
        userEmail: userA.email,
        planId: 'pro',
        planName: 'Pro',
        provider: 'zarinpal',
        amountToman: 190000,
        currency: 'IRT',
        status: PaymentStatus.PAID,
        refundReason: null,
        refundedAt: null,
      });

      const detail = await request(app.getHttpServer())
        .get(`/api/admin/payments/${userAPaymentId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(detail.status).toBe(200);
      expect(detail.body.payment.id).toBe(userAPaymentId);

      const reason = 'duplicate charge from support case 42';
      const refunded = await request(app.getHttpServer())
        .post(`/api/admin/payments/${userAPaymentId}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason });

      expect(refunded.status).toBe(201);
      expect(refunded.body.payment).toMatchObject({
        id: userAPaymentId,
        status: PaymentStatus.REFUNDED,
        refundReason: reason,
      });
      expect(refunded.body.payment.refundedAt).toEqual(expect.any(String));

      const stored = await prisma.payment.findUniqueOrThrow({
        where: { id: userAPaymentId },
        select: {
          status: true,
          refundReason: true,
          refundedAt: true,
        },
      });
      expect(stored.status).toBe(PaymentStatus.REFUNDED);
      expect(stored.refundReason).toBe(reason);
      expect(stored.refundedAt).toBeInstanceOf(Date);

      const secondRefund = await request(app.getHttpServer())
        .post(`/api/admin/payments/${userAPaymentId}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'second refund attempt' });
      expectError(secondRefund, 409, 'PAYMENT_NOT_REFUNDABLE');
      expect(secondRefund.body.error.message).toBe('payment is not refundable');

      const refundAudit = await prisma.adminAuditLog.findMany({
        where: {
          action: AdminAuditAction.PAYMENT_REFUNDED,
          targetType: 'PAYMENT',
          targetId: userAPaymentId,
        },
      });
      expect(refundAudit).toHaveLength(1);
      expect(refundAudit[0].actorEmail).toBe(admin.email);
      expect(refundAudit[0].metadata).toMatchObject({ reason });

      const userView = await request(app.getHttpServer())
        .get(`/api/payments/${userAPaymentId}`)
        .set('Authorization', `Bearer ${userAToken}`);
      expect(userView.status).toBe(200);
      expect(userView.body.payment).toMatchObject({
        id: userAPaymentId,
        status: PaymentStatus.REFUNDED,
      });
      expect(userView.body.payment.refundReason).toBeUndefined();
      expect(userView.body.payment.refundedAt).toBeUndefined();
      const serialized = JSON.stringify(userView.body);
      expect(serialized).not.toContain('refundReason');
      expect(serialized).not.toContain(reason);
    });
  });

  describe('plan administration', () => {
    it('protects free invariants, updates plans and blocks deactivation with active subscribers', async () => {
      const list = await request(app.getHttpServer())
        .get('/api/admin/plans')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(list.status).toBe(200);
      expect(list.body.plans).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: 'free',
            priceToman: 0,
            isActive: true,
          }),
          expect.objectContaining({ id: 'pro', priceToman: 190000 }),
        ]),
      );

      const deactivateFree = await request(app.getHttpServer())
        .patch('/api/admin/plans/free')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false });
      expectError(deactivateFree, 400, 'INVALID_REQUEST');
      expect(deactivateFree.body.error.message).toBe(
        'free plan must remain active',
      );

      const priceFree = await request(app.getHttpServer())
        .patch('/api/admin/plans/free')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ priceToman: 1000 });
      expectError(priceFree, 400, 'INVALID_REQUEST');
      expect(priceFree.body.error.message).toBe(
        'free plan price must remain 0',
      );

      const tempPlanId = `admin-e2e-t${Math.random()
        .toString(36)
        .slice(2, 10)}`;

      const created = await request(app.getHttpServer())
        .post('/api/admin/plans')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          id: tempPlanId,
          name: 'Admin E2E Temp',
          monthlyJobQuota: 10,
          dailyJobQuota: 5,
          maxCandles: 1200,
          maxConcurrentJobs: 2,
          allowedAnalyses: ['technical'],
          allowedMethods: ['ml'],
          priceToman: 5000,
          currency: 'IRT',
          isActive: true,
        });

      expect(created.status).toBe(201);
      expect(created.body.plan).toMatchObject({
        id: tempPlanId,
        name: 'Admin E2E Temp',
        isActive: true,
      });

      const updated = await request(app.getHttpServer())
        .patch(`/api/admin/plans/${tempPlanId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Admin E2E Temp Renamed', monthlyJobQuota: 11 });

      expect(updated.status).toBe(200);
      expect(updated.body.plan).toMatchObject({
        id: tempPlanId,
        name: 'Admin E2E Temp Renamed',
        monthlyJobQuota: 11,
      });

      // A partial unique index allows only one ACTIVE subscription per user.
      await prisma.subscription.updateMany({
        where: { userId: userPlan.id, status: SubscriptionStatus.ACTIVE },
        data: { status: SubscriptionStatus.CANCELED },
      });

      const now = new Date();
      await prisma.subscription.create({
        data: {
          userId: userPlan.id,
          planId: tempPlanId,
          planName: 'Admin E2E Temp Renamed',
          status: SubscriptionStatus.ACTIVE,
          currentPeriodStart: now,
          currentPeriodEnd: new Date(now.getTime() + 20 * DAY_IN_MS),
        },
      });

      const deactivateWithSubscribers = await request(app.getHttpServer())
        .patch(`/api/admin/plans/${tempPlanId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false });
      expectError(
        deactivateWithSubscribers,
        409,
        'PLAN_HAS_ACTIVE_SUBSCRIPTIONS',
      );
      expect(deactivateWithSubscribers.body.error.message).toBe(
        'plan has active subscriptions',
      );

      const stillActive = await prisma.plan.findUniqueOrThrow({
        where: { id: tempPlanId },
        select: { isActive: true },
      });
      expect(stillActive.isActive).toBe(true);

      const createAudit = await prisma.adminAuditLog.findMany({
        where: {
          action: AdminAuditAction.PLAN_CREATED,
          targetType: 'PLAN',
          targetId: tempPlanId,
        },
      });
      expect(createAudit).toHaveLength(1);

      const updateAudit = await prisma.adminAuditLog.findMany({
        where: {
          action: AdminAuditAction.PLAN_UPDATED,
          targetType: 'PLAN',
          targetId: tempPlanId,
        },
      });
      expect(updateAudit).toHaveLength(1);
      expect(updateAudit[0].metadata).toMatchObject({
        changes: expect.objectContaining({
          name: {
            from: 'Admin E2E Temp',
            to: 'Admin E2E Temp Renamed',
          },
        }),
      });

      await prisma.subscription.deleteMany({ where: { planId: tempPlanId } });
      await prisma.plan.delete({ where: { id: tempPlanId } });

      const restoredNow = new Date();
      await prisma.subscription.create({
        data: {
          userId: userPlan.id,
          planId: 'free',
          planName: 'Free',
          status: SubscriptionStatus.ACTIVE,
          currentPeriodStart: restoredNow,
          currentPeriodEnd: new Date(restoredNow.getTime() + 30 * DAY_IN_MS),
        },
      });
    });
  });

  describe('jobs administration', () => {
    it('lists, reads and retries FAILED jobs while rejecting non-retryable jobs', async () => {
      const failedJob = await prisma.job.create({
        data: {
          userId: userJob.id,
          paramsJson: FORECAST_PARAMS,
          status: JobStatus.FAILED,
          errorCode: 'PROVIDER_ERROR',
          errorMessage: 'worker crashed',
          errorRetryable: true,
          attempt: 2,
          publishedAt: new Date(Date.now() - 60 * 60 * 1000),
          startedAt: new Date(Date.now() - 60 * 60 * 1000),
          finishedAt: new Date(Date.now() - 55 * 60 * 1000),
        },
        select: { id: true },
      });

      const list = await request(app.getHttpServer())
        .get('/api/admin/jobs')
        .query({
          userId: userJob.id,
          status: JobStatus.FAILED,
          limit: 10,
        })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(list.status).toBe(200);
      expectPageShape(list.body);
      expect(list.body.items).toHaveLength(1);
      expect(list.body.items[0]).toMatchObject({
        id: failedJob.id,
        userId: userJob.id,
        userEmail: userJob.email,
        status: JobStatus.FAILED,
        symbol: FORECAST_PARAMS.symbol,
        timeframe: FORECAST_PARAMS.timeframe,
        strategy: null,
        errorCode: 'PROVIDER_ERROR',
        attempt: 2,
      });

      const detail = await request(app.getHttpServer())
        .get(`/api/admin/jobs/${failedJob.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(detail.status).toBe(200);
      expect(detail.body.job).toMatchObject({
        id: failedJob.id,
        status: JobStatus.FAILED,
        request: FORECAST_PARAMS,
        errorCode: 'PROVIDER_ERROR',
        errorMessage: 'worker crashed',
        errorRetryable: true,
        attempt: 2,
        result: null,
      });

      const retried = await request(app.getHttpServer())
        .post(`/api/admin/jobs/${failedJob.id}/retry`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'worker infrastructure incident resolved' });

      expect(retried.status).toBe(201);
      expect(retried.body.job).toMatchObject({
        id: failedJob.id,
        status: JobStatus.QUEUED,
        attempt: 0,
        errorCode: null,
        errorMessage: null,
        errorRetryable: false,
        startedAt: null,
        finishedAt: null,
        publishedAt: null,
        nextAttemptAt: null,
      });

      const stored = await prisma.job.findUniqueOrThrow({
        where: { id: failedJob.id },
        select: { status: true, attempt: true, errorCode: true },
      });
      expect(stored).toEqual({
        status: JobStatus.QUEUED,
        attempt: 0,
        errorCode: null,
      });

      const ledger = await prisma.usageLedger.findUnique({
        where: { jobId: failedJob.id },
        select: { userId: true, candles: true },
      });
      expect(ledger).toEqual({
        userId: userJob.id,
        candles: FORECAST_PARAMS.candles,
      });

      const retryAudit = await prisma.adminAuditLog.findMany({
        where: {
          action: AdminAuditAction.JOB_RETRIED,
          targetType: 'JOB',
          targetId: failedJob.id,
        },
      });
      expect(retryAudit).toHaveLength(1);
      expect(retryAudit[0].metadata).toMatchObject({
        previousStatus: JobStatus.FAILED,
        reason: 'worker infrastructure incident resolved',
      });

      const doneJob = await prisma.job.create({
        data: {
          userId: userJob.id,
          paramsJson: FORECAST_PARAMS,
          status: JobStatus.DONE,
          attempt: 1,
          finishedAt: new Date(),
        },
        select: { id: true },
      });

      const doneRetry = await request(app.getHttpServer())
        .post(`/api/admin/jobs/${doneJob.id}/retry`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'done jobs cannot be retried' });
      expectError(doneRetry, 409, 'JOB_NOT_RETRYABLE');
      expect(doneRetry.body.error.message).toBe('job is not retryable');

      const oldFailedJob = await prisma.job.create({
        data: {
          userId: userJob.id,
          paramsJson: FORECAST_PARAMS,
          status: JobStatus.FAILED,
          attempt: 1,
          errorCode: 'PROVIDER_ERROR',
          createdAt: new Date(Date.now() - 31 * DAY_IN_MS),
        },
        select: { id: true },
      });

      const oldRetry = await request(app.getHttpServer())
        .post(`/api/admin/jobs/${oldFailedJob.id}/retry`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'outside retention window' });
      expectError(oldRetry, 409, 'JOB_NOT_RETRYABLE');
    });
  });

  describe('audit and overview', () => {
    it('returns a filterable cursor page of audit records', async () => {
      const firstPage = await request(app.getHttpServer())
        .get('/api/admin/audit')
        .query({ actorUserId: admin.id, limit: 2 })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(firstPage.status).toBe(200);
      expectPageShape(firstPage.body);
      expect(firstPage.body.items).toHaveLength(2);
      expect(firstPage.body.nextCursor).toEqual(expect.any(String));

      for (const item of firstPage.body.items) {
        expect(item).toMatchObject({
          id: expect.any(String),
          actorUserId: admin.id,
          actorEmail: admin.email,
          action: expect.any(String),
          targetType: expect.any(String),
          requestId: expect.any(String),
          createdAt: expect.any(String),
        });
      }

      const firstIds = firstPage.body.items.map(
        (item: { id: string }) => item.id,
      );
      const secondPage = await request(app.getHttpServer())
        .get('/api/admin/audit')
        .query({
          actorUserId: admin.id,
          limit: 2,
          cursor: firstPage.body.nextCursor,
        })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(secondPage.status).toBe(200);
      expect(secondPage.body.items.length).toBeGreaterThanOrEqual(1);
      for (const item of secondPage.body.items) {
        expect(firstIds).not.toContain(item.id);
      }

      const roleChanges = await request(app.getHttpServer())
        .get('/api/admin/audit')
        .query({
          actorUserId: admin.id,
          action: AdminAuditAction.USER_ROLE_CHANGED,
          targetType: 'USER',
          targetId: userA.id,
          limit: 100,
        })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(roleChanges.status).toBe(200);
      expect(roleChanges.body.items.length).toBeGreaterThanOrEqual(1);
      for (const item of roleChanges.body.items) {
        expect(item.action).toBe(AdminAuditAction.USER_ROLE_CHANGED);
        expect(item.targetType).toBe('USER');
        expect(item.targetId).toBe(userA.id);
      }

      const paymentAudit = await request(app.getHttpServer())
        .get('/api/admin/audit')
        .query({
          targetType: 'PAYMENT',
          targetId: userAPaymentId,
          limit: 100,
        })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(paymentAudit.status).toBe(200);
      expect(paymentAudit.body.items).toHaveLength(1);
      expect(paymentAudit.body.items[0].action).toBe(
        AdminAuditAction.PAYMENT_REFUNDED,
      );

      const userAudit = await request(app.getHttpServer())
        .get(`/api/admin/users/${userA.id}/audit`)
        .query({ limit: 100 })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(userAudit.status).toBe(200);
      expect(userAudit.body.items.length).toBeGreaterThanOrEqual(2);
      for (const item of userAudit.body.items) {
        expect(item.targetType).toBe('USER');
        expect(item.targetId).toBe(userA.id);
      }

      const invalidCursor = await request(app.getHttpServer())
        .get('/api/admin/audit')
        .query({ cursor: 'not-a-valid-cursor' })
        .set('Authorization', `Bearer ${adminToken}`);
      expectError(invalidCursor, 400, 'INVALID_REQUEST');
      expect(invalidCursor.body.error.message).toBe('invalid cursor');
    });

    it('matches the web overview contract', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/admin/overview')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(response.status).toBe(200);
      const overview = response.body;

      expect(overview.users).toEqual({
        total: expect.any(Number),
        newLast30Days: expect.any(Number),
        disabled: expect.any(Number),
        unverified: expect.any(Number),
        deletionRequested: expect.any(Number),
      });
      expect(overview.users.total).toBeGreaterThanOrEqual(9);
      expect(overview.users.newLast30Days).toBeGreaterThanOrEqual(9);
      expect(overview.users.disabled).toBeGreaterThanOrEqual(1);
      expect(overview.users.unverified).toBeGreaterThanOrEqual(1);

      expect(overview.subscriptions).toEqual({
        active: expect.any(Number),
        byPlan: expect.any(Array),
        expiringIn7Days: expect.any(Number),
      });
      expect(overview.subscriptions.active).toBeGreaterThanOrEqual(9);
      expect(overview.subscriptions.byPlan.length).toBeGreaterThanOrEqual(1);
      for (const entry of overview.subscriptions.byPlan) {
        expect(entry).toEqual({
          planId: expect.any(String),
          name: expect.any(String),
          count: expect.any(Number),
        });
      }
      expect(
        overview.subscriptions.byPlan.find(
          (entry: { planId: string }) => entry.planId === 'free',
        ),
      ).toMatchObject({ planId: 'free', name: 'Free' });

      expect(overview.payments).toEqual({
        paidLast30DaysToman: expect.any(Number),
        paidLast30DaysCount: expect.any(Number),
        refundedLast30DaysToman: expect.any(Number),
        refundedLast30DaysCount: expect.any(Number),
        pendingCount: expect.any(Number),
        stuckCount: expect.any(Number),
      });
      expect(overview.payments.refundedLast30DaysToman).toBeGreaterThanOrEqual(
        190000,
      );
      expect(overview.payments.refundedLast30DaysCount).toBeGreaterThanOrEqual(
        1,
      );

      expect(overview.jobs).toEqual({
        byStatus: expect.any(Object),
        last24h: expect.any(Number),
      });
      const statusCounts = Object.values(
        overview.jobs.byStatus as Record<string, number>,
      );
      const statusTotal = statusCounts.reduce(
        (total, count) => total + count,
        0,
      );
      expect(overview.jobs.last24h).toBe(statusTotal);
      expect(overview.jobs.last24h).toBeGreaterThanOrEqual(3);
      expect(overview.jobs.byStatus.QUEUED).toBeGreaterThanOrEqual(1);
      expect(overview.jobs.byStatus.DONE).toBeGreaterThanOrEqual(1);
      expect(overview.jobs.byStatus.FAILED).toBeGreaterThanOrEqual(1);

      if (overview.queue !== null) {
        expect(overview.queue).toEqual({
          jobsStreamLength: expect.any(Number),
          dlqLength: expect.any(Number),
        });
        expect(overview.queue.jobsStreamLength).toBeGreaterThanOrEqual(0);
        expect(overview.queue.dlqLength).toBeGreaterThanOrEqual(0);
      }
    });
  });
});
