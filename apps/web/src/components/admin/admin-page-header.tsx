import type { ReactNode } from "react";
import { adminMessages } from "@/lib/admin-messages";

export interface AdminPageHeaderProps {
  title: string;
  lead?: string;
  actions?: ReactNode;
}

export function AdminPageHeader({
  title,
  lead,
  actions,
}: AdminPageHeaderProps) {
  return (
    <header className="flex flex-col gap-4 rounded-3xl border border-line bg-paper p-5 shadow-card sm:p-6 lg:flex-row lg:items-end lg:justify-between">
      <div className="max-w-2xl space-y-2">
        <p className="eyebrow">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-mint-500"
          />
          {adminMessages.eyebrow}
        </p>
        <h1 className="text-2xl font-black tracking-tight text-ink sm:text-3xl">
          {title}
        </h1>
        {lead ? (
          <p className="text-sm leading-7 text-muted">{lead}</p>
        ) : null}
      </div>

      {actions ? (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}
