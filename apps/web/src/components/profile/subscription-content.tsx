"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { UsageMeter } from "@/components/dashboard/usage-meter";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import { StatusBadge } from "@/components/ui/status-badge";
import { apiFetch } from "@/lib/api-client";
import type { UsageSummary } from "@/lib/contracts";
import { formatDateTime } from "@/lib/format";
import { messages } from "@/lib/messages";
import { getCurrentUser, listSubscriptions } from "@/lib/profile-api";
import {
  getSubscriptionStatusLabel,
  profileMessages,
} from "@/lib/profile-messages";
import type { SubscriptionSummary } from "@/lib/contracts";

export function SubscriptionContent() {
  const [subscription, setSubscription] =
    useState<SubscriptionSummary | null>(null);
  const [history, setHistory] = useState<SubscriptionSummary[]>([]);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRetrying, setIsRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retrying = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const [me, historyResponse, nextUsage] = await Promise.all([
        getCurrentUser({ signal }),
        listSubscriptions({ signal }),
        apiFetch<UsageSummary>("/me/usage", { signal }),
      ]);

      if (signal.aborted) {
        return;
      }

      setSubscription(me.subscription ?? null);
      setHistory(historyResponse.subscriptions);
      setUsage(nextUsage);
      setError(null);
    } catch {
      if (signal.aborted) {
        return;
      }

      setError(profileMessages.subscriptionLoadError);
      throw new Error("subscription load failed");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        await load(controller.signal);
      } catch {
        // `load` already records the user-facing error.
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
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
    } catch {
      // `load` already records the user-facing error.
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

  if (isLoading) {
    return <Loading />;
  }

  return (
    <div className="space-y-8">
      {error ? (
        <Alert
          action={
            <Button
              variant="danger"
              onClick={() => {
                void handleRetry();
              }}
              disabled={isRetrying}
              aria-busy={isRetrying}
            >
              {messages.retry}
            </Button>
          }
        >
          {error}
        </Alert>
      ) : null}

      {!error ? (
        <>
          <section
            aria-labelledby="current-subscription-title"
            className="rounded-3xl border border-line bg-paper p-6 shadow-card sm:p-7"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="current-subscription-title" className="section-heading">
                {profileMessages.subscriptionCurrentTitle}
              </h2>
              <Link href="/plans" className="btn-primary px-3.5 py-2 text-xs">
                {profileMessages.subscriptionRenew}
              </Link>
            </div>

            {subscription ? (
              <div className="mt-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <p className="text-xl font-black tracking-tight text-ink">
                    {subscription.planName || subscription.plan.name}
                  </p>
                  <StatusBadge
                    status={subscription.status}
                    label={getSubscriptionStatusLabel(
                      subscription.status,
                    )}
                  />
                </div>
                <p className="flex flex-wrap items-center gap-1 text-sm text-muted">
                  <span>{profileMessages.subscriptionPeriod}:</span>
                  <time dir="ltr" dateTime={subscription.currentPeriodStart}>
                    {formatDateTime(subscription.currentPeriodStart)}
                  </time>
                  <span aria-hidden="true">—</span>
                  <time dir="ltr" dateTime={subscription.currentPeriodEnd}>
                    {formatDateTime(subscription.currentPeriodEnd)}
                  </time>
                </p>
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted">
                {profileMessages.subscriptionCurrentEmpty}
              </p>
            )}
          </section>

          <section aria-labelledby="subscription-usage-title" className="space-y-4">
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="h-6 w-1 rounded-full bg-mint-500" />
              <h2 id="subscription-usage-title" className="section-heading">
                {profileMessages.subscriptionUsageTitle}
              </h2>
            </div>
            {usage ? (
              <UsageMeter usage={usage} />
            ) : (
              <p className="rounded-2xl border border-line bg-paper px-4 py-3.5 text-sm text-muted">
                {profileMessages.subscriptionUsageUnavailable}
              </p>
            )}
          </section>

          <section
            aria-labelledby="subscription-history-title"
            className="space-y-4"
          >
            <h2 id="subscription-history-title" className="section-heading">
              {profileMessages.subscriptionHistoryTitle}
            </h2>

            {history.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line-strong bg-paper px-4 py-8 text-center text-sm text-muted">
                {profileMessages.subscriptionHistoryEmpty}
              </p>
            ) : (
              <div
                className="overflow-x-auto rounded-2xl border border-line bg-paper shadow-card focus-visible:outline-2 focus-visible:outline-offset-2"
                role="region"
                aria-label={profileMessages.subscriptionHistoryTableLabel}
                tabIndex={0}
              >
                <table className="w-full min-w-[36rem] border-collapse text-sm">
                  <caption className="sr-only">
                    {profileMessages.subscriptionHistoryTitle}
                  </caption>
                  <thead>
                    <tr className="border-b border-line bg-canvas/60 text-start text-xs font-bold text-muted">
                      <th scope="col" className="px-4 py-3 text-start">
                        {messages.plan}
                      </th>
                      <th scope="col" className="px-4 py-3 text-start">
                        {profileMessages.paymentStatus}
                      </th>
                      <th scope="col" className="px-4 py-3 text-start">
                        {profileMessages.subscriptionPeriod}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((item) => (
                      <tr
                        key={item.id}
                        className="border-b border-line/70 last:border-b-0"
                      >
                        <td className="px-4 py-3 font-semibold text-ink">
                          {item.planName || item.plan.name}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge
                            status={item.status}
                            label={getSubscriptionStatusLabel(item.status)}
                          />
                        </td>
                        <td className="px-4 py-3 text-muted">
                          <span className="flex flex-wrap items-center gap-1">
                            <time dir="ltr" dateTime={item.currentPeriodStart}>
                              {formatDateTime(item.currentPeriodStart)}
                            </time>
                            <span aria-hidden="true">—</span>
                            <time dir="ltr" dateTime={item.currentPeriodEnd}>
                              {formatDateTime(item.currentPeriodEnd)}
                            </time>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
