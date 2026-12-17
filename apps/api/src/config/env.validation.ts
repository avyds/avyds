const NODE_ENV_VALUES = ['development', 'test', 'production'] as const;
const LOG_LEVEL_VALUES = ['error', 'warn', 'log', 'debug', 'verbose'] as const;
const BILLING_MODE_VALUES = ['disabled', 'manual', 'zarinpal'] as const;
const MAIL_MODE_VALUES = ['disabled', 'log', 'smtp'] as const;

export type NodeEnv = (typeof NODE_ENV_VALUES)[number];
export type LogLevel = (typeof LOG_LEVEL_VALUES)[number];
export type BillingMode = (typeof BILLING_MODE_VALUES)[number];
export type MailMode = (typeof MAIL_MODE_VALUES)[number];

const DEFAULT_NODE_ENV: NodeEnv = 'development';
const DEFAULT_PORT = 3001;
const DEFAULT_LOG_LEVEL: LogLevel = 'log';
const DEFAULT_JWT_ACCESS_TTL_SECONDS = 900;
const DEFAULT_REFRESH_TOKEN_TTL_DAYS = 30;
// Concurrent refresh requests may present the same rotated cookie; a replay
// of a revoked token inside this window is not treated as theft.
const DEFAULT_REFRESH_TOKEN_REUSE_GRACE_SECONDS = 10;
const DEFAULT_BILLING_MODE: BillingMode = 'disabled';
const DEFAULT_ZARINPAL_SANDBOX = true;
const DEFAULT_ZARINPAL_CALLBACK_URL =
  'http://localhost:3001/api/payments/callback';
const DEFAULT_WEB_PUBLIC_URL = 'http://localhost:3000';
const DEFAULT_FORECAST_JOBS_STREAM = 'forecast:jobs';
const DEFAULT_FORECAST_POLL_AFTER_MS = 1500;
const DEFAULT_FORECAST_PUBLISH_GRACE_SECONDS = 5;
const DEFAULT_FORECAST_JOB_TIMEOUT_SECONDS = 900;
const DEFAULT_FORECAST_SWEEPER_ENABLED = true;
const DEFAULT_FORECAST_RESULTS_STREAM = 'forecast:results';
const DEFAULT_FORECAST_DLQ_STREAM = 'forecast:dlq';
const DEFAULT_FORECAST_RESULTS_CONSUMER_GROUP = 'forecast-api';
const DEFAULT_FORECAST_RESULTS_CONSUMER_ENABLED = true;
const DEFAULT_FORECAST_RESULTS_BLOCK_MS = 5000;
const DEFAULT_FORECAST_RESULTS_CLAIM_IDLE_MS = 60000;
const DEFAULT_FORECAST_MAX_RESULT_BYTES = 524288;
const DEFAULT_FORECAST_RETRY_ENABLED = true;
const DEFAULT_FORECAST_MAX_ATTEMPTS = 3;
const DEFAULT_FORECAST_RETRY_BASE_SECONDS = 5;
const DEFAULT_FORECAST_RETRY_MAX_SECONDS = 300;
const DEFAULT_FORECAST_RESULTS_TRIM_ENABLED = true;
const DEFAULT_FORECAST_RESULTS_TRIM_EVERY = 100;
const DEFAULT_FORECAST_DLQ_MAXLEN = 10000;
const FORECAST_DLQ_MAXLEN_LIMIT = 10_000_000;
const DEFAULT_FORECAST_RETENTION_ENABLED = true;
const DEFAULT_FORECAST_RETENTION_DAYS = 30;
const DEFAULT_FORECAST_RETENTION_BATCH_SIZE = 500;
const DEFAULT_FORECAST_RETENTION_MAX_BATCHES = 20;
const DEFAULT_AUTH_RETENTION_ENABLED = true;
const DEFAULT_AUTH_RETENTION_BATCH_SIZE = 500;
const DEFAULT_AUTH_RETENTION_MAX_BATCHES = 20;
const DEFAULT_PAYMENTS_RECONCILE_ENABLED = true;
const DEFAULT_PAYMENTS_RECONCILE_INTERVAL_SECONDS = 300;
const DEFAULT_PAYMENTS_RECONCILE_BATCH_SIZE = 50;
const DEFAULT_PAYMENTS_RECONCILE_MAX_BATCHES = 4;
const DEFAULT_PAYMENTS_RECONCILE_MIN_AGE_SECONDS = 60;
const DEFAULT_PAYMENTS_RECONCILE_RETRY_BASE_SECONDS = 30;
const DEFAULT_PAYMENTS_RECONCILE_RETRY_MAX_SECONDS = 3600;
const DEFAULT_PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS = 5;
// 30d equals the default REFRESH_TOKEN_TTL_DAYS: a revoked refresh token is
// retained for at least its full would-be validity window after revocation,
// so future reuse detection (#34) can spot replay of a rotated token.
const DEFAULT_REFRESH_TOKEN_RETENTION_DAYS = 30;
// Readiness probe cache (#68): Compose probes every 10s, so a 5s TTL still
// gives a fresh check on each probe while collapsing request bursts.
const DEFAULT_HEALTH_READY_CACHE_TTL_MS = 5000;
const DEFAULT_THROTTLE_ENABLED = true;
const DEFAULT_ENABLE_SWAGGER = false;
const DEFAULT_MAIL_MODE: MailMode = 'disabled';
const DEFAULT_MAIL_FROM = 'no-reply@signalo.local';
const DEFAULT_MAIL_OUTBOX_DIR = 'data/mail-outbox';
const DEFAULT_SMTP_PORT = 587;
const DEFAULT_SMTP_SECURE = false;
const DEFAULT_EMAIL_VERIFICATION_TTL_MINUTES = 1440;
const DEFAULT_EMAIL_CHANGE_TTL_MINUTES = 60;
const DEFAULT_PASSWORD_RESET_TTL_MINUTES = 60;
const DEFAULT_REQUIRE_VERIFIED_EMAIL = false;

