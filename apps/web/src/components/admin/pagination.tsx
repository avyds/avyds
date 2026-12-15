import { adminMessages } from "@/lib/admin-messages";
import { formatNumber } from "@/lib/format";

export interface PaginationProps {
  page: number;
  hasNext: boolean;
  hasPrevious: boolean;
  onNext: () => void;
  onPrevious: () => void;
  busy?: boolean;
}

export function Pagination({
  page,
  hasNext,
  hasPrevious,
  onNext,
  onPrevious,
  busy = false,
}: PaginationProps) {
  return (
    <nav
      aria-label={adminMessages.paginationLabel}
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-paper px-3 py-2.5 shadow-card"
    >
      <button
        type="button"
        onClick={onPrevious}
        disabled={!hasPrevious || busy}
        className="btn-secondary px-3 py-1.5 text-xs"
      >
        {adminMessages.previousPage}
      </button>

      <span
        role="status"
        aria-live="polite"
        className="text-xs font-semibold tabular-nums text-muted"
      >
        {adminMessages.pageNumber(formatNumber(page))}
      </span>

      <button
        type="button"
        onClick={onNext}
        disabled={!hasNext || busy}
        className="btn-secondary px-3 py-1.5 text-xs"
      >
        {adminMessages.nextPage}
      </button>
    </nav>
  );
}
