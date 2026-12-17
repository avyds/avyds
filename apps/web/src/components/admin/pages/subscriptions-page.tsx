"use client";

import { useEffect, useState } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { DataTable } from "@/components/admin/data-table";
import { FilterBar, FilterField } from "@/components/admin/filter-bar";
import { Pagination } from "@/components/admin/pagination";
import { AdminAccessDenied } from "@/components/admin/require-admin";
import { StatusBadge } from "@/components/ui/status-badge";
import { useAdminCursorPage } from "@/components/admin/use-admin-cursor";
import { adminApi } from "@/lib/admin-api";
import type {
  AdminPlan,
  AdminSubscription,
  AdminSubscriptionListFilters,
} from "@/lib/admin-contracts";
import { formatDate } from "@/lib/admin-format";
import { adminMessages, getSubscriptionStatusLabel } from "@/lib/admin-messages";
import type { SubscriptionStatus } from "@/lib/contracts";

export function AdminSubscriptionsPage() {
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [status, setStatus] = useState("");
  const [planId, setPlanId] = useState("");
  const [userId, setUserId] = useState("");
  const [applied, setApplied] = useState<AdminSubscriptionListFilters>({});

  const list = useAdminCursorPage<AdminSubscription>(
    (cursor, signal) =>
      adminApi.listSubscriptions(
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

  function applyFilters() {
    setApplied({
      status: status ? (status as SubscriptionStatus) : undefined,
      planId: planId || undefined,
      userId: userId.trim() || undefined,
    });
    list.reset();
  }

  function resetFilters() {
    setStatus("");
    setPlanId("");
    setUserId("");
    setApplied({});
    list.reset();
  }

  if (list.forbidden) {
    return <AdminAccessDenied />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={adminMessages.subscriptionsTitle}
        lead={adminMessages.subscriptionsLead}
      />

      <FilterBar onSubmit={applyFilters} onReset={resetFilters}>
        <FilterField label={adminMessages.subscriptionsStatusFilter}>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="input-surface py-2 text-xs"
          >
            <option value="">{adminMessages.all}</option>
            <option value="ACTIVE">
              {adminMessages.subscriptionStatusActive}
            </option>
            <option value="PENDING">
              {adminMessages.subscriptionStatusPending}
            </option>
            <option value="CANCELED">
              {adminMessages.subscriptionStatusCanceled}
            </option>
            <option value="EXPIRED">
              {adminMessages.subscriptionStatusExpired}
            </option>
          </select>
        </FilterField>

        <FilterField label={adminMessages.subscriptionsPlanFilter}>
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

        <FilterField label={adminMessages.subscriptionsUserFilter}>
          <input
            type="search"
            value={userId}
            onChange={(event) => setUserId(event.target.value)}
            placeholder={adminMessages.subscriptionsUserFilterPlaceholder}
            dir="ltr"
            className="input-surface py-2 text-xs"
          />
        </FilterField>
      </FilterBar>

      <DataTable
        caption={adminMessages.subscriptionsTitle}
        rows={list.items}
        getRowKey={(subscription) => subscription.id}
        loading={list.loading}
        errorMessage={
          list.error ? adminMessages.subscriptionsLoadError : null
        }
        onRetry={list.reload}
        emptyMessage={adminMessages.subscriptionsEmpty}
        columns={[
          {
            id: "user",
            header: adminMessages.subscriptionsColumnUser,
            render: (subscription) => (
              <span
                dir="ltr"
                className="font-medium text-ink"
                title={subscription.userId}
              >
                {subscription.userEmail ??
                  subscription.user?.email ??
                  subscription.userId ??
                  adminMessages.notAvailable}
              </span>
            ),
          },
          {
            id: "plan",
            header: adminMessages.subscriptionsColumnPlan,
            render: (subscription) =>
              subscription.planName ||
              subscription.planId ||
              adminMessages.notAvailable,
          },
          {
            id: "status",
            header: adminMessages.subscriptionsColumnStatus,
            render: (subscription) => (
              <StatusBadge
                status={subscription.status}
                label={getSubscriptionStatusLabel(subscription.status)}
              />
            ),
          },
          {
            id: "periodStart",
            header: adminMessages.subscriptionsColumnPeriodStart,
            render: (subscription) => (
              <time
                dir="ltr"
                dateTime={subscription.currentPeriodStart}
              >
                {formatDate(subscription.currentPeriodStart)}
              </time>
            ),
          },
          {
            id: "periodEnd",
            header: adminMessages.subscriptionsColumnPeriodEnd,
            render: (subscription) => (
              <time dir="ltr" dateTime={subscription.currentPeriodEnd}>
                {formatDate(subscription.currentPeriodEnd)}
              </time>
            ),
          },
          {
            id: "created",
            header: adminMessages.subscriptionsColumnCreated,
            render: (subscription) => (
              <time
                dir="ltr"
                dateTime={subscription.createdAt ?? undefined}
              >
                {formatDate(subscription.createdAt)}
              </time>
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
    </div>
  );
}
