import { formatNumber, formatPercent } from "@/lib/format";
import { messages } from "@/lib/messages";
import type { ForecastOperation, ForecastResult } from "@/lib/contracts";

function getOperationLabel(operation: ForecastOperation): string {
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

function getOperationClasses(operation: ForecastOperation): string {
  switch (operation) {
    case "long":
      return "bg-mint-100 text-mint-900";
    case "short":
      return "bg-danger-50 text-danger-800";
    case "stayout":
      return "bg-canvas text-ink-soft";
    default:
      return "bg-canvas text-muted";
  }
}

export function SignalCard({ result }: { result: ForecastResult }) {
  const { signal } = result;
  const takeProfits =
    signal.takeProfits.length > 0
      ? signal.takeProfits.map((price) => formatNumber(price)).join("، ")
      : messages.notAvailable;

  return (
    <section
      aria-labelledby="signal-card-title"
      className="relative overflow-hidden rounded-3xl border border-line bg-paper p-5 shadow-card sm:p-6"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -end-14 -top-16 h-40 w-40 rounded-full bg-mint-100/70"
      />

      <div className="relative">
        <h2
          id="signal-card-title"
          className="text-lg font-bold tracking-tight text-ink"
        >
          {messages.forecastSignalTitle}
        </h2>

        <dl className="mt-4 grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted">{messages.forecastOperation}</dt>
            <dd className="mt-1.5">
              <span
                className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${getOperationClasses(signal.operation)}`}
              >
                {getOperationLabel(signal.operation)}
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">
              {messages.forecastConfidence}
            </dt>
            <dd className="mt-1.5 flex items-center gap-2 font-bold text-ink">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-mint-500"
              />
              {formatPercent(signal.confidencePct)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">
              {messages.forecastRiskReward}
            </dt>
            <dd className="mt-1.5 font-semibold text-ink-soft">
              {formatNumber(signal.riskReward)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{messages.forecastEntry}</dt>
            <dd
              dir="ltr"
              className="mt-1.5 text-start font-semibold tabular-nums text-ink-soft"
            >
              {formatNumber(signal.entry)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{messages.forecastStopLoss}</dt>
            <dd
              dir="ltr"
              className="mt-1.5 text-start font-semibold tabular-nums text-danger-700"
            >
              {formatNumber(signal.stopLoss)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">
              {messages.forecastTakeProfits}
            </dt>
            <dd
              dir="ltr"
              className="mt-1.5 text-start font-semibold tabular-nums text-mint-800"
            >
              {takeProfits}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">
              {messages.forecastSuggestedLeverage}
            </dt>
            <dd className="mt-1.5 font-semibold text-ink-soft">
              {formatNumber(signal.suggestedLeverage)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">
              {messages.forecastAppliedLeverage}
            </dt>
            <dd className="mt-1.5 font-semibold text-ink-soft">
              {formatNumber(signal.appliedLeverage)}
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
