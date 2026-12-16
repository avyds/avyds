"use client";

import { AlertIcon, CheckIcon, SparkIcon } from "@/components/ui/icons";
import { formatPercent } from "@/lib/format";
import { messages } from "@/lib/messages";
import type { ForecastResult } from "@/lib/contracts";

const DIRECTION_LABEL: Record<string, string> = {
  long: messages.forecastAdvisorDirectionLong,
  short: messages.forecastAdvisorDirectionShort,
  stayout: messages.forecastAdvisorDirectionStayout,
  unknown: messages.forecastAdvisorDirectionUnknown,
};

function getDirectionTone(direction: string): {
  pill: string;
  dot: string;
  bar: string;
} {
  switch (direction) {
    case "long":
      return {
        pill: "border-mint-200 bg-mint-50 text-mint-800",
        dot: "bg-mint-500",
        bar: "bg-mint-500",
      };
    case "short":
      return {
        pill: "border-danger-200 bg-danger-50 text-danger-800",
        dot: "bg-danger-500",
        bar: "bg-danger-400",
      };
    default:
      return {
        pill: "border-line bg-canvas text-ink-soft",
        dot: "bg-ink/30",
        bar: "bg-ink/35",
      };
  }
}

function AdvisorHeader({ id }: { id?: string }) {
  return (
    <div className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-ink text-mint-300"
      >
        <SparkIcon className="h-5 w-5" />
      </span>
      <div>
        <h2
          id={id}
          className="text-lg font-black tracking-tight text-ink"
        >
          {messages.forecastAdvisorTitle}
        </h2>
        <p className="mt-0.5 text-xs text-muted">
          {messages.forecastAdvisorSubtitle}
        </p>
      </div>
    </div>
  );
}

function UnavailableState() {
  return (
    <section
      aria-labelledby="advisor-card-title"
      className="relative overflow-hidden rounded-3xl border border-line bg-paper p-5 shadow-card sm:p-6"
    >
      <AdvisorHeader id="advisor-card-title" />
      <div className="mt-4 flex items-start gap-3 rounded-2xl border border-line bg-canvas/60 px-4 py-3">
        <span
          aria-hidden="true"
          className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-paper text-muted"
        >
          <AlertIcon className="h-4 w-4" />
        </span>
        <div className="text-sm leading-6">
          <p className="font-semibold text-ink-soft">
            {messages.forecastAdvisorUnavailable}
          </p>
          <p className="text-xs text-muted">
            {messages.forecastAdvisorUnavailableHint}
          </p>
        </div>
      </div>
    </section>
  );
}

export function AdvisorCard({ result }: { result: ForecastResult }) {
  const llm = result.llm;

  if (!llm) {
    return null;
  }

  if (llm.status !== "ok") {
    return <UnavailableState />;
  }

  const tone = getDirectionTone(llm.direction);
  const confidence = Math.max(0, Math.min(100, Number(llm.confidencePct) || 0));
  const directionLabel = DIRECTION_LABEL[llm.direction] ?? llm.direction;

  return (
    <section
      aria-labelledby="advisor-card-title"
      className="relative overflow-hidden rounded-3xl border border-line bg-paper shadow-card"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -end-16 -top-20 h-48 w-48 rounded-full bg-mint-100/50"
      />

      <div className="relative border-b border-line/70 px-5 py-5 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <AdvisorHeader id="advisor-card-title" />
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold ${tone.pill}`}
          >
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
            {directionLabel}
            <span className="text-caption font-semibold opacity-70">
              {formatPercent(confidence)}
            </span>
          </span>
        </div>

        <div className="mt-4">
          <div className="flex items-center justify-between text-caption text-muted">
            <span>{messages.forecastAdvisorConfidence}</span>
            <span className="font-bold text-ink-soft">{formatPercent(confidence)}</span>
          </div>
          <div
            role="presentation"
            className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-canvas"
          >
            <div
              className={`h-full rounded-full transition-all duration-500 ${tone.bar}`}
              style={{ width: `${confidence}%` }}
            />
          </div>
        </div>
      </div>

      <div className="relative space-y-5 px-5 py-5 sm:px-6">
        <p className="rounded-2xl border border-line bg-canvas/50 px-4 py-3 text-sm leading-7 text-ink-soft">
          {llm.summaryFa}
        </p>

        {llm.reasons.length > 0 || llm.risks.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            {llm.reasons.length > 0 ? (
              <div className="rounded-2xl border border-mint-200/70 bg-mint-50/40 p-4">
                <h3 className="text-xs font-black text-mint-900">
                  {messages.forecastAdvisorReasons}
                </h3>
                <ul className="mt-2 space-y-2">
                  {llm.reasons.map((reason, index) => (
                    <li
                      key={index}
                      className="flex items-start gap-2 text-sm leading-6 text-ink-soft"
                    >
                      <CheckIcon className="mt-1 h-3.5 w-3.5 shrink-0 text-mint-600" />
                      <span>{reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {llm.risks.length > 0 ? (
              <div className="rounded-2xl border border-warning-200/70 bg-warning-50/40 p-4">
                <h3 className="text-xs font-black text-warning-900">
                  {messages.forecastAdvisorRisks}
                </h3>
                <ul className="mt-2 space-y-2">
                  {llm.risks.map((risk, index) => (
                    <li
                      key={index}
                      className="flex items-start gap-2 text-sm leading-6 text-ink-soft"
                    >
                      <AlertIcon className="mt-1 h-3.5 w-3.5 shrink-0 text-warning-600" />
                      <span>{risk}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
