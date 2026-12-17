"use client";

import {
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { DataTable } from "@/components/admin/data-table";
import { Alert } from "@/components/ui/alert";
import { Modal } from "@/components/ui/modal";
import { AdminAccessDenied } from "@/components/admin/require-admin";
import { StatusBadge } from "@/components/ui/status-badge";
import { Loading } from "@/components/ui/loading";
import {
  adminApi,
  getAdminErrorMessage,
  isAdminForbidden,
} from "@/lib/admin-api";
import type {
  AdminPlan,
  AdminPlanInput,
} from "@/lib/admin-contracts";
import { formatMoney } from "@/lib/admin-format";
import { adminMessages } from "@/lib/admin-messages";
import type {
  ForecastAnalysis,
  ForecastMethod,
} from "@/lib/contracts";
import { formatNumber } from "@/lib/format";

const ANALYSIS_OPTIONS: Array<{
  value: ForecastAnalysis;
  label: string;
}> = [
  { value: "technical", label: adminMessages.forecastAnalysisTechnical },
  { value: "fundamental", label: adminMessages.forecastAnalysisFundamental },
  { value: "candle", label: adminMessages.forecastAnalysisCandle },
  { value: "indicator", label: adminMessages.forecastAnalysisIndicator },
];

const METHOD_OPTIONS: Array<{ value: ForecastMethod; label: string }> = [
  { value: "ml", label: adminMessages.forecastMethodMl },
  { value: "dl", label: adminMessages.forecastMethodDl },
];

interface PlanFormValues {
  id: string;
  name: string;
  monthlyJobQuota: string;
  dailyJobQuota: string;
  maxCandles: string;
  maxConcurrentJobs: string;
  priceToman: string;
  currency: string;
  isActive: boolean;
  allowedAnalyses: ForecastAnalysis[];
  allowedMethods: ForecastMethod[];
}

function getFormValues(plan: AdminPlan | null): PlanFormValues {
  return {
    id: plan?.id ?? "",
    name: plan?.name ?? "",
    monthlyJobQuota: String(plan?.monthlyJobQuota ?? 0),
    dailyJobQuota: String(plan?.dailyJobQuota ?? 0),
    maxCandles: String(plan?.maxCandles ?? 0),
    maxConcurrentJobs: String(plan?.maxConcurrentJobs ?? 1),
    priceToman: String(plan?.priceToman ?? 0),
    currency: plan?.currency ?? "IRT",
    isActive: plan?.isActive ?? true,
    allowedAnalyses: plan?.allowedAnalyses ?? ["technical"],
    allowedMethods: plan?.allowedMethods ?? ["ml"],
  };
}

function FormField({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-semibold text-ink-soft">
      <span>{label}</span>
      {children}
      {hint ? (
        <span className="text-caption font-normal text-muted">{hint}</span>
      ) : null}
    </label>
  );
}

function PlanForm({
  plan,
  onSaved,
  onCancel,
}: {
  plan: AdminPlan | null;
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<PlanFormValues>(() =>
    getFormValues(plan),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEdit = plan !== null;
  const resolvedId = plan?.id ?? values.id.trim();
  const isFreePlan = resolvedId === "free";

  function updateValue<K extends keyof PlanFormValues>(
    key: K,
    value: PlanFormValues[K],
  ) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function toggleAnalysis(analysis: ForecastAnalysis) {
    setValues((current) => ({
      ...current,
      allowedAnalyses: current.allowedAnalyses.includes(analysis)
        ? current.allowedAnalyses.filter((item) => item !== analysis)
        : [...current.allowedAnalyses, analysis],
    }));
  }

  function toggleMethod(method: ForecastMethod) {
    setValues((current) => ({
      ...current,
      allowedMethods: current.allowedMethods.includes(method)
        ? current.allowedMethods.filter((item) => item !== method)
        : [...current.allowedMethods, method],
    }));
  }

  function parseNumber(value: string): number | null {
    const parsed = Number(value);

    if (!Number.isFinite(parsed) || parsed < 0 || !Number.isInteger(parsed)) {
      return null;
    }

    return parsed;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!isEdit && !values.id.trim()) {
      setError(adminMessages.plansValidationError);
      return;
    }

    if (!values.name.trim()) {
      setError(adminMessages.plansValidationError);
      return;
    }

    const monthlyJobQuota = parseNumber(values.monthlyJobQuota);
    const dailyJobQuota = parseNumber(values.dailyJobQuota);
    const maxCandles = parseNumber(values.maxCandles);
    const maxConcurrentJobs = parseNumber(values.maxConcurrentJobs);
    const priceToman = parseNumber(values.priceToman);

    if (
      monthlyJobQuota === null ||
      dailyJobQuota === null ||
      maxCandles === null ||
      maxConcurrentJobs === null ||
      priceToman === null ||
      values.allowedAnalyses.length === 0 ||
      values.allowedMethods.length === 0
    ) {
      setError(adminMessages.plansValidationError);
      return;
    }

    const input: AdminPlanInput = {
      name: values.name.trim(),
      monthlyJobQuota,
      dailyJobQuota,
      maxCandles,
      maxConcurrentJobs,
      priceToman: isFreePlan ? 0 : priceToman,
      currency: values.currency,
      isActive: isFreePlan ? true : values.isActive,
      allowedAnalyses: values.allowedAnalyses,
      allowedMethods: values.allowedMethods,
    };

    setBusy(true);

    try {
      if (plan) {
        await adminApi.updatePlan(plan.id, input);
        onSaved(adminMessages.plansUpdateSuccess);
      } else {
        await adminApi.createPlan({ id: values.id.trim(), ...input });
        onSaved(adminMessages.plansCreateSuccess);
      }
    } catch (requestError: unknown) {
      setError(
        getAdminErrorMessage(requestError, adminMessages.plansSaveError),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField
          label={adminMessages.plansFieldId}
          hint={
            isEdit
              ? adminMessages.plansImmutableId
              : adminMessages.plansFieldIdHint
          }
        >
          <input
            type="text"
            value={values.id}
            onChange={(event) => updateValue("id", event.target.value)}
            disabled={isEdit}
            dir="ltr"
            className="input-surface py-2 text-xs"
          />
        </FormField>

        <FormField label={adminMessages.plansFieldName}>
          <input
            type="text"
            value={values.name}
            onChange={(event) => updateValue("name", event.target.value)}
            className="input-surface py-2 text-xs"
          />
        </FormField>

        <FormField label={adminMessages.plansFieldMonthlyQuota}>
          <input
            type="number"
            min={0}
            step={1}
            value={values.monthlyJobQuota}
            onChange={(event) =>
              updateValue("monthlyJobQuota", event.target.value)
            }
            dir="ltr"
            className="input-surface py-2 text-xs"
          />
        </FormField>

        <FormField label={adminMessages.plansFieldDailyQuota}>
          <input
            type="number"
            min={0}
            step={1}
            value={values.dailyJobQuota}
            onChange={(event) =>
              updateValue("dailyJobQuota", event.target.value)
            }
            dir="ltr"
            className="input-surface py-2 text-xs"
          />
        </FormField>

        <FormField label={adminMessages.plansFieldMaxCandles}>
          <input
            type="number"
            min={0}
            step={1}
            value={values.maxCandles}
            onChange={(event) =>
              updateValue("maxCandles", event.target.value)
            }
            dir="ltr"
            className="input-surface py-2 text-xs"
          />
        </FormField>

        <FormField label={adminMessages.plansFieldMaxConcurrent}>
          <input
            type="number"
            min={0}
            step={1}
            value={values.maxConcurrentJobs}
            onChange={(event) =>
              updateValue("maxConcurrentJobs", event.target.value)
            }
            dir="ltr"
            className="input-surface py-2 text-xs"
          />
        </FormField>

        <FormField label={adminMessages.plansFieldPrice}>
          <input
            type="number"
            min={0}
            step={1}
            value={isFreePlan ? "0" : values.priceToman}
            onChange={(event) =>
              updateValue("priceToman", event.target.value)
            }
            disabled={isFreePlan}
            dir="ltr"
            className="input-surface py-2 text-xs"
          />
        </FormField>

        <FormField label={adminMessages.plansFieldCurrency}>
          <select
            value={values.currency}
            onChange={(event) =>
              updateValue("currency", event.target.value)
            }
            disabled={isFreePlan}
            className="input-surface py-2 text-xs"
          >
            <option value="IRT">{adminMessages.plansCurrencyIrt}</option>
            <option value="IRR">{adminMessages.plansCurrencyIrr}</option>
          </select>
        </FormField>
      </div>

      <fieldset className="space-y-2 rounded-xl border border-line bg-canvas/40 p-3">
        <legend className="px-1 text-xs font-semibold text-ink-soft">
          {adminMessages.plansFieldAnalyses}
        </legend>
        <div className="flex flex-wrap gap-3">
          {ANALYSIS_OPTIONS.map((option) => (
            <label
              key={option.value}
              className="flex items-center gap-1.5 text-xs font-medium text-ink-soft"
            >
              <input
                type="checkbox"
                checked={values.allowedAnalyses.includes(option.value)}
                onChange={() => toggleAnalysis(option.value)}
                className="h-4 w-4 rounded border-line-strong text-mint-700"
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-2 rounded-xl border border-line bg-canvas/40 p-3">
        <legend className="px-1 text-xs font-semibold text-ink-soft">
          {adminMessages.plansFieldMethods}
        </legend>
        <div className="flex flex-wrap gap-3">
          {METHOD_OPTIONS.map((option) => (
            <label
              key={option.value}
              className="flex items-center gap-1.5 text-xs font-medium text-ink-soft"
            >
              <input
                type="checkbox"
                checked={values.allowedMethods.includes(option.value)}
                onChange={() => toggleMethod(option.value)}
                className="h-4 w-4 rounded border-line-strong text-mint-700"
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="flex items-start gap-2 rounded-xl border border-line bg-canvas/40 px-3 py-2.5 text-xs font-medium text-ink-soft">
        <input
          type="checkbox"
          checked={isFreePlan ? true : values.isActive}
          onChange={(event) => updateValue("isActive", event.target.checked)}
          disabled={isFreePlan}
          className="mt-0.5 h-4 w-4 rounded border-line-strong text-mint-700"
        />
        <span>
          {adminMessages.plansFieldActive}
          <span className="mt-1 block text-caption font-normal leading-5 text-muted">
            {adminMessages.plansDeactivationWarning}
          </span>
        </span>
      </label>

      {isFreePlan ? (
        <p className="rounded-xl border border-mint-200 bg-mint-50 px-3 py-2 text-caption font-medium text-mint-900">
          {adminMessages.plansFreeProtection}
        </p>
      ) : null}

      <p className="rounded-xl border border-warning-200 bg-warning-50 px-3 py-2 text-caption font-medium text-warning-900">
        {adminMessages.plansQuotaWarning}
      </p>

      {error ? (
        <Alert size="xs">{error}</Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="btn-secondary px-4 py-2 text-xs"
        >
          {adminMessages.cancel}
        </button>
        <button
          type="submit"
          disabled={busy}
          aria-busy={busy}
          className="btn-primary px-4 py-2 text-xs"
        >
          {busy ? adminMessages.saving : adminMessages.save}
        </button>
      </div>
    </form>
  );
}

export function AdminPlansPage() {
  const [plans, setPlans] = useState<AdminPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<AdminPlan | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    void (async () => {
      setLoading(true);
      setError(null);
      setForbidden(false);

      try {
        const response = await adminApi.listPlans({
          signal: controller.signal,
        });

        if (active) {
          setPlans(response.plans);
        }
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
              adminMessages.plansLoadError,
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

  function openCreate() {
    setEditingPlan(null);
    setFormOpen(true);
  }

  function openEdit(plan: AdminPlan) {
    setEditingPlan(plan);
    setFormOpen(true);
  }

  function handleSaved(message: string) {
    setFormOpen(false);
    setEditingPlan(null);
    setNotice(message);
    setNonce((current) => current + 1);
  }

  if (forbidden) {
    return <AdminAccessDenied />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={adminMessages.plansTitle}
        lead={adminMessages.plansLead}
        actions={
          <>
            <button
              type="button"
              onClick={() => setNonce((current) => current + 1)}
              disabled={loading}
              className="btn-secondary px-3 py-2 text-xs"
            >
              {adminMessages.refresh}
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="btn-primary px-3 py-2 text-xs"
            >
              {adminMessages.plansCreate}
            </button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <p className="rounded-2xl border border-warning-200 bg-warning-50/80 px-4 py-3 text-xs leading-6 text-warning-900">
          {adminMessages.plansQuotaWarning}
        </p>
        <p className="rounded-2xl border border-line bg-paper px-4 py-3 text-xs leading-6 text-muted shadow-card">
          {adminMessages.plansDeactivationWarning}
        </p>
      </div>

      {notice ? (
        <p
          role="status"
          className="rounded-2xl border border-mint-200 bg-mint-50 px-4 py-3 text-xs font-medium text-mint-900"
        >
          {notice}
        </p>
      ) : null}

      <DataTable
        caption={adminMessages.plansTitle}
        rows={plans}
        getRowKey={(plan) => plan.id}
        loading={loading}
        errorMessage={error}
        onRetry={() => setNonce((current) => current + 1)}
        emptyMessage={adminMessages.plansEmpty}
        minWidthClassName="min-w-[58rem]"
        columns={[
          {
            id: "id",
            header: adminMessages.plansColumnId,
            render: (plan) => (
              <span dir="ltr" className="font-mono text-caption font-bold">
                {plan.id}
              </span>
            ),
          },
          {
            id: "name",
            header: adminMessages.plansColumnName,
            render: (plan) => (
              <span className="font-semibold text-ink">{plan.name}</span>
            ),
          },
          {
            id: "status",
            header: adminMessages.plansColumnStatus,
            render: (plan) => (
              <StatusBadge
                status={plan.isActive ? "ACTIVE" : "DISABLED"}
                label={
                  plan.isActive
                    ? adminMessages.plansActive
                    : adminMessages.plansInactive
                }
              />
            ),
          },
          {
            id: "price",
            header: adminMessages.plansColumnPrice,
            render: (plan) => (
              <span className="tabular-nums">
                {formatMoney(plan.priceToman, plan.currency)}
              </span>
            ),
          },
          {
            id: "monthly",
            header: adminMessages.plansColumnMonthly,
            render: (plan) => formatNumber(plan.monthlyJobQuota),
          },
          {
            id: "daily",
            header: adminMessages.plansColumnDaily,
            render: (plan) => formatNumber(plan.dailyJobQuota),
          },
          {
            id: "candles",
            header: adminMessages.plansColumnCandles,
            render: (plan) => formatNumber(plan.maxCandles),
          },
          {
            id: "concurrent",
            header: adminMessages.plansColumnConcurrent,
            render: (plan) => formatNumber(plan.maxConcurrentJobs),
          },
          {
            id: "actions",
            header: adminMessages.plansColumnActions,
            render: (plan) => (
              <button
                type="button"
                onClick={() => openEdit(plan)}
                className="inline-flex min-h-11 items-center font-semibold text-mint-800 underline-offset-4 hover:text-ink hover:underline"
              >
                {adminMessages.edit}
              </button>
            ),
          },
        ]}
      />

      <Modal
        open={formOpen}
        title={
          editingPlan
            ? adminMessages.plansEditTitle
            : adminMessages.plansCreateTitle
        }
        onClose={() => {
          setFormOpen(false);
          setEditingPlan(null);
        }}
        size="lg"
      >
        {loading && !editingPlan ? (
          <Loading />
        ) : (
          <PlanForm
            key={editingPlan?.id ?? "new"}
            plan={editingPlan}
            onSaved={handleSaved}
            onCancel={() => {
              setFormOpen(false);
              setEditingPlan(null);
            }}
          />
        )}
      </Modal>
    </div>
  );
}
