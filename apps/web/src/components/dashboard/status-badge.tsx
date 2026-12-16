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
      return "border-info-200 bg-info-50 text-info-800";
    case "DONE":
      return "border-success-200 bg-success-100 text-success-900";
    case "FAILED":
      return "border-danger-200 bg-danger-50 text-danger-800";
    case "EXPIRED":
      return "border-warning-200 bg-warning-50 text-warning-900";
    default:
      return "border-line bg-canvas text-muted";
  }
}

function getDotClasses(status: JobStatus): string {
  switch (status) {
    case "QUEUED":
      return "bg-muted";
    case "RUNNING":
      return "bg-info-500";
    case "DONE":
      return "bg-success-500";
    case "FAILED":
      return "bg-danger-500";
    case "EXPIRED":
      return "bg-warning-500";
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
