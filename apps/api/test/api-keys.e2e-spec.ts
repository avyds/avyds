import { createHash } from 'node:crypto';
import { INestApplication, LoggerService } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthTokenPurpose, SubscriptionStatus } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';
import { API_KEY_PATTERN } from '../src/modules/api-keys/api-keys.types';
import { hashAuthToken } from '../src/modules/auth/services/auth-token.service';
import { MailService } from '../src/modules/mail/mail.service';
import type { MailMessage } from '../src/modules/mail/mail.types';
import { waitForMail } from './mail-outbox';

const TEST_EMAIL_PREFIX = 't60-';
const PASSWORD = 'CorrectHorse123!';
const NEW_PASSWORD = 'NewCorrectHorse456!';

interface RegisteredUser {
  id: string;
  email: string;
  accessToken: string;
}

interface CreatedKey {
  id: string;
  name: string;
  prefix: string;
  key: string;
  createdAt: string;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function uniqueEmail(label: string): string {
  return `${TEST_EMAIL_PREFIX}${label}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}@example.com`;
}

function parseKey(key: string): { prefix: string; secret: string } {
  const match = API_KEY_PATTERN.exec(key);

  if (!match?.[1] || !match[2]) {
    throw new Error('api key does not match the public format');
  }

  return { prefix: match[1], secret: match[2] };
}

function expectErrorEnvelope(
  body: unknown,
  code: string,
  message: string,
): void {
  expect(body).toMatchObject({
    error: {
      code,
      message,
      requestId: expect.any(String),
    },
  });
}

describe('API keys (e2e, real Postgres)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const logLines: string[] = [];
  const publicResponseBodies: unknown[] = [];
  const sent: MailMessage[] = [];
  const mailService = {
    configured: true,
    send: jest.fn((message: MailMessage): Promise<void> => {
      sent.push(message);
      return Promise.resolve();
    }),
  };

  async function findMailToken(
    to: string,
    pathFragment: string,
  ): Promise<string> {
    const message = await waitForMail(
      sent,
      (candidate) =>
        candidate.to === to && candidate.text.includes(pathFragment),
      { description: `mail to ${to} containing ${pathFragment}` },
    );
    const match = /token=([A-Za-z0-9_-]+)/.exec(message.text);

    if (match?.[1]) {
      return match[1];
    }

    throw new Error(`mail to ${to} does not contain a token`);
  }

  const emailA = uniqueEmail('a');
  const emailB = uniqueEmail('b');

  let userA: RegisteredUser;
  let userB: RegisteredUser;
  let createdA: CreatedKey;
  let createdB: CreatedKey;
  let secretA: string;
  let secretB: string;

  const logger: LoggerService = {
    log: (message: unknown) => logLines.push(String(message)),
    error: (message: unknown) => logLines.push(String(message)),
    warn: (message: unknown) => logLines.push(String(message)),
    debug: (message: unknown) => logLines.push(String(message)),
    verbose: (message: unknown) => logLines.push(String(message)),
    fatal: (message: unknown) => logLines.push(String(message)),
  };

  async function register(label: string): Promise<RegisteredUser> {
    const email = label === 'a' ? emailA : emailB;
    const response = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email, password: PASSWORD });

    expect(response.status).toBe(201);
    publicResponseBodies.push(response.body);

    return {
      id: response.body.user.id as string,
      email,
      accessToken: response.body.accessToken as string,
    };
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

  it('registers two independent users', async () => {
    userA = await register('a');
    userB = await register('b');

    expect(userA.id).not.toBe(userB.id);
    expect(userA.accessToken).toEqual(expect.any(String));
    expect(userB.accessToken).toEqual(expect.any(String));
  });

