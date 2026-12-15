import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refreshAccessToken } from "./auth-session";
import { getAccessToken, setAccessToken } from "./auth-store";

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

beforeEach(() => {
  setAccessToken(null);
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("refreshAccessToken", () => {
  it("stores the token returned by a successful refresh", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ accessToken: "access-token" }));

    vi.stubGlobal("fetch", fetchMock);

    await expect(refreshAccessToken()).resolves.toBe("access-token");
    expect(getAccessToken()).toBe("access-token");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/refresh",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
      }),
    );
  });

  it("clears the token and returns null when refresh is rejected", async () => {
    setAccessToken("old-token");

    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "UNAUTHORIZED", message: "invalid refresh" } },
          401,
        ),
      );

    vi.stubGlobal("fetch", fetchMock);

    await expect(refreshAccessToken()).resolves.toBeNull();
    expect(getAccessToken()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("shares one request between concurrent callers", async () => {
    let resolveFetch!: (response: Response) => void;

    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    vi.stubGlobal("fetch", fetchMock);

    const first = refreshAccessToken();
    const second = refreshAccessToken();

    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch(jsonResponse({ accessToken: "shared-token" }));

    await expect(Promise.all([first, second])).resolves.toEqual([
      "shared-token",
      "shared-token",
    ]);
    expect(getAccessToken()).toBe("shared-token");
  });

  it("allows a new refresh after the previous one settles", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ accessToken: "first-token" }))
      .mockResolvedValueOnce(jsonResponse({ accessToken: "second-token" }));

    vi.stubGlobal("fetch", fetchMock);

    await expect(refreshAccessToken()).resolves.toBe("first-token");
    await expect(refreshAccessToken()).resolves.toBe("second-token");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getAccessToken()).toBe("second-token");
  });
});
