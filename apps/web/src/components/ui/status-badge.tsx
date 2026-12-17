import type { AlertTone } from "@/components/ui/alert";
import type {
  AdminBlogPostStatus,
  AdminUserStatus,
} from "@/lib/admin-contracts";
import type {
  JobStatus,
  PaymentStatus,
  SubscriptionStatus,
} from "@/lib/contracts";

/**
 * Every status word rendered through `StatusBadge` across the app:
 * jobs, subscriptions, payments, admin users, blog posts and API keys.
 */
export type StatusValue =
  | JobStatus
  | SubscriptionStatus
  | PaymentStatus
  | AdminUserStatus
  | AdminBlogPostStatus
  | "REVOKED";

/**
 * Tone vocabulary shared with `Alert` (`error | warning | info | success`)
 * plus `neutral` for inactive/terminal-but-harmless states.
 */
export type StatusTone = AlertTone | "neutral";

/**
 * THE single status → tone map (issue #47).
 *
 * Never branch on a status anywhere else; every area (dashboard, profile,
 * admin) renders this primitive so the same word always gets the same tone:
 *
 * - success/active: `ACTIVE`, `PAID`, `DONE`, `PUBLISHED` → success (mint)
 * - waiting:        `PENDING` → warning (amber); `QUEUED` → neutral
 * - failure:        `FAILED`, `EXPIRED`, `DELETION_REQUESTED` → error (red)
 * - in progress:    `RUNNING` → info (sky)
 * - money back:     `REFUNDED` → info (sky)
 * - inactive:       `CANCELED`, `DISABLED`, `REVOKED`, `DRAFT`, `ARCHIVED` → neutral
 *
 * The full table is documented in `docs/guides/SAAS_DESIGN_SYSTEM_FA.md`.
 */
export const STATUS_TONES: Record<StatusValue, StatusTone> = {
  ACTIVE: "success",
  PAID: "success",
  DONE: "success",
  PUBLISHED: "success",
  RUNNING: "info",
  REFUNDED: "info",
  PENDING: "warning",
  FAILED: "error",
  EXPIRED: "error",
  DELETION_REQUESTED: "error",
  QUEUED: "neutral",
  CANCELED: "neutral",
  DISABLED: "neutral",
  REVOKED: "neutral",
  DRAFT: "neutral",
  ARCHIVED: "neutral",
};

/** Tone for any status string; unknown runtime values fall back to neutral. */
export function statusTone(status: string): StatusTone {
  return STATUS_TONES[status as StatusValue] ?? "neutral";
}

const toneClasses: Record<StatusTone, string> = {
  success: "border-success-200 bg-success-100 text-success-900",
  warning: "border-warning-200 bg-warning-100 text-warning-900",
  error: "border-danger-200 bg-danger-100 text-danger-800",
  info: "border-info-200 bg-info-100 text-info-900",
  neutral: "border-line bg-canvas text-muted",
};

const dotClasses: Record<StatusTone, string> = {
  success: "bg-success-500",
  warning: "bg-warning-500",
  error: "bg-danger-500",
  info: "bg-info-500",
  neutral: "bg-muted",
};

/**
 * One size for every area: compact pill with a decorative leading dot,
 * built from the semantic design tokens (#40).
 */
const badgeClasses =
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-caption font-semibold";

/**
 * The exact class string for a status. Exported so tests (and the design
 * system checks) can assert that every area renders the same badge for the
 * same status word.
 */
export function statusBadgeClasses(status: string): string {
  return `${badgeClasses} ${toneClasses[statusTone(status)]}`;
}

export interface StatusBadgeProps {
  /**
   * Known statuses get a tone from `STATUS_TONES`; unknown runtime values
   * render neutral instead of crashing.
   */
  status: StatusValue | (string & {});
  /** Localized label; text stays in the area's messages module. */
  label: string;
  className?: string;
}

export function StatusBadge({
  status,
  label,
  className = "",
}: StatusBadgeProps) {
  const tone = statusTone(status);

  return (
    <span
      data-tone={tone}
      className={`${statusBadgeClasses(status)}${className ? ` ${className}` : ""}`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 rounded-full ${dotClasses[tone]}`}
      />
      {label}
    </span>
  );
}
