"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loading } from "@/components/ui/loading";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import type { PaymentSummary } from "@/lib/contracts";
import {
  formatDateTime,
  formatNumber,
  getCurrencyLabel,
} from "@/lib/format";
import { messages } from "@/lib/messages";
import { listPayments } from "@/lib/profile-api";
import { getRequestErrorMessage } from "@/lib/profile-errors";
import {
  getPaymentStatusLabel,
  profileMessages,
} from "@/lib/profile-messages";

const PAGE_SIZE = 20;

export function PaymentsContent() {
  const [payments, setPayments] = useState<PaymentSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRetrying, setIsRetrying] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const retrying = useRef(false);
  const loadingMore = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);

  const loadFirstPage = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await listPayments({ limit: PAGE_SIZE }, { signal });

      if (signal.aborted) {
        return;
      }

      setPayments(response.payments);
      setNextCursor(response.nextCursor);
      setLoadError(null);
    } catch (error) {
      if (signal.aborted) {
        return;
      }

      setLoadError(
        getRequestErrorMessage(error, profileMessages.paymentsLoadError),
      );
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      await loadFirstPage(controller.signal);

      if (!controller.signal.aborted) {
        setIsLoading(false);
      }
    })();

    return () => controller.abort();
  }, [loadFirstPage]);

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
      await loadFirstPage(controller.signal);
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

  async function handleLoadMore() {
    if (loadingMore.current || !nextCursor) {
      return;
    }

    loadingMore.current = true;
    setIsLoadingMore(true);
    setLoadMoreError(null);

    try {
      const response = await listPayments({
        limit: PAGE_SIZE,
        cursor: nextCursor,
      });

      setPayments((current) => [...current, ...response.payments]);
      setNextCursor(response.nextCursor);
    } catch (error) {
      setLoadMoreError(
        getRequestErrorMessage(error, profileMessages.paymentsLoadMoreError),
      );
    } finally {
      loadingMore.current = false;
      setIsLoadingMore(false);
    }
  }

  if (isLoading) {
    return <Loading />;
  }

  return (
    <div className="space-y-5">
      <h2 className="section-heading">{profileMessages.paymentsTitle}</h2>

      {loadError ? (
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
          {loadError}
        </Alert>
      ) : null}

      {!loadError && payments.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-line-strong bg-paper px-4 py-10 text-center text-sm text-muted">
          {profileMessages.paymentsEmpty}
        </p>
      ) : null}

      {!loadError && payments.length > 0 ? (
        <div
          className="overflow-x-auto rounded-2xl border border-line bg-paper shadow-card focus-visible:outline-2 focus-visible:outline-offset-2"
          role="region"
          aria-label={profileMessages.paymentsTableLabel}
          tabIndex={0}
        >
          <table className="w-full min-w-[46rem] border-collapse text-sm">
            <caption className="sr-only">
              {profileMessages.paymentsTableCaption}
            </caption>
            <thead>
              <tr className="border-b border-line bg-canvas/60 text-xs font-bold text-muted">
                <th scope="col" className="px-4 py-3 text-start">
                  {profileMessages.paymentPlan}
                </th>
                <th scope="col" className="px-4 py-3 text-start">
                  {profileMessages.paymentAmount}
                </th>
                <th scope="col" className="px-4 py-3 text-start">
                  {profileMessages.paymentStatus}
                </th>
                <th scope="col" className="px-4 py-3 text-start">
                  {profileMessages.paymentCreatedAt}
                </th>
                <th scope="col" className="px-4 py-3 text-start">
                  {profileMessages.paymentPaidAt}
                </th>
                <th scope="col" className="px-4 py-3 text-start">
                  <span className="sr-only">{profileMessages.paymentReceipt}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {payments.map((payment) => (
                <tr
                  key={payment.id}
                  className="border-b border-line/70 last:border-b-0"
                >
                  <td className="px-4 py-3 font-semibold text-ink">
                    {payment.planName || payment.plan.name}
                  </td>
                  <td className="px-4 py-3 text-ink-soft">
                    <span className="whitespace-nowrap">
                      {formatNumber(payment.amountToman)}{" "}
                      {getCurrencyLabel(payment.currency)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      status={payment.status}
                      label={getPaymentStatusLabel(payment.status)}
                    />
                  </td>
                  <td className="px-4 py-3 text-muted">
                    <time dir="ltr" dateTime={payment.createdAt}>
                      {formatDateTime(payment.createdAt)}
                    </time>
                  </td>
                  <td className="px-4 py-3 text-muted">
                    {payment.paidAt ? (
                      <time dir="ltr" dateTime={payment.paidAt}>
                        {formatDateTime(payment.paidAt)}
                      </time>
                    ) : (
                      messages.notAvailable
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/payments/${payment.id}`}
                      className="link-quiet inline-flex min-h-11 items-center whitespace-nowrap text-xs"
                    >
                      {profileMessages.viewReceipt}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {loadMoreError ? (
        <p role="alert" className="text-sm font-medium text-danger-700">
          {loadMoreError}
        </p>
      ) : null}

      {!loadError && nextCursor ? (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => {
              void handleLoadMore();
            }}
            disabled={isLoadingMore}
            aria-busy={isLoadingMore}
            className="btn-secondary px-4 py-2.5 text-sm"
          >
            {isLoadingMore
              ? profileMessages.loadingMore
              : profileMessages.loadMore}
          </button>
        </div>
      ) : null}
    </div>
  );
}
