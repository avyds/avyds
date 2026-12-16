import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';
import { setupSwagger } from '../src/swagger';

process.env.ENABLE_SWAGGER = 'true';

interface OpenApiSchema {
  type?: string;
  format?: string;
  enum?: string[];
  items?: OpenApiSchema;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  default?: unknown;
  required?: string[];
  properties?: Record<string, OpenApiSchema>;
  example?: Record<string, any>;
}

interface OpenApiExample {
  summary?: string;
  value?: Record<string, any>;
}

interface OpenApiContent {
  schema?: OpenApiSchema;
  example?: Record<string, any>;
  examples?: Record<string, OpenApiExample>;
}

interface OpenApiResponse {
  description?: string;
  content?: Record<string, OpenApiContent>;
}

interface OpenApiParameter {
  name: string;
  in: string;
  required?: boolean;
  example?: unknown;
  schema?: OpenApiSchema;
}

interface OpenApiOperation {
  operationId?: string;
  security?: Array<Record<string, string[]>>;
  parameters?: OpenApiParameter[];
  responses: Record<string, OpenApiResponse>;
}

interface OpenApiDocument {
  info: { title: string; description: string; version: string };
  paths: Record<string, Record<string, OpenApiOperation>>;
  components: {
    schemas: Record<string, OpenApiSchema>;
    securitySchemes: Record<string, Record<string, unknown>>;
  };
}

interface ContractSchema {
  required: string[];
  properties: Record<string, OpenApiSchema>;
}

interface PrismaMock {
  $queryRaw: jest.Mock;
}

interface RedisMock {
  ping: jest.Mock;
}

function responseExample(
  operation: OpenApiOperation,
  status: string,
): Record<string, any> | undefined {
  const content = operation.responses[status]?.content?.['application/json'];
  const namedExample = content?.examples
    ? Object.values(content.examples)[0]?.value
    : undefined;

  return namedExample ?? content?.example ?? content?.schema?.example;
}

function hasSecurity(operation: OpenApiOperation, scheme: string): boolean {
  return (operation.security ?? []).some((requirement) =>
    Object.keys(requirement).includes(scheme),
  );
}

function findForecastRequestSchema(
  schemas: Record<string, OpenApiSchema>,
): OpenApiSchema {
  const direct = schemas['CreateForecastDto'];

  if (direct?.properties?.market && direct.properties.analysis) {
    return direct;
  }

  const match = Object.values(schemas).find(
    (schema) =>
      schema.properties?.market &&
      schema.properties?.symbol &&
      schema.properties?.analysis &&
      schema.properties?.candles,
  );

  if (!match) {
    throw new Error('CreateForecastDto schema not found in OpenAPI document');
  }

  return match;
}

