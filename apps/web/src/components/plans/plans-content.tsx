"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { UsageMeter } from "@/components/dashboard/usage-meter";
import { PlanCard } from "@/components/plans/plan-card";
import { Loading } from "@/components/ui/loading";
import { ApiError, apiFetch } from "@/lib/api-client";
import type {
  ActivateSubscriptionResponse,
  CheckoutResponse,
  MeResponse,
  PlanSummary,
  PlansResponse,
  SubscriptionSummary,
  UsageSummary,
} from "@/lib/contracts";
import { messages } from "@/lib/messages";

function getCallbackNotice(search: string): {
  success: string | null;
  error: string | null;
} {
  const params = new URLSearchParams(search);
  const payment = params.get("payment");

  if (payment === "success") {
    const refId = params.get("ref");

    return {
      success: refId
        ? messages.plansPaymentSuccessWithRef(refId)
        : messages.plansPaymentSuccess,
      error: null,
    };
  }

  if (payment === "canceled") {
    return { success: null, error: messages.plansPaymentCanceled };
  }

  if (payment === "failed" || payment === "invalid") {
    return { success: null, error: messages.plansPaymentFailed };
  }

  return { success: null, error: null };
}

function getActivationErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (
      error.status === 501 ||
      error.code === "PAYMENT_PROVIDER_NOT_CONFIGURED"
    ) {
      return messages.plansActivationPaymentUnavailable;
    }

    if (
      error.status === 502 ||
      error.code === "PAYMENT_PROVIDER_ERROR"
    ) {
      return messages.plansActivationPaymentProviderError;
    }

    if (
      error.status === 422 ||
      error.code === "PLAN_NOT_PAYABLE"
    ) {
      return messages.plansActivationInvalidPlan;
    }

    if (error.code === "PLAN_ALREADY_ACTIVE") {
      return messages.plansActivationPlanAlreadyActive;
    }

    if (error.status === 404 || error.code === "NOT_FOUND") {
      return messages.plansActivationPlanNotFound;
    }

    if (error.status === 409 || error.code === "CONFLICT") {
      return messages.plansActivationConflict;
    }

    if (error.status === 401 || error.code === "UNAUTHORIZED") {
      return messages.plansActivationUnauthorized;
    }

    if (
      error.status === 0 ||
      error.code === "NETWORK_ERROR" ||
      error.code === "REQUEST_TIMEOUT"
    ) {
      return messages.plansActivationNetworkError;
    }
  }

  return messages.plansActivationError;
}

export interface PlansContentProps {
  navigate?: (url: string) => void;
  initialSearch?: string;
}

