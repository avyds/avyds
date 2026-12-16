import type { UsageSummary } from "@/lib/contracts";
import { getPlanLabel } from "@/lib/format";
import { messages } from "@/lib/messages";
import { ClockIcon, SparkIcon } from "@/components/ui/icons";

const dateFormatter = new Intl.DateTimeFormat("fa-IR", {
  year: "numeric",
  month: "short",
  day: "numeric",
});

const dateTimeFormatter = new Intl.DateTimeFormat("fa-IR", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDate(value: string): string {
  return dateFormatter.format(new Date(value));
}

function formatDateTime(value: string): string {
  return dateTimeFormatter.format(new Date(value));
}

function getPercent(used: number, limit: number): number {
  if (limit <= 0) {
    return 0;
  }

  return Math.min(100, Math.round((used / limit) * 100));
}

interface UsageBarProps {
  label: string;
  used: number;
  limit: number;
  resetsAt?: string;
}

function UsageBar({ label, used, limit, resetsAt }: UsageBarProps) {
  const percent = getPercent(used, limit);
  const barColor =
    percent >= 100
      ? "bg-danger-500"
      : percent >= 80
        ? "bg-warning-500"
        : "bg-gradient-to-l from-mint-600 to-mint-400";

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink-soft">{label}</p>
        <p
          dir="ltr"
          className="text-xs font-medium tabular-nums text-muted"
        >
          {used.toLocaleString("fa-IR")} / {limit.toLocaleString("fa-IR")}
        </p>
      </div>

      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used}
        aria-label={label}
        className="h-2.5 w-full overflow-hidden rounded-full bg-ink/10 ring-1 ring-inset ring-ink/5"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${barColor}`}
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-caption font-bold text-ink-soft">
          {percent.toLocaleString("fa-IR")}٪
        </span>
        {resetsAt ? (
          <span className="inline-flex items-center gap-1 text-caption text-muted">
            <ClockIcon className="h-3.5 w-3.5" />
            {messages.dailyResetsAt}:{" "}
            <time dir="ltr" dateTime={resetsAt}>
              {formatDateTime(resetsAt)}
            </time>
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function UsageMeter({ usage }: { usage: UsageSummary }) {
  return (
    <div className="relative overflow-hidden rounded-3xl border border-line bg-paper shadow-card">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -start-16 -top-20 h-56 w-56 rounded-full bg-mint-100/80"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -end-16 h-56 w-56 rounded-full border border-mint-200/70"
      />

      <div className="relative p-6 sm:p-7">
        <div className="flex flex-col gap-6 border-b border-line pb-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3.5">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-ink text-mint-300">
              <SparkIcon className="h-5 w-5" />
            </span>
            <div>
              <p className="text-caption font-bold uppercase tracking-[0.16em] text-muted">
                {messages.plan}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xl font-black tracking-tight text-ink">
                <span>{getPlanLabel(usage.planId)}</span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-mint-100 px-2.5 py-0.5 text-2xs font-bold text-mint-900">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-mint-500"
                  />
                  {messages.usagePlanActive}
                </span>
              </p>
            </div>
          </div>

          <dl className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <div>
              <dt className="text-caption font-semibold text-muted">
                {messages.billingPeriod}
              </dt>
              <dd className="mt-1 flex flex-wrap items-center gap-1 text-sm font-medium text-ink-soft">
                <time dir="ltr" dateTime={usage.periodStart}>
                  {formatDate(usage.periodStart)}
                </time>
                <span aria-hidden="true" className="text-muted/50">
                  —
                </span>
                <time dir="ltr" dateTime={usage.periodEnd}>
                  {formatDate(usage.periodEnd)}
                </time>
              </dd>
            </div>
            <div className="sm:border-s sm:border-line sm:ps-8">
              <dt className="text-caption font-semibold text-muted">
                {messages.maxCandles}
              </dt>
              <dd
                dir="ltr"
                className="mt-1 text-sm font-bold tabular-nums text-ink"
              >
                {usage.maxCandles.toLocaleString("fa-IR")}
              </dd>
            </div>
          </dl>
        </div>

        <div className="grid gap-6 pt-6 lg:grid-cols-3 lg:gap-8">
          <UsageBar
            label={messages.dailyUsage}
            used={usage.daily.used}
            limit={usage.daily.limit}
            resetsAt={usage.daily.resetsAt}
          />
          <UsageBar
            label={messages.monthlyUsage}
            used={usage.monthly.used}
            limit={usage.monthly.limit}
          />
          <UsageBar
            label={messages.concurrentUsage}
            used={usage.concurrent.used}
            limit={usage.concurrent.limit}
          />
        </div>
      </div>
    </div>
  );
}
