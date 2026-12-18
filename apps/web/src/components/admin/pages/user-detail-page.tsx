"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DataTable } from "@/components/admin/data-table";
import { AdminAccessDenied } from "@/components/admin/require-admin";
import { StatusBadge } from "@/components/ui/status-badge";
import { useAdminCursorList } from "@/components/admin/use-admin-cursor";
import { UsageMeter } from "@/components/dashboard/usage-meter";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import { useScrollActiveIntoView } from "@/hooks/use-scroll-active-into-view";
import {
  adminApi,
  getAdminErrorMessage,
  isAdminForbidden,
} from "@/lib/admin-api";
import type {
  AdminApiKey,
  AdminAuditEntry,
  AdminJob,
  AdminPayment,
  AdminPlan,
  AdminSubscription,
  AdminUser,
  AdminUserDetailResponse,
  AdminUserSession,
  AdminUserStatus,
  AdminUsageResponse,
} from "@/lib/admin-contracts";
import { formatDate, formatMoney } from "@/lib/admin-format";
import {
  adminMessages,
  getAuditActionLabel,
  getAuditTargetLabel,
  getJobStatusLabel,
  getPaymentStatusLabel,
  getRoleLabel,
  getSubscriptionStatusLabel,
  getUserStatusLabel,
} from "@/lib/admin-messages";
import type { UsageSummary, UserRole } from "@/lib/contracts";
import { formatNumber } from "@/lib/format";

type UserTab =
  | "profile"
  | "subscription"
  | "payments"
  | "usage"
  | "jobs"
  | "security"
  | "audit";

type UserDialog =
  | { kind: "disable" }
  | { kind: "enable" }
  | { kind: "revokeSessions" }
  | { kind: "revokeApiKeys" }
  | { kind: "cancelDeletion" }
  | { kind: "changeRole"; role: UserRole }
  | { kind: "cancelSubscription" };

const tabs: Array<{ id: UserTab; label: string }> = [
  { id: "profile", label: adminMessages.userTabProfile },
  { id: "subscription", label: adminMessages.userTabSubscription },
  { id: "payments", label: adminMessages.userTabPayments },
  { id: "usage", label: adminMessages.userTabUsage },
  { id: "jobs", label: adminMessages.userTabJobs },
  { id: "security", label: adminMessages.userTabSecurity },
  { id: "audit", label: adminMessages.userTabAudit },
];

function getUserStatus(user: AdminUser): AdminUserStatus {
  if (user.deletionRequestedAt) {
    return "DELETION_REQUESTED";
  }

  if (user.disabledAt) {
    return "DISABLED";
  }

  return "ACTIVE";
}

function toIsoDate(value: string): string | null {
  if (!value) {
    return null;
  }

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed.toISOString();
}

/**
 * The app is RTL by default; for horizontal tab lists the arrow keys follow
 * the visual direction (APG: Left goes to the next tab in RTL).
 */
