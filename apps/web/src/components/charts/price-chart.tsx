"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type ISeriesPrimitive,
  type SeriesType,
  type IPrimitivePaneRenderer,
  type IPrimitivePaneView,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
  type IPriceLine,
  type ISeriesMarkersPluginApi,
} from "lightweight-charts";
import { chartTokens } from "@/lib/chart-tokens";
import { formatNumber, formatPercent } from "@/lib/format";
import { messages } from "@/lib/messages";
import type {
  ChartLine,
  ChartOverlay,
  ChartTone,
  ChartZone,
  ForecastResult,
} from "@/lib/contracts";
import { mapPriceChartData } from "./chart-data";
import { buildChartSummary } from "./chart-summary";

const TONE_COLORS: Record<ChartTone, string> = chartTokens.tone;

type LayerKey =
  | "volume"
  | "ema12"
  | "ema26"
  | "bollinger"
  | "rsi"
  | "macd"
  | "vwap"
  | "tradeLevels"
  | "strategyOverlays";

type LayerVisibility = Record<LayerKey, boolean>;

const DEFAULT_LAYER_VISIBILITY: LayerVisibility = {
  volume: true,
  ema12: true,
  ema26: true,
  bollinger: true,
  rsi: true,
  macd: true,
  vwap: true,
  tradeLevels: true,
  strategyOverlays: true,
};

function sanitizeVisibility(value: unknown): LayerVisibility {
  const next: LayerVisibility = { ...DEFAULT_LAYER_VISIBILITY };

  if (value && typeof value === "object") {
    for (const key of Object.keys(
      DEFAULT_LAYER_VISIBILITY,
    ) as LayerKey[]) {
      const candidate = (value as Record<string, unknown>)[key];
      if (typeof candidate === "boolean") {
        next[key] = candidate;
      }
    }
  }

  return next;
}

function lineStyle(style: string | undefined): LineStyle {
  if (style === "dashed") {
    return LineStyle.Dashed;
  }

  if (style === "dotted") {
    return LineStyle.Dotted;
  }

  return LineStyle.Solid;
}

function isFiniteNumber(value: number): boolean {
  return Number.isFinite(value);
}

interface ZonePrimitiveOptions {
  chart: IChartApi;
  series: ISeriesApi<SeriesType>;
  zones: ChartZone[];
}

class ZonePrimitive implements ISeriesPrimitive<Time> {
  private options: ZonePrimitiveOptions | null = null;

  constructor(private readonly zones: ChartZone[]) {}

  attached(param: { chart: IChartApi; series: ISeriesApi<SeriesType> }): void {
    this.options = { ...param, zones: this.zones };
  }

  detached(): void {
    this.options = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [
      {
        renderer: (): IPrimitivePaneRenderer | null => ({
          draw: (target) => {
            const options = this.options;

            if (!options || options.zones.length === 0) {
              return;
            }

            target.useMediaCoordinateSpace(({ context }) => {
              for (const zone of options.zones) {
                const x1 = options.chart
                  .timeScale()
                  .timeToCoordinate(zone.startTime as Time);
                const x2 = options.chart
                  .timeScale()
                  .timeToCoordinate(zone.endTime as Time);
                const yHigh = options.series.priceToCoordinate(zone.high);
                const yLow = options.series.priceToCoordinate(zone.low);

                if (
                  x1 === null ||
                  x2 === null ||
                  yHigh === null ||
                  yLow === null
                ) {
                  continue;
                }

                const left = Math.min(x1, x2);
                const width = Math.max(1, Math.abs(x2 - x1));
                const top = Math.min(yHigh, yLow);
                const height = Math.max(1, Math.abs(yLow - yHigh));
                const color =
                  TONE_COLORS[zone.tone ?? "neutral"] ?? TONE_COLORS.neutral;
                const alpha = Math.round(
                  Math.max(0, Math.min(1, zone.opacity ?? 0.12)) * 255,
                )
                  .toString(16)
                  .padStart(2, "0");

                context.fillStyle = `${color}${alpha}`;
                context.fillRect(left, top, width, height);
                context.strokeStyle = `${color}99`;
                context.lineWidth = 1;
                context.strokeRect(left, top, width, height);

                if (zone.label) {
                  context.fillStyle = color;
                  context.font = "11px Vazirmatn, Tahoma, sans-serif";
                  context.fillText(zone.label, left + 4, Math.max(12, top - 4));
                }
              }
            });
          },
        }),
      },
    ];
  }
}

