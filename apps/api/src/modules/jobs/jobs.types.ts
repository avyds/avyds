import type { JobStatus } from '@prisma/client';

export const FORECAST_MARKETS = ['crypto', 'forex', 'stock'] as const;
export const FORECAST_TIMEFRAMES = [
  '1m',
  '5m',
  '15m',
  '30m',
  '1h',
  '4h',
  '12h',
  '1d',
] as const;
export const FORECAST_ANALYSES = [
  'technical',
  'fundamental',
  'candle',
  'indicator',
] as const;
export const FORECAST_METHODS = ['ml', 'dl'] as const;
export const FORECAST_SESSIONS = [
  'utc',
  'new_york',
  'japan',
  'california',
  'england',
  'london',
] as const;

export type ForecastMarket = (typeof FORECAST_MARKETS)[number];
export type ForecastTimeframe = (typeof FORECAST_TIMEFRAMES)[number];
export type ForecastAnalysis = (typeof FORECAST_ANALYSES)[number];
export type ForecastMethod = (typeof FORECAST_METHODS)[number];
export type ForecastSession = (typeof FORECAST_SESSIONS)[number];

export interface NormalizedForecastRequest {
  market: ForecastMarket;
  symbol: string;
  timeframe: ForecastTimeframe;
  analysis: ForecastAnalysis[];
  method: ForecastMethod[];
  candles: number;
  session: ForecastSession;
  strategy?: string;
  includeLlm: boolean;
}

export interface JobMessagePayload {
  schemaVersion: 'job.v1';
  jobId: string;
  userId: string;
  planTier: string;
  request: NormalizedForecastRequest;
  requestedAt: string;
  attempt: number;
}

export interface CreateForecastResponse {
  jobId: string;
  status: 'QUEUED';
  pollAfterMs: number;
}

export interface JobErrorResponse {
  code: string;
  message: string | null;
  retryable: boolean;
}

export interface JobResponse {
  job: {
    id: string;
    status: JobStatus;
    request: unknown;
    createdAt: Date;
    startedAt: Date | null;
    finishedAt: Date | null;
    error: JobErrorResponse | null;
  };
  result: unknown;
}

export interface JobListItem {
  id: string;
  status: JobStatus;
  symbol: string | null;
  timeframe: string | null;
  strategy: string | null;
  createdAt: Date;
  finishedAt: Date | null;
  errorCode: string | null;
}

export interface JobListResponse {
  jobs: JobListItem[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
): value is T {
  return (
    typeof value === 'string' && (allowed as readonly string[]).includes(value)
  );
}

function parseEnumArray<T extends string>(
  value: unknown,
  allowed: readonly T[],
  minItems: number,
  maxItems: number,
): T[] {
  if (
    !Array.isArray(value) ||
    value.length < minItems ||
    value.length > maxItems
  ) {
    throw new Error('invalid forecast request');
  }

  const result: T[] = [];

  for (const item of value) {
    if (!isOneOf(item, allowed)) {
      throw new Error('invalid forecast request');
    }

    result.push(item);
  }

  if (new Set(result).size !== result.length) {
    throw new Error('invalid forecast request');
  }

  return result;
}

/**
 * Converts stored JSON into the exact ForecastRequest v1 shape. It throws a
 * generic error (without echoing the payload) when stored data is malformed.
 */
export function normalizeForecastRequest(
  value: unknown,
): NormalizedForecastRequest {
  if (!isRecord(value)) {
    throw new Error('invalid forecast request');
  }

  const { market, symbol, timeframe, candles } = value;

  if (!isOneOf(market, FORECAST_MARKETS)) {
    throw new Error('invalid forecast request');
  }

  if (
    typeof symbol !== 'string' ||
    symbol.length < 1 ||
    symbol.length > 32 ||
    !/^[A-Za-z0-9._=/-]+$/.test(symbol)
  ) {
    throw new Error('invalid forecast request');
  }

  if (!isOneOf(timeframe, FORECAST_TIMEFRAMES)) {
    throw new Error('invalid forecast request');
  }

  const analysis = parseEnumArray(value.analysis, FORECAST_ANALYSES, 1, 4);
  const method = parseEnumArray(value.method, FORECAST_METHODS, 1, 2);

  if (
    typeof candles !== 'number' ||
    !Number.isInteger(candles) ||
    candles < 100 ||
    candles > 5000
  ) {
    throw new Error('invalid forecast request');
  }

  const sessionValue = value.session ?? 'utc';

  if (!isOneOf(sessionValue, FORECAST_SESSIONS)) {
    throw new Error('invalid forecast request');
  }

  const strategyValue = value.strategy;

  if (
    strategyValue !== undefined &&
    strategyValue !== null &&
    (typeof strategyValue !== 'string' ||
      strategyValue.length < 1 ||
      strategyValue.length > 64 ||
      !/^[A-Za-z0-9_-]+$/.test(strategyValue))
  ) {
    throw new Error('invalid forecast request');
  }

  const request: NormalizedForecastRequest = {
    market,
    symbol,
    timeframe,
    analysis,
    method,
    candles,
    session: sessionValue,
    includeLlm: value.includeLlm === true,
  };

  if (typeof strategyValue === 'string') {
    request.strategy = strategyValue;
  }

  return request;
}

export function readJobRequestSummary(value: unknown): {
  symbol: string | null;
  timeframe: string | null;
  strategy: string | null;
} {
  if (!isRecord(value)) {
    return { symbol: null, timeframe: null, strategy: null };
  }

  return {
    symbol: typeof value.symbol === 'string' ? value.symbol : null,
    timeframe: typeof value.timeframe === 'string' ? value.timeframe : null,
    strategy: typeof value.strategy === 'string' ? value.strategy : null,
  };
}
