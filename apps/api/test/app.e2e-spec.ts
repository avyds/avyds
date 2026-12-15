import {
  Body,
  Controller,
  INestApplication,
  Module,
  Post,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IsNotEmpty, IsString } from 'class-validator';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { Public } from '../src/modules/auth/decorators/public.decorator';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';

process.env.ENABLE_SWAGGER = 'false';

class EchoDto {
  @IsString()
  @IsNotEmpty()
  name!: string;
}

@Controller('test-only')
@Public()
class TestOnlyController {
  @Post()
  echo(@Body() dto: EchoDto): { name: string } {
    return { name: dto.name };
  }
}

@Module({
  controllers: [TestOnlyController],
})
class TestOnlyModule {}

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface PrismaMock {
  $queryRaw: jest.Mock;
}

interface RedisMock {
  ping: jest.Mock;
}

describe('Signalo API (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaMock;
  let redis: RedisMock;

  beforeAll(async () => {
    prisma = {
      $queryRaw: jest.fn().mockResolvedValue([{ result: 1 }]),
    };
    redis = {
      ping: jest.fn().mockResolvedValue('PONG'),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, TestOnlyModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(RedisService)
      .useValue(redis)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    app.useLogger(false);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('does not serve OpenAPI routes when ENABLE_SWAGGER is false', async () => {
    const docs = await request(app.getHttpServer()).get('/api/docs');
    const docsJson = await request(app.getHttpServer()).get('/api/docs-json');

    expect(docs.status).toBe(404);
    expect(docsJson.status).toBe(404);
    expect(docs.body.error.code).toBe('NOT_FOUND');
    expect(docsJson.body.error.code).toBe('NOT_FOUND');
  });

  it('GET /api/health returns ok and a request id', async () => {
    const response = await request(app.getHttpServer()).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(response.headers['x-request-id']).toMatch(UUID_V4_PATTERN);
  });

  it('GET /api/health/ready returns ready when dependencies are healthy', async () => {
    const response = await request(app.getHttpServer()).get(
      '/api/health/ready',
    );

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'ready',
      checks: { database: 'ok', redis: 'ok' },
    });
    expect(prisma.$queryRaw).toHaveBeenCalled();
    expect(redis.ping).toHaveBeenCalled();
  });

  it('GET /api/health/ready returns 503 without error details when a dependency is down', async () => {
    redis.ping.mockRejectedValueOnce(new Error('redis secret connection'));

    const response = await request(app.getHttpServer()).get(
      '/api/health/ready',
    );

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      status: 'not_ready',
      checks: { database: 'ok', redis: 'down' },
    });
    expect(JSON.stringify(response.body)).not.toContain('secret');
  });

  it('unknown routes return the NOT_FOUND error envelope', async () => {
    const response = await request(app.getHttpServer()).get(
      '/api/does-not-exist',
    );

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: expect.any(String),
        requestId: response.headers['x-request-id'],
      },
    });
    expect(response.headers['x-request-id']).toMatch(UUID_V4_PATTERN);
  });

  it('rejects unknown fields and returns validation details', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/test-only')
      .send({ name: '', unexpected: true });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REQUEST');
    expect(response.body.error.message).toBe('validation failed');
    expect(response.body.error.requestId).toBe(
      response.headers['x-request-id'],
    );
    expect(Array.isArray(response.body.error.details.validation)).toBe(true);
    expect(response.body.error.details.validation.length).toBeGreaterThan(0);

    for (const message of response.body.error.details.validation) {
      expect(typeof message).toBe('string');
      expect(message.length).toBeGreaterThan(0);
    }
  });

  it('accepts a valid payload on the test-only route', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/test-only')
      .send({ name: 'signalo' });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ name: 'signalo' });
  });

  it('preserves a valid x-request-id header', async () => {
    const requestId = 'client-request-123.test:abc';

    const response = await request(app.getHttpServer())
      .get('/api/health')
      .set('x-request-id', requestId);

    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toBe(requestId);
  });

  it('replaces an invalid x-request-id header', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/health')
      .set('x-request-id', 'invalid request id');

    expect(response.headers['x-request-id']).toMatch(UUID_V4_PATTERN);
  });

  it('does not enable CORS', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/health')
      .set('Origin', 'https://untrusted.example');

    expect(response.status).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('applies helmet security headers', async () => {
    const response = await request(app.getHttpServer()).get('/api/health');

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });
});
