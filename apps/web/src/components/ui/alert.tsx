import type { ReactNode } from "react";

export type AlertTone = "error" | "warning" | "info" | "success";
export type AlertSize = "xs" | "sm" | "md";

const toneClasses: Record<AlertTone, { box: string; dot: string }> = {
  error: {
    box: "border-danger-200 bg-danger-50 text-danger-800",
    dot: "bg-danger-500",
  },
  warning: {
    box: "border-warning-200 bg-warning-50 text-warning-900",
    dot: "bg-warning-500",
  },
  info: {
    box: "border-info-200 bg-info-50 text-info-900",
    dot: "bg-info-500",
  },
  success: {
    box: "border-success-200 bg-success-50 text-success-800",
    dot: "bg-success-600",
  },
};

const sizeClasses: Record<AlertSize, { text: string; dot: string }> = {
  xs: { text: "text-xs leading-6", dot: "mt-2" },
  sm: { text: "text-sm", dot: "mt-2" },
  md: { text: "text-body leading-7", dot: "mt-2.5" },
};

export interface AlertProps {
  /** Semantic tone; maps to the design-system status scales. */
  tone?: AlertTone;
  size?: AlertSize;
  /** Optional trailing control (e.g. a retry button). */
  action?: ReactNode;
  /** ARIA role; errors announce as `alert`, informational notes as `status`. */
  role?: "alert" | "status";
  className?: string;
  children: ReactNode;
}

/**
 * Shared inline alert for status messaging (error/warning/info/success).
 *
 * The leading dot is decorative; the message itself is the accessible text.
 */
export function Alert({
  tone = "error",
  size = "sm",
  action,
  role = "alert",
  className = "",
  children,
}: AlertProps) {
  const toneClass = toneClasses[tone];
  const sizeClass = sizeClasses[size];

  return (
    <div
      role={role}
      className={`rounded-xl border px-3.5 py-3 font-medium ${toneClass.box} ${sizeClass.text} ${
        action
          ? "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          : ""
      } ${className}`}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${toneClass.dot} ${sizeClass.dot}`}
        />
        <div className="min-w-0">{children}</div>
      </div>
      {action ? (
        <div className="shrink-0 self-start sm:self-auto">{action}</div>
      ) : null}
    </div>
  );
}
