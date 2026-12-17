import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ForecastResult } from "@/lib/contracts";
import { formatNumber, formatPercent } from "@/lib/format";
import { messages } from "@/lib/messages";
import { PriceChart } from "./price-chart";
import strategyFixture from "../../../../../contracts/v1/fixtures/forecast-result.strategy.json";

const mocks = vi.hoisted(() => ({
  addSeriesCalls: [] as Array<{ options: Record<string, unknown> }>,
  priceLineOptions: [] as Array<Record<string, unknown>>,
  attachedPrimitives: [] as unknown[],
}));

vi.mock("lightweight-charts", () => {
  const makeSeries = () => ({
    setData: vi.fn(),
    applyOptions: vi.fn(),
    createPriceLine: vi.fn((options: Record<string, unknown>) => {
      mocks.priceLineOptions.push(options);
      return { options: () => options, applyOptions: vi.fn() };
    }),
    attachPrimitive: vi.fn((primitive: unknown) => {
      mocks.attachedPrimitives.push(primitive);
    }),
    detachPrimitive: vi.fn(),
  });

  const makeChart = () => ({
    addSeries: vi.fn((_series: unknown, options: Record<string, unknown>) => {
      mocks.addSeriesCalls.push({ options });
      return makeSeries();
    }),
    remove: vi.fn(),
    panes: vi.fn(() => [{ getSeries: () => [], setHeight: vi.fn() }]),
    timeScale: vi.fn(() => ({
      fitContent: vi.fn(),
      timeToCoordinate: vi.fn(() => 0),
    })),
  });

  return {
    createChart: vi.fn(() => makeChart()),
    createSeriesMarkers: vi.fn(() => ({ setMarkers: vi.fn() })),
    CandlestickSeries: "CandlestickSeries",
    HistogramSeries: "HistogramSeries",
    LineSeries: "LineSeries",
    LineStyle: { Solid: 0, Dashed: 1, Dotted: 2 },
  };
});

const baseResult = strategyFixture as unknown as ForecastResult;

const result: ForecastResult = {
  ...baseResult,
  chart: {
    ...(baseResult.chart ?? {}),
    segments: [
      {
        startTime: 1704639600,
        startPrice: 130,
        endTime: 1704643200,
        endPrice: 132,
      },
    ],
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
};

const lastClose = baseResult.series.candles.at(-1)?.close as number;

beforeEach(() => {
  mocks.addSeriesCalls.length = 0;
  mocks.priceLineOptions.length = 0;
  mocks.attachedPrimitives.length = 0;
});

describe("PriceChart", () => {
  it("describes the canvas chart with actionable numbers for screen readers", () => {
    render(<PriceChart result={result} />);

    const chart = screen.getByRole("img", {
      name: messages.forecastChartAriaLabel,
    });
    const describedBy = chart.getAttribute("aria-describedby");

    expect(describedBy).toBeTruthy();

    const summary = document.getElementById(describedBy as string);

    expect(summary).not.toBeNull();
    expect(summary).toHaveClass("sr-only");
    expect(summary).toHaveTextContent(messages.forecastChartSummaryTitle);
    expect(summary).toHaveTextContent(messages.forecastChartSummaryLastClose);
    expect(summary).toHaveTextContent(formatNumber(lastClose));
    expect(summary).toHaveTextContent(formatNumber(result.signal.entry));
    expect(summary).toHaveTextContent(formatNumber(result.signal.stopLoss));

    for (const takeProfit of result.signal.takeProfits) {
      expect(summary).toHaveTextContent(formatNumber(takeProfit));
    }

    expect(summary).toHaveTextContent(
      formatNumber(result.indicatorsLatest.rsi14 as number),
    );
    expect(summary).toHaveTextContent(
      messages.forecastChartFibonacciLevel(formatPercent(61.8)),
    );
    expect(summary).toHaveTextContent(formatNumber(131.5));
    expect(summary?.textContent).not.toMatch(/[0-9]/);

    // 44px touch targets (issue #46) on the layer chips and the bulk action.
    expect(
      screen.getByRole("button", { name: messages.forecastChartEma12 }),
    ).toHaveClass("min-h-11");
    expect(
      screen.getByRole("button", { name: messages.forecastChartShowAllLayers }),
    ).toHaveClass("min-h-11");
  });

  it("localizes every canvas string it owns", () => {
    render(<PriceChart result={result} />);

    const seriesTitles = mocks.addSeriesCalls
      .map(({ options }) => options.title)
      .filter((title): title is string => typeof title === "string");

    expect(seriesTitles).toContain(messages.forecastChartSegment);
    expect(seriesTitles).not.toContain("segment");

    const priceLineTitles = mocks.priceLineOptions
      .map((options) => options.title)
      .filter(
        (title): title is string =>
          typeof title === "string" && title.length > 0,
      );

    expect(priceLineTitles).toContain(
      messages.forecastChartFibonacciLevel(formatPercent(61.8)),
    );
    expect(priceLineTitles.some((title) => /^Fib\b/.test(title))).toBe(false);

    const zoneLabels = mocks.attachedPrimitives.flatMap((primitive) =>
      ((primitive as { zones?: Array<{ label?: string }> }).zones ?? []).map(
        (zone) => zone.label,
      ),
    );

    expect(zoneLabels).toContain(messages.forecastChartGoldenFib);
    expect(zoneLabels).not.toContain("Golden Fib");

    expect(seriesTitles.join(" ")).not.toMatch(/[0-9]/);
    expect(
      priceLineTitles.find((title) => title.includes("فیبوناچی")),
    ).not.toMatch(/[0-9]/);
  });
});
