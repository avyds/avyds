import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { REFRESH_TOKEN_COOKIE } from '../src/modules/auth/auth.constants';
import { RedisService } from '../src/infra/redis/redis.service';

describe('Security hardening (e2e, real Postgres)', () => {
  let app: INestApplication;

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
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('prevents caching of API responses, including authentication failures', async () => {
    const health = await request(app.getHttpServer()).get('/api/health');

    expect(health.status).toBe(200);
    expect(health.headers['cache-control']).toBe('no-store');

    const unauthorized = await request(app.getHttpServer()).get('/api/me');

    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers['cache-control']).toBe('no-store');
  });

  it('returns a safe error envelope for malformed JSON', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');

    expect(response.status).toBe(400);
    expect(response.body.error).toMatchObject({
      code: 'INVALID_REQUEST',
      message: expect.any(String),
      requestId: response.headers['x-request-id'],
    });
    expect(response.body.error.requestId).toEqual(expect.any(String));

    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain('SyntaxError');
    expect(serialized).not.toContain('stack');
    expect(serialized).not.toContain('at ');
  });

  it('rejects wrong JSON field types with a validation envelope', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 123, password: { nested: true } });

    expect(response.status).toBe(400);
    expect(response.body.error).toMatchObject({
      code: 'INVALID_REQUEST',
      message: 'validation failed',
      requestId: response.headers['x-request-id'],
    });
    expect(Array.isArray(response.body.error.details.validation)).toBe(true);
    expect(JSON.stringify(response.body)).not.toContain('stack');
  });

  it('does not authorize state-changing calls with the refresh cookie alone', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/forecast')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE}=not-an-access-token`)
      .send({
        market: 'crypto',
        symbol: 'BTCUSDT',
        timeframe: '4h',
        analysis: ['technical'],
        method: ['ml'],
        candles: 500,
      });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(response.body.error.requestId).toBe(
      response.headers['x-request-id'],
    );
  });

  it('accepts credentials only from authentication headers, not query strings', async () => {
    const response = await request(app.getHttpServer()).get(
      '/api/me?access_token=query-token&api_key=query-key',
    );

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });
});
