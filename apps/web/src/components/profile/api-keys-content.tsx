"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { FormField } from "@/components/auth/form-field";
import { Loading } from "@/components/ui/loading";
import { formatDateTime } from "@/lib/format";
import { messages } from "@/lib/messages";
import { createApiKey, listApiKeys, revokeApiKey } from "@/lib/profile-api";
import { getRequestErrorMessage } from "@/lib/profile-errors";
import { profileMessages } from "@/lib/profile-messages";
import type { ApiKeyRecord, CreatedApiKey } from "@/lib/profile-contracts";

const NAME_MAX_LENGTH = 64;

export function ApiKeysContent() {
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [createdKey, setCreatedKey] = useState<CreatedApiKey | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const retrying = useRef(false);
  const creating = useRef(false);
  const revoking = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await listApiKeys({ signal });

      if (signal.aborted) {
        return;
      }

      setApiKeys(response.apiKeys);
      setLoadError(null);
    } catch (error) {
      if (signal.aborted) {
        return;
      }

      setLoadError(
        getRequestErrorMessage(error, profileMessages.apiKeysLoadError),
      );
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

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (creating.current) {
      return;
    }

    setCreateError(null);
    setStatusMessage(null);
    setCopyStatus(null);
    setCopyError(null);

    const trimmed = name.trim();

    if (!trimmed) {
      setNameError(profileMessages.apiKeyNameRequired);
      return;
    }

    if (trimmed.length > NAME_MAX_LENGTH) {
      setNameError(profileMessages.apiKeyNameTooLong);
      return;
    }

    creating.current = true;
    setIsCreating(true);

    try {
      const response = await createApiKey(trimmed);

      setApiKeys((current) => [
        {
          id: response.apiKey.id,
          name: response.apiKey.name,
          prefix: response.apiKey.prefix,
          lastUsedAt: null,
          revokedAt: null,
          createdAt: response.apiKey.createdAt,
        },
        ...current,
      ]);
      setCreatedKey(response.apiKey);
      setName("");
      setNameError(undefined);
    } catch (error) {
      setCreateError(
        getRequestErrorMessage(error, profileMessages.apiKeyCreateError),
      );
    } finally {
      creating.current = false;
      setIsCreating(false);
    }
  }

  async function handleCopy() {
    if (!createdKey) {
      return;
    }

    setCopyError(null);

    try {
      if (!navigator.clipboard) {
        throw new Error("clipboard unavailable");
      }

      await navigator.clipboard.writeText(createdKey.key);
      setCopyStatus(profileMessages.apiKeyCopied);
    } catch {
      setCopyStatus(null);
      setCopyError(profileMessages.apiKeyCopyError);
    }
  }

  async function handleRevoke(key: ApiKeyRecord) {
    if (revoking.current) {
      return;
    }

    revoking.current = true;
    setRevokingId(key.id);
    setRevokeError(null);
    setStatusMessage(null);

    try {
      await revokeApiKey(key.id);
      setApiKeys((current) =>
        current.map((item) =>
          item.id === key.id
            ? { ...item, revokedAt: new Date().toISOString() }
            : item,
        ),
      );
      setConfirmRevokeId(null);
      setStatusMessage(profileMessages.apiKeyRevokedMessage);
    } catch (error) {
      setRevokeError(
        getRequestErrorMessage(error, profileMessages.apiKeyRevokeError),
      );
    } finally {
      revoking.current = false;
      setRevokingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="api-key-create-title"
        className="rounded-3xl border border-line bg-paper p-6 shadow-card sm:p-7"
      >
        <h2 id="api-key-create-title" className="section-heading">
          {profileMessages.apiKeyCreate}
        </h2>
        <p className="mt-1.5 text-sm leading-7 text-muted">
          {profileMessages.apiKeysLead}
        </p>

        <form noValidate onSubmit={handleCreate} className="mt-5 space-y-4">
          {createError ? (
            <p
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-danger-200 bg-danger-50 px-3.5 py-3 text-sm font-medium text-danger-800"
            >
              <span
                aria-hidden="true"
                className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-danger-500"
              />
              {createError}
            </p>
          ) : null}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <FormField
                label={profileMessages.apiKeyName}
                name="apiKeyName"
                type="text"
                autoComplete="off"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setNameError(undefined);
                  setCreateError(null);
                }}
                hint={profileMessages.apiKeyNameHint}
                error={nameError}
              />
            </div>
            <button
              type="submit"
              disabled={isCreating}
              aria-busy={isCreating}
              className="btn-primary shrink-0"
            >
              {isCreating
                ? profileMessages.apiKeyCreating
                : profileMessages.apiKeyCreate}
            </button>
          </div>
        </form>

        {createdKey ? (
          <div
            role="region"
            aria-labelledby="created-key-title"
            className="mt-5 rounded-2xl border border-warning-300 bg-warning-50 p-4"
          >
            <h3
              id="created-key-title"
              className="text-sm font-bold text-warning-900"
            >
              {profileMessages.apiKeyOnceTitle}
            </h3>
            <p role="alert" className="mt-1.5 text-sm leading-7 text-warning-900">
              {profileMessages.apiKeyOnceWarning}
            </p>
            <div className="mt-3 flex flex-col gap-3 rounded-xl border border-warning-300 bg-white/80 p-3 sm:flex-row sm:items-center">
              <code
                dir="ltr"
                className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg bg-ink px-3 py-2 text-xs font-semibold text-mint-200"
              >
                {createdKey.key}
              </code>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void handleCopy();
                  }}
                  className="btn-secondary px-3 py-1.5 text-xs"
                >
                  {profileMessages.apiKeyCopy}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreatedKey(null);
                    setCopyStatus(null);
                    setCopyError(null);
                  }}
                  className="btn-primary px-3 py-1.5 text-xs"
                >
                  {profileMessages.apiKeyDismiss}
                </button>
              </div>
            </div>
            {copyStatus ? (
              <p role="status" className="mt-2 text-xs font-semibold text-mint-800">
                {copyStatus}
              </p>
            ) : null}
            {copyError ? (
              <p role="alert" className="mt-2 text-xs font-semibold text-danger-700">
                {copyError}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      <section
        aria-labelledby="api-keys-list-title"
        className="rounded-3xl border border-line bg-paper p-6 shadow-card sm:p-7"
      >
        <h2 id="api-keys-list-title" className="section-heading">
          {profileMessages.apiKeysTitle}
        </h2>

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

        {!isLoading && !loadError && apiKeys.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-dashed border-line-strong bg-canvas/60 px-4 py-3.5 text-sm text-muted">
            {profileMessages.apiKeysEmpty}
          </p>
        ) : null}

        {!isLoading && !loadError && apiKeys.length > 0 ? (
          <div className="mt-4 overflow-x-auto rounded-2xl border border-line">
            <table className="w-full min-w-[42rem] border-collapse text-sm">
              <caption className="sr-only">{profileMessages.apiKeysTitle}</caption>
              <thead>
                <tr className="border-b border-line bg-canvas/60 text-xs font-bold text-muted">
                  <th scope="col" className="px-4 py-3 text-start">
                    {profileMessages.apiKeyName}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {profileMessages.apiKeyPrefix}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {profileMessages.apiKeyCreatedAt}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {profileMessages.apiKeyLastUsedAt}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    {profileMessages.apiKeyStatus}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start">
                    <span className="sr-only">{profileMessages.apiKeyRevoke}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {apiKeys.map((key) => {
                  const isRevoked = key.revokedAt !== null;
                  const isConfirming = confirmRevokeId === key.id;
                  const isRevoking = revokingId === key.id;

                  return (
                    <tr
                      key={key.id}
                      className="border-b border-line/70 last:border-b-0"
                    >
                      <td className="px-4 py-3 font-semibold text-ink">
                        {key.name}
                      </td>
                      <td className="px-4 py-3">
                        <code dir="ltr" className="text-xs text-ink-soft">
                          sgk_{key.prefix}…
                        </code>
                      </td>
                      <td className="px-4 py-3 text-muted">
                        <time dir="ltr" dateTime={key.createdAt}>
                          {formatDateTime(key.createdAt)}
                        </time>
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {key.lastUsedAt ? (
                          <time dir="ltr" dateTime={key.lastUsedAt}>
                            {formatDateTime(key.lastUsedAt)}
                          </time>
                        ) : (
                          profileMessages.apiKeyNeverUsed
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption font-bold ${
                            isRevoked
                              ? "bg-canvas text-muted"
                              : "bg-mint-100 text-mint-900"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 rounded-full bg-current"
                          />
                          {isRevoked
                            ? profileMessages.apiKeyRevoked
                            : profileMessages.apiKeyActive}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {isRevoked ? null : isConfirming ? (
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                void handleRevoke(key);
                              }}
                              disabled={isRevoking}
                              aria-busy={isRevoking}
                              className="rounded-lg bg-danger-700 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                            >
                              {profileMessages.apiKeyRevokeConfirm}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeId(null)}
                              disabled={isRevoking}
                              className="btn-secondary px-2.5 py-1.5 text-xs"
                            >
                              {profileMessages.cancel}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRevokeId(key.id)}
                            className="btn-secondary px-2.5 py-1.5 text-xs"
                          >
                            {profileMessages.apiKeyRevoke}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        {statusMessage ? (
          <p role="status" className="mt-4 text-sm font-medium text-mint-800">
            {statusMessage}
          </p>
        ) : null}

        {revokeError ? (
          <p role="alert" className="mt-4 text-sm font-medium text-danger-700">
            {revokeError}
          </p>
        ) : null}
      </section>
    </div>
  );
}
