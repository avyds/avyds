import { formatNumber } from "@/lib/format";
import { messages } from "@/lib/messages";
import type { ForecastResult } from "@/lib/contracts";

function formatLevels(levels: number[]): string {
  if (levels.length === 0) {
    return messages.notAvailable;
  }

  return levels.map((level) => formatNumber(level)).join("، ");
}

export function LevelsCard({ result }: { result: ForecastResult }) {
  return (
    <section
      aria-labelledby="levels-card-title"
      className="relative overflow-hidden rounded-3xl border border-line bg-paper p-5 shadow-card sm:p-6"
    >
      <h2
        id="levels-card-title"
        className="text-lg font-bold tracking-tight text-ink"
      >
        {messages.forecastLevelsTitle}
      </h2>

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
        <div className="rounded-2xl border border-mint-200/70 bg-mint-50/60 p-3.5">
          <dt className="text-xs font-medium text-mint-800">
            {messages.forecastSupportLevels}
          </dt>
          <dd className="mt-1.5 font-bold tabular-nums text-mint-950">
            {formatLevels(result.levels.support)}
          </dd>
        </div>
        <div className="rounded-2xl border border-danger-100 bg-danger-50/50 p-3.5">
          <dt className="text-xs font-medium text-danger-700">
            {messages.forecastResistanceLevels}
          </dt>
          <dd className="mt-1.5 font-bold tabular-nums text-danger-900">
            {formatLevels(result.levels.resistance)}
          </dd>
        </div>
        <div className="rounded-2xl border border-line bg-canvas/70 p-3.5">
          <dt className="text-xs font-medium text-muted">
            {messages.forecastPivotLevel}
          </dt>
          <dd
            dir="ltr"
            className="mt-1.5 text-start font-bold tabular-nums text-ink"
          >
            {formatNumber(result.levels.pivot)}
          </dd>
        </div>
      </dl>
    </section>
  );
}
