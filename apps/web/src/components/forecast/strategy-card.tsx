import { formatNumber } from "@/lib/format";
import { messages } from "@/lib/messages";
import type { ForecastResult } from "@/lib/contracts";

const directionLabels: Record<string, string> = {
  LONG: messages.forecastStrategyDirectionLong,
  SHORT: messages.forecastStrategyDirectionShort,
  "NO TRADE": messages.forecastStrategyDirectionNoTrade,
};

const actionabilityLabels: Record<string, string> = {
  ACTIONABLE: messages.forecastStrategyActionabilityActionable,
  OBSERVATION: messages.forecastStrategyActionabilityObservation,
};

const statusLabels: Record<string, string> = {
  READY: messages.forecastStrategyStatusReady,
  "NO TRADE": messages.forecastStrategyStatusNoTrade,
};

const setupStateLabels: Record<string, string> = {
  VALIDATED: messages.forecastStrategySetupValidated,
  CONFIRMED: messages.forecastStrategySetupConfirmed,
  NO_SIGNAL: messages.forecastStrategySetupNoSignal,
  INVALID: messages.forecastStrategySetupInvalid,
  INVALIDATED: messages.forecastStrategySetupInvalidated,
};

const orderTypeLabels: Record<string, string> = {
  "BUY LIMIT": messages.forecastStrategyOrderTypeBuyLimit,
  "SELL LIMIT": messages.forecastStrategyOrderTypeSellLimit,
  LIMIT: messages.forecastStrategyOrderTypeLimit,
  MARKET: messages.forecastStrategyOrderTypeMarket,
  STOP: messages.forecastStrategyOrderTypeStop,
};

const orderStatusLabels: Record<string, string> = {
  PENDING: messages.forecastStrategyOrderStatusPending,
  FILLED: messages.forecastStrategyOrderStatusFilled,
  PARTIALLY_FILLED: messages.forecastStrategyOrderStatusPartiallyFilled,
  CANCELLED: messages.forecastStrategyOrderStatusCancelled,
  EXPIRED: messages.forecastStrategyOrderStatusExpired,
  REJECTED: messages.forecastStrategyOrderStatusRejected,
};

function getEnumLabel(
  value: string | null | undefined,
  labels: Record<string, string>,
): string {
  if (!value) {
    return messages.notAvailable;
  }

  return labels[value.trim().toUpperCase()] ?? value;
}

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
          {getEnumLabel(strategy.actionability, actionabilityLabels)} ·{" "}
          {getEnumLabel(strategy.status, statusLabels)}
        </span>
      </div>

      <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted">{messages.forecastStrategyDirection}</dt>
          <dd className="font-bold text-ink">
            {getEnumLabel(strategy.direction, directionLabels)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{messages.forecastStrategySetupState}</dt>
          <dd className="font-bold text-ink">
            {getEnumLabel(strategy.setupState, setupStateLabels)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{messages.forecastStrategyActionability}</dt>
          <dd className="font-bold text-ink">
            {getEnumLabel(strategy.actionability, actionabilityLabels)}
          </dd>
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
            <div
              className="mt-2 overflow-x-auto rounded-xl border border-line focus-visible:outline-2 focus-visible:outline-offset-2"
              role="region"
              aria-label={messages.forecastStrategyOrdersTableLabel}
              tabIndex={0}
            >
              <table className="min-w-full text-sm">
                <thead className="bg-canvas/70 text-xs text-muted">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-start">
                      {messages.forecastStrategyOrderPrice}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start">
                      {messages.forecastStrategyOrderType}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start">
                      {messages.forecastStrategyOrderStatus}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {entryOrders.map((order, index) => (
                    <tr key={`${order.price}-${index}`}>
                      <td
                        dir="ltr"
                        className="px-3 py-2 text-start font-mono text-xs tabular-nums"
                      >
                        {formatNumber(order.price)}
                      </td>
                      <td className="px-3 py-2">
                        {getEnumLabel(order.orderType, orderTypeLabels)}
                      </td>
                      <td className="px-3 py-2">
                        {getEnumLabel(order.status, orderStatusLabels)}
                      </td>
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
