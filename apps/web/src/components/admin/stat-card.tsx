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
  warning: "border-amber-200 bg-amber-50/70",
  danger: "border-red-200 bg-red-50/70",
  muted: "border-line bg-canvas/70",
};

const valueToneClasses: Record<StatCardTone, string> = {
  default: "text-ink",
  success: "text-mint-900",
  warning: "text-amber-900",
  danger: "text-red-900",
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
      <dt className="text-[11px] font-bold tracking-wide text-muted">
        {label}
      </dt>
      <dd
        className={`mt-2 text-2xl font-black tracking-tight tabular-nums ${valueToneClasses[tone]}`}
      >
        {value}
      </dd>
      {hint ? (
        <dd className="mt-1.5 text-[11px] font-medium text-muted">{hint}</dd>
      ) : null}
    </dl>
  );
}