interface ZoneEntry {
  primitive: ZonePrimitive;
  series: ISeriesApi<"Candlestick">;
  attached: boolean;
}

interface SeriesRefs {
  candle?: ISeriesApi<"Candlestick">;
  volume?: ISeriesApi<"Histogram">;
  rsi?: ISeriesApi<"Line">;
  macdHist?: ISeriesApi<"Histogram">;
  macd?: ISeriesApi<"Line">;
  macdSignal?: ISeriesApi<"Line">;
  vwap?: ISeriesApi<"Line">;
  ema12?: ISeriesApi<"Line">;
  ema26?: ISeriesApi<"Line">;
  bbUpper?: ISeriesApi<"Line">;
  bbLower?: ISeriesApi<"Line">;
  overlayLineSeries: ISeriesApi<"Line">[];
  tradePriceLines: IPriceLine[];
  strategyPriceLines: IPriceLine[];
  markers?: ISeriesMarkersPluginApi<Time>;
  markersData: SeriesMarker<Time>[];
  zoneEntries: ZoneEntry[];
}

function overlayLineColor(line: ChartLine): string {
  return TONE_COLORS[line.tone ?? "level"] ?? TONE_COLORS.level;
}

function mapMarkers(
  overlay: ChartOverlay | null | undefined,
): SeriesMarker<Time>[] {
  if (!overlay) {
    return [];
  }

  return (overlay.markers ?? []).slice(0, 60).map((marker) => ({
    time: marker.time as Time,
    position: marker.position ?? "aboveBar",
    shape: marker.shape ?? "circle",
    color: TONE_COLORS[marker.tone ?? "neutral"] ?? TONE_COLORS.neutral,
    text: marker.text || undefined,
    size: 1,
  }));
}

