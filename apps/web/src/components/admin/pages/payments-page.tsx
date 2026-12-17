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
  AdminPayment,
  AdminPaymentListFilters,
  AdminPlan,
} from "@/lib/admin-contracts";
import { formatDate, formatMoney } from "@/lib/admin-format";
import { adminMessages, getPaymentStatusLabel } from "@/lib/admin-messages";
import type { PaymentStatus } from "@/lib/contracts";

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

export function AdminPaymentsPage() {
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [status, setStatus] = useState("");
  const [provider, setProvider] = useState("");
  const [planId, setPlanId] = useState("");
  const [userId, setUserId] = useState("");
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [applied, setApplied] = useState<AdminPaymentListFilters>({});
  const [forbidden, setForbidden] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [paymentDetail, setPaymentDetail] = useState<AdminPayment | null>(
    null,
  );
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [refundTarget, setRefundTarget] = useState<AdminPayment | null>(null);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [refundBusy, setRefundBusy] = useState(false);

  const list = useAdminCursorPage<AdminPayment>(
    (cursor, signal) =>
      adminApi.listPayments(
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

    adminApi
      .listPlans({ signal: controller.signal })
      .then((response) => setPlans(response.plans))
      .catch(() => {
        // Plan options stay empty when plans cannot be loaded.
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    void (async () => {
      if (!selectedId) {
        setPaymentDetail(null);
        setDetailError(null);
        return;
      }

      setPaymentDetail(null);
      setDetailError(null);
      setDetailLoading(true);

      try {
        const response = await adminApi.getPayment(selectedId, {
          signal: controller.signal,
        });

        if (active) {
          setPaymentDetail(response.payment);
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
              adminMessages.paymentDetailLoadError,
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
      status: status ? (status as PaymentStatus) : undefined,
      provider: provider.trim() || undefined,
      planId: planId || undefined,
      userId: userId.trim() || undefined,
      query: query.trim() || undefined,
      from: from ? new Date(from).toISOString() : undefined,
      to: to ? new Date(to).toISOString() : undefined,
    });
    list.reset();
  }

  function resetFilters() {
    setStatus("");
    setProvider("");
    setPlanId("");
    setUserId("");
    setQuery("");
    setFrom("");
    setTo("");
    setApplied({});
    list.reset();
  }

  async function handleRefund(reason: string) {
    if (!refundTarget) {
      return;
    }

    setRefundError(null);
    setRefundBusy(true);

    try {
      await adminApi.refundPayment(refundTarget.id, { reason });
      setRefundTarget(null);
      setNotice(adminMessages.paymentRefundSuccess);
      list.reload();
    } catch (requestError: unknown) {
      if (isAdminForbidden(requestError)) {
        setForbidden(true);
      } else {
        setRefundError(
          getAdminErrorMessage(
            requestError,
            adminMessages.paymentRefundError,
          ),
        );
      }
    } finally {
      setRefundBusy(false);
    }
  }

  if (forbidden || list.forbidden) {
    return <AdminAccessDenied />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={adminMessages.paymentsTitle}
        lead={adminMessages.paymentsLead}
      />

      <p
        role="note"
        className="rounded-2xl border border-warning-200 bg-warning-50/80 px-4 py-3 text-xs leading-6 text-warning-900"
      >
        {adminMessages.paymentRefundDescription}
      </p>

      {notice ? (
        <p
          role="status"
          className="rounded-2xl border border-mint-200 bg-mint-50 px-4 py-3 text-xs font-medium text-mint-900"
        >
          {notice}
        </p>
      ) : null}

      <FilterBar onSubmit={applyFilters} onReset={resetFilters}>
        <FilterField label={adminMessages.paymentsStatusFilter}>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="input-surface py-2 text-xs"
          >
            <option value="">{adminMessages.all}</option>
            <option value="PENDING">
              {adminMessages.paymentStatusPending}
            </option>
            <option value="PAID">{adminMessages.paymentStatusPaid}</option>
            <option value="FAILED">
              {adminMessages.paymentStatusFailed}
            </option>
            <option value="CANCELED">
              {adminMessages.paymentStatusCanceled}
            </option>
            <option value="REFUNDED">
              {adminMessages.paymentStatusRefunded}
            </option>
          </select>
        </FilterField>

        <FilterField label={adminMessages.paymentsProviderFilter}>
          <input
            type="search"
            value={provider}
            onChange={(event) => setProvider(event.target.value)}
            placeholder={adminMessages.paymentsProviderPlaceholder}
            dir="ltr"
            className="input-surface py-2 text-xs"
          />
        </FilterField>

        <FilterField label={adminMessages.paymentsPlanFilter}>
          <select
            value={planId}
            onChange={(event) => setPlanId(event.target.value)}
            className="input-surface py-2 text-xs"
          >
            <option value="">{adminMessages.all}</option>
            {plans.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name || plan.id}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField label={adminMessages.paymentsUserFilter}>
          <input
            type="search"
            value={userId}
            onChange={(event) => setUserId(event.target.value)}
            placeholder={adminMessages.subscriptionsUserFilterPlaceholder}
            dir="ltr"
            className="input-surface py-2 text-xs"
          />
        </FilterField>

        <FilterField label={adminMessages.paymentsQueryFilter}>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={adminMessages.paymentsQueryPlaceholder}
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
        caption={adminMessages.paymentsTitle}
        rows={list.items}
        getRowKey={(payment) => payment.id}
        loading={list.loading}
        errorMessage={list.error ? adminMessages.paymentsLoadError : null}
        onRetry={list.reload}
        emptyMessage={adminMessages.paymentsEmpty}
        minWidthClassName="min-w-[64rem]"
        columns={[
          {
            id: "user",
            header: adminMessages.paymentsColumnUser,
            render: (payment) => (
              <span
                dir="ltr"
                className="font-medium text-ink"
                title={payment.userId}
              >
                {payment.userEmail ??
                  payment.user?.email ??
                  payment.userId ??
                  adminMessages.notAvailable}
              </span>
            ),
          },
          {
            id: "plan",
            header: adminMessages.paymentsColumnPlan,
            render: (payment) =>
              payment.planName ||
              payment.planId ||
              adminMessages.notAvailable,
          },
          {
            id: "amount",
            header: adminMessages.paymentsColumnAmount,
            render: (payment) => (
              <span className="font-semibold tabular-nums text-ink">
                {formatMoney(payment.amountToman, payment.currency)}
              </span>
            ),
          },
          {
            id: "status",
            header: adminMessages.paymentsColumnStatus,
            render: (payment) => (
              <StatusBadge
                status={payment.status}
                label={getPaymentStatusLabel(payment.status)}
              />
            ),
          },
          {
            id: "provider",
            header: adminMessages.paymentsColumnProvider,
            render: (payment) => (
              <span dir="ltr">{payment.provider}</span>
            ),
          },
          {
            id: "refId",
            header: adminMessages.paymentsColumnRefId,
            render: (payment) => (
              <span dir="ltr" className="font-mono text-caption">
                {payment.refId ?? adminMessages.notAvailable}
              </span>
            ),
          },
          {
            id: "paidAt",
            header: adminMessages.paymentsColumnPaidAt,
            render: (payment) => (
              <time dir="ltr" dateTime={payment.paidAt ?? undefined}>
                {formatDate(payment.paidAt)}
              </time>
            ),
          },
          {
            id: "created",
            header: adminMessages.paymentsColumnCreated,
            render: (payment) => (
              <time dir="ltr" dateTime={payment.createdAt}>
                {formatDate(payment.createdAt)}
              </time>
            ),
          },
          {
            id: "actions",
            header: adminMessages.paymentsColumnActions,
            render: (payment) => (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(payment.id);
                  }}
                  className="inline-flex min-h-11 items-center font-semibold text-mint-800 underline-offset-4 hover:text-ink hover:underline"
                >
                  {adminMessages.paymentViewDetail}
                </button>
                {payment.status === "PAID" ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRefundError(null);
                      setRefundTarget(payment);
                    }}
                    className="inline-flex min-h-11 items-center font-semibold text-danger-700 underline-offset-4 hover:text-danger-900 hover:underline"
                  >
                    {adminMessages.paymentRefund}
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
        title={adminMessages.paymentDetailTitle}
        onClose={() => setSelectedId(null)}
        size="lg"
      >
        {detailLoading ? <Loading /> : null}

        {!detailLoading && detailError ? (
          <Alert size="xs">{detailError}</Alert>
        ) : null}

        {!detailLoading && !detailError && paymentDetail ? (
          <dl className="grid gap-2 sm:grid-cols-2">
            <DetailRow label={adminMessages.paymentDetailId}>
              <span dir="ltr" className="font-mono text-caption">
                {paymentDetail.id}
              </span>
            </DetailRow>
            <DetailRow label={adminMessages.paymentDetailUser}>
              <span dir="ltr">
                {paymentDetail.userEmail ??
                  paymentDetail.user?.email ??
                  paymentDetail.userId ??
                  adminMessages.notAvailable}
              </span>
            </DetailRow>
            <DetailRow label={adminMessages.paymentDetailPlan}>
              {paymentDetail.planName ||
                paymentDetail.planId ||
                adminMessages.notAvailable}
            </DetailRow>
            <DetailRow label={adminMessages.paymentDetailSubscription}>
              <span dir="ltr" className="font-mono text-caption">
                {paymentDetail.subscriptionId ?? adminMessages.notAvailable}
              </span>
            </DetailRow>
            <DetailRow label={adminMessages.paymentDetailAmount}>
              {formatMoney(
                paymentDetail.amountToman,
                paymentDetail.currency,
              )}
            </DetailRow>
            <DetailRow label={adminMessages.paymentDetailStatus}>
              <StatusBadge
                status={paymentDetail.status}
                label={getPaymentStatusLabel(paymentDetail.status)}
              />
            </DetailRow>
            <DetailRow label={adminMessages.paymentDetailProvider}>
              <span dir="ltr">{paymentDetail.provider}</span>
            </DetailRow>
            <DetailRow label={adminMessages.paymentDetailRefId}>
              <span dir="ltr">{paymentDetail.refId ?? adminMessages.notAvailable}</span>
            </DetailRow>
            <DetailRow label={adminMessages.paymentDetailPaidAt}>
              {formatDate(paymentDetail.paidAt)}
            </DetailRow>
            <DetailRow label={adminMessages.paymentDetailCreatedAt}>
              {formatDate(paymentDetail.createdAt)}
            </DetailRow>
            <DetailRow label={adminMessages.paymentDetailRefundedAt}>
              {formatDate(paymentDetail.refundedAt)}
            </DetailRow>
            <DetailRow label={adminMessages.paymentDetailRefundReason}>
              {paymentDetail.refundReason ?? adminMessages.notAvailable}
            </DetailRow>
          </dl>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={refundTarget !== null}
        title={adminMessages.paymentRefundTitle}
        description={adminMessages.paymentRefundDescription}
        confirmLabel={adminMessages.paymentRefund}
        requireReason
        reasonLabel={adminMessages.paymentRefundReason}
        reasonPlaceholder={adminMessages.paymentRefundReasonPlaceholder}
        error={refundError}
        busy={refundBusy}
        onClose={() => {
          if (!refundBusy) {
            setRefundTarget(null);
            setRefundError(null);
          }
        }}
        onConfirm={handleRefund}
      />
    </div>
  );
}
