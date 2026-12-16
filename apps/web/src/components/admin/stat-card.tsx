import type { ReactNode } from "react";

export type StatCardTone = "default" | "success" | "warning" | "danger" | "muted";

export interface StatCardProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: StatCardTone;
}

const toneClasses: Record<StatCardTone, string> = {
  default: "border-line bg-paper",
  success: "border-mint-200 bg-mint-50/70",
  warning: "border-warning-200 bg-warning-50/70",
  danger: "border-danger-200 bg-danger-50/70",
  muted: "border-line bg-canvas/70",
};

const valueToneClasses: Record<StatCardTone, string> = {
  default: "text-ink",
  success: "text-mint-900",
  warning: "text-warning-900",
  danger: "text-danger-900",
  muted: "text-ink-soft",
};

export function StatCard({
  label,
  value,
  hint,
  tone = "default",
}: StatCardProps) {
  return (
    <dl
      className={`rounded-2xl border p-4 shadow-card ${toneClasses[tone]}`}
    >
      <dt className="text-caption font-bold tracking-wide text-muted">
        {label}
      </dt>
      <dd
        className={`mt-2 text-2xl font-black tracking-tight tabular-nums ${valueToneClasses[tone]}`}
      >
        {value}
      </dd>
      {hint ? (
        <dd className="mt-1.5 text-caption font-medium text-muted">{hint}</dd>
      ) : null}
    </dl>
  );
}
