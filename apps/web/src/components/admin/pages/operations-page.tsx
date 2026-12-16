"use client";

import { useEffect, useState } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminAccessDenied } from "@/components/admin/require-admin";
import { StatCard } from "@/components/admin/stat-card";
import { Loading } from "@/components/ui/loading";
import { adminApi, isAdminForbidden } from "@/lib/admin-api";
import type {
  AdminOperationsQueueResponse,
  AdminQueueCounts,
} from "@/lib/admin-contracts";
import { formatDate } from "@/lib/admin-format";
import { adminMessages } from "@/lib/admin-messages";
import { formatNumber } from "@/lib/format";

function normalizeQueue(
  value: AdminOperationsQueueResponse,
): AdminQueueCounts | null {
  if ("queue" in value) {
    return value.queue;
  }

  return value;
}

export function AdminOperationsPage() {
  const [queue, setQueue] = useState<AdminQueueCounts | null>(null);
  const [capturedAt, setCapturedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    void (async () => {
      setLoading(true);
      setError(null);
      setForbidden(false);

      const [overviewResult, queueResult] = await Promise.allSettled([
        adminApi.getOverview({ signal: controller.signal }),
        adminApi.getOperationsQueue({ signal: controller.signal }),
      ]);

      if (!active) {
        return;
      }

      const overviewForbidden =
        overviewResult.status === "rejected" &&
        isAdminForbidden(overviewResult.reason);
      const queueForbidden =
        queueResult.status === "rejected" &&
        isAdminForbidden(queueResult.reason);

      if (overviewForbidden || queueForbidden) {
        setForbidden(true);
        setLoading(false);
        return;
      }

      const overviewQueue =
        overviewResult.status === "fulfilled"
          ? overviewResult.value.queue
          : null;
      const operationsQueue =
        queueResult.status === "fulfilled"
          ? normalizeQueue(queueResult.value)
          : null;

      if (
        overviewResult.status === "rejected" &&
        queueResult.status === "rejected"
      ) {
        setError(adminMessages.operationsLoadError);
        setLoading(false);
        return;
      }

      setQueue(operationsQueue ?? overviewQueue);
      setCapturedAt(new Date().toISOString());
      setLoading(false);
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [nonce]);

  if (forbidden) {
    return <AdminAccessDenied />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={adminMessages.operationsTitle}
        lead={adminMessages.operationsLead}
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

      {loading ? <Loading /> : null}

      {!loading && !error ? (
        <>
          <section
            aria-label={adminMessages.operationsTitle}
            className="grid gap-3 sm:grid-cols-2"
          >
            <StatCard
              label={adminMessages.operationsQueueJobs}
              value={
                queue
                  ? formatNumber(queue.jobsStreamLength)
                  : adminMessages.notAvailable
              }
              tone="muted"
            />
            <StatCard
              label={adminMessages.operationsQueueDlq}
              value={
                queue ? formatNumber(queue.dlqLength) : adminMessages.notAvailable
              }
              tone={queue && queue.dlqLength > 0 ? "danger" : "muted"}
            />
          </section>

          {!queue ? (
            <p className="rounded-2xl border border-line bg-paper px-4 py-3 text-xs text-muted shadow-card">
              {adminMessages.overviewQueueUnavailable}
            </p>
          ) : null}

          {capturedAt ? (
            <p className="text-caption text-muted">
              {adminMessages.operationsCapturedAt}:{" "}
              <time dir="ltr" dateTime={capturedAt}>
                {formatDate(capturedAt)}
              </time>
            </p>
          ) : null}

          <p className="rounded-2xl border border-warning-200 bg-warning-50/80 px-4 py-3 text-xs leading-6 text-warning-900">
            {adminMessages.operationsReadOnlyNote}
          </p>

          <p className="rounded-2xl border border-line bg-paper px-4 py-3 text-xs leading-6 text-muted shadow-card">
            {adminMessages.operationsHealthNote}
          </p>
        </>
      ) : null}
    </div>
  );
}
