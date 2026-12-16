"use client";

import Link from "next/link";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { ForecastResultView } from "@/components/forecast/forecast-result-view";
import { JobProgress } from "@/components/forecast/job-progress";
import { Loading } from "@/components/ui/loading";
import { PlusIcon } from "@/components/ui/icons";
import { useJobResult } from "@/hooks/use-job-result";
import { formatDateTime } from "@/lib/format";
import { messages } from "@/lib/messages";

interface RetryAlertProps {
  message: string;
  description?: string;
  isRetrying: boolean;
  onRetry: () => void;
}

function StillRunningNotice({
  isRetrying,
  onRetry,
}: Pick<RetryAlertProps, "isRetrying" | "onRetry">) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col gap-4 rounded-2xl border border-line bg-canvas px-5 py-4 text-sm text-ink-soft sm:flex-row sm:items-center sm:justify-between"
    >
      <p>{messages.forecastResultStillRunning}</p>
      <button
        type="button"
        onClick={onRetry}
        disabled={isRetrying}
        aria-busy={isRetrying}
        className="btn-secondary self-start px-4 py-2 sm:self-auto"
      >
        {isRetrying ? messages.forecastResultRetrying : messages.retry}
      </button>
    </div>
  );
}

function RetryAlert({
  message,
  description,
  isRetrying,
  onRetry,
}: RetryAlertProps) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-4 rounded-2xl border border-danger-200 bg-danger-50/80 px-5 py-4 text-sm text-danger-800 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="space-y-1">
        <p className="flex items-start gap-2.5 font-bold">
          <span
            aria-hidden="true"
            className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-danger-500"
          />
          {message}
        </p>
        {description ? (
          <p className="ps-4 text-danger-700/90">{description}</p>
        ) : null}
      </div>
      <button
        type="button"
        onClick={onRetry}
        disabled={isRetrying}
        aria-busy={isRetrying}
        className="self-start rounded-xl bg-danger-700 px-4 py-2 font-semibold text-white transition-colors hover:bg-danger-800 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60 sm:self-auto"
      >
        {isRetrying ? messages.forecastResultRetrying : messages.retry}
      </button>
    </div>
  );
}

export function ForecastResultContent({ jobId }: { jobId: string }) {
  const {
    job,
    result,
    isLoading,
    error,
    isTimedOut,
    notFound,
    isRetrying,
    retry,
  } = useJobResult(jobId);

  const symbol = result?.meta.symbol ?? job?.request.symbol ?? null;
  const timeframe = result?.meta.timeframe ?? job?.request.timeframe ?? null;
  const isActive = job?.status === "QUEUED" || job?.status === "RUNNING";
  const isStillRunningAtCap = isTimedOut && isActive;
  const showProgress = isActive && !error && !isTimedOut;

  return (
    <section aria-labelledby="forecast-result-title" className="space-y-6">
      <div className="relative overflow-hidden rounded-panel border border-line bg-paper p-6 shadow-card sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 hidden w-1/4 sm:block"
        >
          <div className="absolute -left-14 top-1/2 h-44 w-44 -translate-y-1/2 rounded-full bg-mint-200/60" />
          <div className="absolute left-10 top-6 h-16 w-px bg-mint-500/50" />
        </div>

        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="eyebrow">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-mint-500"
                />
                {result?.strategy
                  ? messages.forecastStrategyResultEyebrow
                  : messages.forecastResultEyebrow}
              </p>
              <h1
                id="forecast-result-title"
                className="text-3xl font-black tracking-tight text-ink sm:text-4xl"
              >
                {result?.strategy
                  ? messages.forecastStrategyResult
                  : messages.forecastResult}
              </h1>
            </div>

            {job ? (
              <div className="flex flex-wrap items-center gap-2.5 text-sm text-muted">
                {symbol ? (
                  <span
                    dir="ltr"
                    className="rounded-lg border border-line bg-canvas px-2.5 py-1 font-mono text-xs font-bold text-ink"
                  >
                    {symbol}
                  </span>
                ) : null}
                {timeframe ? (
                  <span
                    dir="ltr"
                    className="rounded-lg border border-line bg-canvas px-2.5 py-1 text-xs font-bold text-ink-soft"
                  >
                    {timeframe}
                  </span>
                ) : null}
                <StatusBadge status={job.status} />
                <span className="inline-flex items-center gap-1.5 text-xs">
                  <span className="text-muted">
                    {messages.forecastResultCreatedAt}:
                  </span>
                  <time
                    dateTime={job.createdAt}
                    className="font-medium text-ink-soft"
                  >
                    {formatDateTime(job.createdAt)}
                  </time>
                </span>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Link href="/dashboard" className="btn-secondary px-4 py-2">
              {messages.forecastResultBackToDashboard}
            </Link>
            <Link href="/forecast/new" className="btn-primary px-4 py-2">
              <PlusIcon className="h-4 w-4" />
              {messages.newForecast}
            </Link>
          </div>
        </div>
      </div>

      {isLoading && !job ? <Loading /> : null}

      {!isLoading && notFound ? (
        <div
          role="alert"
          className="relative overflow-hidden rounded-2xl border border-danger-200 bg-danger-50/80 px-5 py-5 text-sm text-danger-800"
        >
          <p className="font-bold">{messages.forecastResultNotFound}</p>
          <p className="mt-1 text-danger-700/90">
            {messages.forecastResultNotFoundDescription}
          </p>
        </div>
      ) : null}

      {!isLoading && !notFound && isStillRunningAtCap ? (
        <StillRunningNotice isRetrying={isRetrying} onRetry={retry} />
      ) : null}

      {!isLoading && !notFound && error && !isStillRunningAtCap ? (
        <RetryAlert
          message={isTimedOut ? messages.forecastResultTimeout : error}
          isRetrying={isRetrying}
          onRetry={retry}
        />
      ) : null}

      {!isLoading && !notFound && !error && job ? (
        <div className="space-y-6">
          {showProgress ? (
            <JobProgress status={job.status} error={job.error} />
          ) : null}

          {job.status === "DONE" ? (
            result ? (
              <>
                <ForecastResultView result={result} />
                <details className="group rounded-2xl border border-line bg-paper p-5 shadow-card">
                  <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-bold text-ink-soft transition-colors hover:text-ink">
                    <span
                      aria-hidden="true"
                      className="grid h-6 w-6 place-items-center rounded-md border border-line bg-canvas text-2xs font-black text-mint-700 transition-transform group-open:rotate-45"
                    >
                      +
                    </span>
                    {messages.forecastResultRawJson}
                  </summary>
                  <pre
                    dir="ltr"
                    className="mt-4 max-h-96 overflow-auto rounded-xl bg-ink p-4 text-left text-xs leading-6 text-mint-100/90"
                  >
                    {JSON.stringify(result, null, 2)}
                  </pre>
                </details>
              </>
            ) : (
              <RetryAlert
                message={messages.forecastResultMissingResult}
                description={messages.forecastResultMissingResultDescription}
                isRetrying={isRetrying}
                onRetry={retry}
              />
            )
          ) : null}

          {job.status === "FAILED" || job.status === "EXPIRED" ? (
            <JobProgress status={job.status} error={job.error} />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
