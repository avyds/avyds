"use client";

import dynamic from "next/dynamic";
import { AdvisorCard } from "@/components/forecast/advisor-card";
import { LevelsCard } from "@/components/forecast/levels-card";
import { ModelsTable } from "@/components/forecast/models-table";
import { PriceCard } from "@/components/forecast/price-card";
import { RiskCard } from "@/components/forecast/risk-card";
import { SignalCard } from "@/components/forecast/signal-card";
import { StrategyCard } from "@/components/forecast/strategy-card";
import { WarningsList } from "@/components/forecast/warnings-list";
import { ChartIcon } from "@/components/ui/icons";
import { messages } from "@/lib/messages";
import type { ForecastResult } from "@/lib/contracts";

const PriceChart = dynamic(
  () =>
    import("@/components/charts/price-chart").then(
      (module) => module.PriceChart,
    ),
  {
    ssr: false,
    loading: () => (
      <p role="status" className="text-sm text-muted">
        {messages.forecastChartLoading}
      </p>
    ),
  },
);

export function ForecastResultView({ result }: { result: ForecastResult }) {
  const hasCandles = (result.series.candles ?? []).length > 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-2">
        {result.strategy ? <StrategyCard result={result} /> : null}
        <PriceCard result={result} />
        <SignalCard result={result} />
        <RiskCard result={result} />
        <LevelsCard result={result} />
      </div>

      <section
        aria-labelledby="price-chart-title"
        className="relative overflow-hidden rounded-3xl border border-line bg-paper p-5 shadow-card sm:p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id="price-chart-title"
            className="text-lg font-bold tracking-tight text-ink"
          >
            {messages.forecastChartTitle}
          </h2>
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-mint-50 text-mint-700">
            <ChartIcon className="h-4 w-4" />
          </span>
        </div>
        <div className="mt-4">
          {hasCandles ? (
            <PriceChart result={result} />
          ) : (
            <p className="text-sm text-muted">{messages.forecastChartEmpty}</p>
          )}
        </div>
      </section>

      <ModelsTable result={result} />
      <AdvisorCard result={result} />
      <WarningsList warnings={result.warnings} />
    </div>
  );
}
