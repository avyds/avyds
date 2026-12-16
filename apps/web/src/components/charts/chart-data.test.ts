import { describe, expect, it } from "vitest";
import type {
  ForecastCandle,
  ForecastIndicatorPoint,
  ForecastSeries,
} from "@/lib/contracts";
import { mapCandles, mapIndicator, mapPriceChartData } from "./chart-data";

function makeCandle(overrides: Partial<ForecastCandle> = {}): ForecastCandle {
  return {
    time: 1730000000,
    open: 100,
    high: 110,
    low: 90,
    close: 105,
    volume: 10,
    ...overrides,
  };
}

function makeIndicator(
  overrides: Partial<ForecastIndicatorPoint> = {},
): ForecastIndicatorPoint {
  return {
    time: 1730000000,
    value: 100,
    ...overrides,
  };
}

function makeSeries(overrides: Partial<ForecastSeries> = {}): ForecastSeries {
  return {
    limit: 300,
    totalCandles: 2,
    truncated: false,
    candles: [],
    indicators: {
      ema12: [],
      ema26: [],
      bbUpper: [],
      bbLower: [],
    },
    ...overrides,
  };
}

describe("chart-data", () => {
  it("maps candles to chart points", () => {
    const mapped = mapCandles([makeCandle()]);

    expect(mapped).toEqual([
      {
        time: 1730000000,
        open: 100,
        high: 110,
        low: 90,
        close: 105,
        volume: 10,
      },
    ]);
  });

  it("sorts candles ascending and keeps the last duplicate timestamp", () => {
    const mapped = mapCandles([
      makeCandle({ time: 1730003600, open: 190, high: 205, low: 185, close: 200 }),
      makeCandle({ time: 1730000000, open: 95, high: 105, low: 90, close: 100 }),
      makeCandle({ time: 1730003600, open: 240, high: 255, low: 235, close: 250 }),
    ]);

    expect(mapped.map((candle) => candle.time)).toEqual([
      1730000000, 1730003600,
    ]);
    expect(mapped[1].close).toBe(250);
  });

  it("maps, sorts, and deduplicates indicator points", () => {
    const mapped = mapIndicator([
      makeIndicator({ time: 1730003600, value: 20 }),
      makeIndicator({ time: 1730000000, value: 10 }),
      makeIndicator({ time: 1730003600, value: 30 }),
    ]);

    expect(mapped).toEqual([
      { time: 1730000000, value: 10 },
      { time: 1730003600, value: 30 },
    ]);
  });

  it("returns empty arrays for empty input and maps every indicator series", () => {
    expect(mapCandles([])).toEqual([]);
    expect(mapIndicator([])).toEqual([]);

    const mapped = mapPriceChartData(
      makeSeries({
        candles: [makeCandle()],
        indicators: {
          ema12: [makeIndicator({ value: 1 })],
          ema26: [makeIndicator({ value: 2 })],
          bbUpper: [makeIndicator({ value: 3 })],
          bbLower: [makeIndicator({ value: 4 })],
        },
      }),
    );

    expect(mapped.candles).toHaveLength(1);
    expect(mapped.ema12).toEqual([{ time: 1730000000, value: 1 }]);
    expect(mapped.ema26).toEqual([{ time: 1730000000, value: 2 }]);
    expect(mapped.bbUpper).toEqual([{ time: 1730000000, value: 3 }]);
    expect(mapped.bbLower).toEqual([{ time: 1730000000, value: 4 }]);
  });

  it("drops invalid candle and indicator values without crashing", () => {
    const mapped = mapCandles([
      makeCandle({ open: Number.NaN }),
      makeCandle({ time: 1730003600, high: Number.POSITIVE_INFINITY }),
      makeCandle({ time: 1730007200, low: 120, high: 110 }),
      makeCandle({ time: 1730010800, volume: Number.NaN }),
      makeCandle({ time: 1730014400 }),
    ]);
    const indicators = mapIndicator([
      makeIndicator({ value: Number.NaN }),
      makeIndicator({ time: Number.NaN }),
      makeIndicator({ time: 1730018000, value: Number.NEGATIVE_INFINITY }),
    ]);

    expect(mapped.map((candle) => candle.time)).toEqual([1730014400]);
    expect(indicators).toEqual([]);
  });

  it("rejects candles whose open or close is outside the high-low range", () => {
    const mapped = mapCandles([
      makeCandle({ time: 1730000000, close: 120, high: 110, low: 90 }),
      makeCandle({ time: 1730003600, open: 80, high: 110, low: 90 }),
      makeCandle({ time: 1730007200 }),
    ]);

    expect(mapped.map((candle) => candle.time)).toEqual([1730007200]);
  });

  it("maps optional RSI, MACD and VWAP indicator arrays", () => {
    const mapped = mapPriceChartData(
      makeSeries({
        indicators: {
          ema12: [],
          ema26: [],
          bbUpper: [],
          bbLower: [],
          rsi14: [makeIndicator({ value: 55 })],
          macd: [makeIndicator({ value: 1.2 })],
          macdSignal: [makeIndicator({ value: 1.1 })],
          macdHistogram: [makeIndicator({ value: 0.1 })],
          vwap: [makeIndicator({ value: 101 })],
        },
      }),
    );

    expect(mapped.rsi14).toHaveLength(1);
    expect(mapped.macd).toHaveLength(1);
    expect(mapped.macdSignal).toHaveLength(1);
    expect(mapped.macdHistogram).toHaveLength(1);
    expect(mapped.vwap).toHaveLength(1);
  });

  it("returns empty arrays when input arrays are absent", () => {
    expect(mapCandles(undefined)).toEqual([]);
    expect(mapCandles(null)).toEqual([]);
    expect(mapIndicator(undefined)).toEqual([]);
    expect(mapIndicator(null)).toEqual([]);

    const mapped = mapPriceChartData(
      makeSeries({ candles: undefined, indicators: undefined }),
    );

    expect(mapped).toEqual({
      candles: [],
      ema12: [],
      ema26: [],
      bbUpper: [],
      bbLower: [],
      rsi14: [],
      macd: [],
      macdSignal: [],
      macdHistogram: [],
      vwap: [],
    });
  });

  it("rejects non-positive and non-integer timestamps", () => {
    const mapped = mapCandles([
      makeCandle({ time: 0 }),
      makeCandle({ time: -1 }),
      makeCandle({ time: 1730000000.5 }),
      makeCandle({ time: 1730003600 }),
    ]);

    expect(mapped.map((candle) => candle.time)).toEqual([1730003600]);
  });
});
