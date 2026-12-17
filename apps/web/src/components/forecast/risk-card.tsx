import { formatNumber } from "@/lib/format";
import { messages } from "@/lib/messages";
import { ShieldCheckIcon } from "@/components/ui/icons";
import type { ForecastResult, RiskLevel } from "@/lib/contracts";

function getRiskLabel(level: RiskLevel): string {
  switch (level) {
    case "low":
      return messages.forecastRiskLow;
    case "medium":
      return messages.forecastRiskMedium;
    case "high":
      return messages.forecastRiskHigh;
    default:
      return messages.notAvailable;
  }
}

function getRiskClasses(level: RiskLevel): string {
  switch (level) {
    case "low":
      return "bg-mint-100 text-mint-900";
    case "medium":
      return "bg-warning-50 text-warning-900";
    case "high":
      return "bg-danger-50 text-danger-800";
    default:
      return "bg-canvas text-muted";
  }
}

function getRiskSegments(level: RiskLevel): string[] {
  if (level === "high") {
    return ["bg-danger-400", "bg-danger-400", "bg-danger-400"];
  }

  if (level === "medium") {
    return ["bg-warning-400", "bg-warning-400", "bg-ink/10"];
  }

  if (level === "low") {
    return ["bg-mint-500", "bg-ink/10", "bg-ink/10"];
  }

  return ["bg-ink/10", "bg-ink/10", "bg-ink/10"];
}

export function RiskCard({ result }: { result: ForecastResult }) {
  const segments = getRiskSegments(result.risk.level);

  return (
    <section
      aria-labelledby="risk-card-title"
      className="relative overflow-hidden rounded-3xl border border-line bg-paper p-5 shadow-card sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          id="risk-card-title"
          className="text-lg font-bold tracking-tight text-ink"
        >
          {messages.forecastRiskTitle}
        </h2>
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-mint-50 text-mint-700">
          <ShieldCheckIcon className="h-4 w-4" />
        </span>
      </div>

      <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted">{messages.forecastRiskLevel}</dt>
          <dd className="mt-1.5">
            <span
              className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${getRiskClasses(result.risk.level)}`}
            >
              {getRiskLabel(result.risk.level)}
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">
            {messages.forecastRiskPerUnit}
          </dt>
          <dd
            dir="ltr"
            className="mt-1.5 text-start font-semibold tabular-nums text-ink-soft"
          >
            {formatNumber(result.risk.riskPerUnit)}
          </dd>
        </div>
      </dl>

      <div
        aria-hidden="true"
        className="mt-4 flex items-center gap-1.5 rounded-full bg-canvas/70 p-1.5"
      >
        {segments.map((segment, index) => (
          <span
            key={index}
            className={`h-1.5 flex-1 rounded-full ${segment}`}
          />
        ))}
      </div>

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-xs font-semibold text-muted">
          {messages.forecastRiskNotes}
        </h3>
        {result.risk.notes.length > 0 ? (
          <ul className="mt-2.5 space-y-2 text-sm text-ink-soft">
            {result.risk.notes.map((note, index) => (
              <li
                key={`${index}-${note}`}
                dir="auto"
                className="flex items-start gap-2"
              >
                <span
                  aria-hidden="true"
                  className="mt-2 h-1 w-1 shrink-0 rounded-full bg-mint-500"
                />
                {note}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">
            {messages.forecastNoRiskNotes}
          </p>
        )}
      </div>
    </section>
  );
}
