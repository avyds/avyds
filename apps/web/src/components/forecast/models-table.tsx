import { formatNumber, formatPercent } from "@/lib/format";
import { messages } from "@/lib/messages";
import { LayersIcon } from "@/components/ui/icons";
import type {
  ForecastModelMetrics,
  ForecastResult,
  ModelDirection,
  ModelKind,
} from "@/lib/contracts";

const headerCellClasses =
  "whitespace-nowrap px-3 py-3.5 text-start text-caption font-bold text-muted";
const bodyCellClasses = "px-3 py-3.5 align-top text-sm text-ink-soft";

function getKindLabel(kind: ModelKind): string {
  switch (kind) {
    case "technical":
      return messages.forecastModelKindTechnical;
    case "fundamental":
      return messages.forecastModelKindFundamental;
    case "candle_pattern":
      return messages.forecastModelKindCandlePattern;
    case "indicator":
      return messages.forecastModelKindIndicator;
    default:
      return kind;
  }
}

function getDirectionLabel(direction: ModelDirection): string {
  switch (direction) {
    case "up":
      return messages.forecastDirectionUp;
    case "down":
      return messages.forecastDirectionDown;
    case "flat":
      return messages.forecastDirectionFlat;
    default:
      return messages.notAvailable;
  }
}

function getBooleanLabel(value: boolean): string {
  return value ? messages.forecastYes : messages.forecastNo;
}

function getBooleanClasses(value: boolean): string {
  return value
    ? "bg-mint-100 text-mint-900"
    : "bg-canvas text-muted";
}

function MetricsSummary({ metrics }: { metrics: ForecastModelMetrics }) {
  return (
    <div className="mt-1.5 text-caption leading-6 text-muted">
      <span>
        {messages.forecastMetricR2}: {formatNumber(metrics.r2)}
      </span>
      <span aria-hidden="true"> · </span>
      <span>
        {messages.forecastMetricMae}: {formatNumber(metrics.mae)}
      </span>
      <span aria-hidden="true"> · </span>
      <span>
        {messages.forecastMetricRmse}: {formatNumber(metrics.rmse)}
      </span>
      <span aria-hidden="true"> · </span>
      <span>
        {messages.forecastMetricDirectionAccuracy}:{" "}
        {formatPercent(metrics.directionAccuracy * 100)}
      </span>
    </div>
  );
}

function formatNames(names: string[]): string {
  return names.length > 0 ? names.join(", ") : messages.notAvailable;
}

export function ModelsTable({ result }: { result: ForecastResult }) {
  return (
    <section
      aria-labelledby="models-table-title"
      className="relative overflow-hidden rounded-3xl border border-line bg-paper p-5 shadow-card sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          id="models-table-title"
          className="text-lg font-bold tracking-tight text-ink"
        >
          {messages.forecastModelsTitle}
        </h2>
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-mint-50 text-mint-700">
          <LayersIcon className="h-4 w-4" />
        </span>
      </div>

      <div className="mt-4 flex flex-col gap-2 text-sm text-ink-soft sm:flex-row sm:flex-wrap sm:gap-x-6">
        <p>
          <span className="text-xs font-semibold text-muted">
            {messages.forecastModelsAccepted}:
          </span>{" "}
          <span dir="ltr" className="inline-block font-medium">
            {formatNames(result.models.accepted)}
          </span>
        </p>
        <p>
          <span className="text-xs font-semibold text-muted">
            {messages.forecastModelsRejected}:
          </span>{" "}
          <span dir="ltr" className="inline-block font-medium">
            {formatNames(result.models.rejected)}
          </span>
        </p>
      </div>

      <div
        className="mt-4 overflow-x-auto rounded-2xl border border-line focus-visible:outline-2 focus-visible:outline-offset-2"
        role="region"
        aria-label={messages.forecastModelsTableLabel}
        tabIndex={0}
      >
        <table className="min-w-[760px]">
          <caption className="sr-only">{messages.forecastModelsCaption}</caption>
          <thead>
            <tr className="border-b border-line bg-canvas/70">
              <th scope="col" className={headerCellClasses}>
                {messages.forecastModelName}
              </th>
              <th scope="col" className={headerCellClasses}>
                {messages.forecastModelKind}
              </th>
              <th scope="col" className={headerCellClasses}>
                {messages.forecastModelMethod}
              </th>
              <th scope="col" className={headerCellClasses}>
                {messages.forecastModelPrediction}
              </th>
              <th scope="col" className={headerCellClasses}>
                {messages.forecastModelDirection}
              </th>
              <th scope="col" className={headerCellClasses}>
                {messages.forecastModelPassed}
              </th>
              <th scope="col" className={headerCellClasses}>
                {messages.forecastModelIncluded}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/80">
            {result.models.items.map((model, index) => (
              <tr
                key={`${model.name}-${index}`}
                className="transition-colors hover:bg-mint-50/40"
              >
                <td className={bodyCellClasses}>
                  <span dir="ltr" className="block font-semibold text-ink">
                    {model.name}
                  </span>
                  {model.error ? (
                    <span
                      dir="auto"
                      className="mt-1 block max-w-56 text-caption leading-6 text-danger-700"
                    >
                      {model.error}
                    </span>
                  ) : null}
                </td>
                <td className={bodyCellClasses}>{getKindLabel(model.kind)}</td>
                <td className={bodyCellClasses}>
                  {model.method === "ml"
                    ? messages.forecastMethodMl
                    : messages.forecastMethodDl}
                </td>
                <td className={bodyCellClasses}>
                  {model.prediction === null ? (
                    messages.notAvailable
                  ) : (
                    <span dir="ltr" className="font-semibold text-ink">
                      {formatNumber(model.prediction)}
                    </span>
                  )}
                  {model.metrics ? (
                    <MetricsSummary metrics={model.metrics} />
                  ) : null}
                </td>
                <td className={bodyCellClasses}>
                  {getDirectionLabel(model.direction)}
                </td>
                <td className={bodyCellClasses}>
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${getBooleanClasses(model.passed)}`}
                  >
                    {getBooleanLabel(model.passed)}
                  </span>
                </td>
                <td className={bodyCellClasses}>
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${getBooleanClasses(model.included)}`}
                  >
                    {getBooleanLabel(model.included)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-5 rounded-2xl border border-mint-200/70 bg-mint-50/60 p-4">
        <h3 className="text-sm font-bold text-ink">
          {messages.forecastQualityGateTitle}
        </h3>
        <div className="mt-2 space-y-1 text-sm text-ink-soft">
          <p>
            {messages.forecastQualityGateSummary(
              formatNumber(result.qualityGate.usedModels),
              formatNumber(result.qualityGate.totalModels),
            )}
          </p>
          <p className="font-medium text-mint-900">
            {result.qualityGate.allPassed
              ? messages.forecastQualityGatePassed
              : messages.forecastQualityGatePartial}
          </p>
          <p>
            <span className="font-medium text-ink-soft">
              {messages.forecastQualityGatePolicy}:
            </span>{" "}
            <span dir="auto">{result.qualityGate.policy}</span>
          </p>
        </div>
      </div>
    </section>
  );
}