function isRtlElement(element: HTMLElement): boolean {
  const explicitDirection = element.closest<HTMLElement>("[dir]")?.dir;

  if (explicitDirection === "rtl") {
    return true;
  }

  if (explicitDirection === "ltr") {
    return false;
  }

  return document.documentElement.dir === "rtl";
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

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-semibold text-ink-soft">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function AdminUserDetailPage({ userId }: { userId: string }) {
  const [detail, setDetail] = useState<AdminUserDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(true);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [tab, setTab] = useState<UserTab>("profile");
  const tabButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tabListRef = useRef<HTMLDivElement>(null);
  const activeTabRef = useRef<HTMLButtonElement>(null);

  useScrollActiveIntoView(tabListRef, activeTabRef, tab);

  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState<
    "verification" | "passwordReset" | null
  >(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [dialog, setDialog] = useState<UserDialog | null>(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [subscriptions, setSubscriptions] = useState<AdminSubscription[]>([]);
  const [subscriptionsLoading, setSubscriptionsLoading] = useState(false);
  const [subscriptionsError, setSubscriptionsError] = useState(false);
  const [usage, setUsage] = useState<AdminUsageResponse | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState(false);
  const [sessions, setSessions] = useState<AdminUserSession[]>([]);
  const [securityLoading, setSecurityLoading] = useState(false);
  const [securityError, setSecurityError] = useState(false);

  const [grantPlanId, setGrantPlanId] = useState("");
  const [grantPeriodEnd, setGrantPeriodEnd] = useState("");
  const [grantReason, setGrantReason] = useState("");
  const [grantBusy, setGrantBusy] = useState(false);
  const [grantError, setGrantError] = useState<string | null>(null);

  const [extendPeriodEnd, setExtendPeriodEnd] = useState("");
  const [extendReason, setExtendReason] = useState("");
  const [extendBusy, setExtendBusy] = useState(false);
  const [extendError, setExtendError] = useState<string | null>(null);

  const paymentsList = useAdminCursorList<AdminPayment>(
    detail !== null && tab === "payments",
    (cursor, signal) =>
      adminApi.listUserPayments(
        userId,
        { cursor: cursor ?? undefined, limit: 20 },
        { signal },
      ),
    refreshNonce,
  );

  const jobsList = useAdminCursorList<AdminJob>(
    detail !== null && tab === "jobs",
    (cursor, signal) =>
      adminApi.listUserJobs(
        userId,
        { cursor: cursor ?? undefined, limit: 20 },
        { signal },
      ),
    refreshNonce,
  );

  const auditList = useAdminCursorList<AdminAuditEntry>(
    detail !== null && tab === "audit",
    (cursor, signal) =>
      adminApi.listUserAudit(
        userId,
        { cursor: cursor ?? undefined, limit: 20 },
        { signal },
      ),
    refreshNonce,
  );

  const apiKeysList = useAdminCursorList<AdminApiKey>(
    detail !== null && tab === "security",
    async (cursor, signal) => {
      const response = await adminApi.listUserApiKeys(
        userId,
        { cursor: cursor ?? undefined, limit: 20 },
        { signal },
      );

      return { items: response.apiKeys, nextCursor: response.nextCursor };
    },
    refreshNonce,
  );

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    void (async () => {
      setDetailLoading(true);
      setDetailError(null);
      setForbidden(false);

      try {
        const response = await adminApi.getUser(userId, {
          signal: controller.signal,
        });

        if (!active) {
          return;
        }

        setDetail(response);
        setDisplayName(response.user.displayName ?? "");
        setRole(response.user.role);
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
              adminMessages.userDetailLoadError,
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
  }, [refreshNonce, userId]);

  useEffect(() => {
    const controller = new AbortController();

    adminApi
      .listPlans({ signal: controller.signal })
      .then((response) => setPlans(response.plans))
      .catch(() => {
        // Granting a subscription stays unavailable when plans cannot load.
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (tab !== "subscription" || !detail) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    void (async () => {
      setSubscriptionsLoading(true);
      setSubscriptionsError(false);

      try {
        const response = await adminApi.listUserSubscriptions(userId, {
          signal: controller.signal,
        });

        if (active) {
          setSubscriptions(response.subscriptions);
        }
      } catch (requestError: unknown) {
        if (!active) {
          return;
        }

        if (isAdminForbidden(requestError)) {
          setForbidden(true);
        } else {
          setSubscriptionsError(true);
        }
      } finally {
        if (active) {
          setSubscriptionsLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [detail, refreshNonce, tab, userId]);

  useEffect(() => {
    if (tab !== "usage" || !detail) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    void (async () => {
      setUsageLoading(true);
      setUsageError(false);

      try {
        const response = await adminApi.getUserUsage(userId, {
          signal: controller.signal,
        });

        if (active) {
          setUsage(response);
        }
      } catch (requestError: unknown) {
        if (!active) {
          return;
        }

        if (isAdminForbidden(requestError)) {
          setForbidden(true);
        } else {
          setUsageError(true);
        }
      } finally {
        if (active) {
          setUsageLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [detail, refreshNonce, tab, userId]);

  useEffect(() => {
    if (tab !== "security" || !detail) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    void (async () => {
      setSecurityLoading(true);
      setSecurityError(false);

      try {
        const sessionsResponse = await adminApi.listUserSessions(userId, {
          signal: controller.signal,
        });

        if (!active) {
          return;
        }

        setSessions(sessionsResponse.sessions);
      } catch (requestError: unknown) {
        if (!active) {
          return;
        }

        if (isAdminForbidden(requestError)) {
          setForbidden(true);
        } else {
          setSecurityError(true);
        }
      } finally {
        if (active) {
          setSecurityLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [detail, refreshNonce, tab, userId]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setActionError(null);
    setProfileBusy(true);

    try {
      await adminApi.updateUserProfile(userId, {
        displayName: displayName.trim() || null,
      });
      setNotice(adminMessages.userDetailProfileSaved);
      setRefreshNonce((current) => current + 1);
    } catch (requestError: unknown) {
      if (isAdminForbidden(requestError)) {
        setForbidden(true);
      } else {
        setActionError(
          getAdminErrorMessage(
            requestError,
            adminMessages.userDetailActionError,
          ),
        );
      }
    } finally {
      setProfileBusy(false);
    }
  }

  function requestRoleChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!detail || !role || role === detail.user.role) {
      return;
    }

    setDialogError(null);
    setDialog({ kind: "changeRole", role: role as UserRole });
  }

  async function runDirectAction(
    action: "verification" | "passwordReset",
  ) {
    setActionBusy(action);
    setNotice(null);
    setActionError(null);

    try {
      if (action === "verification") {
        await adminApi.resendUserVerification(userId);
        setNotice(adminMessages.userDetailVerificationSent);
      } else {
        await adminApi.sendUserPasswordReset(userId);
        setNotice(adminMessages.userDetailPasswordResetSent);
      }
    } catch (requestError: unknown) {
      if (isAdminForbidden(requestError)) {
        setForbidden(true);
      } else {
        setActionError(
          getAdminErrorMessage(
            requestError,
            adminMessages.userDetailActionError,
          ),
        );
      }
    } finally {
      setActionBusy(null);
    }
  }

  async function handleDialogConfirm(reason: string) {
    if (!dialog) {
      return;
    }

    setDialogBusy(true);
    setDialogError(null);

    try {
      switch (dialog.kind) {
        case "disable":
          await adminApi.disableUser(userId, { reason });
          setNotice(adminMessages.userDetailDisabled);
          break;
        case "enable":
          await adminApi.enableUser(userId);
          setNotice(adminMessages.userDetailEnabled);
          break;
        case "revokeSessions":
          await adminApi.revokeUserSessions(userId);
          setNotice(adminMessages.userDetailSessionsRevoked);
          break;
        case "revokeApiKeys":
          await adminApi.revokeUserApiKeys(userId);
          setNotice(adminMessages.userDetailApiKeysRevoked);
          break;
        case "cancelDeletion":
          await adminApi.cancelUserDeletion(userId);
          setNotice(adminMessages.userDetailDeletionCanceled);
          break;
        case "changeRole":
          await adminApi.updateUserRole(userId, { role: dialog.role });
          setNotice(adminMessages.userDetailRoleSaved);
          break;
        case "cancelSubscription":
          await adminApi.cancelUserSubscription(userId, { reason });
          setNotice(adminMessages.userSubscriptionCanceled);
          break;
      }

      setDialog(null);
      setRefreshNonce((current) => current + 1);
    } catch (requestError: unknown) {
      if (isAdminForbidden(requestError)) {
        setForbidden(true);
      } else {
        setDialogError(
          getAdminErrorMessage(
            requestError,
            adminMessages.userDetailActionError,
          ),
        );
      }
    } finally {
      setDialogBusy(false);
    }
  }

  async function grantSubscription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setGrantError(null);

    const periodEnd = toIsoDate(grantPeriodEnd);

    if (!grantPlanId || !periodEnd || !grantReason.trim()) {
      setGrantError(adminMessages.userSubscriptionActionError);
      return;
    }

    setGrantBusy(true);

    try {
      await adminApi.grantUserSubscription(userId, {
        planId: grantPlanId,
        currentPeriodEnd: periodEnd,
        reason: grantReason.trim(),
      });
      setNotice(adminMessages.userSubscriptionGranted);
      setGrantPlanId("");
      setGrantPeriodEnd("");
      setGrantReason("");
      setRefreshNonce((current) => current + 1);
    } catch (requestError: unknown) {
      if (isAdminForbidden(requestError)) {
        setForbidden(true);
      } else {
        setGrantError(
          getAdminErrorMessage(
            requestError,
            adminMessages.userSubscriptionActionError,
          ),
        );
      }
    } finally {
      setGrantBusy(false);
    }
  }

  async function extendSubscription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setExtendError(null);

    const periodEnd = toIsoDate(extendPeriodEnd);

    if (!periodEnd || !extendReason.trim()) {
      setExtendError(adminMessages.userSubscriptionActionError);
      return;
    }

    setExtendBusy(true);

    try {
      await adminApi.extendUserSubscription(userId, {
        currentPeriodEnd: periodEnd,
        reason: extendReason.trim(),
      });
      setNotice(adminMessages.userSubscriptionExtended);
      setExtendPeriodEnd("");
      setExtendReason("");
      setRefreshNonce((current) => current + 1);
    } catch (requestError: unknown) {
      if (isAdminForbidden(requestError)) {
        setForbidden(true);
      } else {
        setExtendError(
          getAdminErrorMessage(
            requestError,
            adminMessages.userSubscriptionActionError,
          ),
        );
      }
    } finally {
      setExtendBusy(false);
    }
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number;

    switch (event.key) {
      case "ArrowRight":
        nextIndex = isRtlElement(event.currentTarget) ? index - 1 : index + 1;
        break;
      case "ArrowLeft":
        nextIndex = isRtlElement(event.currentTarget) ? index + 1 : index - 1;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = tabs.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();

    const normalizedIndex = (nextIndex + tabs.length) % tabs.length;
    setTab(tabs[normalizedIndex].id);
    tabButtonRefs.current[normalizedIndex]?.focus();
  }

  if (forbidden) {
    return <AdminAccessDenied />;
  }

  const dialogConfig = dialog
    ? (() => {
        switch (dialog.kind) {
          case "disable":
            return {
              title: adminMessages.userDetailDisableTitle,
              description: adminMessages.userDetailDisableDescription,
              confirmLabel: adminMessages.userDetailDisable,
              requireReason: true,
              tone: "danger" as const,
            };
          case "enable":
            return {
              title: adminMessages.userDetailEnableTitle,
              description: adminMessages.userDetailEnableDescription,
              confirmLabel: adminMessages.userDetailEnable,
              requireReason: false,
              tone: "default" as const,
            };
          case "revokeSessions":
            return {
              title: adminMessages.userDetailRevokeSessionsTitle,
              description: adminMessages.userDetailRevokeSessionsDescription,
              confirmLabel: adminMessages.userDetailRevokeSessions,
              requireReason: false,
              tone: "danger" as const,
            };
          case "revokeApiKeys":
            return {
              title: adminMessages.userDetailRevokeApiKeysTitle,
              description: adminMessages.userDetailRevokeApiKeysDescription,
              confirmLabel: adminMessages.userDetailRevokeApiKeys,
              requireReason: false,
              tone: "danger" as const,
            };
          case "cancelDeletion":
            return {
              title: adminMessages.userDetailCancelDeletionTitle,
              description: adminMessages.userDetailCancelDeletionDescription,
              confirmLabel: adminMessages.userDetailCancelDeletion,
              requireReason: false,
              tone: "default" as const,
            };
          case "changeRole":
            return {
              title: adminMessages.userDetailRoleTitle,
              description: `${adminMessages.userDetailRoleDescription} (${getRoleLabel(
                dialog.role,
              )})`,
              confirmLabel: adminMessages.userDetailSaveRole,
              requireReason: false,
              tone: "default" as const,
            };
          case "cancelSubscription":
            return {
              title: adminMessages.userSubscriptionCancel,
              description: adminMessages.userSubscriptionCancelHint,
              confirmLabel: adminMessages.userSubscriptionCancel,
              requireReason: true,
              tone: "danger" as const,
            };
          default:
            return null;
        }
      })()
    : null;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={adminMessages.userDetailTitle}
        lead={adminMessages.userDetailLead}
        actions={
          <Link href="/admin/users" className="btn-secondary px-3 py-2 text-xs">
            {adminMessages.userDetailBack}
          </Link>
        }
      />

      {detailLoading && !detail ? <Loading /> : null}

      {detailError ? (
        <Alert
          action={
            <Button
              variant="danger"
              size="sm"
              onClick={() => setRefreshNonce((current) => current + 1)}
            >
              {adminMessages.retry}
            </Button>
          }
        >
          {detailError}
        </Alert>
      ) : null}

      {detail ? (
        <>
          <section
            aria-labelledby="user-summary-title"
            className="rounded-3xl border border-line bg-paper p-5 shadow-card sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-caption font-bold tracking-wide text-muted">
                  {adminMessages.userDetailEmail}
                </p>
                <h2
                  id="user-summary-title"
                  dir="ltr"
                  className="truncate text-lg font-black tracking-tight text-ink sm:text-xl"
                >
                  {detail.user.email}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {detail.user.displayName ?? adminMessages.notAvailable}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  status={getUserStatus(detail.user)}
                  label={getUserStatusLabel(getUserStatus(detail.user))}
                />
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-caption font-semibold ${
                    detail.user.emailVerifiedAt
                      ? "border-mint-200 bg-mint-50 text-mint-900"
                      : "border-warning-200 bg-warning-50 text-warning-900"
                  }`}
                >
                  {detail.user.emailVerifiedAt
                    ? adminMessages.userDetailVerifiedYes
                    : adminMessages.userDetailVerifiedNo}
                </span>
              </div>
            </div>

            <dl className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              <DetailRow label={adminMessages.userDetailRole}>
                {getRoleLabel(detail.user.role)}
              </DetailRow>
              <DetailRow label={adminMessages.userDetailLastLogin}>
                {formatDate(detail.user.lastLoginAt)}
              </DetailRow>
              <DetailRow label={adminMessages.userDetailCreatedAt}>
                {formatDate(detail.user.createdAt)}
              </DetailRow>
              <DetailRow label={adminMessages.userDetailDisabledAt}>
                {formatDate(detail.user.disabledAt)}
              </DetailRow>
              <DetailRow label={adminMessages.userDetailDeletionRequestedAt}>
                {formatDate(detail.user.deletionRequestedAt)}
              </DetailRow>
              <DetailRow label={adminMessages.userDetailCounts}>
                {adminMessages.userDetailCountsValue(
                  formatNumber(detail.counts.payments),
                  formatNumber(detail.counts.jobs),
                  formatNumber(detail.counts.apiKeys),
                  formatNumber(detail.counts.sessions),
                )}
              </DetailRow>
            </dl>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
              {detail.user.disabledAt ? (
                <button
                  type="button"
                  onClick={() => {
                    setDialogError(null);
                    setDialog({ kind: "enable" });
                  }}
                  className="btn-secondary px-3 py-2 text-xs"
                >
                  {adminMessages.userDetailEnable}
                </button>
              ) : (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setDialogError(null);
                    setDialog({ kind: "disable" });
                  }}
                >
                  {adminMessages.userDetailDisable}
                </Button>
              )}

              <button
                type="button"
                onClick={() => {
                  void runDirectAction("verification");
                }}
                disabled={actionBusy !== null}
                aria-busy={actionBusy === "verification"}
                className="btn-secondary px-3 py-2 text-xs"
              >
                {adminMessages.userDetailResendVerification}
              </button>

              <button
                type="button"
                onClick={() => {
                  void runDirectAction("passwordReset");
                }}
                disabled={actionBusy !== null}
                aria-busy={actionBusy === "passwordReset"}
                className="btn-secondary px-3 py-2 text-xs"
              >
                {adminMessages.userDetailSendPasswordReset}
              </button>

              <button
                type="button"
                onClick={() => {
                  setDialogError(null);
                  setDialog({ kind: "revokeSessions" });
                }}
                className="btn-secondary px-3 py-2 text-xs"
              >
                {adminMessages.userDetailRevokeSessions}
              </button>

              <button
                type="button"
                onClick={() => {
                  setDialogError(null);
                  setDialog({ kind: "revokeApiKeys" });
                }}
                className="btn-secondary px-3 py-2 text-xs"
              >
                {adminMessages.userDetailRevokeApiKeys}
              </button>

              {detail.user.deletionRequestedAt ? (
                <button
                  type="button"
                  onClick={() => {
                    setDialogError(null);
                    setDialog({ kind: "cancelDeletion" });
                  }}
                  className="btn-secondary px-3 py-2 text-xs"
                >
                  {adminMessages.userDetailCancelDeletion}
                </button>
              ) : null}
            </div>
          </section>

          {notice ? (
            <Alert tone="success" role="status" size="xs">
              {notice}
            </Alert>
          ) : null}

          {actionError ? (
            <Alert size="xs">{actionError}</Alert>
          ) : null}

          <div
            ref={tabListRef}
            role="tablist"
            aria-label={adminMessages.userTabsLabel}
            tabIndex={0}
            className="flex items-center gap-1 overflow-x-auto rounded-2xl border border-line bg-paper p-1.5 shadow-card focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {tabs.map((item, index) => (
              <button
                key={item.id}
                ref={(element) => {
                  tabButtonRefs.current[index] = element;

                  // Only the selected tab becomes the scroll target. The
                  // element guard keeps ref cleanups (called with null) from
                  // clearing a target that was already set for the new tab.
                  if (element && tab === item.id) {
                    activeTabRef.current = element;
                  }
                }}
                type="button"
                role="tab"
                id={`user-tab-button-${item.id}`}
                aria-selected={tab === item.id}
                aria-controls={
                  tab === item.id ? `user-tab-${item.id}` : undefined
                }
                tabIndex={tab === item.id ? 0 : -1}
                onClick={() => setTab(item.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={`inline-flex min-h-11 shrink-0 items-center rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                  tab === item.id
                    ? "bg-ink text-paper"
                    : "text-muted hover:bg-ink/5 hover:text-ink"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <section
            role="tabpanel"
            id={`user-tab-${tab}`}
            aria-labelledby={`user-tab-button-${tab}`}
            className="space-y-4"
          >
            {tab === "profile" ? (
              <div className="grid gap-4 lg:grid-cols-2">
                <form
                  onSubmit={saveProfile}
                  className="space-y-3 rounded-2xl border border-line bg-paper p-4 shadow-card"
                >
                  <h2 className="text-sm font-bold text-ink">
                    {adminMessages.userDetailEditProfile}
                  </h2>
                  <Field label={adminMessages.userDetailDisplayNameLabel}>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(event) =>
                        setDisplayName(event.target.value)
                      }
                      placeholder={
                        adminMessages.userDetailDisplayNamePlaceholder
                      }
                      className="input-surface py-2 text-xs"
                    />
                  </Field>
                  <button
                    type="submit"
                    disabled={profileBusy}
                    aria-busy={profileBusy}
                    className="btn-primary px-4 py-2 text-xs"
                  >
                    {profileBusy
                      ? adminMessages.saving
                      : adminMessages.userDetailSaveProfile}
                  </button>
                </form>

                <form
                  onSubmit={requestRoleChange}
                  className="space-y-3 rounded-2xl border border-line bg-paper p-4 shadow-card"
                >
                  <h2 className="text-sm font-bold text-ink">
                    {adminMessages.userDetailRoleLabel}
                  </h2>
                  <Field label={adminMessages.userDetailRole}>
                    <select
                      value={role}
                      onChange={(event) => setRole(event.target.value)}
                      className="input-surface py-2 text-xs"
                    >
                      <option value="USER">{adminMessages.roleUser}</option>
                      <option value="ADMIN">{adminMessages.roleAdmin}</option>
                    </select>
                  </Field>
                  <p className="text-caption leading-6 text-muted">
                    {adminMessages.userDetailRoleHint}
                  </p>
                  <button
                    type="submit"
                    disabled={!role || role === detail.user.role}
                    className="btn-primary px-4 py-2 text-xs"
                  >
                    {adminMessages.userDetailSaveRole}
                  </button>
                </form>
              </div>
            ) : null}

            {tab === "subscription" ? (
              <div className="space-y-4">
                <DataTable
                  caption={adminMessages.userSubscriptionsTitle}
                  rows={subscriptions}
                  getRowKey={(subscription) => subscription.id}
                  loading={subscriptionsLoading}
                  errorMessage={
                    subscriptionsError
                      ? adminMessages.userTabLoadError
                      : null
                  }
                  onRetry={() =>
                    setRefreshNonce((current) => current + 1)
                  }
                  emptyMessage={adminMessages.userSubscriptionNone}
                  columns={[
                    {
                      id: "plan",
                      header: adminMessages.subscriptionsColumnPlan,
                      render: (subscription) => (
                        <span className="font-semibold text-ink">
                          {subscription.planName || subscription.planId}
                        </span>
                      ),
                    },
                    {
                      id: "status",
                      header: adminMessages.subscriptionsColumnStatus,
                      render: (subscription) => (
                        <StatusBadge
                          status={subscription.status}
                          label={getSubscriptionStatusLabel(
                            subscription.status,
                          )}
                        />
                      ),
                    },
                    {
                      id: "start",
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
                      id: "end",
                      header: adminMessages.subscriptionsColumnPeriodEnd,
                      render: (subscription) => (
                        <time
                          dir="ltr"
                          dateTime={subscription.currentPeriodEnd}
                        >
                          {formatDate(subscription.currentPeriodEnd)}
                        </time>
                      ),
                    },
                    {
                      id: "actions",
                      header: adminMessages.actions,
                      render: (subscription) =>
                        subscription.status === "ACTIVE" ? (
                          <button
                            type="button"
                            onClick={() => {
                              setDialogError(null);
                              setDialog({ kind: "cancelSubscription" });
                            }}
                            className="inline-flex min-h-11 items-center font-semibold text-danger-700 underline-offset-4 hover:text-danger-900 hover:underline"
                          >
                            {adminMessages.userSubscriptionCancel}
                          </button>
                        ) : (
                          adminMessages.notAvailable
                        ),
                    },
                  ]}
                />

                <div className="grid gap-4 lg:grid-cols-2">
                  <form
                    onSubmit={grantSubscription}
                    className="space-y-3 rounded-2xl border border-line bg-paper p-4 shadow-card"
                  >
                    <h2 className="text-sm font-bold text-ink">
                      {adminMessages.userSubscriptionGrant}
                    </h2>
                    <p className="text-caption leading-6 text-muted">
                      {adminMessages.userSubscriptionGrantHint}
                    </p>
                    <Field label={adminMessages.userSubscriptionPlan}>
                      <select
                        value={grantPlanId}
                        onChange={(event) =>
                          setGrantPlanId(event.target.value)
                        }
                        className="input-surface py-2 text-xs"
                      >
                        <option value="">
                          {adminMessages.notAvailable}
                        </option>
                        {plans.map((plan) => (
                          <option key={plan.id} value={plan.id}>
                            {plan.name || plan.id}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={adminMessages.userSubscriptionPeriodEnd}>
                      <input
                        type="datetime-local"
                        value={grantPeriodEnd}
                        onChange={(event) =>
                          setGrantPeriodEnd(event.target.value)
                        }
                        dir="ltr"
                        className="input-surface py-2 text-xs"
                      />
                    </Field>
                    <Field label={adminMessages.userSubscriptionReason}>
                      <textarea
                        value={grantReason}
                        onChange={(event) =>
                          setGrantReason(event.target.value)
                        }
                        rows={2}
                        className="input-surface text-xs"
                      />
                    </Field>
                    {grantError ? (
                      <Alert size="xs">{grantError}</Alert>
                    ) : null}
                    <button
                      type="submit"
                      disabled={grantBusy}
                      aria-busy={grantBusy}
                      className="btn-primary px-4 py-2 text-xs"
                    >
                      {grantBusy
                        ? adminMessages.saving
                        : adminMessages.userSubscriptionGrant}
                    </button>
                  </form>

                  <form
                    onSubmit={extendSubscription}
                    className="space-y-3 rounded-2xl border border-line bg-paper p-4 shadow-card"
                  >
                    <h2 className="text-sm font-bold text-ink">
                      {adminMessages.userSubscriptionExtend}
                    </h2>
                    <p className="text-caption leading-6 text-muted">
                      {adminMessages.userSubscriptionExtendHint}
                    </p>
                    <Field label={adminMessages.userSubscriptionPeriodEnd}>
                      <input
                        type="datetime-local"
                        value={extendPeriodEnd}
                        onChange={(event) =>
                          setExtendPeriodEnd(event.target.value)
                        }
                        dir="ltr"
                        className="input-surface py-2 text-xs"
                      />
                    </Field>
                    <Field label={adminMessages.userSubscriptionReason}>
                      <textarea
                        value={extendReason}
                        onChange={(event) =>
                          setExtendReason(event.target.value)
                        }
                        rows={2}
                        className="input-surface text-xs"
                      />
                    </Field>
                    {extendError ? (
                      <Alert size="xs">{extendError}</Alert>
                    ) : null}
                    <button
                      type="submit"
                      disabled={extendBusy}
                      aria-busy={extendBusy}
                      className="btn-primary px-4 py-2 text-xs"
                    >
                      {extendBusy
                        ? adminMessages.saving
                        : adminMessages.userSubscriptionExtend}
                    </button>
                  </form>
                </div>
              </div>
            ) : null}

            {tab === "payments" ? (
              <div className="space-y-3">
                <DataTable
                  caption={adminMessages.userPaymentsTitle}
                  rows={paymentsList.items}
                  getRowKey={(payment) => payment.id}
                  loading={paymentsList.loading}
                  errorMessage={
                    paymentsList.error
                      ? adminMessages.userTabLoadError
                      : null
                  }
                  onRetry={paymentsList.reload}
                  emptyMessage={adminMessages.userTabEmpty}
                  minWidthClassName="min-w-[52rem]"
                  columns={[
                    {
                      id: "id",
                      header: adminMessages.paymentDetailId,
                      render: (payment) => (
                        <span
                          dir="ltr"
                          className="font-mono text-caption"
                          title={payment.id}
                        >
                          {payment.id.slice(0, 8)}…
                        </span>
                      ),
                    },
                    {
                      id: "amount",
                      header: adminMessages.paymentsColumnAmount,
                      render: (payment) =>
                        formatMoney(
                          payment.amountToman,
                          payment.currency,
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
                        <time
                          dir="ltr"
                          dateTime={payment.paidAt ?? undefined}
                        >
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
                  ]}
                />
                {paymentsList.hasMore ? (
                  <button
                    type="button"
                    onClick={paymentsList.loadMore}
                    disabled={paymentsList.loadingMore}
                    className="btn-secondary px-4 py-2 text-xs"
                  >
                    {adminMessages.userLoadMore}
                  </button>
                ) : null}
              </div>
            ) : null}

            {tab === "usage" ? (
              <div className="space-y-3">
                {usageLoading ? <Loading /> : null}
                {usageError ? (
                  <Alert
                    size="xs"
                    action={
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setRefreshNonce((current) => current + 1)}
                      >
                        {adminMessages.retry}
                      </Button>
                    }
                  >
                    {adminMessages.userUsageLoadError}
                  </Alert>
                ) : null}
                {!usageLoading && !usageError && usage ? (
                  <UsageMeter usage={usage as UsageSummary} />
                ) : null}
                {!usageLoading && !usageError && !usage ? (
                  <p className="rounded-2xl border border-dashed border-line-strong bg-paper px-4 py-8 text-center text-xs text-muted shadow-card">
                    {adminMessages.userTabEmpty}
                  </p>
                ) : null}
              </div>
            ) : null}

            {tab === "jobs" ? (
              <div className="space-y-3">
                <DataTable
                  caption={adminMessages.userJobsTitle}
                  rows={jobsList.items}
                  getRowKey={(job) => job.id}
                  loading={jobsList.loading}
                  errorMessage={
                    jobsList.error ? adminMessages.userTabLoadError : null
                  }
                  onRetry={jobsList.reload}
                  emptyMessage={adminMessages.userTabEmpty}
                  minWidthClassName="min-w-[48rem]"
                  columns={[
                    {
                      id: "symbol",
                      header: adminMessages.jobsColumnSymbol,
                      render: (job) => (
                        <span
                          dir="ltr"
                          className="font-mono text-caption font-bold"
                        >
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
                      render: (job) => (
                        <span dir="ltr" className="text-caption text-danger-700">
                          {job.errorCode ??
                            job.error?.code ??
                            adminMessages.notAvailable}
                        </span>
                      ),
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
                  ]}
                />
                {jobsList.hasMore ? (
                  <button
                    type="button"
                    onClick={jobsList.loadMore}
                    disabled={jobsList.loadingMore}
                    className="btn-secondary px-4 py-2 text-xs"
                  >
                    {adminMessages.userLoadMore}
                  </button>
                ) : null}
              </div>
            ) : null}

            {tab === "security" ? (
              <div className="space-y-4">
                {securityLoading || apiKeysList.loading ? <Loading /> : null}

                {securityError || apiKeysList.error ? (
                  <Alert
                    size="xs"
                    action={
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setRefreshNonce((current) => current + 1)}
                      >
                        {adminMessages.retry}
                      </Button>
                    }
                  >
                    {adminMessages.userTabLoadError}
                  </Alert>
                ) : null}

                {!securityLoading &&
                !securityError &&
                !apiKeysList.loading &&
                !apiKeysList.error ? (
                  <>
                    <DataTable
                      caption={adminMessages.userSessionsTitle}
                      rows={sessions}
                      getRowKey={(session) => session.id}
                      emptyMessage={adminMessages.userSessionsEmpty}
                      minWidthClassName="min-w-[44rem]"
                      columns={[
                        {
                          id: "agent",
                          header: adminMessages.userSessionUserAgent,
                          render: (session) => (
                            <span
                              dir="ltr"
                              className="block max-w-64 truncate text-caption"
                              title={session.userAgent ?? undefined}
                            >
                              {session.userAgent ??
                                adminMessages.notAvailable}
                            </span>
                          ),
                        },
                        {
                          id: "created",
                          header: adminMessages.userSessionCreatedAt,
                          render: (session) => (
                            <time dir="ltr" dateTime={session.createdAt}>
                              {formatDate(session.createdAt)}
                            </time>
                          ),
                        },
                        {
                          id: "lastUsed",
                          header: adminMessages.userSessionLastUsedAt,
                          render: (session) => (
                            <time
                              dir="ltr"
                              dateTime={session.lastUsedAt ?? undefined}
                            >
                              {formatDate(session.lastUsedAt)}
                            </time>
                          ),
                        },
                        {
                          id: "current",
                          header: adminMessages.userSessionCurrent,
                          render: (session) =>
                            session.current ? (
                              <span className="font-semibold text-mint-800">
                                {adminMessages.userSessionCurrent}
                              </span>
                            ) : (
                              adminMessages.notAvailable
                            ),
                        },
                      ]}
                    />

                    <DataTable
                      caption={adminMessages.userApiKeysTitle}
                      rows={apiKeysList.items}
                      getRowKey={(apiKey) => apiKey.id}
                      emptyMessage={adminMessages.userApiKeysEmpty}
                      minWidthClassName="min-w-[48rem]"
                      columns={[
                        {
                          id: "name",
                          header: adminMessages.userApiKeyName,
                          render: (apiKey) => (
                            <span className="font-semibold text-ink">
                              {apiKey.name}
                            </span>
                          ),
                        },
                        {
                          id: "prefix",
                          header: adminMessages.userApiKeyPrefix,
                          render: (apiKey) => (
                            <span dir="ltr" className="font-mono text-caption">
                              {apiKey.prefix}
                            </span>
                          ),
                        },
                        {
                          id: "lastUsed",
                          header: adminMessages.userApiKeyLastUsedAt,
                          render: (apiKey) => (
                            <time
                              dir="ltr"
                              dateTime={apiKey.lastUsedAt ?? undefined}
                            >
                              {formatDate(apiKey.lastUsedAt)}
                            </time>
                          ),
                        },
                        {
                          id: "status",
                          header: adminMessages.userApiKeyRevokedAt,
                          render: (apiKey) =>
                            apiKey.revokedAt ? (
                              <span className="font-semibold text-danger-700">
                                {adminMessages.userApiKeyRevoked} —{" "}
                                {formatDate(apiKey.revokedAt)}
                              </span>
                            ) : (
                              <span className="font-semibold text-mint-800">
                                {adminMessages.userApiKeyActive}
                              </span>
                            ),
                        },
                        {
                          id: "created",
                          header: adminMessages.userApiKeyCreatedAt,
                          render: (apiKey) => (
                            <time dir="ltr" dateTime={apiKey.createdAt}>
                              {formatDate(apiKey.createdAt)}
                            </time>
                          ),
                        },
                      ]}
                    />

                    {apiKeysList.hasMore ? (
                      <button
                        type="button"
                        onClick={apiKeysList.loadMore}
                        disabled={apiKeysList.loadingMore}
                        className="btn-secondary px-4 py-2 text-xs"
                      >
                        {adminMessages.userLoadMore}
                      </button>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : null}

            {tab === "audit" ? (
              <div className="space-y-3">
                <DataTable
                  caption={adminMessages.userAuditTitle}
                  rows={auditList.items}
                  getRowKey={(entry) => entry.id}
                  loading={auditList.loading}
                  errorMessage={
                    auditList.error ? adminMessages.userTabLoadError : null
                  }
                  onRetry={auditList.reload}
                  emptyMessage={adminMessages.userTabEmpty}
                  minWidthClassName="min-w-[50rem]"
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
                {auditList.hasMore ? (
                  <button
                    type="button"
                    onClick={auditList.loadMore}
                    disabled={auditList.loadingMore}
                    className="btn-secondary px-4 py-2 text-xs"
                  >
                    {adminMessages.userLoadMore}
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>
        </>
      ) : null}

      {!detailLoading && !detailError && !detail ? (
        <p className="rounded-2xl border border-dashed border-line-strong bg-paper px-4 py-8 text-center text-sm text-muted shadow-card">
          {adminMessages.userDetailNotFound}
        </p>
      ) : null}

      <ConfirmDialog
        open={dialog !== null}
        title={dialogConfig?.title ?? adminMessages.confirm}
        description={dialogConfig?.description}
        confirmLabel={dialogConfig?.confirmLabel}
        tone={dialogConfig?.tone ?? "danger"}
        requireReason={dialogConfig?.requireReason ?? false}
        error={dialogError}
        busy={dialogBusy}
        onClose={() => {
          if (!dialogBusy) {
            setDialog(null);
            setDialogError(null);
          }
        }}
        onConfirm={handleDialogConfirm}
      />
    </div>
  );
}
