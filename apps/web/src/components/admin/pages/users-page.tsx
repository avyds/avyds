"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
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
  AdminUserListItem,
  AdminUserListFilters,
  AdminUserStatus,
} from "@/lib/admin-contracts";
import { formatDate } from "@/lib/admin-format";
import {
  adminMessages,
  getRoleLabel,
  getUserStatusLabel,
} from "@/lib/admin-messages";
import type { UserRole } from "@/lib/contracts";

function getUserStatus(user: AdminUserListItem): AdminUserStatus {
  if (user.deletionRequestedAt) {
    return "DELETION_REQUESTED";
  }

  if (user.disabledAt) {
    return "DISABLED";
  }

  return "ACTIVE";
}

export function AdminUsersPage() {
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [verified, setVerified] = useState("");
  const [planId, setPlanId] = useState("");
  const [applied, setApplied] = useState<AdminUserListFilters>({});

  const queryKey = JSON.stringify(applied);
  const list = useAdminCursorPage<AdminUserListItem>(
    (cursor, signal) =>
      adminApi.listUsers(
        {
          ...applied,
          cursor: cursor ?? undefined,
          limit: 20,
        },
        { signal },
      ),
    queryKey,
  );

  useEffect(() => {
    const controller = new AbortController();

    adminApi
      .listPlans({ signal: controller.signal })
      .then((response) => setPlans(response.plans))
      .catch(() => {
        // The plan filter stays empty when plans cannot be loaded.
      });

    return () => controller.abort();
  }, []);

  function applyFilters() {
    setApplied({
      query: query.trim() || undefined,
      role: role ? (role as UserRole) : undefined,
      status: status ? (status as AdminUserStatus) : undefined,
      verified:
        verified === ""
          ? undefined
          : verified === "true"
            ? true
            : false,
      planId: planId || undefined,
    });
    list.reset();
  }

  function resetFilters() {
    setQuery("");
    setRole("");
    setStatus("");
    setVerified("");
    setPlanId("");
    setApplied({});
    list.reset();
  }

  if (list.forbidden) {
    return <AdminAccessDenied />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={adminMessages.usersTitle}
        lead={adminMessages.usersLead}
      />

      <FilterBar onSubmit={applyFilters} onReset={resetFilters}>
        <FilterField label={adminMessages.usersSearchLabel}>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={adminMessages.usersSearchPlaceholder}
            dir="ltr"
            className="input-surface py-2 text-xs"
          />
        </FilterField>

        <FilterField label={adminMessages.usersRoleFilter}>
          <select
            value={role}
            onChange={(event) => setRole(event.target.value)}
            className="input-surface py-2 text-xs"
          >
            <option value="">{adminMessages.all}</option>
            <option value="USER">{adminMessages.roleUser}</option>
            <option value="ADMIN">{adminMessages.roleAdmin}</option>
          </select>
        </FilterField>

        <FilterField label={adminMessages.usersStatusFilter}>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="input-surface py-2 text-xs"
          >
            <option value="">{adminMessages.all}</option>
            <option value="ACTIVE">{adminMessages.usersStatusActive}</option>
            <option value="DISABLED">
              {adminMessages.usersStatusDisabled}
            </option>
            <option value="DELETION_REQUESTED">
              {adminMessages.usersStatusDeletionRequested}
            </option>
          </select>
        </FilterField>

        <FilterField label={adminMessages.usersVerifiedFilter}>
          <select
            value={verified}
            onChange={(event) => setVerified(event.target.value)}
            className="input-surface py-2 text-xs"
          >
            <option value="">{adminMessages.all}</option>
            <option value="true">{adminMessages.usersVerifiedYes}</option>
            <option value="false">{adminMessages.usersVerifiedNo}</option>
          </select>
        </FilterField>

        <FilterField label={adminMessages.usersPlanFilter}>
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
      </FilterBar>

      <DataTable
        caption={adminMessages.usersTitle}
        rows={list.items}
        getRowKey={(user) => user.id}
        loading={list.loading}
        errorMessage={list.error ? adminMessages.usersLoadError : null}
        onRetry={list.reload}
        emptyMessage={adminMessages.usersEmpty}
        columns={[
          {
            id: "email",
            header: adminMessages.usersColumnEmail,
            render: (user) => (
              <Link
                href={`/admin/users/${user.id}`}
                dir="ltr"
                className="inline-flex min-h-11 items-center font-semibold text-mint-800 underline-offset-4 hover:text-ink hover:underline"
              >
                {user.email}
              </Link>
            ),
          },
          {
            id: "role",
            header: adminMessages.usersColumnRole,
            render: (user) => getRoleLabel(user.role),
          },
          {
            id: "status",
            header: adminMessages.usersColumnStatus,
            render: (user) => (
              <StatusBadge
                status={getUserStatus(user)}
                label={getUserStatusLabel(getUserStatus(user))}
              />
            ),
          },
          {
            id: "plan",
            header: adminMessages.usersColumnPlan,
            render: (user) =>
              user.subscription?.planName ??
              user.subscription?.planId ??
              adminMessages.notAvailable,
          },
          {
            id: "periodEnd",
            header: adminMessages.usersColumnPeriodEnd,
            render: (user) =>
              user.subscription ? (
                <time dir="ltr" dateTime={user.subscription.currentPeriodEnd}>
                  {formatDate(user.subscription.currentPeriodEnd)}
                </time>
              ) : (
                adminMessages.notAvailable
              ),
          },
          {
            id: "created",
            header: adminMessages.usersColumnCreated,
            render: (user) => (
              <time dir="ltr" dateTime={user.createdAt}>
                {formatDate(user.createdAt)}
              </time>
            ),
          },
          {
            id: "actions",
            header: adminMessages.usersColumnActions,
            render: (user) => (
              <Link
                href={`/admin/users/${user.id}`}
                className="inline-flex min-h-11 items-center font-semibold text-mint-800 underline-offset-4 hover:text-ink hover:underline"
              >
                {adminMessages.usersOpen}
              </Link>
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
