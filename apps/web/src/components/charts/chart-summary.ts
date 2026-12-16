import type { ForecastOperation, ForecastResult } from "@/lib/contracts";
import { formatNumber, formatPercent } from "@/lib/format";
import { messages } from "@/lib/messages";

export interface ChartSummaryItem {
  label: string;
  value: string;
}

function formatList(values: number[]): string {
  if (values.length === 0) {
    return messages.notAvailable;
  }

  return values.map((value) => formatNumber(value)).join("، ");
}

function operationLabel(operation: ForecastOperation): string {
  switch (operation) {
    case "long":
      return messages.forecastOperationLong;
    case "short":
      return messages.forecastOperationShort;
    case "stayout":
      return messages.forecastOperationStayout;
    default:
      return messages.notAvailable;
  }
}

function isPresent(value: number | null | undefined): value is number {
  return value !== null && value !== undefined && Number.isFinite(value);
}

/**
 * Text alternative for the canvas chart, built from the same result objects
 * the adjacent cards (price, signal, levels) render. Nothing is parsed back
 * out of the canvas.
 */
export function buildChartSummary(
  result: ForecastResult,
  lastClose?: number | null,
): ChartSummaryItem[] {
  const items: ChartSummaryItem[] = [];
  const close = lastClose ?? result.price.current;

  if (isPresent(close)) {
    items.push({
      label: messages.forecastChartSummaryLastClose,
      value: formatNumber(close),
    });
  }

  const { signal } = result;
  items.push({
    label: messages.forecastOperation,
    value: operationLabel(signal.operation),
  });

  if (signal.operation !== "stayout") {
    items.push(
      { label: messages.forecastEntry, value: formatNumber(signal.entry) },
      {
        label: messages.forecastStopLoss,
        value: formatNumber(signal.stopLoss),
      },
      {
        label: messages.forecastTakeProfits,
        value: formatList(signal.takeProfits),
      },
    );
  }

  const indicatorItems: Array<[string, number | null]> = [
    [messages.forecastChartEma12, result.indicatorsLatest.ema12],
    [messages.forecastChartEma26, result.indicatorsLatest.ema26],
    [messages.forecastChartMacd, result.indicatorsLatest.macd],
    [messages.forecastChartRsi, result.indicatorsLatest.rsi14],
    [messages.forecastChartAtr, result.indicatorsLatest.atr14],
    [messages.forecastChartBbWidth, result.indicatorsLatest.bbWidth],
    [messages.forecastChartChannelPos, result.indicatorsLatest.channelPos],
  ];

  for (const [label, value] of indicatorItems) {
    if (isPresent(value)) {
      items.push({ label, value: formatNumber(value) });
    }
  }

  const fibonacci = result.chart?.fibonacci;

  for (const level of fibonacci?.levels ?? []) {
    if (!isPresent(level.ratio) || !isPresent(level.price)) {
      continue;
    }

    items.push({
      label: messages.forecastChartFibonacciLevel(
        formatPercent(level.ratio * 100),
      ),
      value: formatNumber(level.price),
    });
  }

  if (
    fibonacci?.goldenZone &&
    isPresent(fibonacci.goldenZone.low) &&
    isPresent(fibonacci.goldenZone.high)
  ) {
    items.push({
      label: messages.forecastChartGoldenFib,
      value: messages.forecastChartRange(
        formatNumber(fibonacci.goldenZone.low),
        formatNumber(fibonacci.goldenZone.high),
      ),
    });
  }

  return items;
}
