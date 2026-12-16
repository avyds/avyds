import Link from "next/link";
import { PlusIcon } from "@/components/ui/icons";
import { messages } from "@/lib/messages";
import type { ForecastJobError, JobStatus } from "@/lib/contracts";

interface JobProgressProps {
  status: JobStatus;
  error: ForecastJobError | null;
}

export function JobProgress({ status, error }: JobProgressProps) {
  if (status === "QUEUED" || status === "RUNNING") {
    const label =
      status === "QUEUED"
        ? messages.forecastResultQueued
        : messages.forecastResultRunning;

    return (
      <div
        role="status"
        aria-live="polite"
        className="relative flex items-center gap-3.5 overflow-hidden rounded-2xl border border-mint-200 bg-mint-50/80 px-5 py-4 text-sm font-medium text-mint-900"
      >
        <span
          aria-hidden="true"
          className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-mint-200 border-t-mint-700"
        />
        <span>{label}</span>
      </div>
    );
  }

  if (status === "FAILED") {
    return (
      <div
        role="alert"
        className="space-y-2 rounded-2xl border border-danger-200 bg-danger-50/80 px-5 py-4 text-sm text-danger-800"
      >
        <p className="flex items-center gap-2.5 font-bold">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-danger-500"
          />
          {messages.forecastResultFailed}
        </p>
        {error ? (
          <p className="flex flex-wrap items-center gap-2 ps-4 text-danger-700">
            <span>{messages.forecastResultErrorCode}:</span>
            <code
              dir="ltr"
              className="rounded-md bg-paper/80 px-2 py-0.5 text-xs font-semibold"
            >
              {error.code}
            </code>
          </p>
        ) : null}
      </div>
    );
  }

  if (status === "EXPIRED") {
    return (
      <div
        role="alert"
        className="space-y-3 rounded-2xl border border-warning-200 bg-warning-50/80 px-5 py-4 text-sm text-warning-900"
      >
        <p className="flex items-center gap-2.5 font-bold">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-warning-500"
          />
          {messages.forecastResultExpired}
        </p>
        <p className="ps-4 text-warning-800">
          {messages.forecastResultExpiredDescription}
        </p>
        <Link href="/forecast/new" className="btn-primary px-4 py-2 text-xs">
          <PlusIcon className="h-3.5 w-3.5" />
          {messages.newForecast}
        </Link>
      </div>
    );
  }

  return null;
}
