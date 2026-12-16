"use client";

import { useEffect, useState } from "react";
import { AdminAccessDenied } from "@/components/admin/require-admin";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { DataTable } from "@/components/admin/data-table";
import { StatCard } from "@/components/admin/stat-card";
import { Loading } from "@/components/ui/loading";
import { adminApi, getAdminErrorMessage, isAdminForbidden } from "@/lib/admin-api";
import type { AdminAuditEntry, AdminOverview } from "@/lib/admin-contracts";
import { formatDate, formatToman } from "@/lib/admin-format";
import {
  adminMessages,
  getAuditActionLabel,
  getAuditTargetLabel,
} from "@/lib/admin-messages";
import { formatNumber } from "@/lib/format";

export function AdminOverviewPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [audit, setAudit] = useState<AdminAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [auditLoading, setAuditLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [auditNonce, setAuditNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    void (async () => {
      setLoading(true);
      setError(null);
      setForbidden(false);

      try {
        const nextOverview = await adminApi.getOverview({
          signal: controller.signal,
        });

        if (!active) {
          return;
        }

        setOverview(nextOverview);
      } catch (requestError: unknown) {
        if (!active) {
          return;
        }

        if (isAdminForbidden(requestError)) {
          setForbidden(true);
        } else {
          setError(
            getAdminErrorMessage(
              requestError,
              adminMessages.overviewLoadError,
            ),
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [nonce]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    void (async () => {
      setAuditLoading(true);
      setAuditError(null);
      setForbidden(false);

      try {
        const page = await adminApi.listAudit(
          { limit: 6 },
          { signal: controller.signal },
        );

        if (!active) {
          return;
        }

        setAudit(page.items);
      } catch (requestError: unknown) {
        if (!active) {
          return;
        }

        setAudit([]);

        if (isAdminForbidden(requestError)) {
          setForbidden(true);
        } else {
          setAuditError(
            getAdminErrorMessage(
              requestError,
              adminMessages.overviewAuditLoadError,
            ),
          );
        }
      } finally {
        if (active) {
          setAuditLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [nonce, auditNonce]);

  if (forbidden) {
    return <AdminAccessDenied />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={adminMessages.overviewTitle}
        lead={adminMessages.overviewLead}
        actions={
          <button
            type="button"
            onClick={() => setNonce((current) => current + 1)}
            disabled={loading}
            className="btn-secondary px-3 py-2 text-xs"
          >
            {adminMessages.refresh}
          </button>
        }
      />

      {error ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-danger-200 bg-danger-50/80 px-4 py-4 text-sm text-danger-800 sm:flex-row sm:items-center sm:justify-between"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={() => setNonce((current) => current + 1)}
            className="self-start rounded-xl bg-danger-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-danger-800 sm:self-auto"
          >
            {adminMessages.retry}
          </button>
        </div>
      ) : null}

      {loading && !overview ? (
        <Loading />
      ) : null}

      {overview ? (
        <>
          <section
            aria-label={adminMessages.overviewTitle}
            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
          >
            <StatCard
              label={adminMessages.overviewUsersTotal}
              value={formatNumber(overview.users.total)}
              hint={`${adminMessages.overviewUsersNew30d}: ${formatNumber(
                overview.users.newLast30Days,
              )}`}
            />
            <StatCard
              label={adminMessages.overviewUsersDisabled}
              value={formatNumber(overview.users.disabled)}
              tone="muted"
            />
            <StatCard
              label={adminMessages.overviewUsersUnverified}
              value={formatNumber(overview.users.unverified)}
              tone="warning"
            />
            <StatCard
              label={adminMessages.overviewUsersDeletionRequested}
              value={formatNumber(overview.users.deletionRequested)}
              tone="danger"
            />
            <StatCard
              label={adminMessages.overviewSubsActive}
              value={formatNumber(overview.subscriptions.active)}
              hint={`${adminMessages.overviewSubsExpiring}: ${formatNumber(
                overview.subscriptions.expiringIn7Days,
              )}`}
              tone="success"
            />
            <StatCard
              label={adminMessages.overviewPaid30d}
              value={formatToman(overview.payments.paidLast30DaysToman)}
              hint={`${adminMessages.overviewPaid30dCount}: ${formatNumber(
                overview.payments.paidLast30DaysCount,
              )}`}
              tone="success"
            />
            <StatCard
              label={adminMessages.overviewRefunded30d}
              value={formatToman(
                overview.payments.refundedLast30DaysToman,
              )}
              hint={`${adminMessages.overviewRefunded30dCount}: ${formatNumber(
                overview.payments.refundedLast30DaysCount,
              )}`}
              tone="warning"
            />
            <StatCard
              label={adminMessages.overviewPendingPayments}
              value={formatNumber(overview.payments.pendingCount)}
              tone="muted"
            />
            <StatCard
              label={adminMessages.overviewStuckPayments}
              value={formatNumber(overview.payments.stuckCount)}
              tone={overview.payments.stuckCount > 0 ? "danger" : "muted"}
            />
            <StatCard
              label={adminMessages.overviewJobsLast24h}
              value={formatNumber(overview.jobs.last24h)}
              hint={`${adminMessages.overviewJobsFailed}: ${formatNumber(
                overview.jobs.byStatus.FAILED ?? 0,
              )}`}
            />
            {overview.queue ? (
              <>
                <StatCard
                  label={adminMessages.overviewQueueJobs}
                  value={formatNumber(overview.queue.jobsStreamLength)}
                  tone="muted"
                />
                <StatCard
                  label={adminMessages.overviewQueueDlq}
                  value={formatNumber(overview.queue.dlqLength)}
                  tone={
                    overview.queue.dlqLength > 0 ? "danger" : "muted"
                  }
                />
              </>
            ) : (
              <StatCard
                label={adminMessages.overviewQueue}
                value={adminMessages.notAvailable}
                hint={adminMessages.overviewQueueUnavailable}
                tone="muted"
              />
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section
              aria-labelledby="overview-subs-by-plan"
              className="rounded-2xl border border-line bg-paper p-4 shadow-card"
            >
              <h2
                id="overview-subs-by-plan"
                className="text-sm font-bold text-ink"
              >
                {adminMessages.overviewSubsByPlan}
              </h2>
              {overview.subscriptions.byPlan.length > 0 ? (
                <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                  {overview.subscriptions.byPlan.map((entry) => (
                    <div
                      key={entry.planId}
                      className="flex items-center justify-between rounded-xl border border-line bg-canvas/60 px-3 py-2"
                    >
                      <dt className="text-xs font-semibold text-ink-soft">
                        {entry.name || entry.planId}
                      </dt>
                      <dd className="text-xs font-bold tabular-nums text-ink">
                        {formatNumber(entry.count)}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mt-3 text-xs text-muted">
                  {adminMessages.tableEmpty}
                </p>
              )}
            </section>

            <section
              aria-labelledby="overview-jobs-by-status"
              className="rounded-2xl border border-line bg-paper p-4 shadow-card"
            >
              <h2
                id="overview-jobs-by-status"
                className="text-sm font-bold text-ink"
              >
                {adminMessages.overviewJobsByStatus}
              </h2>
              <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                {(
                  [
                    ["QUEUED", adminMessages.jobStatusQueued],
                    ["RUNNING", adminMessages.jobStatusRunning],
                    ["DONE", adminMessages.jobStatusDone],
                    ["FAILED", adminMessages.jobStatusFailed],
                    ["EXPIRED", adminMessages.jobStatusExpired],
                  ] as const
                ).map(([status, label]) => (
                  <div
                    key={status}
                    className="flex items-center justify-between rounded-xl border border-line bg-canvas/60 px-3 py-2"
                  >
                    <dt className="text-xs font-semibold text-ink-soft">
                      {label}
                    </dt>
                    <dd className="text-xs font-bold tabular-nums text-ink">
                      {formatNumber(overview.jobs.byStatus[status] ?? 0)}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>

          <section
            aria-labelledby="overview-recent-audit"
            className="space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id="overview-recent-audit"
                className="section-heading text-base"
              >
                {adminMessages.overviewRecentAudit}
              </h2>
              <span className="text-caption font-semibold text-muted">
                {adminMessages.overviewRecentAuditHint}
              </span>
            </div>

            <DataTable
              caption={adminMessages.overviewRecentAudit}
              rows={audit}
              getRowKey={(entry) => entry.id}
              loading={auditLoading}
              errorMessage={auditError}
              onRetry={() => setAuditNonce((current) => current + 1)}
              emptyMessage={adminMessages.overviewNoRecentAudit}
              columns={[
                {
                  id: "actor",
                  header: adminMessages.auditColumnActor,
                  render: (entry) => (
                    <span dir="ltr" className="font-medium text-ink">
                      {entry.actorEmail}
                    </span>
                  ),
                },
                {
                  id: "action",
                  header: adminMessages.auditColumnAction,
                  render: (entry) => getAuditActionLabel(entry.action),
                },
                {
                  id: "target",
                  header: adminMessages.auditColumnTarget,
                  render: (entry) => (
                    <span
                      dir="ltr"
                      className="font-mono text-caption text-muted"
                    >
                      {getAuditTargetLabel(entry.targetType)}
                      {entry.targetId ? ` / ${entry.targetId}` : ""}
                    </span>
                  ),
                },
                {
                  id: "time",
                  header: adminMessages.auditColumnTime,
                  render: (entry) => (
                    <time dir="ltr" dateTime={entry.createdAt}>
                      {formatDate(entry.createdAt)}
                    </time>
                  ),
                },
              ]}
            />
          </section>
        </>
      ) : null}
    </div>
  );
}
