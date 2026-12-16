"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { apiFetch } from "@/lib/api-client";
import { refreshAccessToken } from "@/lib/auth-session";
import { setAccessToken } from "@/lib/auth-store";
import type {
  AuthSessionResponse,
  AuthStatus,
  MeResponse,
  PublicUser,
  RegisterResponse,
} from "@/lib/contracts";

interface RegisterOutcome {
  requiresEmailVerification: boolean;
}

interface AuthContextValue {
  user: PublicUser | null;
  status: AuthStatus;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<RegisterOutcome>;
  logout: () => Promise<void>;
  updateUser: (user: PublicUser) => void;
  clearSession: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      const token = await refreshAccessToken();

      if (cancelled) {
        return;
      }

      if (!token) {
        setUser(null);
        setStatus("unauthenticated");
        return;
      }

      try {
        const me = await apiFetch<MeResponse>("/me", {
          skipAuthRefresh: true,
        });

        if (cancelled) {
          return;
        }

        setUser(me.user);
        setStatus("authenticated");
      } catch {
        if (cancelled) {
          return;
        }

        setAccessToken(null);
        setUser(null);
        setStatus("unauthenticated");
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, []);

  const applySession = useCallback((session: AuthSessionResponse) => {
    setAccessToken(session.accessToken);
    setUser(session.user);
    setStatus("authenticated");
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const session = await apiFetch<AuthSessionResponse>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
        skipAuthRefresh: true,
      });

      applySession(session);
    },
    [applySession],
  );

  const register = useCallback(
    async (email: string, password: string): Promise<RegisterOutcome> => {
      const response = await apiFetch<RegisterResponse>("/auth/register", {
        method: "POST",
        body: JSON.stringify({ email, password }),
        skipAuthRefresh: true,
      });

      if ("accessToken" in response) {
        applySession(response);

        return { requiresEmailVerification: false };
      }

      return { requiresEmailVerification: true };
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch("/auth/logout", {
        method: "POST",
        skipAuthRefresh: true,
      });
    } catch {
      // The local session is cleared even when the server call fails.
    } finally {
      setAccessToken(null);
      setUser(null);
      setStatus("unauthenticated");
    }
  }, []);

  const updateUser = useCallback((nextUser: PublicUser) => {
    setUser(nextUser);
  }, []);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setStatus("unauthenticated");
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      login,
      register,
      logout,
      updateUser,
      clearSession,
    }),
    [user, status, login, register, logout, updateUser, clearSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }

  return context;
}
