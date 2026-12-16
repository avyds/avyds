import type { ReactNode } from "react";
import { Loading } from "@/components/ui/loading";
import { adminMessages } from "@/lib/admin-messages";

export interface DataTableColumn<T> {
  id: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  className?: string;
  headerClassName?: string;
}

export interface DataTableProps<T> {
  columns: Array<DataTableColumn<T>>;
  rows: T[];
  getRowKey: (row: T) => string;
  caption?: string;
  emptyMessage?: string;
  loading?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
  retryLabel?: string;
  minWidthClassName?: string;
}

const headerCellClasses =
  "whitespace-nowrap px-3 py-2.5 text-right text-caption font-bold tracking-wide text-muted";
const bodyCellClasses = "px-3 py-2.5 text-xs text-ink-soft";

export function DataTable<T>({
  columns,
  rows,
  getRowKey,
  caption,
  emptyMessage = adminMessages.tableEmpty,
  loading = false,
  errorMessage,
  onRetry,
  retryLabel = adminMessages.retry,
  minWidthClassName = "min-w-[46rem]",
}: DataTableProps<T>) {
  if (loading) {
    return (
      <div className="rounded-2xl border border-line bg-paper shadow-card">
        <Loading label={adminMessages.tableLoading} />
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div
        role="alert"
        className="flex flex-col gap-3 rounded-2xl border border-danger-200 bg-danger-50/80 px-4 py-4 text-sm text-danger-800 sm:flex-row sm:items-center sm:justify-between"
      >
        <p className="flex items-start gap-2.5 font-medium">
          <span
            aria-hidden="true"
            className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-danger-500"
          />
          {errorMessage}
        </p>
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="self-start rounded-xl bg-danger-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-danger-800 focus-visible:outline-2 focus-visible:outline-offset-2 sm:self-auto"
          >
            {retryLabel}
          </button>
        ) : null}
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line-strong bg-paper px-5 py-10 text-center text-sm text-muted shadow-card">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-paper shadow-card">
      <div className="overflow-x-auto">
        <table className={`min-w-full ${minWidthClassName}`}>
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <thead>
            <tr className="border-b border-line bg-canvas/70">
              {columns.map((column) => (
                <th
                  key={column.id}
                  scope="col"
                  className={`${headerCellClasses} ${column.headerClassName ?? ""}`}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line/80">
            {rows.map((row) => (
              <tr
                key={getRowKey(row)}
                className="transition-colors duration-200 hover:bg-mint-50/60"
              >
                {columns.map((column) => (
                  <td
                    key={column.id}
                    className={`${bodyCellClasses} ${column.className ?? ""}`}
                  >
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
