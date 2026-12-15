import {
  formatDurationMs,
  formatNumber,
  formatSignedPercent,
} from "@/lib/format";
import { messages } from "@/lib/messages";
import type { ForecastResult } from "@/lib/contracts";

export function PriceCard({ result }: { result: ForecastResult }) {
  const { price } = result;
  const changeClasses =
    price.changePct > 0
      ? "text-mint-300"
      : price.changePct < 0
        ? "text-red-300"
        : "text-paper";

  return (
    <section
      aria-labelledby="price-card-title"
      className="relative overflow-hidden rounded-3xl border border-ink/10 bg-ink p-5 text-paper shadow-[0_24px_60px_-30px_rgba(20,24,21,0.55)] sm:p-6"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
      >
        <div className="absolute -end-16 -top-20 h-48 w-48 rounded-full bg-mint-400/20 blur-2xl" />
        <div className="absolute -bottom-24 -start-12 h-52 w-52 rounded-full border border-mint-300/15" />
        <div className="absolute start-6 top-6 h-14 w-px bg-mint-300/50" />
      </div>

      <div className="relative">
        <div className="flex items-center justify-between gap-3">
          <h2
            id="price-card-title"
            className="text-lg font-bold tracking-tight text-paper"
          >
            {messages.forecastPriceTitle}
          </h2>
          <span
            aria-hidden="true"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-mint-200/80"
          >
            {messages.forecastMarket}
          </span>
        </div>

        <dl className="mt-5 grid gap-5 sm:grid-cols-3">
          <div>
            <dt className="text-xs font-medium text-paper/60">
              {messages.forecastCurrentPrice}
            </dt>
            <dd
              dir="ltr"
              className="mt-1.5 text-left text-2xl font-black tracking-tight tabular-nums text-paper"
            >
              {formatNumber(price.current)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-paper/60">
              {messages.forecastTargetPrice}
            </dt>
            <dd
              dir="ltr"
              className="mt-1.5 text-left text-2xl font-black tracking-tight tabular-nums text-paper"
            >
              {formatNumber(price.target)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-paper/60">
              {messages.forecastPriceChange}
            </dt>
            <dd
              dir="ltr"
              className={`mt-1.5 text-left text-2xl font-black tracking-tight tabular-nums ${changeClasses}`}
            >
              {formatSignedPercent(price.changePct)}
            </dd>
          </div>
        </dl>

        <dl className="mt-6 grid gap-x-6 gap-y-3 border-t border-white/10 pt-5 text-sm sm:grid-cols-2">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-paper/55">{messages.forecastSymbol}</dt>
            <dd dir="ltr" className="font-semibold text-paper/90">
              {result.meta.symbol}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-paper/55">{messages.forecastTimeframe}</dt>
            <dd dir="ltr" className="font-semibold text-paper/90">
              {result.meta.timeframe}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-paper/55">{messages.forecastEngineVersion}</dt>
            <dd dir="ltr" className="font-semibold text-paper/90">
              {result.meta.engineVersion}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-paper/55">{messages.forecastDuration}</dt>
            <dd className="font-semibold text-paper/90">
              {formatDurationMs(result.meta.durationMs)}
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
