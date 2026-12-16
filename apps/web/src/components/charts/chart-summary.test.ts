import { describe, expect, it } from "vitest";
import type { ForecastResult } from "@/lib/contracts";
import { formatNumber, formatPercent } from "@/lib/format";
import { messages } from "@/lib/messages";
import { buildChartSummary } from "./chart-summary";
import strategyFixture from "../../../../../contracts/v1/fixtures/forecast-result.strategy.json";

const baseResult = strategyFixture as unknown as ForecastResult;

function makeResult(overrides: Partial<ForecastResult> = {}): ForecastResult {
  return { ...baseResult, ...overrides };
}

function findItem(result: ForecastResult, label: string) {
  return buildChartSummary(result).find((item) => item.label === label);
}

describe("buildChartSummary", () => {
  it("summarizes last close, trade levels, indicators and Fibonacci in Persian digits", () => {
    const result = makeResult({
      chart: {
        ...(baseResult.chart ?? {}),
        fibonacci: {
          anchor: {
            startTime: 1704639600,
            endTime: 1704643200,
            startPrice: 130,
            endPrice: 133,
          },
          levels: [{ ratio: 0.618, price: 131.5 }],
          goldenZone: { low: 131, high: 132 },
        },
      },
    });
    const lastClose = baseResult.series.candles.at(-1)?.close as number;
    const summary = buildChartSummary(result, lastClose);
    const text = summary.map((item) => `${item.label} ${item.value}`).join(" ");

    expect(text).toContain(
      `${messages.forecastChartSummaryLastClose} ${formatNumber(lastClose)}`,
    );
    expect(text).toContain(
      `${messages.forecastEntry} ${formatNumber(baseResult.signal.entry)}`,
    );
    expect(text).toContain(`${messages.forecastStopLoss}`);
    expect(text).toContain(`${messages.forecastTakeProfits}`);
    expect(text).toContain(
      `${messages.forecastChartEma12} ${formatNumber(
        baseResult.indicatorsLatest.ema12 as number,
      )}`,
    );
    expect(text).toContain(
      `${messages.forecastChartFibonacciLevel(formatPercent(61.8))} ${formatNumber(131.5)}`,
    );
    expect(text).toContain(messages.forecastChartGoldenFib);
    expect(text).toMatch(/[۰-۹]/);
    expect(text).not.toMatch(/Golden Fib|segment/);
  });

  it("omits entry and targets when there is no trade", () => {
    const result = makeResult({
      signal: {
        ...baseResult.signal,
        operation: "stayout",
      },
    });

    expect(findItem(result, messages.forecastOperation)?.value).toBe(
      messages.forecastOperationStayout,
    );
    expect(findItem(result, messages.forecastEntry)).toBeUndefined();
    expect(findItem(result, messages.forecastStopLoss)).toBeUndefined();
    expect(findItem(result, messages.forecastTakeProfits)).toBeUndefined();
  });

  it("skips missing indicators and invalid Fibonacci levels", () => {
    const result = makeResult({
      indicatorsLatest: {
        ...baseResult.indicatorsLatest,
        macd: null,
        rsi14: null,
      },
      chart: {
        ...(baseResult.chart ?? {}),
        fibonacci: {
          anchor: {
            startTime: 1704639600,
            endTime: 1704643200,
            startPrice: 130,
            endPrice: 133,
          },
          levels: [
            { ratio: Number.NaN, price: 131 },
            { ratio: 0.382, price: Number.NaN },
            { ratio: 0.5, price: 131.75 },
          ],
          goldenZone: null,
        },
      },
    });

    expect(findItem(result, messages.forecastChartMacd)).toBeUndefined();
    expect(findItem(result, messages.forecastChartRsi)).toBeUndefined();
    expect(
      findItem(result, messages.forecastChartFibonacciLevel(formatPercent(50))),
    ).toEqual({
      label: messages.forecastChartFibonacciLevel(formatPercent(50)),
      value: formatNumber(131.75),
    });
    expect(findItem(result, messages.forecastChartGoldenFib)).toBeUndefined();
  });

  it("falls back to the current price when no candle close is supplied", () => {
    const result = makeResult();

    expect(
      findItem(result, messages.forecastChartSummaryLastClose)?.value,
    ).toBe(formatNumber(baseResult.price.current));
  });
});
