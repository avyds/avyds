import { messages } from "@/lib/messages";

export function Loading({ label = messages.loading }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-3 py-12 text-sm font-medium text-muted"
    >
      <span className="relative flex h-8 w-8 items-center justify-center">
        <span className="absolute inset-0 rounded-full border border-mint-200" />
        <span
          aria-hidden="true"
          className="h-5 w-5 animate-spin rounded-full border-2 border-mint-200 border-t-mint-600"
        />
      </span>
      <span>{label}</span>
    </div>
  );
}
