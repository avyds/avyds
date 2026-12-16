import { messages } from "@/lib/messages";
import type { ForecastWarning } from "@/lib/contracts";

const WARNING_MESSAGES: Record<string, string> = {
  NEWS_OFFLINE: messages.forecastWarningNewsOffline,
  SERIES_TRUNCATED: messages.forecastWarningSeriesTruncated,
  DATA_SOURCE_UNKNOWN: messages.forecastWarningDataSourceUnknown,
  MODEL_ERROR: messages.forecastWarningModelError,
  LEVERAGE_DATASET_MISSING: messages.forecastWarningLeverageDatasetMissing,
  LLM_UNAVAILABLE: messages.forecastWarningAdvisorUnavailable,
};

function getWarningMessage(code: string): string {
  return WARNING_MESSAGES[code] ?? code;
}

export function WarningsList({ warnings }: { warnings: ForecastWarning[] }) {
  return (
    <section
      aria-labelledby="warnings-list-title"
      className="relative overflow-hidden rounded-3xl border border-warning-200/80 bg-warning-50/70 p-5 sm:p-6"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -end-12 -top-14 h-36 w-36 rounded-full border border-warning-200/70"
      />
      <div className="relative">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="grid h-8 w-8 place-items-center rounded-xl bg-warning-100 text-sm font-black text-warning-800"
          >
            !
          </span>
          <h2
            id="warnings-list-title"
            className="text-lg font-bold tracking-tight text-warning-950"
          >
            {messages.forecastWarningsTitle}
          </h2>
        </div>

        {warnings.length > 0 ? (
          <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {warnings.map((warning, index) => (
              <li
                key={`${warning.code}-${index}`}
                className="rounded-2xl border border-warning-200/80 bg-paper/80 px-3.5 py-3 text-sm text-warning-900"
              >
                <p>{getWarningMessage(warning.code)}</p>
                <code
                  dir="ltr"
                  className="mt-1 block text-right text-2xs font-bold tracking-wide text-warning-700/80"
                >
                  {warning.code}
                </code>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-warning-900">
            {messages.forecastWarningsEmpty}
          </p>
        )}
      </div>
    </section>
  );
}