export function PriceChart({ result }: { result: ForecastResult }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRefs = useRef<SeriesRefs | null>(null);

  const data = useMemo(
    () => mapPriceChartData(result.series),
    [result.series],
  );
  const overlay = result.chart;
  const hasCandles = data.candles.length > 0;
  const summaryId = useId();
  const summaryItems = useMemo(
    () =>
      buildChartSummary(
        result,
        data.candles[data.candles.length - 1]?.close ?? null,
      ),
    [result, data.candles],
  );

  const [visibility, setVisibility] = useState<LayerVisibility>(() => {
    const next: LayerVisibility = {
      ...DEFAULT_LAYER_VISIBILITY,
    };

    if (typeof window !== "undefined" && window.innerWidth < 640) {
      next.rsi = false;
      next.macd = false;
      next.volume = false;
      next.bollinger = false;
    }

    return next;
  });
  const visibilityRef = useRef<LayerVisibility>({
    ...DEFAULT_LAYER_VISIBILITY,
  });

  useEffect(() => {
    visibilityRef.current = visibility;
  }, [visibility]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const raw = window.localStorage.getItem("signalo.chartVisibility");
        if (raw) {
          setVisibility(sanitizeVisibility(JSON.parse(raw)));
        }
      } catch {
        // Ignore storage errors; defaults remain active.
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        "signalo.chartVisibility",
        JSON.stringify(visibility),
      );
    } catch {
      // Ignore storage errors.
    }
  }, [visibility]);

  const priceLines = useMemo(() => {
    const lines: Array<{
      price: number;
      color: string;
      title: string;
      style: LineStyle;
    }> = [];
    const add = (
      price: number,
      title: string,
      color: string,
      style: LineStyle,
    ) => {
      if (!isFiniteNumber(price) || price <= 0) {
        return;
      }

      if (lines.some((line) => Math.abs(line.price - price) < 1e-9)) {
        return;
      }

      lines.push({ price, title, color, style });
    };

    if (overlay) {
      for (const line of (overlay.priceLines ?? []).slice(0, 20)) {
        add(
          line.price,
          line.title,
          TONE_COLORS[line.tone ?? "level"] ?? TONE_COLORS.level,
          lineStyle(line.style),
        );
      }
    } else {
      if (result.signal.operation !== "stayout") {
        add(
          result.signal.entry,
          messages.forecastChartEntry,
          TONE_COLORS.entry,
          LineStyle.Dashed,
        );
        add(
          result.signal.stopLoss,
          messages.forecastChartStopLoss,
          TONE_COLORS.stop,
          LineStyle.Dashed,
        );
        result.signal.takeProfits.forEach((price, index) => {
          add(
            price,
            messages.forecastTakeProfitLine(formatNumber(index + 1)),
            TONE_COLORS.target,
            LineStyle.Dashed,
          );
        });
      }

      result.levels.support.forEach((price) => {
        add(price, messages.forecastSupportLevels, TONE_COLORS.support, LineStyle.Dashed);
      });
      result.levels.resistance.forEach((price) => {
        add(
          price,
          messages.forecastResistanceLevels,
          TONE_COLORS.resistance,
          LineStyle.Dashed,
        );
      });
    }

    return lines;
  }, [overlay, result.levels, result.signal]);

  const legend = useMemo(() => {
    const items: Array<{ label: string; color: string }> = [];
    const add = (label: string, color: string) => {
      if (!items.some((item) => item.label === label)) {
        items.push({ label, color });
      }
    };

    if (data.ema12.length > 0) {
      add(messages.forecastChartEma12, chartTokens.series.ema12);
    }
    if (data.ema26.length > 0) {
      add(messages.forecastChartEma26, chartTokens.series.ema26);
    }
    if (data.bbUpper.length > 0) {
      add(messages.forecastChartBbUpper, chartTokens.series.bollingerUpper);
    }
    if (data.bbLower.length > 0) {
      add(messages.forecastChartBbLower, chartTokens.series.bollingerLower);
    }
    if (data.vwap.length > 0) {
      add(messages.forecastChartVwap, chartTokens.series.vwap);
    }
    for (const line of overlay?.lines ?? []) {
      add(line.label, overlayLineColor(line));
    }
    for (const line of priceLines) {
      add(line.title, line.color);
    }
    for (const zone of overlay?.zones ?? []) {
      add(zone.label, TONE_COLORS[zone.tone ?? "neutral"] ?? TONE_COLORS.neutral);
    }
    for (const pattern of overlay?.patterns ?? []) {
      add(pattern.name, TONE_COLORS.bearish);
    }

    return items;
  }, [data, overlay, priceLines]);

  const toggleLayer = useCallback((key: LayerKey) => {
    setVisibility((previous) => ({ ...previous, [key]: !previous[key] }));
  }, []);

  const showAllLayers = useCallback(() => {
    setVisibility({ ...DEFAULT_LAYER_VISIBILITY });
  }, []);

  const applyVisibility = useCallback(
    (chart: IChartApi, refs: SeriesRefs, nextVisibility: LayerVisibility) => {
      refs.volume?.applyOptions({ visible: nextVisibility.volume });
      refs.ema12?.applyOptions({ visible: nextVisibility.ema12 });
      refs.ema26?.applyOptions({ visible: nextVisibility.ema26 });
      refs.bbUpper?.applyOptions({ visible: nextVisibility.bollinger });
      refs.bbLower?.applyOptions({ visible: nextVisibility.bollinger });
      refs.rsi?.applyOptions({ visible: nextVisibility.rsi });
      refs.macdHist?.applyOptions({ visible: nextVisibility.macd });
      refs.macd?.applyOptions({ visible: nextVisibility.macd });
      refs.macdSignal?.applyOptions({ visible: nextVisibility.macd });
      refs.vwap?.applyOptions({ visible: nextVisibility.vwap });

      for (const series of refs.overlayLineSeries) {
        series.applyOptions({ visible: nextVisibility.strategyOverlays });
      }

      for (const priceLine of refs.tradePriceLines) {
        priceLine.applyOptions({
          lineVisible: nextVisibility.tradeLevels,
          axisLabelVisible: nextVisibility.tradeLevels,
        });
      }

      for (const priceLine of refs.strategyPriceLines) {
        priceLine.applyOptions({
          lineVisible: nextVisibility.strategyOverlays,
          axisLabelVisible: nextVisibility.strategyOverlays,
        });
      }

      if (refs.markers) {
        refs.markers.setMarkers(
          nextVisibility.strategyOverlays ? refs.markersData : [],
        );
      }

      for (const entry of refs.zoneEntries) {
        try {
          if (nextVisibility.strategyOverlays && !entry.attached) {
            entry.series.attachPrimitive(
              entry.primitive as unknown as ISeriesPrimitive<Time>,
            );
            entry.attached = true;
          } else if (!nextVisibility.strategyOverlays && entry.attached) {
            entry.series.detachPrimitive(
              entry.primitive as unknown as ISeriesPrimitive<Time>,
            );
            entry.attached = false;
          }
        } catch {
          // Keep the rest of the visibility update working.
        }
      }

      const findPaneIndex = (series: ISeriesApi<SeriesType> | undefined) => {
        if (!series) {
          return -1;
        }

        return chart
          .panes()
          .findIndex((pane) => pane.getSeries().includes(series));
      };

      const paneHeights = new Map<number, number>();
      const volumePaneIndex = findPaneIndex(refs.volume);
      if (volumePaneIndex >= 0) {
        paneHeights.set(volumePaneIndex, nextVisibility.volume ? 60 : 0);
      }
      const rsiPaneIndex = findPaneIndex(refs.rsi);
      if (rsiPaneIndex >= 0) {
        paneHeights.set(rsiPaneIndex, nextVisibility.rsi ? 60 : 0);
      }
      const macdSeries =
        refs.macdHist ?? refs.macd ?? refs.macdSignal;
      const macdPaneIndex = findPaneIndex(macdSeries);
      if (macdPaneIndex >= 0) {
        paneHeights.set(macdPaneIndex, nextVisibility.macd ? 60 : 0);
      }

      const panes = chart.panes();
      for (const [paneIndex, height] of paneHeights) {
        try {
          panes[paneIndex]?.setHeight(Math.max(0, height));
        } catch {
          // Some chart versions may reject zero-height panes.
        }
      }
    },
    [],
  );

  useEffect(() => {
    const container = containerRef.current;

    if (!hasCandles || !container) {
      return;
    }

    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { color: chartTokens.chart.background },
        textColor: chartTokens.chart.text,
        fontFamily:
          chartTokens.chart.fontFamily,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: chartTokens.chart.grid },
        horzLines: { color: chartTokens.chart.grid },
      },
      rightPriceScale: { borderColor: chartTokens.chart.axisBorder },
      timeScale: {
        borderColor: chartTokens.chart.axisBorder,
        timeVisible: true,
        secondsVisible: false,
      },
    });

    chartRef.current = chart;
    const refs: SeriesRefs = {
      overlayLineSeries: [],
      tradePriceLines: [],
      strategyPriceLines: [],
      markersData: [],
      zoneEntries: [],
    };
    seriesRefs.current = refs;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: chartTokens.tone.bullish,
      downColor: chartTokens.tone.bearish,
      borderVisible: false,
      wickUpColor: chartTokens.tone.bullish,
      wickDownColor: chartTokens.tone.bearish,
    });

    refs.candle = candleSeries;
    candleSeries.setData(data.candles);

    const volumeSeries = chart.addSeries(
      HistogramSeries,
      {
        priceFormat: { type: "volume" },
        priceLineVisible: false,
        lastValueVisible: false,
      },
      1,
    );
    refs.volume = volumeSeries;
    volumeSeries.setData(
      data.candles.map((candle) => ({
        time: candle.time,
        value: candle.volume,
        color: candle.close >= candle.open ? chartTokens.alpha.bullish : chartTokens.alpha.bearish,
      })),
    );

    if (data.rsi14.length > 0) {
      const rsi = chart.addSeries(
        LineSeries,
        {
          color: chartTokens.series.rsi,
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
        },
        2,
      );
      refs.rsi = rsi;
      rsi.setData(data.rsi14);
      rsi.createPriceLine({
        price: 70,
        color: chartTokens.alpha.overbought,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: "",
      });
      rsi.createPriceLine({
        price: 30,
        color: chartTokens.alpha.oversold,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: "",
      });
    }

    if (data.macdHistogram.length > 0 || data.macd.length > 0) {
      const histogram = chart.addSeries(
        HistogramSeries,
        { priceLineVisible: false, lastValueVisible: false },
        3,
      );
      refs.macdHist = histogram;
      histogram.setData(
        data.macdHistogram.map((point) => ({
          time: point.time,
          value: point.value,
          color: point.value >= 0 ? chartTokens.alpha.bullish : chartTokens.alpha.bearish,
        })),
      );

      if (data.macd.length > 0) {
        const macd = chart.addSeries(
          LineSeries,
          {
            color: chartTokens.series.macd,
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: false,
          },
          3,
        );
        refs.macd = macd;
        macd.setData(data.macd);
      }

      if (data.macdSignal.length > 0) {
        const signal = chart.addSeries(
          LineSeries,
          {
            color: chartTokens.series.macdSignal,
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
          },
          3,
        );
        refs.macdSignal = signal;
        signal.setData(data.macdSignal);
      }
    }

    if (data.vwap.length > 0) {
      const vwap = chart.addSeries(LineSeries, {
        color: chartTokens.series.vwap,
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      refs.vwap = vwap;
      vwap.setData(data.vwap);
    }

    if (data.ema12.length >= 2) {
      const ema12 = chart.addSeries(LineSeries, {
        color: chartTokens.series.ema12,
        lineWidth: 2,
        title: messages.forecastChartEma12,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      ema12.setData(data.ema12);
      refs.ema12 = ema12;
    }

    if (data.ema26.length >= 2) {
      const ema26 = chart.addSeries(LineSeries, {
        color: chartTokens.series.ema26,
        lineWidth: 2,
        title: messages.forecastChartEma26,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      ema26.setData(data.ema26);
      refs.ema26 = ema26;
    }

    if (data.bbUpper.length >= 2) {
      const bbUpper = chart.addSeries(LineSeries, {
        color: chartTokens.series.bollingerUpper,
        lineWidth: 1,
        title: messages.forecastChartBbUpper,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      bbUpper.setData(data.bbUpper);
      refs.bbUpper = bbUpper;
    }

    if (data.bbLower.length >= 2) {
      const bbLower = chart.addSeries(LineSeries, {
        color: chartTokens.series.bollingerLower,
        lineWidth: 1,
        title: messages.forecastChartBbLower,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      bbLower.setData(data.bbLower);
      refs.bbLower = bbLower;
    }

    const addPriceLine = (
      price: number,
      title: string,
      color: string,
      style: LineStyle,
      target: IPriceLine[] = refs.tradePriceLines,
    ) => {
      if (!isFiniteNumber(price) || price <= 0) {
        return;
      }

      const allPriceLines = [
        ...refs.tradePriceLines,
        ...refs.strategyPriceLines,
      ];
      if (
        allPriceLines.some(
          (priceLine) =>
            Math.abs(priceLine.options().price - price) < 1e-9,
        )
      ) {
        return;
      }

      const priceLine = candleSeries.createPriceLine({
        price,
        color,
        lineWidth: 1,
        lineStyle: style,
        axisLabelVisible: true,
        title,
      });
      target.push(priceLine);
    };

    if (overlay) {
      for (const line of (overlay.priceLines ?? []).slice(0, 20)) {
        addPriceLine(
          line.price,
          line.title,
          TONE_COLORS[line.tone ?? "level"] ?? TONE_COLORS.level,
          lineStyle(line.style),
          refs.strategyPriceLines,
        );
      }
    } else {
      if (result.signal.operation !== "stayout") {
        addPriceLine(
          result.signal.entry,
          messages.forecastChartEntry,
          TONE_COLORS.entry,
          LineStyle.Dashed,
        );
        addPriceLine(
          result.signal.stopLoss,
          messages.forecastChartStopLoss,
          TONE_COLORS.stop,
          LineStyle.Dashed,
        );
        result.signal.takeProfits.forEach((price, index) => {
          addPriceLine(
            price,
            messages.forecastTakeProfitLine(formatNumber(index + 1)),
            TONE_COLORS.target,
            LineStyle.Dashed,
          );
        });
      }

      result.levels.support.forEach((price) => {
        addPriceLine(
          price,
          messages.forecastSupportLevels,
          TONE_COLORS.support,
          LineStyle.Dashed,
        );
      });
      result.levels.resistance.forEach((price) => {
        addPriceLine(
          price,
          messages.forecastResistanceLevels,
          TONE_COLORS.resistance,
          LineStyle.Dashed,
        );
      });
    }

    for (const line of overlay?.lines ?? []) {
      const series = chart.addSeries(LineSeries, {
        color: overlayLineColor(line),
        lineWidth: 2,
        lineStyle: lineStyle(line.style),
        title: line.label,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      series.setData(
        (line.points ?? []).map((point) => ({
          time: point.time as UTCTimestamp,
          value: point.value,
        })),
      );
      refs.overlayLineSeries.push(series);
    }

    for (const segment of overlay?.segments ?? []) {
      const series = chart.addSeries(LineSeries, {
        color: TONE_COLORS[segment.tone ?? "level"] ?? TONE_COLORS.level,
        lineWidth: 2,
        lineStyle: lineStyle(segment.style),
        title: segment.label || messages.forecastChartSegment,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      series.setData([
        {
          time: segment.startTime as UTCTimestamp,
          value: segment.startPrice,
        },
        {
          time: segment.endTime as UTCTimestamp,
          value: segment.endPrice,
        },
      ]);
      refs.overlayLineSeries.push(series);
    }

    for (const pattern of overlay?.patterns ?? []) {
      for (const boundary of pattern.boundaryLines ?? []) {
        const series = chart.addSeries(LineSeries, {
          color: chartTokens.series.pattern,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          title: pattern.name,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        series.setData([
          {
            time: boundary.startTime as UTCTimestamp,
            value: boundary.startPrice,
          },
          {
            time: boundary.endTime as UTCTimestamp,
            value: boundary.endPrice,
          },
        ]);
        refs.overlayLineSeries.push(series);
      }
    }

    if (overlay?.prediction) {
      const prediction = overlay.prediction;
      const lastCandle = data.candles[data.candles.length - 1];
      if (lastCandle) {
        const series = chart.addSeries(LineSeries, {
          color: TONE_COLORS.prediction,
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          title: prediction.label,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        series.setData([
          { time: lastCandle.time, value: lastCandle.close },
          {
            time: prediction.time as UTCTimestamp,
            value: prediction.price,
          },
        ]);
        refs.overlayLineSeries.push(series);
      }
    }

    const candleTimes = new Set(data.candles.map((candle) => candle.time));
    const markers = mapMarkers(overlay).filter((marker) =>
      candleTimes.has(marker.time as UTCTimestamp),
    );
    refs.markersData = markers;
    if (markers.length > 0) {
      refs.markers = createSeriesMarkers(candleSeries, markers);
    }

    const attachZone = (zones: ChartZone[]) => {
      if (zones.length === 0) {
        return;
      }

      const primitive = new ZonePrimitive(zones);
      candleSeries.attachPrimitive(
        primitive as unknown as ISeriesPrimitive<Time>,
      );
      refs.zoneEntries.push({
        primitive,
        series: candleSeries,
        attached: true,
      });
    };

    attachZone(overlay?.zones ?? []);

    if (overlay?.orderBlock) {
      attachZone([
        {
          startTime: overlay.orderBlock.startTime,
          endTime: overlay.orderBlock.endTime,
          low: overlay.orderBlock.low,
          high: overlay.orderBlock.high,
          label: overlay.orderBlock.label,
          tone: overlay.orderBlock.tone,
          opacity: 0.16,
        },
      ]);
    }

    if (overlay?.fibonacci) {
      for (const level of overlay.fibonacci.levels ?? []) {
        addPriceLine(
          level.price,
          messages.forecastChartFibonacciLevel(
            formatPercent(level.ratio * 100),
          ),
          chartTokens.series.fibonacci,
          LineStyle.Dotted,
          refs.strategyPriceLines,
        );
      }

      if (overlay.fibonacci.goldenZone) {
        attachZone([
          {
            startTime: overlay.fibonacci.anchor.startTime,
            endTime: overlay.fibonacci.anchor.endTime,
            low: overlay.fibonacci.goldenZone.low,
            high: overlay.fibonacci.goldenZone.high,
            label: messages.forecastChartGoldenFib,
            tone: "target",
            opacity: 0.2,
          },
        ]);
      }
    }

    const panes = chart.panes();
    if (panes[0]) {
      panes[0].setHeight(300);
    }

    chart.timeScale().fitContent();
    applyVisibility(chart, refs, visibilityRef.current);

    return () => {
      chart.remove();
      chartRef.current = null;
      seriesRefs.current = null;
    };
  }, [data, hasCandles, overlay, priceLines, result.levels, result.signal, applyVisibility]);

  useEffect(() => {
    const chart = chartRef.current;
    const refs = seriesRefs.current;

    if (!chart || !refs) {
      return;
    }

    applyVisibility(chart, refs, visibility);
  }, [visibility, applyVisibility]);

  const layers: Array<{ key: LayerKey; label: string; color: string }> = [
    { key: "ema12", label: messages.forecastChartEma12, color: chartTokens.series.ema12 },
    { key: "ema26", label: messages.forecastChartEma26, color: chartTokens.series.ema26 },
    {
      key: "bollinger",
      label: messages.forecastChartBollinger,
      color: chartTokens.series.bollingerUpper,
    },
    { key: "rsi", label: messages.forecastChartRsi, color: chartTokens.series.rsi },
    { key: "macd", label: messages.forecastChartMacd, color: chartTokens.series.macd },
    { key: "vwap", label: messages.forecastChartVwap, color: chartTokens.series.vwap },
    { key: "volume", label: messages.forecastChartVolume, color: chartTokens.series.volume },
    {
      key: "tradeLevels",
      label: messages.forecastChartTradeLevels,
      color: chartTokens.series.ema12,
    },
    {
      key: "strategyOverlays",
      label: messages.forecastChartStrategyOverlays,
      color: chartTokens.series.pattern,
    },
  ];

  if (!hasCandles) {
    return <p className="text-sm text-muted">{messages.forecastChartEmpty}</p>;
  }

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-line bg-canvas/60 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-ink-soft">
            {messages.forecastChartLayers}
          </p>
          <button
            type="button"
            onClick={showAllLayers}
            className="inline-flex min-h-11 items-center text-xs font-semibold text-mint-700 transition-colors hover:text-mint-800 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {messages.forecastChartShowAllLayers}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {layers.map((layer) => {
            const isActive = visibility[layer.key];

            return (
              <button
                key={layer.key}
                type="button"
                aria-pressed={isActive}
                onClick={() => toggleLayer(layer.key)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2.5 py-1 text-caption font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${
                  isActive
                    ? "border-ink bg-paper text-ink"
                    : "border-line bg-canvas text-muted line-through"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: layer.color }}
                />
                {layer.label}
              </button>
            );
          })}
        </div>
      </div>

      <ul className="flex flex-wrap gap-2 text-caption text-muted">
        {legend.map((item) => (
          <li
            key={`${item.label}-${item.color}`}
            className="flex items-center gap-1.5 rounded-full border border-line bg-paper px-2.5 py-1"
          >
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: item.color }}
            />
            <span>{item.label}</span>
          </li>
        ))}
      </ul>
      <div className="overflow-hidden rounded-2xl border border-line bg-paper p-1.5">
        <div
          ref={containerRef}
          dir="ltr"
          role="img"
          aria-label={messages.forecastChartAriaLabel}
          aria-describedby={summaryId}
          className="h-[22rem] w-full sm:h-[34rem]"
        />
        <div id={summaryId} dir="rtl" className="sr-only">
          <p>{messages.forecastChartSummaryTitle}</p>
          <dl>
            {summaryItems.map((item, index) => (
              <div key={`${item.label}-${index}`}>
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}