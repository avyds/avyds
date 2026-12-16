"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loading } from "@/components/ui/loading";
import { SubscriptionStatusBadge } from "@/components/profile/status-badges";
import { formatDateTime } from "@/lib/format";
import { messages } from "@/lib/messages";
import { getCurrentUser } from "@/lib/profile-api";
import type { SubscriptionSummary } from "@/lib/contracts";
import { profileMessages } from "@/lib/profile-messages";

export function ProfilePlanSummary() {
  const [subscription, setSubscription] =
    useState<SubscriptionSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const retrying = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await getCurrentUser({ signal });

      if (signal.aborted) {
        return;
      }

      setSubscription(response.subscription ?? null);
      setError(null);
    } catch {
      if (signal.aborted) {
        return;
      }

      setError(profileMessages.currentPlanLoadError);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      await load(controller.signal);

      if (!controller.signal.aborted) {
        setIsLoading(false);
      }
    })();

    return () => controller.abort();
  }, [load]);

  useEffect(
    () => () => {
      controllerRef.current?.abort();
    },
    [],
  );

  async function handleRetry() {
    if (retrying.current) {
      return;
    }

    retrying.current = true;
    setIsRetrying(true);
    controllerRef.current?.abort();

    const controller = new AbortController();
    controllerRef.current = controller;

    try {
      await load(controller.signal);
    } finally {
      retrying.current = false;

      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }

      if (!controller.signal.aborted) {
        setIsRetrying(false);
      }
    }
  }

  return (
    <section
      aria-labelledby="profile-plan-title"
      className="rounded-3xl border border-line bg-paper p-6 shadow-card sm:p-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="profile-plan-title" className="section-heading">
          {profileMessages.currentPlanTitle}
        </h2>
        <Link href="/plans" className="btn-secondary px-3 py-2 text-xs">
          {profileMessages.managePlans}
        </Link>
      </div>

      {isLoading ? (
        <div className="mt-4">
          <Loading />
        </div>
      ) : null}

      {!isLoading && error ? (
        <div
          role="alert"
          className="mt-4 flex flex-col gap-3 rounded-2xl border border-danger-200 bg-danger-50/80 px-4 py-3 text-sm text-danger-800 sm:flex-row sm:items-center sm:justify-between"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={() => {
              void handleRetry();
            }}
            disabled={isRetrying}
            aria-busy={isRetrying}
            className="self-start rounded-xl bg-danger-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60 sm:self-auto"
          >
            {messages.retry}
          </button>
        </div>
      ) : null}

      {!isLoading && !error && !subscription ? (
        <p className="mt-4 rounded-2xl border border-dashed border-line-strong bg-canvas/60 px-4 py-3.5 text-sm text-muted">
          {profileMessages.currentPlanEmpty}
        </p>
      ) : null}

      {!isLoading && !error && subscription ? (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <p className="text-xl font-black tracking-tight text-ink">
              {subscription.planName || subscription.plan.name}
            </p>
            <SubscriptionStatusBadge status={subscription.status} />
          </div>
          <dl className="flex flex-wrap items-center gap-x-8 gap-y-3 text-sm">
            <div>
              <dt className="text-xs font-semibold text-muted">
                {profileMessages.subscriptionPeriod}
              </dt>
              <dd className="mt-1 flex flex-wrap items-center gap-1 font-medium text-ink-soft">
                <time dir="ltr" dateTime={subscription.currentPeriodStart}>
                  {formatDateTime(subscription.currentPeriodStart)}
                </time>
                <span aria-hidden="true">—</span>
                <time dir="ltr" dateTime={subscription.currentPeriodEnd}>
                  {formatDateTime(subscription.currentPeriodEnd)}
                </time>
              </dd>
            </div>
          </dl>
        </div>
      ) : null}
    </section>
  );
}
