import { BASE_URL } from "@/ENUM";

export type UserRole =
  | "admin"
  | "superadmin"
  | "user"
  | "manager"
  | "supervisor";

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
}

export interface AuthTokenPayload {
  access_token: string;
  token_type: string;
  expires_in: number;
  expires_at: number;
  single_session_enforced: boolean;
  user: AuthUser;
}

export class AuthSessionError extends Error {
  constructor(message = "Session expired. Please sign in again.") {
    super(message);
    this.name = "AuthSessionError";
  }
}

interface TokenStore {
  getAccessToken: () => string | null;
  getExpiresAt: () => number | null;
  setSession: (data: AuthTokenPayload) => void;
  clearSession: (reason?: string) => void;
}

let tokenStore: TokenStore | null = null;
let inFlightRefresh: Promise<AuthTokenPayload | null> | null = null;

export function registerAuthStore(store: TokenStore) {
  tokenStore = store;
}

export function parseJwtExp(token: string): number | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const decoded = JSON.parse(atob(padded));
    return typeof decoded.exp === "number" ? decoded.exp : null;
  } catch {
    return null;
  }
}

export function isAccessTokenExpired(
  token: string | null,
  expiresAt: number | null,
  bufferSeconds = 30
): boolean {
  if (!token) return true;
  const exp = expiresAt ?? parseJwtExp(token);
  if (!exp) return true;
  const nowSec = Math.floor(Date.now() / 1000);
  return nowSec >= exp - bufferSeconds;
}

/**
 * Calls POST /api/auth/refresh with HttpOnly cookie credentials.
 * Deduplicates concurrent refresh calls into a single network request.
 */
export async function refreshAccessToken(
  pushToLoginOnFail = true
): Promise<AuthTokenPayload | null> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  inFlightRefresh = (async () => {
    try {
      const res = await fetch(`${BASE_URL}/api/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
      });

      if (!res.ok) {
        let detail = "Your session has expired. Please sign in again.";
        try {
          const errJson = await res.json();
          if (typeof errJson?.detail === "string") {
            detail = errJson.detail;
          }
        } catch {
          // ignore parse error
        }
        if (pushToLoginOnFail) {
          tokenStore?.clearSession(detail);
        }
        return null;
      }

      const data = (await res.json()) as AuthTokenPayload;
      tokenStore?.setSession(data);
      return data;
    } catch {
      if (pushToLoginOnFail) {
        tokenStore?.clearSession("Unable to refresh session. Please sign in.");
      }
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

/**
 * Authenticated fetch wrapper:
 * 1. Checks if the 15-min access token is missing or expired before sending.
 * 2. Refreshes via the 7-day HttpOnly refresh token if expired.
 * 3. Retries once if the backend still returns 401; otherwise pushes user to Login.
 */
export async function apiFetch(
  path: string,
  options: RequestInit = {}
): Promise<Response> {
  const baseUrl = BASE_URL;
  const url = path.startsWith("http") ? path : `${baseUrl}${path}`;

  let token = tokenStore?.getAccessToken() ?? null;
  const expiresAt = tokenStore?.getExpiresAt() ?? null;

  if (isAccessTokenExpired(token, expiresAt)) {
    const refreshed = await refreshAccessToken(true);
    if (!refreshed) {
      throw new AuthSessionError("Session expired. Redirecting to login.");
    }
    token = refreshed.access_token;
  }

  const buildHeaders = (authToken: string | null) => {
    const headers = new Headers(options.headers || {});
    if (authToken) {
      headers.set("Authorization", `Bearer ${authToken}`);
    }
    if (
      options.body &&
      !(options.body instanceof FormData) &&
      !headers.has("Content-Type")
    ) {
      headers.set("Content-Type", "application/json");
    }
    return headers;
  };

  let response = await fetch(url, {
    ...options,
    credentials: "include",
    headers: buildHeaders(token),
  });

  if (response.status === 401) {
    const refreshed = await refreshAccessToken(true);
    if (!refreshed) {
      throw new AuthSessionError(
        "Session invalidated or expired. Please sign in again."
      );
    }

    response = await fetch(url, {
      ...options,
      credentials: "include",
      headers: buildHeaders(refreshed.access_token),
    });

    if (response.status === 401) {
      tokenStore?.clearSession(
        "Session could not be verified. Please sign in again."
      );
      throw new AuthSessionError("Unauthorized after refresh.");
    }
  }

  return response;
}
