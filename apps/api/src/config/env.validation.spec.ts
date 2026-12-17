import { validateEnv } from './env.validation';

const VALID_JWT_ACCESS_SECRET = '0123456789abcdef'.repeat(4);

const VALID_ENV = {
  DATABASE_URL: 'postgresql://signalo:signalo@localhost:5432/signalo_test',
  REDIS_URL: 'redis://localhost:6379/15',
  JWT_ACCESS_SECRET: VALID_JWT_ACCESS_SECRET,
};

describe('validateEnv', () => {
  it('applies defaults for optional values', () => {
    const result = validateEnv({ ...VALID_ENV });

    expect(result).toEqual({
      NODE_ENV: 'development',
      PORT: 3001,
      DATABASE_URL: VALID_ENV.DATABASE_URL,
      REDIS_URL: VALID_ENV.REDIS_URL,
      LOG_LEVEL: 'log',
      JWT_ACCESS_SECRET: VALID_JWT_ACCESS_SECRET,
      JWT_ACCESS_TTL_SECONDS: 900,
      REFRESH_TOKEN_TTL_DAYS: 30,
      REFRESH_TOKEN_REUSE_GRACE_SECONDS: 10,
      BILLING_MODE: 'disabled',
      ZARINPAL_MERCHANT_ID: '',
      ZARINPAL_SANDBOX: true,
      ZARINPAL_CALLBACK_URL: 'http://localhost:3001/api/payments/callback',
      WEB_PUBLIC_URL: 'http://localhost:3000',
      FORECAST_JOBS_STREAM: 'forecast:jobs',
      FORECAST_POLL_AFTER_MS: 1500,
      FORECAST_PUBLISH_GRACE_SECONDS: 5,
      FORECAST_JOB_TIMEOUT_SECONDS: 900,
      FORECAST_SWEEPER_ENABLED: true,
      FORECAST_RESULTS_STREAM: 'forecast:results',
      FORECAST_DLQ_STREAM: 'forecast:dlq',
      FORECAST_RESULTS_CONSUMER_GROUP: 'forecast-api',
      FORECAST_RESULTS_CONSUMER_NAME: '',
      FORECAST_RESULTS_CONSUMER_ENABLED: true,
      FORECAST_RESULTS_BLOCK_MS: 5000,
      FORECAST_RESULTS_CLAIM_IDLE_MS: 60000,
      FORECAST_MAX_RESULT_BYTES: 524288,
      FORECAST_RETRY_ENABLED: true,
      FORECAST_MAX_ATTEMPTS: 3,
      FORECAST_RETRY_BASE_SECONDS: 5,
      FORECAST_RETRY_MAX_SECONDS: 300,
      FORECAST_RESULTS_TRIM_ENABLED: true,
      FORECAST_RESULTS_TRIM_EVERY: 100,
      FORECAST_DLQ_MAXLEN: 10000,
      FORECAST_DLQ_ALERT_AT: 8000,
      FORECAST_RETENTION_ENABLED: true,
      FORECAST_RETENTION_DAYS: 30,
      FORECAST_RETENTION_BATCH_SIZE: 500,
      FORECAST_RETENTION_MAX_BATCHES: 20,
      AUTH_RETENTION_ENABLED: true,
      AUTH_RETENTION_BATCH_SIZE: 500,
      AUTH_RETENTION_MAX_BATCHES: 20,
      PAYMENTS_RECONCILE_ENABLED: true,
      PAYMENTS_RECONCILE_INTERVAL_SECONDS: 300,
      PAYMENTS_RECONCILE_BATCH_SIZE: 50,
      PAYMENTS_RECONCILE_MAX_BATCHES: 4,
      PAYMENTS_RECONCILE_MIN_AGE_SECONDS: 60,
      PAYMENTS_RECONCILE_RETRY_BASE_SECONDS: 30,
      PAYMENTS_RECONCILE_RETRY_MAX_SECONDS: 3600,
      PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS: 5,
      REFRESH_TOKEN_RETENTION_DAYS: 30,
      HEALTH_READY_CACHE_TTL_MS: 5000,
      THROTTLE_ENABLED: true,
      ENABLE_SWAGGER: false,
      MAIL_MODE: 'disabled',
      MAIL_FROM: 'no-reply@signalo.local',
      MAIL_OUTBOX_DIR: 'data/mail-outbox',
      SMTP_HOST: '',
      SMTP_PORT: 587,
      SMTP_SECURE: false,
      SMTP_USER: '',
      SMTP_PASSWORD: '',
      EMAIL_VERIFICATION_TTL_MINUTES: 1440,
      EMAIL_CHANGE_TTL_MINUTES: 60,
      PASSWORD_RESET_TTL_MINUTES: 60,
      REQUIRE_VERIFIED_EMAIL: false,
    });
  });

  it('accepts explicit valid values', () => {
    const result = validateEnv({
      NODE_ENV: 'production',
      PORT: '8080',
      BILLING_MODE: 'zarinpal',
      ZARINPAL_MERCHANT_ID: '11111111-1111-4111-8111-111111111111',
      ZARINPAL_SANDBOX: 'false',
      ZARINPAL_CALLBACK_URL: 'https://example.com/api/payments/callback',
      WEB_PUBLIC_URL: 'https://example.com',
      DATABASE_URL: 'postgres://user:pass@db:5432/signalo',
      REDIS_URL: 'rediss://redis:6380/0',
      LOG_LEVEL: 'warn',
      JWT_ACCESS_SECRET: 'explicit-test-secret-that-is-long-enough',
      JWT_ACCESS_TTL_SECONDS: '3600',
      REFRESH_TOKEN_TTL_DAYS: '45',
      FORECAST_JOBS_STREAM: 'custom:jobs',
      FORECAST_POLL_AFTER_MS: '2500',
      FORECAST_PUBLISH_GRACE_SECONDS: '10',
      FORECAST_JOB_TIMEOUT_SECONDS: '1200',
      FORECAST_SWEEPER_ENABLED: 'false',
      FORECAST_RESULTS_STREAM: 'custom:results',
      FORECAST_DLQ_STREAM: 'custom:dlq',
      FORECAST_RESULTS_CONSUMER_GROUP: 'custom-api',
      FORECAST_RESULTS_CONSUMER_NAME: 'api-test',
      FORECAST_RESULTS_CONSUMER_ENABLED: 'false',
      FORECAST_RESULTS_BLOCK_MS: '250',
      FORECAST_RESULTS_CLAIM_IDLE_MS: '0',
      FORECAST_MAX_RESULT_BYTES: '2048',
      ENABLE_SWAGGER: 'true',
    });

    expect(result).toEqual({
      NODE_ENV: 'production',
      PORT: 8080,
      DATABASE_URL: 'postgres://user:pass@db:5432/signalo',
      REDIS_URL: 'rediss://redis:6380/0',
      LOG_LEVEL: 'warn',
      JWT_ACCESS_SECRET: 'explicit-test-secret-that-is-long-enough',
      JWT_ACCESS_TTL_SECONDS: 3600,
      REFRESH_TOKEN_TTL_DAYS: 45,
      REFRESH_TOKEN_REUSE_GRACE_SECONDS: 10,
      BILLING_MODE: 'zarinpal',
      ZARINPAL_MERCHANT_ID: '11111111-1111-4111-8111-111111111111',
      ZARINPAL_SANDBOX: false,
      ZARINPAL_CALLBACK_URL: 'https://example.com/api/payments/callback',
      WEB_PUBLIC_URL: 'https://example.com',
      FORECAST_JOBS_STREAM: 'custom:jobs',
      FORECAST_POLL_AFTER_MS: 2500,
      FORECAST_PUBLISH_GRACE_SECONDS: 10,
      FORECAST_JOB_TIMEOUT_SECONDS: 1200,
      FORECAST_SWEEPER_ENABLED: false,
      FORECAST_RESULTS_STREAM: 'custom:results',
      FORECAST_DLQ_STREAM: 'custom:dlq',
      FORECAST_RESULTS_CONSUMER_GROUP: 'custom-api',
      FORECAST_RESULTS_CONSUMER_NAME: 'api-test',
      FORECAST_RESULTS_CONSUMER_ENABLED: false,
      FORECAST_RESULTS_BLOCK_MS: 250,
      FORECAST_RESULTS_CLAIM_IDLE_MS: 0,
      FORECAST_MAX_RESULT_BYTES: 2048,
      FORECAST_RETRY_ENABLED: true,
      FORECAST_MAX_ATTEMPTS: 3,
      FORECAST_RETRY_BASE_SECONDS: 5,
      FORECAST_RETRY_MAX_SECONDS: 300,
      FORECAST_RESULTS_TRIM_ENABLED: true,
      FORECAST_RESULTS_TRIM_EVERY: 100,
      FORECAST_DLQ_MAXLEN: 10000,
      FORECAST_DLQ_ALERT_AT: 8000,
      FORECAST_RETENTION_ENABLED: true,
      FORECAST_RETENTION_DAYS: 30,
      FORECAST_RETENTION_BATCH_SIZE: 500,
      FORECAST_RETENTION_MAX_BATCHES: 20,
      AUTH_RETENTION_ENABLED: true,
      AUTH_RETENTION_BATCH_SIZE: 500,
      AUTH_RETENTION_MAX_BATCHES: 20,
      PAYMENTS_RECONCILE_ENABLED: true,
      PAYMENTS_RECONCILE_INTERVAL_SECONDS: 300,
      PAYMENTS_RECONCILE_BATCH_SIZE: 50,
      PAYMENTS_RECONCILE_MAX_BATCHES: 4,
      PAYMENTS_RECONCILE_MIN_AGE_SECONDS: 60,
      PAYMENTS_RECONCILE_RETRY_BASE_SECONDS: 30,
      PAYMENTS_RECONCILE_RETRY_MAX_SECONDS: 3600,
      PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS: 5,
      REFRESH_TOKEN_RETENTION_DAYS: 30,
      HEALTH_READY_CACHE_TTL_MS: 5000,
      THROTTLE_ENABLED: true,
      ENABLE_SWAGGER: true,
      MAIL_MODE: 'disabled',
      MAIL_FROM: 'no-reply@signalo.local',
      MAIL_OUTBOX_DIR: 'data/mail-outbox',
      SMTP_HOST: '',
      SMTP_PORT: 587,
      SMTP_SECURE: false,
      SMTP_USER: '',
      SMTP_PASSWORD: '',
      EMAIL_VERIFICATION_TTL_MINUTES: 1440,
      EMAIL_CHANGE_TTL_MINUTES: 60,
      PASSWORD_RESET_TTL_MINUTES: 60,
      REQUIRE_VERIFIED_EMAIL: false,
    });
  });

  it('defaults BILLING_MODE to disabled', () => {
    const result = validateEnv({ ...VALID_ENV });

    expect(result.BILLING_MODE).toBe('disabled');
  });

  it('allows BILLING_MODE=manual in test', () => {
    const result = validateEnv({
      ...VALID_ENV,
      NODE_ENV: 'test',
      BILLING_MODE: 'manual',
    });

    expect(result.BILLING_MODE).toBe('manual');
  });

  it('rejects BILLING_MODE=manual in production', () => {
    expect(() =>
      validateEnv({
        ...VALID_ENV,
        NODE_ENV: 'production',
        BILLING_MODE: 'manual',
      }),
    ).toThrow('BILLING_MODE must not be manual when NODE_ENV=production');
  });

  it('requires a merchant id when BILLING_MODE=zarinpal', () => {
    expect(() =>
      validateEnv({ ...VALID_ENV, BILLING_MODE: 'zarinpal' }),
    ).toThrow('ZARINPAL_MERCHANT_ID is required when BILLING_MODE=zarinpal');
  });

  it('accepts BILLING_MODE=zarinpal with a merchant id', () => {
    const result = validateEnv({
      ...VALID_ENV,
      BILLING_MODE: 'zarinpal',
      ZARINPAL_MERCHANT_ID: '11111111-1111-4111-8111-111111111111',
    });

    expect(result.BILLING_MODE).toBe('zarinpal');
    expect(result.ZARINPAL_SANDBOX).toBe(true);
  });

  it.each(['live', 'stripe', 'enabled', 'MANUAL'])(
    'rejects invalid BILLING_MODE: %s',
    (billingMode) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, BILLING_MODE: billingMode }),
      ).toThrow('BILLING_MODE must be one of disabled, manual, zarinpal');
    },
  );

  it.each(['ftp://example.com/callback', 'not-a-url'])(
    'rejects invalid ZARINPAL_CALLBACK_URL: %s',
    (callbackUrl) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, ZARINPAL_CALLBACK_URL: callbackUrl }),
      ).toThrow('ZARINPAL_CALLBACK_URL must be a valid');
    },
  );

  it.each(['ftp://example.com', 'not-a-url'])(
    'rejects invalid WEB_PUBLIC_URL: %s',
    (webPublicUrl) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, WEB_PUBLIC_URL: webPublicUrl }),
      ).toThrow('WEB_PUBLIC_URL must be a valid');
    },
  );

  it('fails when DATABASE_URL is missing', () => {
    expect(() =>
      validateEnv({
        REDIS_URL: VALID_ENV.REDIS_URL,
        JWT_ACCESS_SECRET: VALID_ENV.JWT_ACCESS_SECRET,
      }),
    ).toThrow('DATABASE_URL is required');
  });

  it('fails when REDIS_URL is missing', () => {
    expect(() =>
      validateEnv({
        DATABASE_URL: VALID_ENV.DATABASE_URL,
        JWT_ACCESS_SECRET: VALID_ENV.JWT_ACCESS_SECRET,
      }),
    ).toThrow('REDIS_URL is required');
  });

  it('fails when JWT_ACCESS_SECRET is missing', () => {
    expect(() =>
      validateEnv({
        DATABASE_URL: VALID_ENV.DATABASE_URL,
        REDIS_URL: VALID_ENV.REDIS_URL,
      }),
    ).toThrow('JWT_ACCESS_SECRET is required');
  });

  it('fails when JWT_ACCESS_SECRET is shorter than 32 characters', () => {
    expect(() =>
      validateEnv({
        ...VALID_ENV,
        JWT_ACCESS_SECRET: 'a'.repeat(31),
      }),
    ).toThrow('JWT_ACCESS_SECRET must be at least 32 characters');
  });

  it.each([
    'http://localhost:5432/signalo',
    'mysql://localhost:5432/signalo',
    'not-a-url',
  ])('fails for invalid DATABASE_URL format: %s', (databaseUrl) => {
    expect(() =>
      validateEnv({ ...VALID_ENV, DATABASE_URL: databaseUrl }),
    ).toThrow('DATABASE_URL must be a valid');
  });

  it.each([
    'http://localhost:6379',
    'postgresql://localhost:6379',
    'not-a-url',
  ])('fails for invalid REDIS_URL format: %s', (redisUrl) => {
    expect(() => validateEnv({ ...VALID_ENV, REDIS_URL: redisUrl })).toThrow(
      'REDIS_URL must be a valid',
    );
  });

  it.each(['0', '65536', 'abc', '-1', '3.5'])(
    'fails for invalid PORT: %s',
    (port) => {
      expect(() => validateEnv({ ...VALID_ENV, PORT: port })).toThrow(
        'PORT must be an integer between 1 and 65535',
      );
    },
  );

  it.each(['staging', 'dev'])('fails for invalid NODE_ENV: %s', (nodeEnv) => {
    expect(() => validateEnv({ ...VALID_ENV, NODE_ENV: nodeEnv })).toThrow(
      'NODE_ENV must be one of development, test, production',
    );
  });

  it('fails for an invalid LOG_LEVEL', () => {
    expect(() => validateEnv({ ...VALID_ENV, LOG_LEVEL: 'trace' })).toThrow(
      'LOG_LEVEL must be one of error, warn, log, debug, verbose',
    );
  });

  it.each(['59', '86401', 'abc', '3.5'])(
    'fails for invalid JWT_ACCESS_TTL_SECONDS: %s',
    (ttl) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, JWT_ACCESS_TTL_SECONDS: ttl }),
      ).toThrow(
        'JWT_ACCESS_TTL_SECONDS must be an integer between 60 and 86400',
      );
    },
  );

  it.each(['0', '366', 'abc', '2.5'])(
    'fails for invalid REFRESH_TOKEN_TTL_DAYS: %s',
    (ttl) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, REFRESH_TOKEN_TTL_DAYS: ttl }),
      ).toThrow('REFRESH_TOKEN_TTL_DAYS must be an integer between 1 and 365');
    },
  );

  it.each(['-1', '301', 'abc', '2.5'])(
    'fails for invalid REFRESH_TOKEN_REUSE_GRACE_SECONDS: %s',
    (value) => {
      expect(() =>
        validateEnv({
          ...VALID_ENV,
          REFRESH_TOKEN_REUSE_GRACE_SECONDS: value,
        }),
      ).toThrow(
        'REFRESH_TOKEN_REUSE_GRACE_SECONDS must be an integer between 0 and 300',
      );
    },
  );

  it('defaults REFRESH_TOKEN_REUSE_GRACE_SECONDS to 10 and accepts the bounds', () => {
    expect(
      validateEnv({ ...VALID_ENV }).REFRESH_TOKEN_REUSE_GRACE_SECONDS,
    ).toBe(10);
    expect(
      validateEnv({
        ...VALID_ENV,
        REFRESH_TOKEN_REUSE_GRACE_SECONDS: '0',
      }).REFRESH_TOKEN_REUSE_GRACE_SECONDS,
    ).toBe(0);
    expect(
      validateEnv({
        ...VALID_ENV,
        REFRESH_TOKEN_REUSE_GRACE_SECONDS: '300',
      }).REFRESH_TOKEN_REUSE_GRACE_SECONDS,
    ).toBe(300);
  });

  it('rejects an empty FORECAST_JOBS_STREAM', () => {
    expect(() =>
      validateEnv({ ...VALID_ENV, FORECAST_JOBS_STREAM: '   ' }),
    ).toThrow(
      'FORECAST_JOBS_STREAM must be a non-empty string of at most 128 characters',
    );
  });

  it('rejects a FORECAST_JOBS_STREAM longer than 128 characters', () => {
    expect(() =>
      validateEnv({ ...VALID_ENV, FORECAST_JOBS_STREAM: 'a'.repeat(129) }),
    ).toThrow(
      'FORECAST_JOBS_STREAM must be a non-empty string of at most 128 characters',
    );
  });

  it.each(['99', '60001', 'abc', '3.5'])(
    'fails for invalid FORECAST_POLL_AFTER_MS: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_POLL_AFTER_MS: value }),
      ).toThrow(
        'FORECAST_POLL_AFTER_MS must be an integer between 100 and 60000',
      );
    },
  );

  it.each(['-1', '301', 'abc', '2.5'])(
    'fails for invalid FORECAST_PUBLISH_GRACE_SECONDS: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_PUBLISH_GRACE_SECONDS: value }),
      ).toThrow(
        'FORECAST_PUBLISH_GRACE_SECONDS must be an integer between 0 and 300',
      );
    },
  );

  it('defaults FORECAST_JOB_TIMEOUT_SECONDS to 900 and accepts the bounds', () => {
    expect(validateEnv({ ...VALID_ENV }).FORECAST_JOB_TIMEOUT_SECONDS).toBe(
      900,
    );
    expect(
      validateEnv({
        ...VALID_ENV,
        FORECAST_JOB_TIMEOUT_SECONDS: '60',
        FORECAST_RETRY_ENABLED: 'false',
      }).FORECAST_JOB_TIMEOUT_SECONDS,
    ).toBe(60);
    expect(
      validateEnv({ ...VALID_ENV, FORECAST_JOB_TIMEOUT_SECONDS: '86400' })
        .FORECAST_JOB_TIMEOUT_SECONDS,
    ).toBe(86400);
  });

  it.each(['59', '86401', 'abc', '3.5'])(
    'fails for invalid FORECAST_JOB_TIMEOUT_SECONDS: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_JOB_TIMEOUT_SECONDS: value }),
      ).toThrow(
        'FORECAST_JOB_TIMEOUT_SECONDS must be an integer between 60 and 86400',
      );
    },
  );

  it.each(['yes', '1', 'TRUE', 'enabled'])(
    'fails for invalid FORECAST_SWEEPER_ENABLED: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_SWEEPER_ENABLED: value }),
      ).toThrow('FORECAST_SWEEPER_ENABLED must be true or false');
    },
  );

  it('defaults FORECAST_SWEEPER_ENABLED to true and accepts false', () => {
    expect(validateEnv({ ...VALID_ENV }).FORECAST_SWEEPER_ENABLED).toBe(true);
    expect(
      validateEnv({ ...VALID_ENV, FORECAST_SWEEPER_ENABLED: 'false' })
        .FORECAST_SWEEPER_ENABLED,
    ).toBe(false);
  });

  it('defaults result consumer settings and keeps an empty consumer name', () => {
    const result = validateEnv({ ...VALID_ENV });

    expect(result).toMatchObject({
      FORECAST_RESULTS_STREAM: 'forecast:results',
      FORECAST_DLQ_STREAM: 'forecast:dlq',
      FORECAST_RESULTS_CONSUMER_GROUP: 'forecast-api',
      FORECAST_RESULTS_CONSUMER_NAME: '',
      FORECAST_RESULTS_CONSUMER_ENABLED: true,
      FORECAST_RESULTS_BLOCK_MS: 5000,
      FORECAST_RESULTS_CLAIM_IDLE_MS: 60000,
      FORECAST_MAX_RESULT_BYTES: 524288,
    });
  });

  it.each([
    'FORECAST_RESULTS_STREAM',
    'FORECAST_DLQ_STREAM',
    'FORECAST_RESULTS_CONSUMER_GROUP',
    'FORECAST_RESULTS_CONSUMER_NAME',
  ])('rejects an overlong %s', (key) => {
    expect(() => validateEnv({ ...VALID_ENV, [key]: 'a'.repeat(129) })).toThrow(
      `${key} must be a non-empty string of at most 128 characters`,
    );
  });

  it.each(['yes', '1', 'TRUE', 'enabled'])(
    'fails for invalid FORECAST_RESULTS_CONSUMER_ENABLED: %s',
    (value) => {
      expect(() =>
        validateEnv({
          ...VALID_ENV,
          FORECAST_RESULTS_CONSUMER_ENABLED: value,
        }),
      ).toThrow('FORECAST_RESULTS_CONSUMER_ENABLED must be true or false');
    },
  );

  it.each(['99', '60001', 'abc', '3.5'])(
    'fails for invalid FORECAST_RESULTS_BLOCK_MS: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_RESULTS_BLOCK_MS: value }),
      ).toThrow(
        'FORECAST_RESULTS_BLOCK_MS must be an integer between 100 and 60000',
      );
    },
  );

  it.each(['-1', '3600001', 'abc', '2.5'])(
    'fails for invalid FORECAST_RESULTS_CLAIM_IDLE_MS: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_RESULTS_CLAIM_IDLE_MS: value }),
      ).toThrow(
        'FORECAST_RESULTS_CLAIM_IDLE_MS must be an integer between 0 and 3600000',
      );
    },
  );

  it.each(['1023', '10485761', 'abc', '2.5'])(
    'fails for invalid FORECAST_MAX_RESULT_BYTES: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_MAX_RESULT_BYTES: value }),
      ).toThrow(
        'FORECAST_MAX_RESULT_BYTES must be an integer between 1024 and 10485760',
      );
    },
  );

  it('defaults retry and trim settings', () => {
    expect(validateEnv({ ...VALID_ENV })).toMatchObject({
      FORECAST_RETRY_ENABLED: true,
      FORECAST_MAX_ATTEMPTS: 3,
      FORECAST_RETRY_BASE_SECONDS: 5,
      FORECAST_RETRY_MAX_SECONDS: 300,
      FORECAST_RESULTS_TRIM_ENABLED: true,
      FORECAST_RESULTS_TRIM_EVERY: 100,
    });
  });

  it('accepts explicit retry and trim values', () => {
    const result = validateEnv({
      ...VALID_ENV,
      FORECAST_RETRY_ENABLED: 'false',
      FORECAST_MAX_ATTEMPTS: '10',
      FORECAST_RETRY_BASE_SECONDS: '30',
      FORECAST_RETRY_MAX_SECONDS: '3600',
      FORECAST_RESULTS_TRIM_ENABLED: 'false',
      FORECAST_RESULTS_TRIM_EVERY: '1',
    });

    expect(result).toMatchObject({
      FORECAST_RETRY_ENABLED: false,
      FORECAST_MAX_ATTEMPTS: 10,
      FORECAST_RETRY_BASE_SECONDS: 30,
      FORECAST_RETRY_MAX_SECONDS: 3600,
      FORECAST_RESULTS_TRIM_ENABLED: false,
      FORECAST_RESULTS_TRIM_EVERY: 1,
    });
  });

  it.each(['yes', '1', 'TRUE', 'enabled'])(
    'fails for invalid FORECAST_RETRY_ENABLED: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_RETRY_ENABLED: value }),
      ).toThrow('FORECAST_RETRY_ENABLED must be true or false');
    },
  );

  it.each(['0', '11', 'abc', '2.5'])(
    'fails for invalid FORECAST_MAX_ATTEMPTS: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_MAX_ATTEMPTS: value }),
      ).toThrow('FORECAST_MAX_ATTEMPTS must be an integer between 1 and 10');
    },
  );

  it.each(['0', '3601', 'abc', '2.5'])(
    'fails for invalid FORECAST_RETRY_BASE_SECONDS: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_RETRY_BASE_SECONDS: value }),
      ).toThrow(
        'FORECAST_RETRY_BASE_SECONDS must be an integer between 1 and 3600',
      );
    },
  );

  it.each(['0', '86401', 'abc', '2.5'])(
    'fails for invalid FORECAST_RETRY_MAX_SECONDS: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_RETRY_MAX_SECONDS: value }),
      ).toThrow(
        'FORECAST_RETRY_MAX_SECONDS must be an integer between 1 and 86400',
      );
    },
  );

  it('fails when FORECAST_RETRY_MAX_SECONDS is lower than the base delay', () => {
    expect(() =>
      validateEnv({
        ...VALID_ENV,
        FORECAST_RETRY_BASE_SECONDS: '30',
        FORECAST_RETRY_MAX_SECONDS: '20',
      }),
    ).toThrow(
      'FORECAST_RETRY_MAX_SECONDS must be greater than or equal to FORECAST_RETRY_BASE_SECONDS',
    );
  });

  it('rejects a job timeout that is not longer than the max retry backoff', () => {
    expect(() =>
      validateEnv({
        ...VALID_ENV,
        FORECAST_JOB_TIMEOUT_SECONDS: '60',
        FORECAST_RETRY_MAX_SECONDS: '300',
      }),
    ).toThrow(
      'FORECAST_JOB_TIMEOUT_SECONDS must be greater than FORECAST_RETRY_MAX_SECONDS when FORECAST_RETRY_ENABLED=true',
    );

    expect(() =>
      validateEnv({
        ...VALID_ENV,
        FORECAST_JOB_TIMEOUT_SECONDS: '300',
        FORECAST_RETRY_MAX_SECONDS: '300',
      }),
    ).toThrow(
      'FORECAST_JOB_TIMEOUT_SECONDS must be greater than FORECAST_RETRY_MAX_SECONDS when FORECAST_RETRY_ENABLED=true',
    );
  });

  it('accepts a job timeout above the max retry backoff', () => {
    expect(
      validateEnv({
        ...VALID_ENV,
        FORECAST_JOB_TIMEOUT_SECONDS: '301',
        FORECAST_RETRY_MAX_SECONDS: '300',
      }).FORECAST_JOB_TIMEOUT_SECONDS,
    ).toBe(301);
  });

  it('skips the timeout vs backoff check when retry is disabled or impossible', () => {
    expect(
      validateEnv({
        ...VALID_ENV,
        FORECAST_JOB_TIMEOUT_SECONDS: '60',
        FORECAST_RETRY_ENABLED: 'false',
      }).FORECAST_JOB_TIMEOUT_SECONDS,
    ).toBe(60);

    expect(
      validateEnv({
        ...VALID_ENV,
        FORECAST_JOB_TIMEOUT_SECONDS: '60',
        FORECAST_MAX_ATTEMPTS: '1',
      }).FORECAST_JOB_TIMEOUT_SECONDS,
    ).toBe(60);
  });

  it.each(['yes', '1', 'TRUE', 'enabled'])(
    'fails for invalid FORECAST_RESULTS_TRIM_ENABLED: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_RESULTS_TRIM_ENABLED: value }),
      ).toThrow('FORECAST_RESULTS_TRIM_ENABLED must be true or false');
    },
  );

  it.each(['0', '10001', 'abc', '2.5'])(
    'fails for invalid FORECAST_RESULTS_TRIM_EVERY: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_RESULTS_TRIM_EVERY: value }),
      ).toThrow(
        'FORECAST_RESULTS_TRIM_EVERY must be an integer between 1 and 10000',
      );
    },
  );

  it('defaults the DLQ cap and derives the alert threshold from it', () => {
    expect(validateEnv({ ...VALID_ENV })).toMatchObject({
      FORECAST_DLQ_MAXLEN: 10000,
      FORECAST_DLQ_ALERT_AT: 8000,
    });

    expect(
      validateEnv({ ...VALID_ENV, FORECAST_DLQ_MAXLEN: '500' }),
    ).toMatchObject({
      FORECAST_DLQ_MAXLEN: 500,
      FORECAST_DLQ_ALERT_AT: 400,
    });
  });

  it('accepts an explicit DLQ alert threshold below the cap', () => {
    expect(
      validateEnv({
        ...VALID_ENV,
        FORECAST_DLQ_MAXLEN: '500',
        FORECAST_DLQ_ALERT_AT: '450',
      }),
    ).toMatchObject({
      FORECAST_DLQ_MAXLEN: 500,
      FORECAST_DLQ_ALERT_AT: 450,
    });
  });

  it('rejects a DLQ alert threshold above the cap', () => {
    expect(() =>
      validateEnv({
        ...VALID_ENV,
        FORECAST_DLQ_MAXLEN: '100',
        FORECAST_DLQ_ALERT_AT: '101',
      }),
    ).toThrow('FORECAST_DLQ_ALERT_AT must be an integer between 1 and 100');
  });

  it.each(['0', '10000001', 'abc', '2.5'])(
    'fails for invalid FORECAST_DLQ_MAXLEN: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_DLQ_MAXLEN: value }),
      ).toThrow(
        'FORECAST_DLQ_MAXLEN must be an integer between 1 and 10000000',
      );
    },
  );

  it.each(['0', '10001', 'abc', '2.5'])(
    'fails for invalid FORECAST_DLQ_ALERT_AT: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_DLQ_ALERT_AT: value }),
      ).toThrow('FORECAST_DLQ_ALERT_AT must be an integer between 1 and 10000');
    },
  );

  it('defaults retention settings and accepts explicit values', () => {
    expect(validateEnv({ ...VALID_ENV })).toMatchObject({
      FORECAST_RETENTION_ENABLED: true,
      FORECAST_RETENTION_DAYS: 30,
      FORECAST_RETENTION_BATCH_SIZE: 500,
      FORECAST_RETENTION_MAX_BATCHES: 20,
      AUTH_RETENTION_ENABLED: true,
      AUTH_RETENTION_BATCH_SIZE: 500,
      AUTH_RETENTION_MAX_BATCHES: 20,
      REFRESH_TOKEN_RETENTION_DAYS: 30,
    });

    expect(
      validateEnv({
        ...VALID_ENV,
        FORECAST_RETENTION_ENABLED: 'false',
        FORECAST_RETENTION_DAYS: '3650',
        FORECAST_RETENTION_BATCH_SIZE: '1',
        FORECAST_RETENTION_MAX_BATCHES: '1000',
      }),
    ).toMatchObject({
      FORECAST_RETENTION_ENABLED: false,
      FORECAST_RETENTION_DAYS: 3650,
      FORECAST_RETENTION_BATCH_SIZE: 1,
      FORECAST_RETENTION_MAX_BATCHES: 1000,
    });
  });

  it.each(['yes', '1', 'TRUE', 'enabled'])(
    'fails for invalid FORECAST_RETENTION_ENABLED: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_RETENTION_ENABLED: value }),
      ).toThrow('FORECAST_RETENTION_ENABLED must be true or false');
    },
  );

  it.each(['0', '3651', 'abc', '2.5'])(
    'fails for invalid FORECAST_RETENTION_DAYS: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_RETENTION_DAYS: value }),
      ).toThrow(
        'FORECAST_RETENTION_DAYS must be an integer between 1 and 3650',
      );
    },
  );

  it.each(['0', '5001', 'abc', '2.5'])(
    'fails for invalid FORECAST_RETENTION_BATCH_SIZE: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_RETENTION_BATCH_SIZE: value }),
      ).toThrow(
        'FORECAST_RETENTION_BATCH_SIZE must be an integer between 1 and 5000',
      );
    },
  );

  it.each(['0', '1001', 'abc', '2.5'])(
    'fails for invalid FORECAST_RETENTION_MAX_BATCHES: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, FORECAST_RETENTION_MAX_BATCHES: value }),
      ).toThrow(
        'FORECAST_RETENTION_MAX_BATCHES must be an integer between 1 and 1000',
      );
    },
  );

  it('defaults auth retention settings and accepts explicit values', () => {
    expect(validateEnv({ ...VALID_ENV })).toMatchObject({
      AUTH_RETENTION_ENABLED: true,
      AUTH_RETENTION_BATCH_SIZE: 500,
      AUTH_RETENTION_MAX_BATCHES: 20,
      REFRESH_TOKEN_RETENTION_DAYS: 30,
    });

    expect(
      validateEnv({
        ...VALID_ENV,
        AUTH_RETENTION_ENABLED: 'false',
        AUTH_RETENTION_BATCH_SIZE: '1',
        AUTH_RETENTION_MAX_BATCHES: '1000',
        REFRESH_TOKEN_RETENTION_DAYS: '3650',
      }),
    ).toMatchObject({
      AUTH_RETENTION_ENABLED: false,
      AUTH_RETENTION_BATCH_SIZE: 1,
      AUTH_RETENTION_MAX_BATCHES: 1000,
      REFRESH_TOKEN_RETENTION_DAYS: 3650,
    });
  });

  it.each(['yes', '1', 'TRUE', 'enabled'])(
    'fails for invalid AUTH_RETENTION_ENABLED: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, AUTH_RETENTION_ENABLED: value }),
      ).toThrow('AUTH_RETENTION_ENABLED must be true or false');
    },
  );

  it.each(['0', '5001', 'abc', '2.5'])(
    'fails for invalid AUTH_RETENTION_BATCH_SIZE: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, AUTH_RETENTION_BATCH_SIZE: value }),
      ).toThrow(
        'AUTH_RETENTION_BATCH_SIZE must be an integer between 1 and 5000',
      );
    },
  );

  it.each(['0', '1001', 'abc', '2.5'])(
    'fails for invalid AUTH_RETENTION_MAX_BATCHES: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, AUTH_RETENTION_MAX_BATCHES: value }),
      ).toThrow(
        'AUTH_RETENTION_MAX_BATCHES must be an integer between 1 and 1000',
      );
    },
  );

  it.each(['0', '3651', 'abc', '2.5'])(
    'fails for invalid REFRESH_TOKEN_RETENTION_DAYS: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, REFRESH_TOKEN_RETENTION_DAYS: value }),
      ).toThrow(
        'REFRESH_TOKEN_RETENTION_DAYS must be an integer between 1 and 3650',
      );
    },
  );

  it('defaults payments reconciliation settings and accepts explicit values', () => {
    expect(validateEnv({ ...VALID_ENV })).toMatchObject({
      PAYMENTS_RECONCILE_ENABLED: true,
      PAYMENTS_RECONCILE_INTERVAL_SECONDS: 300,
      PAYMENTS_RECONCILE_BATCH_SIZE: 50,
      PAYMENTS_RECONCILE_MAX_BATCHES: 4,
      PAYMENTS_RECONCILE_MIN_AGE_SECONDS: 60,
      PAYMENTS_RECONCILE_RETRY_BASE_SECONDS: 30,
      PAYMENTS_RECONCILE_RETRY_MAX_SECONDS: 3600,
      PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS: 5,
    });

    expect(
      validateEnv({
        ...VALID_ENV,
        PAYMENTS_RECONCILE_ENABLED: 'false',
        PAYMENTS_RECONCILE_INTERVAL_SECONDS: '10',
        PAYMENTS_RECONCILE_BATCH_SIZE: '1',
        PAYMENTS_RECONCILE_MAX_BATCHES: '100',
        PAYMENTS_RECONCILE_MIN_AGE_SECONDS: '0',
        PAYMENTS_RECONCILE_RETRY_BASE_SECONDS: '1',
        PAYMENTS_RECONCILE_RETRY_MAX_SECONDS: '86400',
        PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS: '1000',
      }),
    ).toMatchObject({
      PAYMENTS_RECONCILE_ENABLED: false,
      PAYMENTS_RECONCILE_INTERVAL_SECONDS: 10,
      PAYMENTS_RECONCILE_BATCH_SIZE: 1,
      PAYMENTS_RECONCILE_MAX_BATCHES: 100,
      PAYMENTS_RECONCILE_MIN_AGE_SECONDS: 0,
      PAYMENTS_RECONCILE_RETRY_BASE_SECONDS: 1,
      PAYMENTS_RECONCILE_RETRY_MAX_SECONDS: 86400,
      PAYMENTS_RECONCILE_ALERT_AFTER_ATTEMPTS: 1000,
    });
  });

  it.each(['yes', '1', 'TRUE', 'enabled'])(
    'fails for invalid PAYMENTS_RECONCILE_ENABLED: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, PAYMENTS_RECONCILE_ENABLED: value }),
      ).toThrow('PAYMENTS_RECONCILE_ENABLED must be true or false');
    },
  );

  it.each(['9', '86401', 'abc', '2.5'])(
    'fails for invalid PAYMENTS_RECONCILE_INTERVAL_SECONDS: %s',
    (value) => {
      expect(() =>
        validateEnv({
          ...VALID_ENV,
          PAYMENTS_RECONCILE_INTERVAL_SECONDS: value,
        }),
      ).toThrow(
        'PAYMENTS_RECONCILE_INTERVAL_SECONDS must be an integer between 10 and 86400',
      );
    },
  );

  it('fails when PAYMENTS_RECONCILE_RETRY_MAX_SECONDS is below the base', () => {
    expect(() =>
      validateEnv({
        ...VALID_ENV,
        PAYMENTS_RECONCILE_RETRY_BASE_SECONDS: '120',
        PAYMENTS_RECONCILE_RETRY_MAX_SECONDS: '60',
      }),
    ).toThrow(
      'PAYMENTS_RECONCILE_RETRY_MAX_SECONDS must be greater than or equal to PAYMENTS_RECONCILE_RETRY_BASE_SECONDS',
    );
  });

  it('defaults HEALTH_READY_CACHE_TTL_MS to 5000 and accepts an override', () => {
    expect(validateEnv({ ...VALID_ENV }).HEALTH_READY_CACHE_TTL_MS).toBe(5000);
    expect(
      validateEnv({ ...VALID_ENV, HEALTH_READY_CACHE_TTL_MS: '0' })
        .HEALTH_READY_CACHE_TTL_MS,
    ).toBe(0);
    expect(
      validateEnv({ ...VALID_ENV, HEALTH_READY_CACHE_TTL_MS: '15000' })
        .HEALTH_READY_CACHE_TTL_MS,
    ).toBe(15000);
  });

  it.each(['-1', '60001', '1.5', 'five'])(
    'fails for invalid HEALTH_READY_CACHE_TTL_MS: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, HEALTH_READY_CACHE_TTL_MS: value }),
      ).toThrow(
        'HEALTH_READY_CACHE_TTL_MS must be an integer between 0 and 60000',
      );
    },
  );

  it('defaults THROTTLE_ENABLED to true and accepts false', () => {
    expect(validateEnv({ ...VALID_ENV }).THROTTLE_ENABLED).toBe(true);
    expect(
      validateEnv({ ...VALID_ENV, THROTTLE_ENABLED: 'false' }).THROTTLE_ENABLED,
    ).toBe(false);
  });

  it('rejects THROTTLE_ENABLED=false in production', () => {
    expect(() =>
      validateEnv({
        ...VALID_ENV,
        NODE_ENV: 'production',
        THROTTLE_ENABLED: 'false',
      }),
    ).toThrow('THROTTLE_ENABLED must not be false when NODE_ENV=production');
  });

  it('allows THROTTLE_ENABLED=true in production', () => {
    const result = validateEnv({
      ...VALID_ENV,
      NODE_ENV: 'production',
      THROTTLE_ENABLED: 'true',
    });

    expect(result.THROTTLE_ENABLED).toBe(true);
  });

  it('allows THROTTLE_ENABLED=false outside production', () => {
    const result = validateEnv({
      ...VALID_ENV,
      NODE_ENV: 'development',
      THROTTLE_ENABLED: 'false',
    });

    expect(result.THROTTLE_ENABLED).toBe(false);
  });

  it.each(['yes', '1', 'TRUE', 'enabled', 'off'])(
    'fails for invalid THROTTLE_ENABLED: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, THROTTLE_ENABLED: value }),
      ).toThrow('THROTTLE_ENABLED must be true or false');
    },
  );

  it('defaults ENABLE_SWAGGER to false and accepts explicit true', () => {
    expect(validateEnv({ ...VALID_ENV }).ENABLE_SWAGGER).toBe(false);
    expect(
      validateEnv({ ...VALID_ENV, ENABLE_SWAGGER: 'true' }).ENABLE_SWAGGER,
    ).toBe(true);
    expect(
      validateEnv({ ...VALID_ENV, ENABLE_SWAGGER: 'false' }).ENABLE_SWAGGER,
    ).toBe(false);
  });

  it.each(['yes', '1', 'TRUE', 'enabled', 'on'])(
    'fails for invalid ENABLE_SWAGGER: %s',
    (value) => {
      expect(() =>
        validateEnv({ ...VALID_ENV, ENABLE_SWAGGER: value }),
      ).toThrow('ENABLE_SWAGGER must be true or false');
    },
  );

  it('never includes secret values in validation errors', () => {
    const databaseSecret = 'super-secret-password';
    const invalidDatabaseUrl = `http://user:${databaseSecret}@localhost:5432/signalo`;
    const shortJwtSecret = 'short-jwt-secret';

    let thrown: unknown;
    try {
      validateEnv({
        ...VALID_ENV,
        DATABASE_URL: invalidDatabaseUrl,
        PORT: 'not-a-port',
        JWT_ACCESS_SECRET: shortJwtSecret,
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    const message = (thrown as Error).message;
    expect(message).toContain('DATABASE_URL');
    expect(message).toContain('PORT');
    expect(message).toContain('JWT_ACCESS_SECRET');
    expect(message).not.toContain(databaseSecret);
    expect(message).not.toContain(invalidDatabaseUrl);
    expect(message).not.toContain(shortJwtSecret);
  });
});
