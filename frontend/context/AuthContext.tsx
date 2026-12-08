"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { BASE_URL } from "@/ENUM";
import {
  AuthTokenPayload,
  AuthUser,
  UserRole,
  apiFetch,
  isAccessTokenExpired,
  refreshAccessToken,
  registerAuthStore,
} from "@/utils/apiClient";

export interface UserProfile extends AuthUser {
  initials: string;
}

interface AuthContextType {
  user: UserProfile | null;
  accessToken: string | null;
  expiresAt: number | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  sessionMessage: string | null;
  clearSessionMessage: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (
    name: string,
    email: string,
    password: string,
    role: UserRole
  ) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<boolean>;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function toUserProfile(user: AuthUser): UserProfile {
  return {
    ...user,
    initials: getInitials(user.name),
  };
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);

  const tokenRef = useRef<string | null>(null);
  const expiresAtRef = useRef<number | null>(null);

  const setSession = useCallback((data: AuthTokenPayload) => {
    tokenRef.current = data.access_token;
    expiresAtRef.current = data.expires_at;
    setAccessToken(data.access_token);
    setExpiresAt(data.expires_at);
    setUser(toUserProfile(data.user));
    setSessionMessage(null);
  }, []);

  const clearSession = useCallback((reason?: string) => {
    tokenRef.current = null;
    expiresAtRef.current = null;
    setAccessToken(null);
    setExpiresAt(null);
    setUser(null);
    if (reason) {
      setSessionMessage(reason);
    }
  }, []);

  // Register token accessors for apiFetch interceptor
  useEffect(() => {
    registerAuthStore({
      getAccessToken: () => tokenRef.current,
      getExpiresAt: () => expiresAtRef.current,
      setSession,
      clearSession,
    });
  }, [setSession, clearSession]);

  // Initial bootstrap: check if a valid 7-day HttpOnly refresh cookie exists
  useEffect(() => {
    let active = true;
    (async () => {
      const refreshed = await refreshAccessToken(false);
      if (!active) return;
      if (refreshed) {
        setSession(refreshed);
      } else {
        clearSession();
      }
      setIsLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [setSession, clearSession]);

  // Proactive silent refresh before the 15-min access token expires
  useEffect(() => {
    if (!accessToken || !expiresAt) return;

    const nowSec = Math.floor(Date.now() / 1000);
    const refreshInMs = Math.max(5_000, (expiresAt - nowSec - 45) * 1000);

    const timer = window.setTimeout(async () => {
      await refreshAccessToken(true);
    }, refreshInMs);

    return () => window.clearTimeout(timer);
  }, [accessToken, expiresAt]);

  // Periodic active-session check (catches single-login invalidation for admin/superadmin)
  useEffect(() => {
    if (!accessToken) return;

    const verifySession = async () => {
      try {
        if (isAccessTokenExpired(tokenRef.current, expiresAtRef.current)) {
          await refreshAccessToken(true);
          return;
        }
        await apiFetch("/api/auth/verify", { method: "GET" });
      } catch {
        // apiFetch handles clearSession when refresh fails
      }
    };

    const intervalId = window.setInterval(verifySession, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void verifySession();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [accessToken]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await fetch(`${BASE_URL}/api/auth/login`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body?.detail || "Invalid email or password");
      }

      setSession(body as AuthTokenPayload);
    },
    [setSession]
  );

  const register = useCallback(
    async (name: string, email: string, password: string, role: UserRole) => {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (tokenRef.current) {
        headers["Authorization"] = `Bearer ${tokenRef.current}`;
      }

      const res = await fetch(`${BASE_URL}/api/auth/register`, {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({ name, email, password, role }),
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body?.detail || "Registration failed");
      }
    },
    []
  );

  const logout = useCallback(async () => {
    const currentToken = tokenRef.current;
    try {
      await fetch(`${BASE_URL}/api/auth/logout`, {
        method: "POST",
        credentials: "include",
        headers: currentToken
          ? { Authorization: `Bearer ${currentToken}` }
          : undefined,
      });
    } catch {
      // Clear local session even if backend is unreachable
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const refreshSession = useCallback(async () => {
    const refreshed = await refreshAccessToken(true);
    return Boolean(refreshed);
  }, []);

  const clearSessionMessage = useCallback(() => setSessionMessage(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        expiresAt,
        isAuthenticated: Boolean(user && accessToken),
        isLoading,
        sessionMessage,
        clearSessionMessage,
        login,
        register,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
