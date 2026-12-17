process.env.NODE_ENV = 'test';
process.env.PORT = '3001';
process.env.DATABASE_URL =
  'postgresql://signalo:signalo@localhost:5432/signalo_test?schema=public';
process.env.REDIS_URL = 'redis://localhost:6379/15';
process.env.LOG_LEVEL = 'error';
process.env.BILLING_MODE = 'disabled';
process.env.ZARINPAL_MERCHANT_ID = 'test-merchant-id';
process.env.ZARINPAL_SANDBOX = 'true';
process.env.ZARINPAL_CALLBACK_URL =
  'http://localhost:3001/api/payments/callback';
process.env.WEB_PUBLIC_URL = 'http://localhost:3000';
process.env.JWT_ACCESS_SECRET =
  'test-only-jwt-access-secret-0123456789abcdef0123456789abcdef';
process.env.JWT_ACCESS_TTL_SECONDS = '900';
process.env.REFRESH_TOKEN_TTL_DAYS = '30';
process.env.REFRESH_TOKEN_REUSE_GRACE_SECONDS = '10';
process.env.FORECAST_SWEEPER_ENABLED = 'false';
process.env.FORECAST_JOBS_STREAM = 'forecast:jobs';
process.env.FORECAST_POLL_AFTER_MS = '1500';
process.env.FORECAST_PUBLISH_GRACE_SECONDS = '5';
process.env.FORECAST_JOB_TIMEOUT_SECONDS = '900';
process.env.FORECAST_RESULTS_CONSUMER_ENABLED = 'false';
process.env.FORECAST_RESULTS_STREAM = 'forecast:results';
process.env.FORECAST_DLQ_STREAM = 'forecast:dlq';
process.env.FORECAST_RESULTS_CONSUMER_GROUP = 'forecast-api';
process.env.FORECAST_RESULTS_CONSUMER_NAME = 'api-test';
process.env.FORECAST_RESULTS_BLOCK_MS = '100';
process.env.FORECAST_RESULTS_CLAIM_IDLE_MS = '0';
process.env.FORECAST_MAX_RESULT_BYTES = '524288';
process.env.FORECAST_RETRY_ENABLED = 'true';
process.env.FORECAST_MAX_ATTEMPTS = '3';
process.env.FORECAST_RETRY_BASE_SECONDS = '5';
process.env.FORECAST_RETRY_MAX_SECONDS = '300';
process.env.FORECAST_RESULTS_TRIM_ENABLED = 'true';
process.env.FORECAST_RESULTS_TRIM_EVERY = '100';
process.env.FORECAST_RETENTION_ENABLED = 'false';
process.env.AUTH_RETENTION_ENABLED = 'false';
process.env.PAYMENTS_RECONCILE_ENABLED = 'false';
process.env.THROTTLE_ENABLED = 'false';
// The readiness probe is cached for 5s in production (#68); e2e specs assert
// each request's dependency outcome independently, so disable the cache here.
process.env.HEALTH_READY_CACHE_TTL_MS = '0';
process.env.ENABLE_SWAGGER = 'false';
