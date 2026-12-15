import { setAccessToken } from "./auth-store";

interface RefreshResponse {
  accessToken?: unknown;
}

let refreshPromise: Promise<string | null> | null = null;

async function performRefresh(): Promise<string | null> {
  try {
    const response = await fetch("/api/auth/refresh", {
      method: "POST",
      credentials: "same-origin",
    });

    if (!response.ok) {
      setAccessToken(null);
      return null;
    }

    const body = (await response.json()) as RefreshResponse;

    if (typeof body.accessToken !== "string" || body.accessToken.length === 0) {
      setAccessToken(null);
      return null;
    }

    setAccessToken(body.accessToken);
    return body.accessToken;
  } catch {
    setAccessToken(null);
    return null;
  }
}

/**
 * Exchanges the HttpOnly refresh cookie for a new in-memory access token.
 *
 * Concurrent callers share one request. The promise is released before the
 * result is returned so a later 401 can start a fresh refresh cycle.
 */
export function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = performRefresh().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}