describe('OpenAPI document (e2e)', () => {
  let app: INestApplication;
  let document: OpenApiDocument;
  let contract: ContractSchema;

  beforeAll(async () => {
    // AppModule validates env when it is imported, so the flag must be set
    // before the dynamic import (the shared setup file defaults it to false).
    process.env.ENABLE_SWAGGER = 'true';
    const { AppModule } = await import('../src/app.module');

    const prisma: PrismaMock = {
      $queryRaw: jest.fn().mockResolvedValue([{ result: 1 }]),
    };
    const redis: RedisMock = {
      ping: jest.fn().mockResolvedValue('PONG'),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(RedisService)
      .useValue(redis)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    app.useLogger(false);

    const config = app.get(ConfigService);
    expect(config.getOrThrow<boolean>('ENABLE_SWAGGER')).toBe(true);

    setupSwagger(app);
    await app.init();

    const response = await request(app.getHttpServer()).get('/api/docs-json');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/application\/json/);
    document = response.body as OpenApiDocument;

    contract = JSON.parse(
      readFileSync(
        join(
          __dirname,
          '..',
          '..',
          '..',
          'contracts',
          'v1',
          'forecast-request.schema.json',
        ),
        'utf8',
      ),
    ) as ContractSchema;
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves Swagger UI at /api/docs', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/text\/html/);
    expect(response.text).toContain('Signalo API Docs');
  });

  it('publishes the expected title, version and description', () => {
    expect(document.info.title).toBe('Signalo API');
    expect(document.info.version).toBe('1.0.0');
    expect(document.info.description).toContain('SaaS API v1');
  });

  it('defines bearer, api-key and refresh-cookie security schemes', () => {
    expect(document.components.securitySchemes['bearer']).toMatchObject({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });
    expect(document.components.securitySchemes['api-key']).toMatchObject({
      type: 'apiKey',
      in: 'header',
      name: 'X-API-Key',
    });
    expect(document.components.securitySchemes['refresh-cookie']).toMatchObject(
      {
        type: 'apiKey',
        in: 'cookie',
        name: 'signalo_refresh',
      },
    );
  });

  it('documents every public API path and no internal routes', () => {
    const paths = Object.keys(document.paths);

    expect(paths).toEqual(
      expect.arrayContaining([
        '/api/auth/register',
        '/api/auth/login',
        '/api/auth/refresh',
        '/api/auth/logout',
        '/api/me',
        '/api/me/usage',
        '/api/plans',
        '/api/subscriptions',
        '/api/payments/checkout',
        '/api/payments/callback',
        '/api/payments/{paymentId}',
        '/api/forecast',
        '/api/forecast/{jobId}',
        '/api/api-keys',
        '/api/api-keys/{id}',
        '/api/health',
        '/api/health/ready',
      ]),
    );

    expect(paths.some((path) => path.includes('test-only'))).toBe(false);
    expect(paths.some((path) => path.includes('/docs'))).toBe(false);
  });

  it('marks forecast operations as bearer or api-key', () => {
    expect(hasSecurity(document.paths['/api/forecast'].get, 'bearer')).toBe(
      true,
    );
    expect(hasSecurity(document.paths['/api/forecast'].get, 'api-key')).toBe(
      true,
    );
    expect(hasSecurity(document.paths['/api/forecast'].post, 'bearer')).toBe(
      true,
    );
    expect(hasSecurity(document.paths['/api/forecast'].post, 'api-key')).toBe(
      true,
    );
  });

  it('allows bearer or api-key on user-scoped read endpoints', () => {
    for (const path of [
      '/api/me/usage',
      '/api/payments',
      '/api/payments/{paymentId}',
    ]) {
      for (const operation of Object.values(document.paths[path])) {
        expect(hasSecurity(operation, 'bearer')).toBe(true);
        expect(hasSecurity(operation, 'api-key')).toBe(true);
      }
    }

    expect(hasSecurity(document.paths['/api/me'].get, 'bearer')).toBe(true);
    expect(hasSecurity(document.paths['/api/me'].get, 'api-key')).toBe(true);
    expect(hasSecurity(document.paths['/api/me'].patch, 'bearer')).toBe(true);
    expect(hasSecurity(document.paths['/api/me'].patch, 'api-key')).toBe(false);

    expect(
      hasSecurity(document.paths['/api/subscriptions'].get, 'bearer'),
    ).toBe(true);
    expect(
      hasSecurity(document.paths['/api/subscriptions'].get, 'api-key'),
    ).toBe(true);
  });

  it('restricts subscription activation and checkout to bearer JWT', () => {
    const activate = document.paths['/api/subscriptions'].post;
    expect(hasSecurity(activate, 'bearer')).toBe(true);
    expect(hasSecurity(activate, 'api-key')).toBe(false);

    const checkout = document.paths['/api/payments/checkout'].post;
    expect(hasSecurity(checkout, 'bearer')).toBe(true);
    expect(hasSecurity(checkout, 'api-key')).toBe(false);
  });

  it('documents the admin surface as bearer-JWT only', () => {
    const adminPaths = Object.keys(document.paths).filter((path) =>
      path.startsWith('/api/admin/'),
    );

    expect(adminPaths.length).toBeGreaterThan(0);

    for (const path of adminPaths) {
      for (const operation of Object.values(document.paths[path])) {
        expect(hasSecurity(operation, 'bearer')).toBe(true);
        expect(hasSecurity(operation, 'api-key')).toBe(false);
      }
    }
  });

  it('keeps the Zarinpal callback public', () => {
    for (const operation of Object.values(
      document.paths['/api/payments/callback'],
    )) {
      expect(operation.security).toBeUndefined();
    }
  });

  it('documents the limit query default and the job id uuid format', () => {
    const limit = document.paths['/api/forecast'].get.parameters?.find(
      (parameter) => parameter.name === 'limit' && parameter.in === 'query',
    );
    expect(limit).toMatchObject({
      required: false,
      schema: {
        type: 'integer',
        minimum: 1,
        maximum: 50,
        default: 20,
        example: 20,
      },
    });

    const jobId = document.paths['/api/forecast/{jobId}'].get.parameters?.find(
      (parameter) => parameter.name === 'jobId' && parameter.in === 'path',
    );
    expect(jobId).toMatchObject({
      required: true,
      schema: { type: 'string', format: 'uuid' },
    });
  });

  it('restricts API key management to bearer JWT', () => {
    for (const operation of Object.values(document.paths['/api/api-keys'])) {
      expect(hasSecurity(operation, 'bearer')).toBe(true);
      expect(hasSecurity(operation, 'api-key')).toBe(false);
    }

    for (const operation of Object.values(
      document.paths['/api/api-keys/{id}'],
    )) {
      expect(hasSecurity(operation, 'bearer')).toBe(true);
      expect(hasSecurity(operation, 'api-key')).toBe(false);
    }
  });

  it('keeps public endpoints free of security requirements', () => {
    for (const operation of Object.values(document.paths['/api/plans'])) {
      expect(operation.security).toBeUndefined();
    }

    for (const operation of Object.values(document.paths['/api/health'])) {
      expect(operation.security).toBeUndefined();
    }

    for (const path of ['/api/auth/register', '/api/auth/login']) {
      for (const operation of Object.values(document.paths[path])) {
        expect(operation.security).toBeUndefined();
      }
    }
  });

  it('uses the refresh cookie scheme only for refresh and logout', () => {
    for (const path of ['/api/auth/refresh', '/api/auth/logout']) {
      const operation = document.paths[path].post;

      expect(hasSecurity(operation, 'refresh-cookie')).toBe(true);
      expect(hasSecurity(operation, 'bearer')).toBe(false);
      expect(hasSecurity(operation, 'api-key')).toBe(false);
    }
  });

  it('includes auth, forecast and error examples', () => {
    const registerExample = responseExample(
      document.paths['/api/auth/register'].post,
      '201',
    );
    expect(registerExample).toMatchObject({
      user: {
        email: 'user@example.com',
        id: expect.any(String),
        createdAt: expect.any(String),
      },
      accessToken: '<access-token>',
    });

    // Issue #38: the no-session branch is documented next to the session one.
    const registerExamples =
      document.paths['/api/auth/register'].post.responses['201']?.content?.[
        'application/json'
      ]?.examples;
    expect(Object.keys(registerExamples ?? {})).toEqual([
      'session',
      'verificationRequired',
    ]);
    expect(registerExamples?.verificationRequired?.value).toMatchObject({
      user: { email: 'user@example.com' },
      requiresEmailVerification: true,
    });
    expect(registerExamples?.verificationRequired?.value).not.toHaveProperty(
      'accessToken',
    );

    const forecastExample = responseExample(
      document.paths['/api/forecast'].post,
      '202',
    );
    expect(forecastExample).toMatchObject({
      jobId: expect.any(String),
      status: 'QUEUED',
      pollAfterMs: 1500,
    });

    const errorExample = responseExample(
      document.paths['/api/forecast'].post,
      '429',
    );
    expect(errorExample).toMatchObject({
      error: {
        code: expect.any(String),
        message: expect.any(String),
        requestId: expect.any(String),
      },
    });
    expect(JSON.stringify(errorExample)).not.toMatch(
      /stack|authorization|api[_-]?key|token|cookie/i,
    );
  });

  it('returns the API key exactly once and never documents the hash', () => {
    const operation = document.paths['/api/api-keys'].post;
    const createExample = responseExample(operation, '201');
    expect(operation.responses['201']?.description).toMatch(/only once/i);
    expect(createExample?.apiKey).toMatchObject({
      id: expect.any(String),
      name: 'cli',
      prefix: expect.any(String),
      key: expect.stringContaining('sgk_'),
      createdAt: expect.any(String),
    });

    const listExample = responseExample(
      document.paths['/api/api-keys'].get,
      '200',
    );
    const listItem = (listExample?.apiKeys as unknown[] | undefined)?.[0];
    expect(listItem).toBeDefined();
    expect(Object.keys(listItem as Record<string, unknown>)).not.toEqual(
      expect.arrayContaining(['key', 'secret', 'hash', 'secretHash']),
    );
  });

  it('does not expose server configuration or real credentials', () => {
    const spec = JSON.stringify(document);

    expect(spec).not.toContain('JWT_ACCESS_SECRET');
    expect(spec).not.toContain('DATABASE_URL');
    expect(spec).not.toContain('REDIS_URL');
    expect(spec).not.toMatch(/sgk_[a-f0-9]{16}_[a-f0-9]{64}/);
  });

  it('keeps forecast request schema aligned with contracts/v1', () => {
    const schema = findForecastRequestSchema(document.components.schemas);
    const properties = schema.properties ?? {};
    const contractProperties = contract.properties;

    expect([...(schema.required ?? [])].sort()).toEqual(
      [...contract.required].sort(),
    );

    expect(properties.market?.enum).toEqual(contractProperties.market.enum);
    expect(properties.symbol?.minLength).toBe(
      contractProperties.symbol.minLength,
    );
    expect(properties.symbol?.maxLength).toBe(
      contractProperties.symbol.maxLength,
    );
    expect(properties.symbol?.pattern).toBe(contractProperties.symbol.pattern);
    expect(properties.timeframe?.enum).toEqual(
      contractProperties.timeframe.enum,
    );

    const analysis = properties.analysis;
    const contractAnalysis = contractProperties.analysis;
    expect(analysis?.type).toBe('array');
    expect(analysis?.items?.enum).toEqual(contractAnalysis.items?.enum);
    expect(analysis?.minItems).toBe(contractAnalysis.minItems);
    expect(analysis?.maxItems).toBe(contractAnalysis.maxItems);
    expect(analysis?.uniqueItems).toBe(contractAnalysis.uniqueItems);

    const method = properties.method;
    const contractMethod = contractProperties.method;
    expect(method?.type).toBe('array');
    expect(method?.items?.enum).toEqual(contractMethod.items?.enum);
    expect(method?.minItems).toBe(contractMethod.minItems);
    expect(method?.maxItems).toBe(contractMethod.maxItems);
    expect(method?.uniqueItems).toBe(contractMethod.uniqueItems);

    expect(properties.candles?.type).toBe(contractProperties.candles.type);
    expect(properties.candles?.minimum).toBe(
      contractProperties.candles.minimum,
    );
    expect(properties.candles?.maximum).toBe(
      contractProperties.candles.maximum,
    );

    expect(properties.session?.enum).toEqual(contractProperties.session.enum);
    expect(properties.session?.default).toBe(
      contractProperties.session.default,
    );
    expect(schema.required).not.toContain('session');
  });
});
