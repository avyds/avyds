import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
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
  "whitespace-nowrap px-3 py-2.5 text-start text-caption font-bold tracking-wide text-muted";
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
      <Alert
        action={
          onRetry ? (
            <Button variant="danger" size="sm" onClick={onRetry}>
              {retryLabel}
            </Button>
          ) : null
        }
      >
        {errorMessage}
      </Alert>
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
      <div
        className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2"
        role="region"
        aria-label={caption ?? adminMessages.tableLabel}
        tabIndex={0}
      >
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
