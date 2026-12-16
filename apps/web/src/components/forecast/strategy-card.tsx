import { messages } from "@/lib/messages";
import type { ForecastResult } from "@/lib/contracts";

function toneClasses(actionability: string): string {
  if (actionability === "ACTIONABLE") {
    return "border-mint-200 bg-mint-50 text-mint-800";
  }

  return "border-warning-200 bg-warning-50 text-warning-800";
}

export function StrategyCard({ result }: { result: ForecastResult }) {
  const strategy = result.strategy;

  if (!strategy) {
    return null;
  }

  const entryOrders = strategy.entryOrders ?? [];
  const reasons = strategy.reasons ?? [];
  const strategyWarnings = strategy.warnings ?? [];

  return (
    <section
      aria-labelledby="forecast-strategy-title"
      className="relative overflow-hidden rounded-3xl border border-line bg-paper p-5 shadow-card sm:p-6 lg:col-span-2"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <p className="eyebrow">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-mint-500" />
            {messages.forecastStrategyCardTitle}
          </p>
          <h2 id="forecast-strategy-title" className="text-xl font-black text-ink">
            {strategy.name}
          </h2>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            {strategy.family}
          </p>
        </div>
        <span
          className={`rounded-full border px-3 py-1 text-xs font-bold ${toneClasses(
            strategy.actionability,
          )}`}
        >
          {strategy.actionability} · {strategy.status}
        </span>
      </div>

      <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted">{messages.forecastStrategyDirection}</dt>
          <dd className="font-bold text-ink">{strategy.direction}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{messages.forecastStrategySetupState}</dt>
          <dd className="font-bold text-ink">{strategy.setupState}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{messages.forecastStrategyActionability}</dt>
          <dd className="font-bold text-ink">{strategy.actionability}</dd>
        </div>
      </dl>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="text-sm font-bold text-ink">
            {messages.forecastStrategyEntryOrders}
          </h3>
          {entryOrders.length === 0 ? (
            <p className="mt-2 text-sm text-muted">
              {messages.forecastStrategyNoOrders}
            </p>
          ) : (
            <div className="mt-2 overflow-x-auto rounded-xl border border-line">
              <table className="min-w-full text-sm">
                <thead className="bg-canvas/70 text-xs text-muted">
                  <tr>
                    <th className="px-3 py-2 text-right">
                      {messages.forecastStrategyOrderPrice}
                    </th>
                    <th className="px-3 py-2 text-right">
                      {messages.forecastStrategyOrderType}
                    </th>
                    <th className="px-3 py-2 text-right">
                      {messages.forecastStrategyOrderStatus}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {entryOrders.map((order, index) => (
                    <tr key={`${order.price}-${index}`}>
                      <td dir="ltr" className="px-3 py-2 text-left font-mono text-xs">
                        {order.price}
                      </td>
                      <td className="px-3 py-2">{order.orderType ?? messages.notAvailable}</td>
                      <td className="px-3 py-2">{order.status ?? messages.notAvailable}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {strategy.direction !== "NO TRADE" &&
          (result.signal.takeProfits ?? []).length === 0 ? (
            <p className="mt-2 text-xs text-muted">
              {messages.forecastStrategyDeferredTarget}
            </p>
          ) : null}
        </div>

        <div>
          <h3 className="text-sm font-bold text-ink">
            {messages.forecastStrategyReasons}
          </h3>
          {reasons.length === 0 ? (
            <p className="mt-2 text-sm text-muted">{messages.notAvailable}</p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-sm text-ink-soft">
              {reasons.map((reason, index) => (
                <li key={`${reason}-${index}`} className="flex gap-2">
                  <span
                    aria-hidden="true"
                    className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-mint-500"
                  />
                  <span>{reason}</span>
                </li>
              ))}
            </ul>
          )}
          <h3 className="mt-4 text-sm font-bold text-ink">
            {messages.forecastStrategyWarnings}
          </h3>
          {strategyWarnings.length === 0 ? (
            <p className="mt-2 text-sm text-muted">
              {messages.forecastStrategyNoWarnings}
            </p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-sm text-warning-800">
              {strategyWarnings.map((warning, index) => (
                <li key={`${warning}-${index}`}>{warning}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
