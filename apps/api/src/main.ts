import 'source-map-support/register';
import { Logger, type LogLevel as NestLogLevel } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import type { LogLevel } from './config/env.validation';
import { setupSwagger } from './swagger';

const NEST_LOG_LEVELS: Readonly<Record<LogLevel, readonly NestLogLevel[]>> = {
  error: ['error'],
  warn: ['error', 'warn'],
  log: ['error', 'warn', 'log'],
  debug: ['error', 'warn', 'log', 'debug'],
  verbose: ['error', 'warn', 'log', 'debug', 'verbose'],
};

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  const port = config.getOrThrow<number>('PORT');
  const nodeEnv = config.getOrThrow<string>('NODE_ENV');
  const logLevel = config.getOrThrow<LogLevel>('LOG_LEVEL');

  app.useLogger([...NEST_LOG_LEVELS[logLevel]]);
  configureApp(app);

  if (config.getOrThrow<boolean>('ENABLE_SWAGGER')) {
    setupSwagger(app);
  }

  app.enableShutdownHooks();

  await app.listen(port, '0.0.0.0');

  new Logger('Bootstrap').log(
    `API listening on 0.0.0.0:${port} (NODE_ENV=${nodeEnv})`,
  );
}

void bootstrap().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'unknown error';
  new Logger('Bootstrap').error(`API startup failed: ${message}`);
  process.exit(1);
});
