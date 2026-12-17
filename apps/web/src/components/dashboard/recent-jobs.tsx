import Link from "next/link";
import { StatusBadge } from "@/components/ui/status-badge";
import { ArrowLeftIcon, ChartIcon, PlusIcon } from "@/components/ui/icons";
import type { JobListItem } from "@/lib/contracts";
import { getJobStatusLabel, messages } from "@/lib/messages";

const createdAtFormatter = new Intl.DateTimeFormat("fa-IR", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const headerCellClasses =
  "whitespace-nowrap px-4 py-3.5 text-start text-caption font-bold tracking-wide text-muted";
const bodyCellClasses =
  "whitespace-nowrap px-4 py-4 text-sm text-ink-soft";

export function RecentJobs({ jobs }: { jobs: JobListItem[] }) {
  if (jobs.length === 0) {
    return (
      <div className="relative overflow-hidden rounded-3xl border border-dashed border-line-strong bg-paper px-6 py-10 text-center shadow-card">
        {/* Decorative ornament: physical left/right offsets are intentional (visual composition, not layout). */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
        >
          <div className="absolute inset-x-0 top-4 mx-auto h-36 w-36 rounded-full bg-mint-100/70" />
          <div className="absolute inset-x-0 top-4 mx-auto h-36 w-36 rounded-full border border-mint-200" />
          <div className="absolute bottom-5 left-8 h-14 w-px bg-mint-500/40" />
          <div className="absolute right-10 top-8 h-16 w-16 rounded-full border border-line" />
        </div>

        <div className="relative">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-ink text-mint-300 shadow-pop">
            <ChartIcon className="h-7 w-7" />
          </div>
          <p className="mt-5 text-base font-bold text-ink">
            {messages.noJobsYet}
          </p>
          <p className="mt-1 text-sm text-muted">
            {messages.recentJobsEmptyHint}
          </p>
          <Link href="/forecast/new" className="btn-primary mt-6">
            <PlusIcon className="h-4 w-4" />
            {messages.newForecast}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
    <div className="hidden overflow-hidden rounded-3xl border border-line bg-paper shadow-card sm:block">
      <div
        className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2"
        role="region"
        aria-label={messages.recentJobsTableLabel}
        tabIndex={0}
      >
        <table className="min-w-full">
          <caption className="sr-only">{messages.recentJobsCaption}</caption>
          <thead>
            <tr className="border-b border-line bg-canvas/70">
              <th scope="col" className={headerCellClasses}>
                {messages.jobSymbol}
              </th>
              <th scope="col" className={headerCellClasses}>
                {messages.jobTimeframe}
              </th>
              <th scope="col" className={headerCellClasses}>
                {messages.forecastStrategy}
              </th>
              <th scope="col" className={headerCellClasses}>
                {messages.jobStatus}
              </th>
              <th scope="col" className={headerCellClasses}>
                {messages.jobCreatedAt}
              </th>
              <th scope="col" className={headerCellClasses}>
                {messages.viewJob}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/80">
            {jobs.map((job) => (
              <tr
                key={job.id}
                className="group transition-colors duration-200 hover:bg-mint-50/60"
              >
                <td dir="ltr" className={`${bodyCellClasses} text-start`}>
                  <span className="inline-flex rounded-lg bg-canvas px-2 py-1 font-mono text-xs font-bold text-ink">
                    {job.symbol ?? messages.notAvailable}
                  </span>
                </td>
                <td dir="ltr" className={`${bodyCellClasses} text-start`}>
                  <span className="text-xs font-semibold text-muted">
                    {job.timeframe ?? messages.notAvailable}
                  </span>
                </td>
                <td className={bodyCellClasses}>
                  <span className="text-xs font-semibold text-mint-800">
                    {job.strategy ?? messages.notAvailable}
                  </span>
                </td>
                <td className={bodyCellClasses}>
                  <StatusBadge
                    status={job.status}
                    label={getJobStatusLabel(job.status)}
                  />
                </td>
                <td className={bodyCellClasses}>
                  <time dateTime={job.createdAt}>
                    {createdAtFormatter.format(new Date(job.createdAt))}
                  </time>
                </td>
                <td className={bodyCellClasses}>
                  <Link
                    href={`/forecast/${job.id}`}
                    className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-mint-800 transition-colors hover:text-ink"
                  >
                    {messages.viewJob}
                    <ArrowLeftIcon className="h-4 w-4 transition-transform duration-200 group-hover:-translate-x-0.5" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
    <ul className="space-y-3 sm:hidden">
      {jobs.map((job) => (
        <li
          key={job.id}
          className="rounded-3xl border border-line bg-paper p-4 shadow-card"
        >
          <div className="flex items-center justify-between gap-2">
            <span
              dir="ltr"
              className="inline-flex rounded-lg bg-canvas px-2 py-1 font-mono text-xs font-bold text-ink"
            >
              {job.symbol ?? messages.notAvailable}
            </span>
            <StatusBadge
              status={job.status}
              label={getJobStatusLabel(job.status)}
            />
          </div>
          <dl className="mt-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">{messages.jobTimeframe}</dt>
              <dd dir="ltr" className="font-semibold text-ink-soft">
                {job.timeframe ?? messages.notAvailable}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">{messages.forecastStrategy}</dt>
              <dd className="font-semibold text-mint-800">
                {job.strategy ?? messages.notAvailable}
              </dd>
            </div>
          </dl>
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-line/70 pt-3">
            <time dateTime={job.createdAt} className="text-xs text-muted">
              {createdAtFormatter.format(new Date(job.createdAt))}
            </time>
            <Link
              href={`/forecast/${job.id}`}
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-mint-800 transition-colors hover:text-ink"
            >
              {messages.viewJob}
              <ArrowLeftIcon className="h-4 w-4" />
            </Link>
          </div>
        </li>
      ))}
    </ul>
    </>
  );
}
