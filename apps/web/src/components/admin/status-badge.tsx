import type {
  AdminUserStatus,
} from "@/lib/admin-contracts";
import {
  getJobStatusLabel,
  getPaymentStatusLabel,
  getSubscriptionStatusLabel,
  getUserStatusLabel,
} from "@/lib/admin-messages";
import type {
  JobStatus,
  PaymentStatus,
  SubscriptionStatus,
} from "@/lib/contracts";

export type AdminStatusKind = "payment" | "subscription" | "job" | "user";

export type AdminStatusValue =
  | PaymentStatus
  | SubscriptionStatus
  | JobStatus
  | AdminUserStatus;

export interface AdminStatusBadgeProps {
  status: AdminStatusValue;
  kind: AdminStatusKind;
}

function getLabel(
  status: AdminStatusValue,
  kind: AdminStatusKind,
): string {
  switch (kind) {
    case "payment":
      return getPaymentStatusLabel(status as PaymentStatus);
    case "subscription":
      return getSubscriptionStatusLabel(status as SubscriptionStatus);
    case "job":
      return getJobStatusLabel(status as JobStatus);
    case "user":
      return getUserStatusLabel(status as AdminUserStatus);
    default:
      return status;
  }
}

function getClasses(status: AdminStatusValue): string {
  switch (status) {
    case "ACTIVE":
    case "PAID":
    case "DONE":
      return "border-success-200 bg-success-100 text-success-900";
    case "RUNNING":
      return "border-info-200 bg-info-50 text-info-800";
    case "PENDING":
    case "QUEUED":
      return "border-line bg-canvas text-ink-soft";
    case "FAILED":
    case "DELETION_REQUESTED":
      return "border-danger-200 bg-danger-50 text-danger-800";
    case "EXPIRED":
      return "border-warning-200 bg-warning-50 text-warning-900";
    case "CANCELED":
    case "DISABLED":
      return "border-line bg-canvas text-muted";
    case "REFUNDED":
      return "border-accent-200 bg-accent-50 text-accent-800";
    default:
      return "border-line bg-canvas text-muted";
  }
}

function getDotClasses(status: AdminStatusValue): string {
  switch (status) {
    case "ACTIVE":
    case "PAID":
    case "DONE":
      return "bg-success-500";
    case "RUNNING":
      return "bg-info-500";
    case "PENDING":
    case "QUEUED":
      return "bg-muted";
    case "FAILED":
    case "DELETION_REQUESTED":
      return "bg-danger-500";
    case "EXPIRED":
      return "bg-warning-500";
    case "CANCELED":
    case "DISABLED":
      return "bg-muted";
    case "REFUNDED":
      return "bg-accent-500";
    default:
      return "bg-muted";
  }
}

export function AdminStatusBadge({
  status,
  kind,
}: AdminStatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-caption font-semibold ${getClasses(status)}`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 rounded-full ${getDotClasses(status)}`}
      />
      {getLabel(status, kind)}
    </span>
  );
}
