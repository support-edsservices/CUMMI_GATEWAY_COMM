// frontend/hooks/useAuthedGet.ts
"use client";

import { useCallback } from "react";
import { useAuth } from "@/context/AuthContext";

/** Returns a getJson(url) function that sends the login token and throws a readable Error. */
export function useAuthedGet() {
  const { accessToken } = useAuth();

  return useCallback(
    async (url: string) => {
      const token =
        accessToken ||
        (typeof window !== "undefined" ? localStorage.getItem("access_token") : null);

      const res = await fetch(url, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        const detail = Array.isArray(data.detail)
          ? data.detail.map((d: { msg: string }) => d.msg).join(", ")
          : data.detail;
        throw new Error(detail || "Request failed.");
      }
      return data;
    },
    [accessToken]
  );
}