import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/**
 * Registers the OpenAPI document and Swagger UI.
 *
 * The Nest global prefix is `/api`, so the document contains `/api/...` paths
 * and the UI is served at `/api/docs` with JSON at `/api/docs-json`. This
 * function is only called when ENABLE_SWAGGER=true; keep it exported so tests
 * can register docs against the same app factory.
 */
export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Signalo API')
    .setDescription(
      'SaaS API v1 for forecast jobs, usage, plans, Zarinpal payments and API keys',
    )
    .setVersion('1.0.0')
    .addServer('/')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'bearer',
    )
    .addApiKey({ type: 'apiKey', in: 'header', name: 'X-API-Key' }, 'api-key')
    // Third argument is the security-scheme name referenced by
    // ApiCookieAuth('refresh-cookie'); the cookie itself is signalo_refresh.
    .addCookieAuth(
      'signalo_refresh',
      {
        type: 'apiKey',
        in: 'cookie',
        name: 'signalo_refresh',
      },
      'refresh-cookie',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config, {
    operationIdFactory: (controller, method) => `${controller}_${method}`,
  });

  SwaggerModule.setup('api/docs', app, document, {
    jsonDocumentUrl: 'api/docs-json',
    customSiteTitle: 'Signalo API Docs',
    swaggerOptions: { persistAuthorization: true },
  });
}
