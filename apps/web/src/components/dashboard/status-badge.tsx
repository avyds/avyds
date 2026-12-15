import type { JobStatus } from "@/lib/contracts";
import { messages } from "@/lib/messages";

function getStatusLabel(status: JobStatus): string {
  switch (status) {
    case "QUEUED":
      return messages.jobStatusQueued;
    case "RUNNING":
      return messages.jobStatusRunning;
    case "DONE":
      return messages.jobStatusDone;
    case "FAILED":
      return messages.jobStatusFailed;
    case "EXPIRED":
      return messages.jobStatusExpired;
    default:
      return messages.jobStatusUnknown;
  }
}

function getStatusClasses(status: JobStatus): string {
  switch (status) {
    case "QUEUED":
      return "border-line bg-canvas text-ink-soft";
    case "RUNNING":
      return "border-sky-200 bg-sky-50 text-sky-800";
    case "DONE":
      return "border-mint-200 bg-mint-100 text-mint-900";
    case "FAILED":
      return "border-red-200 bg-red-50 text-red-800";
    case "EXPIRED":
      return "border-amber-200 bg-amber-50 text-amber-900";
    default:
      return "border-line bg-canvas text-muted";
  }
}

function getDotClasses(status: JobStatus): string {
  switch (status) {
    case "QUEUED":
      return "bg-muted";
    case "RUNNING":
      return "bg-sky-500";
    case "DONE":
      return "bg-mint-500";
    case "FAILED":
      return "bg-red-500";
    case "EXPIRED":
      return "bg-amber-500";
    default:
      return "bg-muted";
  }
}

export function StatusBadge({ status }: { status: JobStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${getStatusClasses(status)}`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 rounded-full ${getDotClasses(status)}`}
      />
      {getStatusLabel(status)}
    </span>
  );
}
