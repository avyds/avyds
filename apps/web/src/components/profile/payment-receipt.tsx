"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  PaymentStatusBadge,
  getCurrencyLabel,
} from "@/components/profile/status-badges";
import { Loading } from "@/components/ui/loading";
import { ApiError } from "@/lib/api-client";
import type { PaymentSummary } from "@/lib/contracts";
import { formatDateTime, formatNumber } from "@/lib/format";
import { messages } from "@/lib/messages";
import { getPayment } from "@/lib/profile-api";
import { profileMessages } from "@/lib/profile-messages";

export function PaymentReceipt({ paymentId }: { paymentId: string }) {
  const [payment, setPayment] = useState<PaymentSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);

  const load = useCallback(
    async (signal: AbortSignal) => {
      try {
        const response = await getPayment(paymentId, { signal });

        if (signal.aborted) {
          return;
        }

        setPayment(response.payment);
        setError(null);
      } catch (caught) {
        if (signal.aborted) {
          return;
        }

        setError(
          caught instanceof ApiError &&
            (caught.status === 404 || caught.code === "NOT_FOUND")
            ? profileMessages.receiptNotFound
            : profileMessages.receiptLoadError,
        );
      }
    },
    [paymentId],
  );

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

  async function handleRetry() {
    setIsRetrying(true);

    const controller = new AbortController();

    try {
      await load(controller.signal);
    } finally {
      setIsRetrying(false);
    }
  }

  if (isLoading) {
    return <Loading />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-ink sm:text-3xl">
            {profileMessages.receiptTitle}
          </h1>
          <p className="mt-1 text-sm text-muted">{profileMessages.receiptLead}</p>
        </div>
        <Link href="/profile/payments" className="btn-secondary px-3.5 py-2 text-xs">
          {profileMessages.receiptBack}
        </Link>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-danger-200 bg-danger-50/80 px-4 py-4 text-sm text-danger-800 sm:flex-row sm:items-center sm:justify-between"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={() => {
              void handleRetry();
            }}
            disabled={isRetrying}
            aria-busy={isRetrying}
            className="self-start rounded-xl bg-danger-700 px-4 py-2 font-semibold text-white disabled:opacity-60 sm:self-auto"
          >
            {messages.retry}
          </button>
        </div>
      ) : null}

      {!error && payment ? (
        <section
          aria-label={profileMessages.receiptTitle}
          className="relative overflow-hidden rounded-3xl border border-line bg-paper p-6 shadow-card sm:p-8"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -end-16 -top-20 h-48 w-48 rounded-full bg-mint-100/70"
          />
          <div className="relative space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-5">
              <div>
                <p className="text-xs font-semibold text-muted">
                  {profileMessages.paymentPlan}
                </p>
                <p className="mt-1 text-xl font-black tracking-tight text-ink">
                  {payment.planName || payment.plan.name}
                </p>
              </div>
              <PaymentStatusBadge status={payment.status} />
            </div>

            <dl className="grid gap-x-8 gap-y-5 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold text-muted">
                  {profileMessages.paymentAmount}
                </dt>
                <dd className="mt-1 text-base font-bold text-ink">
                  {formatNumber(payment.amountToman)}{" "}
                  {getCurrencyLabel(payment.currency)}
                </dd>
              </div>

              <div>
                <dt className="text-xs font-semibold text-muted">
                  {profileMessages.receiptRefId}
                </dt>
                <dd className="mt-1 font-medium text-ink-soft">
                  {payment.refId ? (
                    <span dir="ltr">{payment.refId}</span>
                  ) : (
                    messages.notAvailable
                  )}
                </dd>
              </div>

              <div>
                <dt className="text-xs font-semibold text-muted">
                  {profileMessages.paymentPaidAt}
                </dt>
                <dd className="mt-1 font-medium text-ink-soft">
                  {payment.paidAt ? (
                    <time dir="ltr" dateTime={payment.paidAt}>
                      {formatDateTime(payment.paidAt)}
                    </time>
                  ) : (
                    messages.notAvailable
                  )}
                </dd>
              </div>

              <div>
                <dt className="text-xs font-semibold text-muted">
                  {profileMessages.paymentCreatedAt}
                </dt>
                <dd className="mt-1 font-medium text-ink-soft">
                  <time dir="ltr" dateTime={payment.createdAt}>
                    {formatDateTime(payment.createdAt)}
                  </time>
                </dd>
              </div>

              <div>
                <dt className="text-xs font-semibold text-muted">
                  {profileMessages.receiptProvider}
                </dt>
                <dd dir="ltr" className="mt-1 font-medium text-ink-soft">
                  {payment.provider}
                </dd>
              </div>

              <div>
                <dt className="text-xs font-semibold text-muted">
                  {profileMessages.receiptPaymentId}
                </dt>
                <dd dir="ltr" className="mt-1 break-all text-xs font-medium text-ink-soft">
                  {payment.id}
                </dd>
              </div>
            </dl>
          </div>
        </section>
      ) : null}
    </div>
  );
}
