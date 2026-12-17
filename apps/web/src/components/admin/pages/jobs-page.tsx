"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DataTable } from "@/components/admin/data-table";
import { FilterBar, FilterField } from "@/components/admin/filter-bar";
import { Alert } from "@/components/ui/alert";
import { Modal } from "@/components/ui/modal";
import { Pagination } from "@/components/admin/pagination";
import { AdminAccessDenied } from "@/components/admin/require-admin";
import { StatusBadge } from "@/components/ui/status-badge";
import { useAdminCursorPage } from "@/components/admin/use-admin-cursor";
import { Loading } from "@/components/ui/loading";
import {
  adminApi,
  getAdminErrorMessage,
  isAdminForbidden,
} from "@/lib/admin-api";
import type {
  AdminJob,
  AdminJobListFilters,
} from "@/lib/admin-contracts";
import { formatDate } from "@/lib/admin-format";
import { adminMessages, getJobStatusLabel } from "@/lib/admin-messages";
import type {
  ForecastAnalysis,
  ForecastMethod,
  JobStatus,
} from "@/lib/contracts";
import { formatNumber } from "@/lib/format";

function getAnalysisLabel(analysis: ForecastAnalysis): string {
  switch (analysis) {
    case "technical":
      return adminMessages.forecastAnalysisTechnical;
    case "fundamental":
      return adminMessages.forecastAnalysisFundamental;
    case "candle":
      return adminMessages.forecastAnalysisCandle;
    case "indicator":
      return adminMessages.forecastAnalysisIndicator;
    default:
      return analysis;
  }
}

function getMethodLabel(method: ForecastMethod): string {
  switch (method) {
    case "ml":
      return adminMessages.forecastMethodMl;
    case "dl":
      return adminMessages.forecastMethodDl;
    default:
      return method;
  }
}

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-line bg-canvas/50 px-3 py-2">
      <dt className="text-caption font-semibold text-muted">{label}</dt>
      <dd className="mt-1 break-words text-xs font-medium text-ink-soft">
        {children}
      </dd>
    </div>
  );
}

