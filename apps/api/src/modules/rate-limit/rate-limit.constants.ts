export const RATE_LIMIT_WINDOW_MS = 60_000;

export const RATE_LIMITS = {
  default: 120,
  login: 5,
  register: 3,
  forecast: 10,
  apiKeyCreate: 10,
  passwordChange: 5,
  passwordForgot: 3,
  passwordReset: 5,
  emailChange: 3,
  emailVerify: 10,
  emailVerifyResend: 3,
} as const;

/**
 * Every throttled handler uses the same one-minute window, and a client that
 * exceeds a limit stays blocked for a full window before the first retry.
 */
export const RATE_LIMIT_BLOCK_DURATION_MS = RATE_LIMIT_WINDOW_MS;

export const RATE_LIMIT_ERROR_MESSAGE = 'too many requests';

export const DEFAULT_THROTTLER_NAME = 'default';
