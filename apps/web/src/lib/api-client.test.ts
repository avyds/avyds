import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch, ApiError } from "./api-client";
import { refreshAccessToken } from "./auth-session";
import { setAccessToken } from "./auth-store";

vi.mock("./auth-session", () => ({
  refreshAccessToken: vi.fn(),
}));

const refreshMock = vi.mocked(refreshAccessToken);

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    json: async () => body,
  } as Response;
}

function unauthorizedResponse(): Response {
  return jsonResponse(
    {
      error: {
        code: "UNAUTHORIZED",
        message: "access token expired",
        requestId: "req-401",
      },
    },
    401,
  );
}

beforeEach(() => {
  setAccessToken(null);
  refreshMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("apiFetch", () => {
  it("refreshes once and retries the original request after a 401", async () => {
    setAccessToken("old-token");
    refreshMock.mockResolvedValue("new-token");

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(unauthorizedResponse())
      .mockResolvedValueOnce(
        jsonResponse({ user: { id: "user-1", email: "user@example.com" } }),
      );

    vi.stubGlobal("fetch", fetchMock);

    await expect(apiFetch("/me")).resolves.toEqual({
      user: { id: "user-1", email: "user@example.com" },
    });

    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const firstInit = fetchMock.mock.calls[0][1] as RequestInit;
    const retryInit = fetchMock.mock.calls[1][1] as RequestInit;

    expect(new Headers(firstInit.headers).get("Authorization")).toBe(
      "Bearer old-token",
    );
    expect(new Headers(retryInit.headers).get("Authorization")).toBe(
      "Bearer new-token",
    );
  });

  it("throws the original 401 when refresh does not return a token", async () => {
    setAccessToken("old-token");
    refreshMock.mockResolvedValue(null);

    const fetchMock = vi.fn().mockResolvedValue(unauthorizedResponse());
    vi.stubGlobal("fetch", fetchMock);

    const error: unknown = await apiFetch("/me").catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 401,
      code: "UNAUTHORIZED",
      message: "access token expired",
      requestId: "req-401",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries only once when the refreshed request is still unauthorized", async () => {
    setAccessToken("old-token");
    refreshMock.mockResolvedValue("new-token");

    const fetchMock = vi.fn().mockResolvedValue(unauthorizedResponse());
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiFetch("/me")).rejects.toBeInstanceOf(ApiError);

    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("maps the API error envelope to ApiError fields", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: "PLAN_LIMIT",
            message: "candles exceed plan limit",
            requestId: "req-9",
            details: { limit: 1000, requested: 5000 },
          },
        },
        422,
      ),
    );

    vi.stubGlobal("fetch", fetchMock);

    const error: unknown = await apiFetch("/forecast").catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 422,
      code: "PLAN_LIMIT",
      message: "candles exceed plan limit",
      requestId: "req-9",
      details: { limit: 1000, requested: 5000 },
    });
  });

  it("returns undefined for a 204 response", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(null, 204));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      apiFetch("/auth/logout", { method: "POST" }),
    ).resolves.toBeUndefined();
  });

  it("sends the access token as a Bearer header", async () => {
    setAccessToken("token-abc");

    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await apiFetch("/me");

    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer token-abc",
    );
  });

  it("does not refresh when skipAuthRefresh is set", async () => {
    const fetchMock = vi.fn().mockResolvedValue(unauthorizedResponse());
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      apiFetch("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: "user@example.com", password: "secret" }),
        skipAuthRefresh: true,
      }),
    ).rejects.toBeInstanceOf(ApiError);

    expect(refreshMock).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