const JWT_ACCESS_SECRET_MIN_LENGTH = 32;
const FORECAST_STREAM_MAX_LENGTH = 128;

export interface EnvConfig {
  NODE_ENV: NodeEnv;
  PORT: number;
  DATABASE_URL: string;
  REDIS_URL: string;
  LOG_LEVEL: LogLevel;
  JWT_ACCESS_SECRET: string;
  JWT_ACCESS_TTL_SECONDS: number;
  REFRESH_TOKEN_TTL_DAYS: number;
  REFRESH_TOKEN_REUSE_GRACE_SECONDS: number;
  BILLING_MODE: BillingMode;
  ZARINPAL_MERCHANT_ID: string;
  ZARINPAL_SANDBOX: boolean;
  ZARINPAL_CALLBACK_URL: string;
  WEB_PUBLIC_URL: string;
  FORECAST_JOBS_STREAM: string;
  FORECAST_POLL_AFTER_MS: number;
  FORECAST_PUBLISH_GRACE_SECONDS: number;
  FORECAST_JOB_TIMEOUT_SECONDS: number;
  FORECAST_SWEEPER_ENABLED: boolean;
  FORECAST_RESULTS_STREAM: string;
  FORECAST_DLQ_STREAM: string;
  FORECAST_RESULTS_CONSUMER_GROUP: string;
  FORECAST_RESULTS_CONSUMER_NAME: string;
  FORECAST_RESULTS_CONSUMER_ENABLED: boolean;
  FORECAST_RESULTS_BLOCK_MS: number;
  FORECAST_RESULTS_CLAIM_IDLE_MS: number;
  FORECAST_MAX_RESULT_BYTES: number;
  FORECAST_RETRY_ENABLED: boolean;
  FORECAST_MAX_ATTEMPTS: number;
  FORECAST_RETRY_BASE_SECONDS: number;
  FORECAST_RETRY_MAX_SECONDS: number;
  FORECAST_RESULTS_TRIM_ENABLED: boolean;
  FORECAST_RESULTS_TRIM_EVERY: number;
  FORECAST_DLQ_MAXLEN: number;
  FORECAST_DLQ_ALERT_AT: number;
  FORECAST_RETENTION_ENABLED: boolean;
  FORECAST_RETENTION_DAYS: number;
  FORECAST_RETENTION_BATCH_SIZE: number;
  FORECAST_RETENTION_MAX_BATCHES: number;
  AUTH_RETENTION_ENABLED: boolean;
  AUTH_RETENTION_BATCH_SIZE: number;
  AUTH_RETENTION_MAX_BATCHES: number;
  PAYMENTS_RECONCILE_ENABLED: boolean;
  PAYMENTS_RECONCILE_INTERVAL_SECONDS: number;
  PAYMENTS_RECONCILE_BATCH_SIZE: number;
  PAYMENTS_RECONCILE_MAX_BATCHES: number;
  PAYMENTS_RECONCILE_MIN_AGE_SECONDS: number;
  PAYMENTS_RECONCILE_RETRY_BASE_SECONDS: number;
  PAYMENTS_RECONCILE_RETRY_MAX_SECONDS: number;
  PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS: number;
  REFRESH_TOKEN_RETENTION_DAYS: number;
  HEALTH_READY_CACHE_TTL_MS: number;
  THROTTLE_ENABLED: boolean;
  ENABLE_SWAGGER: boolean;
  MAIL_MODE: MailMode;
  MAIL_FROM: string;
  MAIL_OUTBOX_DIR: string;
  SMTP_HOST: string;
  SMTP_PORT: number;
  SMTP_SECURE: boolean;
  SMTP_USER: string;
  SMTP_PASSWORD: string;
  EMAIL_VERIFICATION_TTL_MINUTES: number;
  EMAIL_CHANGE_TTL_MINUTES: number;
  PASSWORD_RESET_TTL_MINUTES: number;
  REQUIRE_VERIFIED_EMAIL: boolean;
}

function isOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
): value is T {
  return (
    typeof value === 'string' && (allowed as readonly string[]).includes(value)
  );
}

function isConnectionUrl(value: string, protocols: readonly string[]): boolean {
  try {
    const url = new URL(value);
    return protocols.includes(url.protocol) && url.hostname.length > 0;
  } catch {
    return false;
  }
}

function readOptionalString(
  config: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = config[key];
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  return typeof value === 'string' ? value : undefined;
}

function readBoundedInteger(
  config: Record<string, unknown>,
  key: string,
  defaultValue: number,
  min: number,
  max: number,
  errors: string[],
): number {
  const raw = config[key];

  if (raw === undefined || raw === null || raw === '') {
    return defaultValue;
  }

  let parsed: number | undefined;

  if (typeof raw === 'number' && Number.isInteger(raw)) {
    parsed = raw;
  } else if (typeof raw === 'string' && /^\d+$/.test(raw)) {
    parsed = Number(raw);
  }

  if (parsed === undefined || parsed < min || parsed > max) {
    errors.push(`${key} must be an integer between ${min} and ${max}`);
    return defaultValue;
  }

  return parsed;
}

function readBoundedString(
  config: Record<string, unknown>,
  key: string,
  defaultValue: string,
  maxLength: number,
  errors: string[],
): string {
  const raw = config[key];

  if (raw === undefined || raw === null) {
    return defaultValue;
  }

  if (
    typeof raw !== 'string' ||
    raw.trim().length === 0 ||
    raw.length > maxLength
  ) {
    errors.push(
      `${key} must be a non-empty string of at most ${maxLength} characters`,
    );
    return defaultValue;
  }

  return raw;
}

function readStrictBoolean(
  config: Record<string, unknown>,
  key: string,
  defaultValue: boolean,
  errors: string[],
): boolean {
  const raw = config[key];

  if (raw === undefined || raw === null || raw === '') {
    return defaultValue;
  }

  if (raw === true || raw === 'true') {
    return true;
  }

  if (raw === false || raw === 'false') {
    return false;
  }

  errors.push(`${key} must be true or false`);
  return defaultValue;
}

function readOptionalBoundedString(
  config: Record<string, unknown>,
  key: string,
  maxLength: number,
  errors: string[],
): string {
  const raw = config[key];

  if (raw === undefined || raw === null || raw === '') {
    return '';
  }

  if (
    typeof raw !== 'string' ||
    raw.trim().length === 0 ||
    raw.length > maxLength
  ) {
    errors.push(
      `${key} must be a non-empty string of at most ${maxLength} characters`,
    );
    return '';
  }

  return raw;
}

function readRequiredUrl(
  config: Record<string, unknown>,
  key: 'DATABASE_URL' | 'REDIS_URL',
  protocols: readonly string[],
  errors: string[],
): string {
  const raw = config[key];

  if (raw === undefined || raw === null || raw === '') {
    errors.push(`${key} is required`);
    return '';
  }

  if (typeof raw !== 'string' || !isConnectionUrl(raw, protocols)) {
    const allowedFormats = protocols
      .map((protocol) => `${protocol}//`)
      .join(' or ');
    errors.push(`${key} must be a valid ${allowedFormats} URL`);
    return '';
  }

  return raw;
}

function readOptionalUrl(
  config: Record<string, unknown>,
  key: string,
  defaultValue: string,
  protocols: readonly string[],
  errors: string[],
): string {
  const raw = config[key];

  if (raw === undefined || raw === null || raw === '') {
    return defaultValue;
  }

  if (typeof raw !== 'string' || !isConnectionUrl(raw, protocols)) {
    const allowedFormats = protocols
      .map((protocol) => `${protocol}//`)
      .join(' or ');
    errors.push(`${key} must be a valid ${allowedFormats} URL`);
    return defaultValue;
  }

  return raw;
}

function readJwtAccessSecret(
  config: Record<string, unknown>,
  errors: string[],
): string {
  const raw = config['JWT_ACCESS_SECRET'];

  if (raw === undefined || raw === null || raw === '') {
    errors.push('JWT_ACCESS_SECRET is required');
    return '';
  }

  if (
    typeof raw !== 'string' ||
    raw.trim().length < JWT_ACCESS_SECRET_MIN_LENGTH
  ) {
    errors.push(
      `JWT_ACCESS_SECRET must be at least ${JWT_ACCESS_SECRET_MIN_LENGTH} characters`,
    );
    return '';
  }

  return raw;
}