export function AdminJobsPage() {
  const [status, setStatus] = useState("");
  const [userId, setUserId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [applied, setApplied] = useState<AdminJobListFilters>({});
  const [forbidden, setForbidden] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [jobDetail, setJobDetail] = useState<AdminJob | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [retryTarget, setRetryTarget] = useState<AdminJob | null>(null);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [retryBusy, setRetryBusy] = useState(false);

  const list = useAdminCursorPage<AdminJob>(
    (cursor, signal) =>
      adminApi.listJobs(
        {
          ...applied,
          cursor: cursor ?? undefined,
          limit: 20,
        },
        { signal },
      ),
    JSON.stringify(applied),
  );

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    void (async () => {
      if (!selectedId) {
        setJobDetail(null);
        setDetailError(null);
        return;
      }

      setJobDetail(null);
      setDetailError(null);
      setDetailLoading(true);

      try {
        const response = await adminApi.getJob(selectedId, {
          signal: controller.signal,
        });

        if (active) {
          setJobDetail(response.job);
        }
      } catch (requestError: unknown) {
        if (!active) {
          return;
        }

        if (isAdminForbidden(requestError)) {
          setForbidden(true);
        } else {
          setDetailError(
            getAdminErrorMessage(
              requestError,
              adminMessages.jobsDetailLoadError,
            ),
          );
        }
      } finally {
        if (active) {
          setDetailLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedId]);

  function applyFilters() {
    setApplied({
      status: status ? (status as JobStatus) : undefined,
      userId: userId.trim() || undefined,
      from: from ? new Date(from).toISOString() : undefined,
      to: to ? new Date(to).toISOString() : undefined,
    });
    list.reset();
  }

  function resetFilters() {
    setStatus("");
    setUserId("");
    setFrom("");
    setTo("");
    setApplied({});
    list.reset();
  }

  async function handleRetry(reason: string) {
    if (!retryTarget) {
      return;
    }

    setRetryError(null);
    setRetryBusy(true);

    try {
      await adminApi.retryJob(retryTarget.id, { reason });
      setRetryTarget(null);
      setNotice(adminMessages.jobsRetrySuccess);
      list.reload();
    } catch (requestError: unknown) {
      if (isAdminForbidden(requestError)) {
        setForbidden(true);
      } else {
        setRetryError(
          getAdminErrorMessage(requestError, adminMessages.jobsRetryError),
        );
      }
    } finally {
      setRetryBusy(false);
    }
  }

  if (forbidden || list.forbidden) {
    return <AdminAccessDenied />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={adminMessages.jobsTitle}
        lead={adminMessages.jobsLead}
      />

      {notice ? (
        <p
          role="status"
          className="rounded-2xl border border-mint-200 bg-mint-50 px-4 py-3 text-xs font-medium text-mint-900"
        >
          {notice}
        </p>
      ) : null}

      <FilterBar onSubmit={applyFilters} onReset={resetFilters}>
        <FilterField label={adminMessages.jobsStatusFilter}>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="input-surface py-2 text-xs"
          >
            <option value="">{adminMessages.all}</option>
            <option value="QUEUED">{adminMessages.jobStatusQueued}</option>
            <option value="RUNNING">{adminMessages.jobStatusRunning}</option>
            <option value="DONE">{adminMessages.jobStatusDone}</option>
            <option value="FAILED">{adminMessages.jobStatusFailed}</option>
            <option value="EXPIRED">{adminMessages.jobStatusExpired}</option>
          </select>
        </FilterField>

        <FilterField label={adminMessages.jobsUserFilter}>
          <input
            type="search"
            value={userId}
            onChange={(event) => setUserId(event.target.value)}
            placeholder={adminMessages.jobsUserFilterPlaceholder}
            dir="ltr"
            className="input-surface py-2 text-xs"
          />
        </FilterField>

        <FilterField label={adminMessages.dateFrom}>
          <input
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            dir="ltr"
            className="input-surface py-2 text-xs"
          />
        </FilterField>

        <FilterField label={adminMessages.dateTo}>
          <input
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            dir="ltr"
            className="input-surface py-2 text-xs"
          />
        </FilterField>
      </FilterBar>

      <DataTable
        caption={adminMessages.jobsTitle}
        rows={list.items}
        getRowKey={(job) => job.id}
        loading={list.loading}
        errorMessage={list.error ? adminMessages.jobsLoadError : null}
        onRetry={list.reload}
        emptyMessage={adminMessages.jobsEmpty}
        minWidthClassName="min-w-[62rem]"
        columns={[
          {
            id: "user",
            header: adminMessages.jobsColumnUser,
            render: (job) => (
              <span
                dir="ltr"
                className="font-medium text-ink"
                title={job.userId}
              >
                {job.userEmail ??
                  job.user?.email ??
                  job.userId ??
                  adminMessages.notAvailable}
              </span>
            ),
          },
          {
            id: "symbol",
            header: adminMessages.jobsColumnSymbol,
            render: (job) => (
              <span dir="ltr" className="font-mono text-caption font-bold">
                {job.symbol ?? adminMessages.notAvailable}
              </span>
            ),
          },
          {
            id: "timeframe",
            header: adminMessages.jobsColumnTimeframe,
            render: (job) => (
              <span dir="ltr">
                {job.timeframe ?? adminMessages.notAvailable}
              </span>
            ),
          },
          {
            id: "status",
            header: adminMessages.jobsColumnStatus,
            render: (job) => (
              <StatusBadge
                status={job.status}
                label={getJobStatusLabel(job.status)}
              />
            ),
          },
          {
            id: "error",
            header: adminMessages.jobsColumnError,
            render: (job) => {
              const code = job.errorCode ?? job.error?.code ?? null;
              const message = job.errorMessage ?? job.error?.message ?? null;

              if (!code && !message) {
                return adminMessages.notAvailable;
              }

              return (
                <span
                  dir="ltr"
                  className="block max-w-52 truncate text-caption text-danger-700"
                  title={message ?? code ?? undefined}
                >
                  {code ?? adminMessages.notAvailable}
                  {message ? ` — ${message}` : ""}
                </span>
              );
            },
          },
          {
            id: "created",
            header: adminMessages.jobsColumnCreated,
            render: (job) => (
              <time dir="ltr" dateTime={job.createdAt}>
                {formatDate(job.createdAt)}
              </time>
            ),
          },
          {
            id: "actions",
            header: adminMessages.jobsColumnActions,
            render: (job) => (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedId(job.id)}
                  className="inline-flex min-h-11 items-center font-semibold text-mint-800 underline-offset-4 hover:text-ink hover:underline"
                >
                  {adminMessages.jobsViewDetail}
                </button>
                {job.status === "FAILED" || job.status === "EXPIRED" ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRetryError(null);
                      setRetryTarget(job);
                    }}
                    className="inline-flex min-h-11 items-center font-semibold text-danger-700 underline-offset-4 hover:text-danger-900 hover:underline"
                  >
                    {adminMessages.jobsRetry}
                  </button>
                ) : null}
              </div>
            ),
          },
        ]}
      />

      <Pagination
        page={list.page}
        hasNext={list.hasNext}
        hasPrevious={list.hasPrevious}
        onNext={list.next}
        onPrevious={list.previous}
        busy={list.loading}
      />

      <Modal
        open={selectedId !== null}
        title={adminMessages.jobsDetailTitle}
        onClose={() => setSelectedId(null)}
        size="lg"
      >
        {detailLoading ? <Loading /> : null}

        {!detailLoading && detailError ? (
          <Alert size="xs">{detailError}</Alert>
        ) : null}

        {!detailLoading && !detailError && jobDetail ? (
          <dl className="grid gap-2 sm:grid-cols-2">
            <DetailRow label={adminMessages.jobsDetailId}>
              <span dir="ltr" className="font-mono text-caption">
                {jobDetail.id}
              </span>
            </DetailRow>
            <DetailRow label={adminMessages.jobsColumnUser}>
              <span dir="ltr">
                {jobDetail.userEmail ??
                  jobDetail.user?.email ??
                  jobDetail.userId ??
                  adminMessages.notAvailable}
              </span>
            </DetailRow>
            <DetailRow label={adminMessages.jobsColumnStatus}>
              <StatusBadge
                status={jobDetail.status}
                label={getJobStatusLabel(jobDetail.status)}
              />
            </DetailRow>
            <DetailRow label={adminMessages.jobsColumnSymbol}>
              <span dir="ltr">
                {jobDetail.symbol ?? adminMessages.notAvailable}
              </span>
            </DetailRow>
            <DetailRow label={adminMessages.jobsColumnTimeframe}>
              <span dir="ltr">
                {jobDetail.timeframe ?? adminMessages.notAvailable}
              </span>
            </DetailRow>
            <DetailRow label={adminMessages.jobsColumnCreated}>
              {formatDate(jobDetail.createdAt)}
            </DetailRow>
            <DetailRow label={adminMessages.jobsDetailStartedAt}>
              {formatDate(jobDetail.startedAt)}
            </DetailRow>
            <DetailRow label={adminMessages.jobsDetailFinishedAt}>
              {formatDate(jobDetail.finishedAt)}
            </DetailRow>
            <DetailRow label={adminMessages.jobsDetailAttempt}>
              {formatNumber(jobDetail.attempt ?? 0)}
            </DetailRow>

            <div className="sm:col-span-2">
              <h3 className="mb-2 text-xs font-bold text-ink">
                {adminMessages.jobsDetailRequest}
              </h3>
              {jobDetail.request ? (
                <dl className="grid gap-2 sm:grid-cols-2">
                  <DetailRow label={adminMessages.jobsDetailMarket}>
                    <span dir="ltr">{jobDetail.request.market}</span>
                  </DetailRow>
                  <DetailRow label={adminMessages.jobsColumnSymbol}>
                    <span dir="ltr">{jobDetail.request.symbol}</span>
                  </DetailRow>
                  <DetailRow label={adminMessages.jobsColumnTimeframe}>
                    <span dir="ltr">{jobDetail.request.timeframe}</span>
                  </DetailRow>
                  <DetailRow label={adminMessages.jobsDetailAnalyses}>
                    {jobDetail.request.analysis
                      .map(getAnalysisLabel)
                      .join("، ")}
                  </DetailRow>
                  <DetailRow label={adminMessages.jobsDetailMethods}>
                    {jobDetail.request.method
                      .map(getMethodLabel)
                      .join("، ")}
                  </DetailRow>
                  <DetailRow label={adminMessages.jobsDetailCandles}>
                    {formatNumber(jobDetail.request.candles)}
                  </DetailRow>
                </dl>
              ) : (
                <p className="text-xs text-muted">
                  {adminMessages.notAvailable}
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <h3 className="mb-2 text-xs font-bold text-ink">
                {adminMessages.jobsDetailError}
              </h3>
              {jobDetail.error || jobDetail.errorCode ? (
                <dl className="grid gap-2 sm:grid-cols-2">
                  <DetailRow label={adminMessages.jobsDetailErrorCode}>
                    <span dir="ltr">
                      {jobDetail.error?.code ??
                        jobDetail.errorCode ??
                        adminMessages.notAvailable}
                    </span>
                  </DetailRow>
                  <DetailRow label={adminMessages.jobsDetailErrorMessage}>
                    {jobDetail.error?.message ??
                      jobDetail.errorMessage ??
                      adminMessages.notAvailable}
                  </DetailRow>
                  <DetailRow label={adminMessages.jobsDetailRetryable}>
                    {jobDetail.error?.retryable
                      ? adminMessages.yes
                      : adminMessages.no}
                  </DetailRow>
                </dl>
              ) : (
                <p className="text-xs text-muted">
                  {adminMessages.jobsDetailNoError}
                </p>
              )}
            </div>
          </dl>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={retryTarget !== null}
        title={adminMessages.jobsRetryTitle}
        description={adminMessages.jobsRetryDescription}
        confirmLabel={adminMessages.jobsRetry}
        requireReason
        reasonLabel={adminMessages.jobsRetryReason}
        reasonPlaceholder={adminMessages.jobsRetryReasonPlaceholder}
        error={retryError}
        busy={retryBusy}
        onClose={() => {
          if (!retryBusy) {
            setRetryTarget(null);
            setRetryError(null);
          }
        }}
        onConfirm={handleRetry}
      />
    </div>
  );
}
