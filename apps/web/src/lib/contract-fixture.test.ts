import { describe, expect, it } from "vitest";
import fixture from "../../../../contracts/v1/fixtures/forecast-result.valid.json";
import type {
  ForecastAnalysis,
  ForecastMarket,
  ForecastMethod,
  ForecastOperation,
  ForecastResult,
  ForecastSession,
  ForecastTimeframe,
  ForecastWarningCode,
  ModelDirection,
  ModelKind,
  RiskLevel,
} from "./contracts";

// resolveJsonModule widens JSON literals to string/number/boolean. This helper
// mirrors only that widening so `satisfies` still checks the full shape.
type JsonShape<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends null
        ? null
        : T extends undefined
          ? undefined
          : T extends readonly (infer U)[]
            ? JsonShape<U>[]
            : { [K in keyof T]: JsonShape<T[K]> };

// `satisfies` alone permits extra properties on a non-fresh JSON import, so
// this recursive target rejects fixture keys that ForecastResult no longer
// declares at any depth. Typecheck fails on any drift.
type NoExtraKeys<Actual, Expected> = Actual extends readonly (infer A)[]
  ? Expected extends readonly (infer E)[]
    ? NoExtraKeys<A, E>[]
    : unknown
  : Actual extends object
    ? NoExtraKeysObject<Actual, NonNullable<Expected>>
    : unknown;

type NoExtraKeysObject<Actual extends object, Expected> =
  [Expected] extends [object]
    ? {
        [K in keyof Actual]: K extends keyof Expected
          ? NoExtraKeys<Actual[K], NonNullable<Expected[K]>>
          : never;
      }
    : unknown;

// Typecheck fails if the contract fixture and ForecastResult drift apart.
const typedFixture = fixture satisfies JsonShape<ForecastResult> &
  NoExtraKeys<typeof fixture, ForecastResult>;

const MARKETS: readonly ForecastMarket[] = ["crypto", "forex", "stock"];
const TIMEFRAMES: readonly ForecastTimeframe[] = [
  "1m",
  "5m",
  "15m",
  "30m",
  "1h",
  "4h",
  "12h",
  "1d",
];
const SESSIONS: readonly ForecastSession[] = [
  "utc",
  "new_york",
  "japan",
  "california",
  "england",
  "london",
];
const ANALYSES: readonly ForecastAnalysis[] = [
  "technical",
  "fundamental",
  "candle",
  "indicator",
];
const METHODS: readonly ForecastMethod[] = ["ml", "dl"];
const OPERATIONS: readonly ForecastOperation[] = ["long", "short", "stayout"];
const RISK_LEVELS: readonly RiskLevel[] = ["low", "medium", "high"];
const MODEL_KINDS: readonly ModelKind[] = [
  "technical",
  "fundamental",
  "candle_pattern",
  "indicator",
];
const MODEL_DIRECTIONS: readonly ModelDirection[] = ["up", "down", "flat"];
const WARNING_CODES: readonly ForecastWarningCode[] = [
  "NEWS_OFFLINE",
  "SERIES_TRUNCATED",
  "DATA_SOURCE_UNKNOWN",
  "MODEL_ERROR",
  "LEVERAGE_DATASET_MISSING",
  "LLM_UNAVAILABLE",
];

describe("forecast result contract fixture", () => {
  it("uses the expected schema version", () => {
    expect(typedFixture.schemaVersion).toBe("forecast.v1");
  });

  it("uses only allowed meta enums", () => {
    expect(MARKETS).toContain(typedFixture.meta.market);
    expect(TIMEFRAMES).toContain(typedFixture.meta.timeframe);
    expect(SESSIONS).toContain(typedFixture.meta.session);

    for (const analysis of typedFixture.meta.analysis) {
      expect(ANALYSES).toContain(analysis);
    }
    for (const method of typedFixture.meta.methods) {
      expect(METHODS).toContain(method);
    }
  });

  it("uses only allowed signal and risk enums", () => {
    expect(OPERATIONS).toContain(typedFixture.signal.operation);
    expect(RISK_LEVELS).toContain(typedFixture.risk.level);
  });

  it("uses only allowed model enums", () => {
    for (const item of typedFixture.models.items) {
      expect(MODEL_KINDS).toContain(item.kind);
      expect(METHODS).toContain(item.method);
      expect(MODEL_DIRECTIONS).toContain(item.direction);
    }
  });

  it("uses only allowed warning codes", () => {
    for (const warning of typedFixture.warnings) {
      expect(WARNING_CODES).toContain(warning.code);
    }
  });
});
