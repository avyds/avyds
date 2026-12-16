"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loading } from "@/components/ui/loading";
import { formatDateTime } from "@/lib/format";
import { messages } from "@/lib/messages";
import { listSessions, logoutAllSessions, revokeSession } from "@/lib/profile-api";
import { getRequestErrorMessage } from "@/lib/profile-errors";
import { profileMessages } from "@/lib/profile-messages";
import type { SessionSummary } from "@/lib/profile-contracts";
import { useAuth } from "@/providers/auth-provider";

export function SessionsCard() {
  const router = useRouter();
  const { clearSession } = useAuth();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);
  const [isLoggingOutAll, setIsLoggingOutAll] = useState(false);
  const retrying = useRef(false);
  const revoking = useRef(false);
  const loadingController = useRef<AbortController | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await listSessions({ signal });

      if (signal.aborted) {
        return;
      }

      setSessions(response.sessions);
      setLoadError(null);
    } catch {
      if (signal.aborted) {
        return;
      }

      setLoadError(profileMessages.sessionsLoadError);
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
      loadingController.current?.abort();
    },
    [],
  );

  async function handleRetry() {
    if (retrying.current) {
      return;
    }

    retrying.current = true;
    setIsRetrying(true);
    loadingController.current?.abort();

    const controller = new AbortController();
    loadingController.current = controller;

    try {
      await load(controller.signal);
    } finally {
      retrying.current = false;

      if (loadingController.current === controller) {
        loadingController.current = null;
      }

      if (!controller.signal.aborted) {
        setIsRetrying(false);
      }
    }
  }

  async function handleRevoke(session: SessionSummary) {
    if (revoking.current) {
      return;
    }

    revoking.current = true;
    setRevokingId(session.id);
    setActionError(null);
    setStatusMessage(null);

    try {
      await revokeSession(session.id);

      if (session.current) {
        clearSession();
        router.replace("/login");
        return;
      }

      setSessions((current) =>
        current.filter((item) => item.id !== session.id),
      );
      setConfirmRevokeId(null);
      setStatusMessage(profileMessages.sessionRevoked);
    } catch (error) {
      setActionError(
        getRequestErrorMessage(error, profileMessages.sessionRevokeError),
      );
    } finally {
      revoking.current = false;
      setRevokingId(null);
    }
  }

  async function handleLogoutAll() {
    if (isLoggingOutAll) {
      return;
    }

    setIsLoggingOutAll(true);
    setActionError(null);
    setStatusMessage(null);

    try {
      await logoutAllSessions();
      clearSession();
      router.replace("/login");
    } catch (error) {
      setActionError(
        getRequestErrorMessage(error, profileMessages.logoutAllError),
      );
      setConfirmLogoutAll(false);
    } finally {
      setIsLoggingOutAll(false);
    }
  }

  return (
    <section
      aria-labelledby="sessions-title"
      className="rounded-3xl border border-line bg-paper p-6 shadow-card sm:p-7"
    >
      <h2 id="sessions-title" className="section-heading">
        {profileMessages.sessionsTitle}
      </h2>
      <p className="mt-1.5 text-sm leading-7 text-muted">
        {profileMessages.sessionsLead}
      </p>

      {isLoading ? (
        <div className="mt-4">
          <Loading />
        </div>
      ) : null}

      {!isLoading && loadError ? (
        <div
          role="alert"
          className="mt-4 flex flex-col gap-3 rounded-2xl border border-danger-200 bg-danger-50/80 px-4 py-3 text-sm text-danger-800 sm:flex-row sm:items-center sm:justify-between"
        >
          <p>{loadError}</p>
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

      {!isLoading && !loadError && sessions.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-line-strong bg-canvas/60 px-4 py-3.5 text-sm text-muted">
          {profileMessages.sessionsEmpty}
        </p>
      ) : null}

      {!isLoading && !loadError && sessions.length > 0 ? (
        <ul className="mt-4 space-y-3">
          {sessions.map((session) => {
            const isConfirming = confirmRevokeId === session.id;
            const isRevoking = revokingId === session.id;

            return (
              <li
                key={session.id}
                className="rounded-2xl border border-line bg-canvas/40 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p
                      dir="ltr"
                      className="truncate text-sm font-semibold text-ink-soft"
                      title={session.userAgent ?? undefined}
                    >
                      {session.userAgent ?? profileMessages.sessionUnknownDevice}
                    </p>
                    <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted">
                      <div className="flex gap-1.5">
                        <dt>{profileMessages.sessionCreatedAt}:</dt>
                        <dd>
                          <time dir="ltr" dateTime={session.createdAt}>
                            {formatDateTime(session.createdAt)}
                          </time>
                        </dd>
                      </div>
                      <div className="flex gap-1.5">
                        <dt>{profileMessages.sessionLastUsedAt}:</dt>
                        <dd>
                          <time dir="ltr" dateTime={session.lastUsedAt}>
                            {formatDateTime(session.lastUsedAt)}
                          </time>
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {session.current ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-mint-100 px-2.5 py-1 text-caption font-bold text-mint-900">
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full bg-mint-500"
                        />
                        {profileMessages.sessionCurrent}
                      </span>
                    ) : null}

                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            void handleRevoke(session);
                          }}
                          disabled={isRevoking}
                          aria-busy={isRevoking}
                          className="rounded-xl bg-danger-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-danger-800 disabled:opacity-60"
                        >
                          {profileMessages.revokeSessionConfirm}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRevokeId(null)}
                          disabled={isRevoking}
                          className="btn-secondary px-3 py-1.5 text-xs"
                        >
                          {profileMessages.cancel}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRevokeId(session.id)}
                        className="btn-secondary px-3 py-1.5 text-xs"
                      >
                        {profileMessages.revokeSession}
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {statusMessage ? (
        <p role="status" className="mt-4 text-sm font-medium text-mint-800">
          {statusMessage}
        </p>
      ) : null}

      {actionError ? (
        <p role="alert" className="mt-4 text-sm font-medium text-danger-700">
          {actionError}
        </p>
      ) : null}

      <div className="mt-6 flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-ink-soft">
            {profileMessages.logoutAllTitle}
          </p>
          <p className="mt-1 text-xs leading-6 text-muted">
            {profileMessages.logoutAllLead}
          </p>
        </div>

        {confirmLogoutAll ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                void handleLogoutAll();
              }}
              disabled={isLoggingOutAll}
              aria-busy={isLoggingOutAll}
              className="rounded-xl bg-danger-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-danger-800 disabled:opacity-60"
            >
              {isLoggingOutAll
                ? profileMessages.logoutAllPending
                : profileMessages.logoutAllConfirm}
            </button>
            <button
              type="button"
              onClick={() => setConfirmLogoutAll(false)}
              disabled={isLoggingOutAll}
              className="btn-secondary px-3.5 py-2 text-xs"
            >
              {profileMessages.cancel}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmLogoutAll(true)}
            className="btn-secondary px-3.5 py-2 text-xs"
          >
            {profileMessages.logoutAll}
          </button>
        )}
      </div>
    </section>
  );
}
