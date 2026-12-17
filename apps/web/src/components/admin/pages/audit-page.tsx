"use client";

import { useState } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { DataTable } from "@/components/admin/data-table";
import { FilterBar, FilterField } from "@/components/admin/filter-bar";
import { Modal } from "@/components/ui/modal";
import { Pagination } from "@/components/admin/pagination";
import { AdminAccessDenied } from "@/components/admin/require-admin";
import { useAdminCursorPage } from "@/components/admin/use-admin-cursor";
import { adminApi } from "@/lib/admin-api";
import {
  ADMIN_AUDIT_ACTIONS,
  ADMIN_AUDIT_TARGET_TYPES,
  type AdminAuditEntry,
  type AdminAuditListFilters,
} from "@/lib/admin-contracts";
import { formatDate } from "@/lib/admin-format";
import {
  adminMessages,
  getAuditActionLabel,
  getAuditTargetLabel,
} from "@/lib/admin-messages";

export function AdminAuditPage() {
  const [action, setAction] = useState("");
  const [actorUserId, setActorUserId] = useState("");
  const [targetType, setTargetType] = useState("");
  const [targetId, setTargetId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [applied, setApplied] = useState<AdminAuditListFilters>({});
  const [metadataEntry, setMetadataEntry] =
    useState<AdminAuditEntry | null>(null);

  const list = useAdminCursorPage<AdminAuditEntry>(
    (cursor, signal) =>
      adminApi.listAudit(
        {
          ...applied,
          cursor: cursor ?? undefined,
          limit: 20,
        },
        { signal },
      ),
    JSON.stringify(applied),
  );

  function applyFilters() {
    setApplied({
      action: action
        ? (action as AdminAuditListFilters["action"])
        : undefined,
      actorUserId: actorUserId.trim() || undefined,
      targetType: targetType
        ? (targetType as AdminAuditListFilters["targetType"])
        : undefined,
      targetId: targetId.trim() || undefined,
      from: from ? new Date(from).toISOString() : undefined,
      to: to ? new Date(to).toISOString() : undefined,
    });
    list.reset();
  }

  function resetFilters() {
    setAction("");
    setActorUserId("");
    setTargetType("");
    setTargetId("");
    setFrom("");
    setTo("");
    setApplied({});
    list.reset();
  }

  if (list.forbidden) {
    return <AdminAccessDenied />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={adminMessages.auditTitle}
        lead={adminMessages.auditLead}
      />

      <FilterBar onSubmit={applyFilters} onReset={resetFilters}>
        <FilterField label={adminMessages.auditActionFilter}>
          <select
            value={action}
            onChange={(event) => setAction(event.target.value)}
            className="input-surface py-2 text-xs"
          >
            <option value="">{adminMessages.all}</option>
            {ADMIN_AUDIT_ACTIONS.map((value) => (
              <option key={value} value={value}>
                {getAuditActionLabel(value)}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField label={adminMessages.auditActorFilter}>
          <input
            type="search"
            value={actorUserId}
            onChange={(event) => setActorUserId(event.target.value)}
            placeholder={adminMessages.auditActorFilterPlaceholder}
            dir="ltr"
            className="input-surface py-2 text-xs"
          />
        </FilterField>

        <FilterField label={adminMessages.auditTargetTypeFilter}>
          <select
            value={targetType}
            onChange={(event) => setTargetType(event.target.value)}
            className="input-surface py-2 text-xs"
          >
            <option value="">{adminMessages.all}</option>
            {ADMIN_AUDIT_TARGET_TYPES.map((value) => (
              <option key={value} value={value}>
                {getAuditTargetLabel(value)}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField label={adminMessages.auditTargetIdFilter}>
          <input
            type="search"
            value={targetId}
            onChange={(event) => setTargetId(event.target.value)}
            placeholder={adminMessages.auditTargetIdPlaceholder}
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
        caption={adminMessages.auditTitle}
        rows={list.items}
        getRowKey={(entry) => entry.id}
        loading={list.loading}
        errorMessage={list.error ? adminMessages.auditLoadError : null}
        onRetry={list.reload}
        emptyMessage={adminMessages.auditEmpty}
        minWidthClassName="min-w-[54rem]"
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
              <span dir="ltr" className="font-mono text-caption text-muted">
                {adminMessages.auditTargetValue(
                  getAuditTargetLabel(entry.targetType),
                  entry.targetId,
                )}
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
          {
            id: "metadata",
            header: adminMessages.auditColumnMetadata,
            render: (entry) =>
              entry.metadata !== null && entry.metadata !== undefined ? (
                <button
                  type="button"
                  onClick={() => setMetadataEntry(entry)}
                  className="inline-flex min-h-11 items-center font-semibold text-mint-800 underline-offset-4 hover:text-ink hover:underline"
                >
                  {adminMessages.auditViewMetadata}
                </button>
              ) : (
                adminMessages.notAvailable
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
        open={metadataEntry !== null}
        title={adminMessages.auditMetadataTitle}
        onClose={() => setMetadataEntry(null)}
        size="lg"
      >
        {metadataEntry?.metadata !== null &&
        metadataEntry?.metadata !== undefined ? (
          <pre
            dir="ltr"
            role="region"
            aria-label={adminMessages.auditMetadataTitle}
            tabIndex={0}
            className="overflow-x-auto rounded-xl border border-line bg-canvas p-3 text-start font-mono text-caption leading-6 text-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {JSON.stringify(metadataEntry.metadata, null, 2)}
          </pre>
        ) : (
          <p className="text-xs text-muted">
            {adminMessages.auditMetadataEmpty}
          </p>
        )}
      </Modal>
    </div>
  );
}
