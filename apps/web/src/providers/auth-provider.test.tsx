import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAccessToken, setAccessToken } from "@/lib/auth-store";
import { AuthProvider, useAuth } from "./auth-provider";
import type { PublicUser } from "@/lib/contracts";

const mocks = vi.hoisted(() => ({
  refreshAccessToken: vi.fn(),
  apiFetch: vi.fn(),
}));

vi.mock("@/lib/auth-session", () => ({
  refreshAccessToken: mocks.refreshAccessToken,
}));

vi.mock("@/lib/api-client", () => ({
  apiFetch: mocks.apiFetch,
}));

const user: PublicUser = {
  id: "user-1",
  email: "user@example.com",
  displayName: null,
  role: "USER",
  emailVerifiedAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
};

function wrapper({ children }: { children: ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}

beforeEach(() => {
  setAccessToken(null);
  mocks.refreshAccessToken.mockReset();
  mocks.apiFetch.mockReset();
});

describe("AuthProvider", () => {
  it("bootstraps an authenticated session from the refresh cookie", async () => {
    mocks.refreshAccessToken.mockResolvedValue("access-token");
    mocks.apiFetch.mockResolvedValue({ user, subscription: null });

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.status).toBe("authenticated");
    });

    expect(result.current.user).toEqual(user);
    expect(mocks.apiFetch).toHaveBeenCalledWith("/me", {
      skipAuthRefresh: true,
    });
  });

  it("becomes unauthenticated when refresh has no session", async () => {
    mocks.refreshAccessToken.mockResolvedValue(null);

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.status).toBe("unauthenticated");
    });

    expect(result.current.user).toBeNull();
    expect(mocks.apiFetch).not.toHaveBeenCalled();
  });

  it("clears the token when loading the current user fails", async () => {
    mocks.refreshAccessToken.mockResolvedValue("stale-token");
    mocks.apiFetch.mockRejectedValue(new Error("unauthorized"));

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.status).toBe("unauthenticated");
    });

    expect(result.current.user).toBeNull();
    expect(getAccessToken()).toBeNull();
  });

  it("applies the session returned by login", async () => {
    mocks.refreshAccessToken.mockResolvedValue(null);

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.status).toBe("unauthenticated");
    });

    mocks.apiFetch.mockResolvedValue({
      user,
      accessToken: "login-token",
    });

    await act(async () => {
      await result.current.login("user@example.com", "password123");
    });

    expect(mocks.apiFetch).toHaveBeenCalledWith("/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "user@example.com",
        password: "password123",
      }),
      skipAuthRefresh: true,
    });
    expect(result.current.status).toBe("authenticated");
    expect(result.current.user).toEqual(user);
    expect(getAccessToken()).toBe("login-token");
  });

  it("applies the session returned by register", async () => {
    mocks.refreshAccessToken.mockResolvedValue(null);

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.status).toBe("unauthenticated");
    });

    mocks.apiFetch.mockResolvedValue({
      user,
      accessToken: "register-token",
    });

    let outcome: { requiresEmailVerification: boolean } | undefined;

    await act(async () => {
      outcome = await result.current.register(
        "user@example.com",
        "password123",
      );
    });

    expect(mocks.apiFetch).toHaveBeenCalledWith("/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: "user@example.com",
        password: "password123",
      }),
      skipAuthRefresh: true,
    });
    expect(outcome).toEqual({ requiresEmailVerification: false });
    expect(result.current.status).toBe("authenticated");
    expect(result.current.user).toEqual(user);
    expect(getAccessToken()).toBe("register-token");
  });

  it("keeps the visitor unauthenticated when register requires email verification", async () => {
    mocks.refreshAccessToken.mockResolvedValue(null);

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.status).toBe("unauthenticated");
    });

    mocks.apiFetch.mockResolvedValue({
      user,
      requiresEmailVerification: true,
    });

    let outcome: { requiresEmailVerification: boolean } | undefined;

    await act(async () => {
      outcome = await result.current.register(
        "user@example.com",
        "password123",
      );
    });

    expect(outcome).toEqual({ requiresEmailVerification: true });
    expect(result.current.status).toBe("unauthenticated");
    expect(result.current.user).toBeNull();
    expect(getAccessToken()).toBeNull();
  });

  it("clears the token, user, and status on logout", async () => {
    mocks.refreshAccessToken.mockResolvedValue("access-token");
    mocks.apiFetch.mockResolvedValueOnce({ user });
    mocks.apiFetch.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.status).toBe("authenticated");
    });

    await act(async () => {
      await result.current.logout();
    });

    expect(mocks.apiFetch).toHaveBeenLastCalledWith("/auth/logout", {
      method: "POST",
      skipAuthRefresh: true,
    });
    expect(getAccessToken()).toBeNull();
    expect(result.current.user).toBeNull();
    expect(result.current.status).toBe("unauthenticated");
  });

  it("clears the local session even when the logout request fails", async () => {
    mocks.refreshAccessToken.mockResolvedValue("access-token");
    mocks.apiFetch.mockResolvedValueOnce({ user });
    mocks.apiFetch.mockRejectedValueOnce(new Error("network error"));

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.status).toBe("authenticated");
    });

    await act(async () => {
      await result.current.logout();
    });

    expect(getAccessToken()).toBeNull();
    expect(result.current.user).toBeNull();
    expect(result.current.status).toBe("unauthenticated");
  });
});
