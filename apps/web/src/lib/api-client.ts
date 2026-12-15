import { refreshAccessToken } from "./auth-session";
import { getAccessToken } from "./auth-store";

const DEFAULT_TIMEOUT_MS = 15_000;

interface ParsedApiError {
  code: string;
  message: string;
  requestId?: string;
  details?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
    requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export interface ApiFetchOptions extends RequestInit {
  skipAuthRefresh?: boolean;
  timeoutMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function parseApiError(response: Response): Promise<ParsedApiError | null> {
  try {
    const body: unknown = await response.json();

    if (!isRecord(body) || !isRecord(body.error)) {
      return null;
    }

    const { code, message, requestId, details } = body.error;

    if (typeof code !== "string" || typeof message !== "string") {
      return null;
    }

    return {
      code,
      message,
      ...(typeof requestId === "string" ? { requestId } : {}),
      ...(details !== undefined ? { details } : {}),
    };
  } catch {
    return null;
  }
}

function buildHeaders(
  input: HeadersInit | undefined,
  hasBody: boolean,
  accessToken: string | null,
): Headers {
  const headers = new Headers(input);

  if (hasBody && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  return headers;
}

async function performRequest(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal: AbortSignal | null | undefined,
): Promise<Response> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();

  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  if (timeoutMs > 0) {
    timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  }

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  try {
    return await fetch(url, {
      ...init,
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (error) {
    if (externalSignal?.aborted) {
      throw error;
    }

    if (controller.signal.aborted) {
      throw new ApiError(0, "REQUEST_TIMEOUT", "request timed out");
    }

    throw new ApiError(0, "NETWORK_ERROR", "network request failed");
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }

    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

/**
 * Calls the same-origin `/api` surface and returns the parsed JSON body.
 *
 * A 401 triggers one shared refresh attempt and one retry. Pass
 * `skipAuthRefresh` for auth endpoints that must not recurse into refresh.
 */
export async function apiFetch<T = unknown>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const {
    skipAuthRefresh = false,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    signal,
    headers: inputHeaders,
    ...requestInit
  } = options;

  const url = `/api${path.startsWith("/") ? path : `/${path}`}`;
  const hasBody = requestInit.body !== undefined && requestInit.body !== null;

  const send = (accessToken: string | null): Promise<Response> =>
    performRequest(
      url,
      {
        ...requestInit,
        headers: buildHeaders(inputHeaders, hasBody, accessToken),
      },
      timeoutMs,
      signal,
    );

  let response = await send(getAccessToken());

  if (response.status === 401 && !skipAuthRefresh) {
    const refreshedToken = await refreshAccessToken();

    if (refreshedToken) {
      response = await send(refreshedToken);
    }
  }

  if (!response.ok) {
    const parsedError = await parseApiError(response);

    throw new ApiError(
      response.status,
      parsedError?.code ?? "HTTP_ERROR",
      parsedError?.message ?? (response.statusText || "request failed"),
      parsedError?.details,
      parsedError?.requestId,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
