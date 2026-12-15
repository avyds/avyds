import type { FormEvent, ReactNode } from "react";
import { adminMessages } from "@/lib/admin-messages";

export interface FilterBarProps {
  children: ReactNode;
  onSubmit: () => void;
  onReset: () => void;
  submitLabel?: string;
  resetLabel?: string;
  busy?: boolean;
}

export function FilterBar({
  children,
  onSubmit,
  onReset,
  submitLabel = adminMessages.apply,
  resetLabel = adminMessages.reset,
  busy = false,
}: FilterBarProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit();
  }

  return (
    <form
      role="search"
      aria-label={submitLabel}
      onSubmit={handleSubmit}
      className="rounded-2xl border border-line bg-paper p-4 shadow-card"
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {children}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={busy}
          aria-busy={busy}
          className="btn-primary px-4 py-2 text-xs"
        >
          {busy ? adminMessages.operationInProgress : submitLabel}
        </button>
        <button
          type="button"
          onClick={onReset}
          disabled={busy}
          className="btn-secondary px-4 py-2 text-xs"
        >
          {resetLabel}
        </button>
      </div>
    </form>
  );
}

export interface FilterFieldProps {
  label: string;
  children: ReactNode;
}

export function FilterField({ label, children }: FilterFieldProps) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-semibold text-ink-soft">
      <span>{label}</span>
      {children}
    </label>
  );
}