export function PlansContent({
  navigate = (url) => window.location.assign(url),
  initialSearch,
}: PlansContentProps = {}) {
  const initialNotice = getCallbackNotice(initialSearch ?? "");
  const [plans, setPlans] = useState<PlanSummary[]>([]);
  const [subscription, setSubscription] =
    useState<SubscriptionSummary | null>(null);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRetrying, setIsRetrying] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activatingPlanId, setActivatingPlanId] = useState<string | null>(null);
  const [activationError, setActivationError] = useState<string | null>(
    initialNotice.error,
  );
  const [successMessage, setSuccessMessage] = useState<string | null>(
    initialNotice.success,
  );
  const [usageRefreshError, setUsageRefreshError] = useState<string | null>(
    null,
  );
  const retrying = useRef(false);
  const activating = useRef(false);
  const retryController = useRef<AbortController | null>(null);
  const activationController = useRef<AbortController | null>(null);

  const loadData = useCallback(async (signal: AbortSignal) => {
    try {
      const [plansResponse, me, nextUsage] = await Promise.all([
        apiFetch<PlansResponse>("/plans", { signal }),
        apiFetch<MeResponse>("/me", { signal }),
        apiFetch<UsageSummary>("/me/usage", { signal }),
      ]);

      if (signal.aborted) {
        return;
      }

      setPlans(plansResponse.plans);
      setSubscription(me.subscription ?? null);
      setUsage(nextUsage);
      setLoadError(null);
    } catch (error) {
      if (signal.aborted) {
        return;
      }

      setLoadError(messages.plansLoadError);
      throw error;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    void (async () => {
      try {
        await loadData(controller.signal);
      } catch {
        // `loadData` already records the user-facing error.
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [loadData]);

  useEffect(
    () => () => {
      retryController.current?.abort();
      activationController.current?.abort();
    },
    [],
  );

  async function handleRetry() {
    if (retrying.current) {
      return;
    }

    retrying.current = true;
    setIsRetrying(true);
    retryController.current?.abort();

    const controller = new AbortController();
    retryController.current = controller;

    try {
      await loadData(controller.signal);
    } catch {
      // `loadData` already records the user-facing error.
    } finally {
      retrying.current = false;

      if (retryController.current === controller) {
        retryController.current = null;
      }

      if (!controller.signal.aborted) {
        setIsRetrying(false);
      }
    }
  }

  async function handleActivate(plan: PlanSummary) {
    const isSamePlan = subscription?.plan.id === plan.id;

    if (activating.current || (isSamePlan && plan.priceToman === 0)) {
      return;
    }

    activating.current = true;
    setActivatingPlanId(plan.id);
    setActivationError(null);
    setSuccessMessage(null);
    setUsageRefreshError(null);

    const controller = new AbortController();
    activationController.current = controller;

    try {
      if (plan.id === "free") {
        const response = await apiFetch<ActivateSubscriptionResponse>(
          "/subscriptions",
          {
            method: "POST",
            body: JSON.stringify({ planId: plan.id }),
            signal: controller.signal,
          },
        );

        if (controller.signal.aborted) {
          return;
        }

        setSubscription(response.subscription);
        setSuccessMessage(messages.plansActivationSuccess);

        try {
          const nextUsage = await apiFetch<UsageSummary>("/me/usage", {
            signal: controller.signal,
          });

          if (!controller.signal.aborted) {
            setUsage(nextUsage);
          }
        } catch {
          if (!controller.signal.aborted) {
            setUsageRefreshError(messages.plansUsageRefreshError);
          }
        }
      } else {
        const response = await apiFetch<CheckoutResponse>("/payments/checkout", {
          method: "POST",
          body: JSON.stringify({ planId: plan.id }),
          signal: controller.signal,
        });

        if (controller.signal.aborted) {
          return;
        }

        navigate(response.payment.redirectUrl);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setActivationError(getActivationErrorMessage(error));
      }
    } finally {
      if (activationController.current === controller) {
        activationController.current = null;
      }

      if (!controller.signal.aborted) {
        activating.current = false;
        setActivatingPlanId(null);
      }
    }
  }

  return (
    <section aria-labelledby="plans-title" className="space-y-8">
      <div className="relative overflow-hidden rounded-panel border border-line bg-paper p-6 shadow-card sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 hidden w-1/3 sm:block"
        >
          <div className="absolute -left-12 top-1/2 h-48 w-48 -translate-y-1/2 rounded-full bg-mint-200/70" />
          <div className="absolute left-14 top-1/2 h-32 w-32 -translate-y-1/2 rounded-full border border-ink/10" />
          <div className="absolute left-8 top-8 h-16 w-px bg-mint-500/60" />
          <span className="absolute left-5 top-1/2 -translate-y-1/2 text-7xl font-black italic text-ink/10">
            S
          </span>
        </div>

        <div className="relative max-w-2xl space-y-3">
          <p className="eyebrow">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-mint-500"
            />
            {messages.plansEyebrow}
          </p>
          <h1
            id="plans-title"
            className="text-3xl font-black tracking-tight text-ink sm:text-4xl"
          >
            {messages.plans}
          </h1>
          <p className="text-sm leading-8 text-muted">{messages.plansLead}</p>
        </div>
      </div>

      {isLoading ? <Loading /> : null}

      {!isLoading && loadError ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-danger-200 bg-danger-50/80 px-4 py-4 text-sm text-danger-800 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="flex items-start gap-2.5 font-medium">
            <span
              aria-hidden="true"
              className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-danger-500"
            />
            {loadError}
          </p>
          <button
            type="button"
            onClick={() => {
              void handleRetry();
            }}
            disabled={isRetrying}
            aria-busy={isRetrying}
            className="self-start rounded-xl bg-danger-700 px-4 py-2 font-semibold text-white transition-colors hover:bg-danger-800 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60 sm:self-auto"
          >
            {messages.retry}
          </button>
        </div>
      ) : null}

      {!isLoading && !loadError ? (
        <>
          {successMessage ? (
            <p
              role="status"
              className="flex items-start gap-2.5 rounded-2xl border border-mint-200 bg-mint-50 px-4 py-3.5 text-sm font-medium text-mint-900"
            >
              <span
                aria-hidden="true"
                className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-mint-500"
              />
              {successMessage}
            </p>
          ) : null}

          {activationError ? (
            <p
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-danger-200 bg-danger-50/80 px-4 py-3.5 text-sm font-medium text-danger-800"
            >
              <span
                aria-hidden="true"
                className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-danger-500"
              />
              {activationError}
            </p>
          ) : null}

          <section aria-labelledby="plans-usage-title" className="space-y-4">
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="h-6 w-1 rounded-full bg-mint-500"
              />
              <h2 id="plans-usage-title" className="section-heading">
                {messages.plansUsageTitle}
              </h2>
            </div>
            {usage ? (
              <UsageMeter usage={usage} />
            ) : (
              <p className="rounded-2xl border border-line bg-paper px-4 py-3.5 text-sm text-muted">
                {messages.plansUsageUnavailable}
              </p>
            )}
            {usageRefreshError ? (
              <p
                role="alert"
                className="flex items-center gap-2 text-sm font-medium text-warning-700"
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-warning-500"
                />
                {usageRefreshError}
              </p>
            ) : null}
          </section>

          <section aria-labelledby="plans-list-title" className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <span
                aria-hidden="true"
                className="h-6 w-1 rounded-full bg-mint-500"
              />
              <h2 id="plans-list-title" className="section-heading">
                {messages.plansListTitle}
              </h2>
              <span
                aria-hidden="true"
                className="ms-auto text-2xl font-black italic text-line-strong"
              >
                02
              </span>
            </div>

            {plans.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-line-strong bg-paper p-10 text-center shadow-card">
                <p className="text-sm text-muted">{messages.plansEmpty}</p>
              </div>
            ) : (
              <div className="grid items-stretch gap-4 md:grid-cols-2">
                {plans.map((plan) => {
                  const isCurrent = subscription?.plan.id === plan.id;

                  return (
                    <PlanCard
                      key={plan.id}
                      plan={plan}
                      isCurrent={isCurrent}
                      isActivating={activatingPlanId === plan.id}
                      isDisabled={activatingPlanId !== null}
                      currentPeriodStart={
                        isCurrent ? subscription?.currentPeriodStart : null
                      }
                      currentPeriodEnd={
                        isCurrent ? subscription?.currentPeriodEnd : null
                      }
                      onActivate={(selected) => {
                        void handleActivate(selected);
                      }}
                    />
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : null}
    </section>
  );
}