  it('creates a key for user A and returns the full secret exactly once', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/api-keys')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ name: '  cli  ' });

    expect(response.status).toBe(201);

    const apiKey = response.body.apiKey as CreatedKey;
    expect(apiKey).toEqual({
      id: expect.any(String),
      name: 'cli',
      prefix: expect.any(String),
      key: expect.any(String),
      createdAt: expect.any(String),
    });
    expect(apiKey.key).toMatch(API_KEY_PATTERN);
    expect(new Date(apiKey.createdAt).toISOString()).toBe(apiKey.createdAt);
    expect(apiKey).not.toHaveProperty('secretHash');

    const parsed = parseKey(apiKey.key);
    expect(apiKey.prefix).toBe(parsed.prefix);
    secretA = parsed.secret;
    createdA = apiKey;
  });

  it('stores only the prefix and SHA-256 hash of the secret in Postgres', async () => {
    const stored = await prisma.apiKey.findUnique({
      where: { id: createdA.id },
    });

    expect(stored).not.toBeNull();
    expect(stored?.userId).toBe(userA.id);
    expect(stored?.name).toBe('cli');
    expect(stored?.prefix).toBe(createdA.prefix);
    expect(stored?.secretHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored?.secretHash).toBe(sha256(secretA));
    expect(stored?.secretHash).not.toBe(createdA.key);
    expect(stored?.lastUsedAt).toBeNull();
    expect(stored?.revokedAt).toBeNull();

    const keyAsHash = await prisma.apiKey.findFirst({
      where: { secretHash: createdA.key },
    });
    expect(keyAsHash).toBeNull();
  });

  it('lists keys for user A without key material', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/api-keys')
      .set('Authorization', `Bearer ${userA.accessToken}`);

    expect(response.status).toBe(200);
    publicResponseBodies.push(response.body);

    const keys = response.body.apiKeys as Array<Record<string, unknown>>;
    expect(keys).toHaveLength(1);
    expect(keys[0]).toEqual({
      id: createdA.id,
      name: 'cli',
      prefix: createdA.prefix,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: createdA.createdAt,
    });
    expect(JSON.stringify(response.body)).not.toContain(createdA.key);
    expect(JSON.stringify(response.body)).not.toContain(secretA);
    expect(JSON.stringify(response.body)).not.toContain('secretHash');
  });

  it('rejects API key management with X-API-Key so a leaked key cannot mint or revoke keys', async () => {
    const list = await request(app.getHttpServer())
      .get('/api/api-keys')
      .set('X-API-Key', createdA.key);

    expect(list.status).toBe(403);
    expectErrorEnvelope(
      list.body,
      'FORBIDDEN',
      'api key authentication is not allowed for this endpoint',
    );
    publicResponseBodies.push(list.body);

    const create = await request(app.getHttpServer())
      .post('/api/api-keys')
      .set('X-API-Key', createdA.key)
      .send({ name: 'escalated' });

    expect(create.status).toBe(403);
    expectErrorEnvelope(
      create.body,
      'FORBIDDEN',
      'api key authentication is not allowed for this endpoint',
    );
    publicResponseBodies.push(create.body);

    await expect(
      prisma.apiKey.count({ where: { userId: userA.id } }),
    ).resolves.toBe(1);
  });

  it('rejects billing mutations with X-API-Key while JWT and reads still work', async () => {
    const activeBefore = await prisma.subscription.findMany({
      where: { userId: userA.id, status: SubscriptionStatus.ACTIVE },
    });
    expect(activeBefore).toHaveLength(1);

    const activate = await request(app.getHttpServer())
      .post('/api/subscriptions')
      .set('X-API-Key', createdA.key)
      .send({ planId: 'free' });

    expect(activate.status).toBe(403);
    expectErrorEnvelope(
      activate.body,
      'FORBIDDEN',
      'api key authentication is not allowed for this endpoint',
    );
    publicResponseBodies.push(activate.body);

    const checkout = await request(app.getHttpServer())
      .post('/api/payments/checkout')
      .set('X-API-Key', createdA.key)
      .send({ planId: 'pro' });

    expect(checkout.status).toBe(403);
    expectErrorEnvelope(
      checkout.body,
      'FORBIDDEN',
      'api key authentication is not allowed for this endpoint',
    );
    publicResponseBodies.push(checkout.body);

    await expect(
      prisma.payment.count({ where: { userId: userA.id } }),
    ).resolves.toBe(0);

    const activeAfter = await prisma.subscription.findMany({
      where: { userId: userA.id, status: SubscriptionStatus.ACTIVE },
    });
    expect(activeAfter).toHaveLength(1);
    expect(activeAfter[0]?.id).toBe(activeBefore[0]?.id);
    expect(activeAfter[0]?.planId).toBe(activeBefore[0]?.planId);

    const history = await request(app.getHttpServer())
      .get('/api/subscriptions')
      .set('X-API-Key', createdA.key);

    expect(history.status).toBe(200);
    expect(Array.isArray(history.body.subscriptions)).toBe(true);
    publicResponseBodies.push(history.body);

    const payments = await request(app.getHttpServer())
      .get('/api/payments')
      .set('X-API-Key', createdA.key);

    expect(payments.status).toBe(200);
    expect(payments.body).toMatchObject({ payments: [], nextCursor: null });
    publicResponseBodies.push(payments.body);

    const jwtActivate = await request(app.getHttpServer())
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ planId: 'free' });

    expect(jwtActivate.status).toBe(200);
    expect(jwtActivate.body.subscription).toMatchObject({
      id: activeBefore[0]?.id,
      plan: expect.objectContaining({ id: 'free' }),
    });
    publicResponseBodies.push(jwtActivate.body);
  });

  it('authenticates protected reads with X-API-Key', async () => {
    const me = await request(app.getHttpServer())
      .get('/api/me')
      .set('X-API-Key', createdA.key);

    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(emailA);
    publicResponseBodies.push(me.body);

    const usage = await request(app.getHttpServer())
      .get('/api/me/usage')
      .set('X-API-Key', createdA.key);

    expect(usage.status).toBe(200);
    expect(usage.body).toMatchObject({
      planId: 'free',
      daily: expect.objectContaining({ used: expect.any(Number) }),
    });
    publicResponseBodies.push(usage.body);

    const forecast = await request(app.getHttpServer())
      .get('/api/forecast?limit=20')
      .set('X-API-Key', createdA.key);

    expect(forecast.status).toBe(200);
    expect(forecast.body.jobs).toEqual([]);
    publicResponseBodies.push(forecast.body);
  });

  it('updates lastUsedAt after successful API key authentication', async () => {
    const stored = await prisma.apiKey.findUnique({
      where: { id: createdA.id },
      select: { lastUsedAt: true },
    });

    expect(stored?.lastUsedAt).toBeInstanceOf(Date);
  });

  it('rejects malformed, unknown, and wrong-secret keys with 401', async () => {
    const wrongSecret =
      secretA === '0'.repeat(64) ? '1'.repeat(64) : '0'.repeat(64);
    const attempts = [
      'not-a-key',
      `sgk_${'0'.repeat(16)}_${'0'.repeat(64)}`,
      `sgk_${createdA.prefix}_${wrongSecret}`,
    ];

    for (const key of attempts) {
      const response = await request(app.getHttpServer())
        .get('/api/me')
        .set('X-API-Key', key);

      expect(response.status).toBe(401);
      expectErrorEnvelope(
        response.body,
        'UNAUTHORIZED',
        'authentication required',
      );
      publicResponseBodies.push(response.body);
    }
  });

  it('enforces ownership on list and revoke', async () => {
    const createB = await request(app.getHttpServer())
      .post('/api/api-keys')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ name: 'b-key' });

    expect(createB.status).toBe(201);
    createdB = createB.body.apiKey as CreatedKey;
    secretB = parseKey(createdB.key).secret;

    const listB = await request(app.getHttpServer())
      .get('/api/api-keys')
      .set('Authorization', `Bearer ${userB.accessToken}`);

    expect(listB.status).toBe(200);
    publicResponseBodies.push(listB.body);
    const keysB = listB.body.apiKeys as Array<Record<string, unknown>>;
    expect(keysB).toHaveLength(1);
    expect(keysB[0]?.id).toBe(createdB.id);
    expect(JSON.stringify(listB.body)).not.toContain(createdA.key);

    const revokeForeign = await request(app.getHttpServer())
      .delete(`/api/api-keys/${createdA.id}`)
      .set('Authorization', `Bearer ${userB.accessToken}`);

    expect(revokeForeign.status).toBe(404);
    expectErrorEnvelope(revokeForeign.body, 'NOT_FOUND', 'api key not found');
    publicResponseBodies.push(revokeForeign.body);

    const stillActive = await prisma.apiKey.findUnique({
      where: { id: createdA.id },
      select: { revokedAt: true },
    });
    expect(stillActive?.revokedAt).toBeNull();
  });

  it('rejects a request that sends both Authorization and X-API-Key', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/me')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('X-API-Key', createdA.key);

    expect(response.status).toBe(401);
    expectErrorEnvelope(
      response.body,
      'UNAUTHORIZED',
      'authentication required',
    );
    publicResponseBodies.push(response.body);
  });

  it('rejects a protected request with no credentials', async () => {
    const response = await request(app.getHttpServer()).get('/api/me');

    expect(response.status).toBe(401);
    expectErrorEnvelope(
      response.body,
      'UNAUTHORIZED',
      'authentication required',
    );
    publicResponseBodies.push(response.body);
  });

  it('keeps public routes accessible with an invalid API key', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/plans')
      .set('X-API-Key', 'invalid');

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body.plans)).toBe(true);
    publicResponseBodies.push(response.body);
  });

  it('revokes a key with JWT, rejects later use, and stays idempotent', async () => {
    const revoke = await request(app.getHttpServer())
      .delete(`/api/api-keys/${createdA.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`);

    expect(revoke.status).toBe(204);
    expect(revoke.text).toBe('');

    const reuse = await request(app.getHttpServer())
      .get('/api/me/usage')
      .set('X-API-Key', createdA.key);

    expect(reuse.status).toBe(401);
    expectErrorEnvelope(reuse.body, 'UNAUTHORIZED', 'authentication required');
    publicResponseBodies.push(reuse.body);

    const list = await request(app.getHttpServer())
      .get('/api/api-keys')
      .set('Authorization', `Bearer ${userA.accessToken}`);

    expect(list.status).toBe(200);
    publicResponseBodies.push(list.body);
    const keys = list.body.apiKeys as Array<Record<string, unknown>>;
    const revoked = keys.find((item) => item.id === createdA.id);
    expect(revoked).toMatchObject({
      id: createdA.id,
      prefix: createdA.prefix,
      revokedAt: expect.any(String),
      lastUsedAt: expect.any(String),
    });
    expect(new Date(revoked?.revokedAt as string).toISOString()).toBe(
      revoked?.revokedAt,
    );

    const revokeAgain = await request(app.getHttpServer())
      .delete(`/api/api-keys/${createdA.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`);

    expect(revokeAgain.status).toBe(204);
  });

  it('password reset revokes the owner keys only, and a new key can be minted afterwards', async () => {
    const freshA = await request(app.getHttpServer())
      .post('/api/api-keys')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ name: 'a-before-b-reset' });

    expect(freshA.status).toBe(201);
    const freshAKey = freshA.body.apiKey.key as string;

    const forgot = await request(app.getHttpServer())
      .post('/api/auth/password/forgot')
      .send({ email: userB.email });

    expect(forgot.status).toBe(202);

    const token = await findMailToken(userB.email, 'reset-password');

    // A concurrent forgot request can leave a second live reset row; the
    // reset transaction must burn it too.
    const extraToken = `extra-reset-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 10)}`;
    await prisma.authToken.create({
      data: {
        userId: userB.id,
        purpose: AuthTokenPurpose.PASSWORD_RESET,
        tokenHash: hashAuthToken(extraToken),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const reset = await request(app.getHttpServer())
      .post('/api/auth/password/reset')
      .send({ token, newPassword: NEW_PASSWORD });

    expect(reset.status).toBe(204);

    const oldKey = await request(app.getHttpServer())
      .get('/api/me')
      .set('X-API-Key', createdB.key);

    expect(oldKey.status).toBe(401);

    const otherUserKey = await request(app.getHttpServer())
      .get('/api/me')
      .set('X-API-Key', freshAKey);

    expect(otherUserKey.status).toBe(200);

    const extraReuse = await request(app.getHttpServer())
      .post('/api/auth/password/reset')
      .send({ token: extraToken, newPassword: 'AnotherPassword789!' });

    expect(extraReuse.status).toBe(400);

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: userB.email, password: NEW_PASSWORD });

    expect(login.status).toBe(200);

    const minted = await request(app.getHttpServer())
      .post('/api/api-keys')
      .set('Authorization', `Bearer ${login.body.accessToken as string}`)
      .send({ name: 'b-after-reset' });

    expect(minted.status).toBe(201);

    const mintedAuth = await request(app.getHttpServer())
      .get('/api/me')
      .set('X-API-Key', minted.body.apiKey.key as string);

    expect(mintedAuth.status).toBe(200);

    const storedB = await prisma.apiKey.findUnique({
      where: { id: createdB.id },
      select: { revokedAt: true },
    });
    expect(storedB?.revokedAt).toBeInstanceOf(Date);
  });

  it('rejects a non-UUID key id with 400 before touching the database', async () => {
    const response = await request(app.getHttpServer())
      .delete('/api/api-keys/not-a-uuid')
      .set('Authorization', `Bearer ${userA.accessToken}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REQUEST');
  });

  it('never exposes key material or hashes in responses or logs', () => {
    const serialized = JSON.stringify(publicResponseBodies);

    for (const sensitive of [createdA.key, secretA, createdB.key, secretB]) {
      expect(serialized).not.toContain(sensitive);
    }

    expect(serialized).not.toContain('secretHash');
    expect(serialized).not.toContain('secret_hash');

    const logText = logLines.join('\n');

    for (const sensitive of [createdA.key, secretA, createdB.key, secretB]) {
      expect(logText).not.toContain(sensitive);
    }

    expect(logText).not.toContain('secretHash');
    expect(logText).not.toContain('secret_hash');
  });
});