/**
 * Validates and normalizes environment variables.
 *
 * Error messages intentionally contain only key names and allowed formats.
 * Input values are never included so secrets cannot leak through startup logs.
 */
export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const errors: string[] = [];

  const nodeEnvRaw = readOptionalString(config, 'NODE_ENV') ?? DEFAULT_NODE_ENV;
  const nodeEnv = isOneOf(nodeEnvRaw, NODE_ENV_VALUES)
    ? nodeEnvRaw
    : (() => {
        errors.push('NODE_ENV must be one of development, test, production');
        return DEFAULT_NODE_ENV;
      })();

  const port = readBoundedInteger(
    config,
    'PORT',
    DEFAULT_PORT,
    1,
    65535,
    errors,
  );

  const databaseUrl = readRequiredUrl(
    config,
    'DATABASE_URL',
    ['postgresql:', 'postgres:'],
    errors,
  );

  const redisUrl = readRequiredUrl(
    config,
    'REDIS_URL',
    ['redis:', 'rediss:'],
    errors,
  );

  const logLevelRaw =
    readOptionalString(config, 'LOG_LEVEL') ?? DEFAULT_LOG_LEVEL;
  const logLevel = isOneOf(logLevelRaw, LOG_LEVEL_VALUES)
    ? logLevelRaw
    : (() => {
        errors.push(
          'LOG_LEVEL must be one of error, warn, log, debug, verbose',
        );
        return DEFAULT_LOG_LEVEL;
      })();

  const jwtAccessSecret = readJwtAccessSecret(config, errors);

  const jwtAccessTtlSeconds = readBoundedInteger(
    config,
    'JWT_ACCESS_TTL_SECONDS',
    DEFAULT_JWT_ACCESS_TTL_SECONDS,
    60,
    86400,
    errors,
  );

  const refreshTokenTtlDays = readBoundedInteger(
    config,
    'REFRESH_TOKEN_TTL_DAYS',
    DEFAULT_REFRESH_TOKEN_TTL_DAYS,
    1,
    365,
    errors,
  );

  const refreshTokenReuseGraceSeconds = readBoundedInteger(
    config,
    'REFRESH_TOKEN_REUSE_GRACE_SECONDS',
    DEFAULT_REFRESH_TOKEN_REUSE_GRACE_SECONDS,
    0,
    300,
    errors,
  );

  const billingModeRaw =
    readOptionalString(config, 'BILLING_MODE') ?? DEFAULT_BILLING_MODE;
  const billingMode = isOneOf(billingModeRaw, BILLING_MODE_VALUES)
    ? billingModeRaw
    : (() => {
        errors.push('BILLING_MODE must be one of disabled, manual, zarinpal');
        return DEFAULT_BILLING_MODE;
      })();

  if (nodeEnv === 'production' && billingMode === 'manual') {
    errors.push('BILLING_MODE must not be manual when NODE_ENV=production');
  }

  const zarinpalMerchantId =
    readOptionalString(config, 'ZARINPAL_MERCHANT_ID') ?? '';

  if (billingMode === 'zarinpal' && zarinpalMerchantId.length === 0) {
    errors.push('ZARINPAL_MERCHANT_ID is required when BILLING_MODE=zarinpal');
  }

  if (zarinpalMerchantId.length > 64) {
    errors.push('ZARINPAL_MERCHANT_ID must be at most 64 characters');
  }

  const zarinpalSandbox = readStrictBoolean(
    config,
    'ZARINPAL_SANDBOX',
    DEFAULT_ZARINPAL_SANDBOX,
    errors,
  );

  const zarinpalCallbackUrl = readOptionalUrl(
    config,
    'ZARINPAL_CALLBACK_URL',
    DEFAULT_ZARINPAL_CALLBACK_URL,
    ['http:', 'https:'],
    errors,
  );

  const webPublicUrl = readOptionalUrl(
    config,
    'WEB_PUBLIC_URL',
    DEFAULT_WEB_PUBLIC_URL,
    ['http:', 'https:'],
    errors,
  );

  const forecastJobsStream = readBoundedString(
    config,
    'FORECAST_JOBS_STREAM',
    DEFAULT_FORECAST_JOBS_STREAM,
    FORECAST_STREAM_MAX_LENGTH,
    errors,
  );

  const forecastPollAfterMs = readBoundedInteger(
    config,
    'FORECAST_POLL_AFTER_MS',
    DEFAULT_FORECAST_POLL_AFTER_MS,
    100,
    60000,
    errors,
  );

  const forecastPublishGraceSeconds = readBoundedInteger(
    config,
    'FORECAST_PUBLISH_GRACE_SECONDS',
    DEFAULT_FORECAST_PUBLISH_GRACE_SECONDS,
    0,
    300,
    errors,
  );

  const forecastJobTimeoutSeconds = readBoundedInteger(
    config,
    'FORECAST_JOB_TIMEOUT_SECONDS',
    DEFAULT_FORECAST_JOB_TIMEOUT_SECONDS,
    60,
    86400,
    errors,
  );

  const forecastSweeperEnabled = readStrictBoolean(
    config,
    'FORECAST_SWEEPER_ENABLED',
    DEFAULT_FORECAST_SWEEPER_ENABLED,
    errors,
  );

  const forecastResultsStream = readBoundedString(
    config,
    'FORECAST_RESULTS_STREAM',
    DEFAULT_FORECAST_RESULTS_STREAM,
    FORECAST_STREAM_MAX_LENGTH,
    errors,
  );

  const forecastDlqStream = readBoundedString(
    config,
    'FORECAST_DLQ_STREAM',
    DEFAULT_FORECAST_DLQ_STREAM,
    FORECAST_STREAM_MAX_LENGTH,
    errors,
  );

  const forecastResultsConsumerGroup = readBoundedString(
    config,
    'FORECAST_RESULTS_CONSUMER_GROUP',
    DEFAULT_FORECAST_RESULTS_CONSUMER_GROUP,
    FORECAST_STREAM_MAX_LENGTH,
    errors,
  );

  const forecastResultsConsumerName = readOptionalBoundedString(
    config,
    'FORECAST_RESULTS_CONSUMER_NAME',
    FORECAST_STREAM_MAX_LENGTH,
    errors,
  );

  const forecastResultsConsumerEnabled = readStrictBoolean(
    config,
    'FORECAST_RESULTS_CONSUMER_ENABLED',
    DEFAULT_FORECAST_RESULTS_CONSUMER_ENABLED,
    errors,
  );

  const forecastResultsBlockMs = readBoundedInteger(
    config,
    'FORECAST_RESULTS_BLOCK_MS',
    DEFAULT_FORECAST_RESULTS_BLOCK_MS,
    100,
    60000,
    errors,
  );

  const forecastResultsClaimIdleMs = readBoundedInteger(
    config,
    'FORECAST_RESULTS_CLAIM_IDLE_MS',
    DEFAULT_FORECAST_RESULTS_CLAIM_IDLE_MS,
    0,
    3600000,
    errors,
  );

  const forecastMaxResultBytes = readBoundedInteger(
    config,
    'FORECAST_MAX_RESULT_BYTES',
    DEFAULT_FORECAST_MAX_RESULT_BYTES,
    1024,
    10485760,
    errors,
  );

  const healthReadyCacheTtlMs = readBoundedInteger(
    config,
    'HEALTH_READY_CACHE_TTL_MS',
    DEFAULT_HEALTH_READY_CACHE_TTL_MS,
    0,
    60000,
    errors,
  );

  const throttleEnabled = readStrictBoolean(
    config,
    'THROTTLE_ENABLED',
    DEFAULT_THROTTLE_ENABLED,
    errors,
  );

  if (nodeEnv === 'production' && !throttleEnabled) {
    errors.push('THROTTLE_ENABLED must not be false when NODE_ENV=production');
  }

  const enableSwagger = readStrictBoolean(
    config,
    'ENABLE_SWAGGER',
    DEFAULT_ENABLE_SWAGGER,
    errors,
  );

  const mailModeRaw =
    readOptionalString(config, 'MAIL_MODE') ?? DEFAULT_MAIL_MODE;
  const mailMode = isOneOf(mailModeRaw, MAIL_MODE_VALUES)
    ? mailModeRaw
    : (() => {
        errors.push('MAIL_MODE must be one of disabled, log, smtp');
        return DEFAULT_MAIL_MODE;
      })();

  if (nodeEnv === 'production' && mailMode === 'log') {
    errors.push('MAIL_MODE must not be log when NODE_ENV=production');
  }

  const mailFrom = readBoundedString(
    config,
    'MAIL_FROM',
    DEFAULT_MAIL_FROM,
    320,
    errors,
  );

  const mailOutboxDir = readBoundedString(
    config,
    'MAIL_OUTBOX_DIR',
    DEFAULT_MAIL_OUTBOX_DIR,
    512,
    errors,
  );

  const smtpHost = readOptionalBoundedString(config, 'SMTP_HOST', 255, errors);
  const smtpUser = readOptionalBoundedString(config, 'SMTP_USER', 255, errors);
  const smtpPassword = readOptionalBoundedString(
    config,
    'SMTP_PASSWORD',
    512,
    errors,
  );

  if (mailMode === 'smtp' && smtpHost.length === 0) {
    errors.push('SMTP_HOST is required when MAIL_MODE=smtp');
  }

  const smtpPort = readBoundedInteger(
    config,
    'SMTP_PORT',
    DEFAULT_SMTP_PORT,
    1,
    65535,
    errors,
  );
  const smtpSecure = readStrictBoolean(
    config,
    'SMTP_SECURE',
    DEFAULT_SMTP_SECURE,
    errors,
  );

  const emailVerificationTtlMinutes = readBoundedInteger(
    config,
    'EMAIL_VERIFICATION_TTL_MINUTES',
    DEFAULT_EMAIL_VERIFICATION_TTL_MINUTES,
    5,
    10080,
    errors,
  );
  const emailChangeTtlMinutes = readBoundedInteger(
    config,
    'EMAIL_CHANGE_TTL_MINUTES',
    DEFAULT_EMAIL_CHANGE_TTL_MINUTES,
    5,
    1440,
    errors,
  );
  const passwordResetTtlMinutes = readBoundedInteger(
    config,
    'PASSWORD_RESET_TTL_MINUTES',
    DEFAULT_PASSWORD_RESET_TTL_MINUTES,
    5,
    1440,
    errors,
  );
  const requireVerifiedEmail = readStrictBoolean(
    config,
    'REQUIRE_VERIFIED_EMAIL',
    DEFAULT_REQUIRE_VERIFIED_EMAIL,
    errors,
  );

  const forecastRetryEnabled = readStrictBoolean(
    config,
    'FORECAST_RETRY_ENABLED',
    DEFAULT_FORECAST_RETRY_ENABLED,
    errors,
  );

  const forecastMaxAttempts = readBoundedInteger(
    config,
    'FORECAST_MAX_ATTEMPTS',
    DEFAULT_FORECAST_MAX_ATTEMPTS,
    1,
    10,
    errors,
  );

  const forecastRetryBaseSeconds = readBoundedInteger(
    config,
    'FORECAST_RETRY_BASE_SECONDS',
    DEFAULT_FORECAST_RETRY_BASE_SECONDS,
    1,
    3600,
    errors,
  );

  const forecastRetryMaxSeconds = readBoundedInteger(
    config,
    'FORECAST_RETRY_MAX_SECONDS',
    DEFAULT_FORECAST_RETRY_MAX_SECONDS,
    1,
    86400,
    errors,
  );

  if (forecastRetryMaxSeconds < forecastRetryBaseSeconds) {
    errors.push(
      'FORECAST_RETRY_MAX_SECONDS must be greater than or equal to FORECAST_RETRY_BASE_SECONDS',
    );
  }

  // A job timeout at or below the longest retry backoff can expire a job while
  // its retry is still waiting, so the retry would silently never run.
  if (
    forecastRetryEnabled &&
    forecastMaxAttempts > 1 &&
    forecastJobTimeoutSeconds <= forecastRetryMaxSeconds
  ) {
    errors.push(
      'FORECAST_JOB_TIMEOUT_SECONDS must be greater than FORECAST_RETRY_MAX_SECONDS when FORECAST_RETRY_ENABLED=true',
    );
  }

  const forecastResultsTrimEnabled = readStrictBoolean(
    config,
    'FORECAST_RESULTS_TRIM_ENABLED',
    DEFAULT_FORECAST_RESULTS_TRIM_ENABLED,
    errors,
  );

  const forecastResultsTrimEvery = readBoundedInteger(
    config,
    'FORECAST_RESULTS_TRIM_EVERY',
    DEFAULT_FORECAST_RESULTS_TRIM_EVERY,
    1,
    10000,
    errors,
  );

  const forecastDlqMaxlen = readBoundedInteger(
    config,
    'FORECAST_DLQ_MAXLEN',
    DEFAULT_FORECAST_DLQ_MAXLEN,
    1,
    FORECAST_DLQ_MAXLEN_LIMIT,
    errors,
  );

  // Empty/unset tracks 80% of the configured cap, so raising only MAXLEN can
  // never leave the alert threshold above the cap.
  const forecastDlqAlertAt = readBoundedInteger(
    config,
    'FORECAST_DLQ_ALERT_AT',
    Math.max(1, Math.floor(forecastDlqMaxlen * 0.8)),
    1,
    forecastDlqMaxlen,
    errors,
  );

  const forecastRetentionEnabled = readStrictBoolean(
    config,
    'FORECAST_RETENTION_ENABLED',
    DEFAULT_FORECAST_RETENTION_ENABLED,
    errors,
  );

  const forecastRetentionDays = readBoundedInteger(
    config,
    'FORECAST_RETENTION_DAYS',
    DEFAULT_FORECAST_RETENTION_DAYS,
    1,
    3650,
    errors,
  );

  const forecastRetentionBatchSize = readBoundedInteger(
    config,
    'FORECAST_RETENTION_BATCH_SIZE',
    DEFAULT_FORECAST_RETENTION_BATCH_SIZE,
    1,
    5000,
    errors,
  );

  const forecastRetentionMaxBatches = readBoundedInteger(
    config,
    'FORECAST_RETENTION_MAX_BATCHES',
    DEFAULT_FORECAST_RETENTION_MAX_BATCHES,
    1,
    1000,
    errors,
  );

  const authRetentionEnabled = readStrictBoolean(
    config,
    'AUTH_RETENTION_ENABLED',
    DEFAULT_AUTH_RETENTION_ENABLED,
    errors,
  );

  const authRetentionBatchSize = readBoundedInteger(
    config,
    'AUTH_RETENTION_BATCH_SIZE',
    DEFAULT_AUTH_RETENTION_BATCH_SIZE,
    1,
    5000,
    errors,
  );

  const authRetentionMaxBatches = readBoundedInteger(
    config,
    'AUTH_RETENTION_MAX_BATCHES',
    DEFAULT_AUTH_RETENTION_MAX_BATCHES,
    1,
    1000,
    errors,
  );

  const paymentsReconcileEnabled = readStrictBoolean(
    config,
    'PAYMENTS_RECONCILE_ENABLED',
    DEFAULT_PAYMENTS_RECONCILE_ENABLED,
    errors,
  );

  const paymentsReconcileIntervalSeconds = readBoundedInteger(
    config,
    'PAYMENTS_RECONCILE_INTERVAL_SECONDS',
    DEFAULT_PAYMENTS_RECONCILE_INTERVAL_SECONDS,
    10,
    86400,
    errors,
  );

  const paymentsReconcileBatchSize = readBoundedInteger(
    config,
    'PAYMENTS_RECONCILE_BATCH_SIZE',
    DEFAULT_PAYMENTS_RECONCILE_BATCH_SIZE,
    1,
    500,
    errors,
  );

  const paymentsReconcileMaxBatches = readBoundedInteger(
    config,
    'PAYMENTS_RECONCILE_MAX_BATCHES',
    DEFAULT_PAYMENTS_RECONCILE_MAX_BATCHES,
    1,
    100,
    errors,
  );

  const paymentsReconcileMinAgeSeconds = readBoundedInteger(
    config,
    'PAYMENTS_RECONCILE_MIN_AGE_SECONDS',
    DEFAULT_PAYMENTS_RECONCILE_MIN_AGE_SECONDS,
    0,
    86400,
    errors,
  );

  const paymentsReconcileRetryBaseSeconds = readBoundedInteger(
    config,
    'PAYMENTS_RECONCILE_RETRY_BASE_SECONDS',
    DEFAULT_PAYMENTS_RECONCILE_RETRY_BASE_SECONDS,
    1,
    86400,
    errors,
  );

  const paymentsReconcileRetryMaxSeconds = readBoundedInteger(
    config,
    'PAYMENTS_RECONCILE_RETRY_MAX_SECONDS',
    DEFAULT_PAYMENTS_RECONCILE_RETRY_MAX_SECONDS,
    1,
    86400,
    errors,
  );

  if (paymentsReconcileRetryMaxSeconds < paymentsReconcileRetryBaseSeconds) {
    errors.push(
      'PAYMENTS_RECONCILE_RETRY_MAX_SECONDS must be greater than or equal to PAYMENTS_RECONCILE_RETRY_BASE_SECONDS',
    );
  }

  const paymentsReconcileAlertAfterAttempts = readBoundedInteger(
    config,
    'PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS',
    DEFAULT_PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS,
    1,
    1000,
    errors,
  );

  const refreshTokenRetentionDays = readBoundedInteger(
    config,
    'REFRESH_TOKEN_RETENTION_DAYS',
    DEFAULT_REFRESH_TOKEN_RETENTION_DAYS,
    1,
    3650,
    errors,
  );

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration: ${errors.join('; ')}`);
  }

  return {
    NODE_ENV: nodeEnv,
    PORT: port,
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    LOG_LEVEL: logLevel,
    JWT_ACCESS_SECRET: jwtAccessSecret,
    JWT_ACCESS_TTL_SECONDS: jwtAccessTtlSeconds,
    REFRESH_TOKEN_TTL_DAYS: refreshTokenTtlDays,
    REFRESH_TOKEN_REUSE_GRACE_SECONDS: refreshTokenReuseGraceSeconds,
    BILLING_MODE: billingMode,
    ZARINPAL_MERCHANT_ID: zarinpalMerchantId,
    ZARINPAL_SANDBOX: zarinpalSandbox,
    ZARINPAL_CALLBACK_URL: zarinpalCallbackUrl,
    WEB_PUBLIC_URL: webPublicUrl,
    FORECAST_JOBS_STREAM: forecastJobsStream,
    FORECAST_POLL_AFTER_MS: forecastPollAfterMs,
    FORECAST_PUBLISH_GRACE_SECONDS: forecastPublishGraceSeconds,
    FORECAST_JOB_TIMEOUT_SECONDS: forecastJobTimeoutSeconds,
    FORECAST_SWEEPER_ENABLED: forecastSweeperEnabled,
    FORECAST_RESULTS_STREAM: forecastResultsStream,
    FORECAST_DLQ_STREAM: forecastDlqStream,
    FORECAST_RESULTS_CONSUMER_GROUP: forecastResultsConsumerGroup,
    FORECAST_RESULTS_CONSUMER_NAME: forecastResultsConsumerName,
    FORECAST_RESULTS_CONSUMER_ENABLED: forecastResultsConsumerEnabled,
    FORECAST_RESULTS_BLOCK_MS: forecastResultsBlockMs,
    FORECAST_RESULTS_CLAIM_IDLE_MS: forecastResultsClaimIdleMs,
    FORECAST_MAX_RESULT_BYTES: forecastMaxResultBytes,
    FORECAST_RETRY_ENABLED: forecastRetryEnabled,
    FORECAST_MAX_ATTEMPTS: forecastMaxAttempts,
    FORECAST_RETRY_BASE_SECONDS: forecastRetryBaseSeconds,
    FORECAST_RETRY_MAX_SECONDS: forecastRetryMaxSeconds,
    FORECAST_RESULTS_TRIM_ENABLED: forecastResultsTrimEnabled,
    FORECAST_RESULTS_TRIM_EVERY: forecastResultsTrimEvery,
    FORECAST_DLQ_MAXLEN: forecastDlqMaxlen,
    FORECAST_DLQ_ALERT_AT: forecastDlqAlertAt,
    FORECAST_RETENTION_ENABLED: forecastRetentionEnabled,
    FORECAST_RETENTION_DAYS: forecastRetentionDays,
    FORECAST_RETENTION_BATCH_SIZE: forecastRetentionBatchSize,
    FORECAST_RETENTION_MAX_BATCHES: forecastRetentionMaxBatches,
    AUTH_RETENTION_ENABLED: authRetentionEnabled,
    AUTH_RETENTION_BATCH_SIZE: authRetentionBatchSize,
    AUTH_RETENTION_MAX_BATCHES: authRetentionMaxBatches,
    PAYMENTS_RECONCILE_ENABLED: paymentsReconcileEnabled,
    PAYMENTS_RECONCILE_INTERVAL_SECONDS: paymentsReconcileIntervalSeconds,
    PAYMENTS_RECONCILE_BATCH_SIZE: paymentsReconcileBatchSize,
    PAYMENTS_RECONCILE_MAX_BATCHES: paymentsReconcileMaxBatches,
    PAYMENTS_RECONCILE_MIN_AGE_SECONDS: paymentsReconcileMinAgeSeconds,
    PAYMENTS_RECONCILE_RETRY_BASE_SECONDS: paymentsReconcileRetryBaseSeconds,
    PAYMENTS_RECONCILE_RETRY_MAX_SECONDS: paymentsReconcileRetryMaxSeconds,
    PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS:
      paymentsReconcileAlertAfterAttempts,
    REFRESH_TOKEN_RETENTION_DAYS: refreshTokenRetentionDays,
    HEALTH_READY_CACHE_TTL_MS: healthReadyCacheTtlMs,
    THROTTLE_ENABLED: throttleEnabled,
    ENABLE_SWAGGER: enableSwagger,
    MAIL_MODE: mailMode,
    MAIL_FROM: mailFrom,
    MAIL_OUTBOX_DIR: mailOutboxDir,
    SMTP_HOST: smtpHost,
    SMTP_PORT: smtpPort,
    SMTP_SECURE: smtpSecure,
    SMTP_USER: smtpUser,
    SMTP_PASSWORD: smtpPassword,
    EMAIL_VERIFICATION_TTL_MINUTES: emailVerificationTtlMinutes,
    EMAIL_CHANGE_TTL_MINUTES: emailChangeTtlMinutes,
    PASSWORD_RESET_TTL_MINUTES: passwordResetTtlMinutes,
    REQUIRE_VERIFIED_EMAIL: requireVerifiedEmail,
  };
}
