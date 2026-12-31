// frontend/hooks/usePolledJson.ts
"use client";

import { useEffect, useState } from "react";
import { useAuthedGet } from "@/hooks/useAuthedGet";

/**
 * Loads a URL now, again every intervalMs while the page is visible, and when refreshKey changes.
 * url = null loads nothing. After the url changes, the old data is not returned any more.
 */
export function usePolledJson<T>(url: string | null, refreshKey = 0, intervalMs = 60000) {
  const getJson = useAuthedGet();
  const [result, setResult] = useState<{ url: string; data: T | null; error: string | null } | null>(null);

  useEffect(() => {
    if (!url) return;
    let isStopped = false;

    const load = async () => {
      let data: T | null = null;
      let error: string | null = null;
      try {
        data = await getJson(url);
      } catch (err) {
        error = err instanceof Error ? err.message : "Error loading data.";
      }
      if (!isStopped) setResult({ url, data, error });
    };
    const loadIfVisible = () => {
      if (document.visibilityState === "visible") void load();
    };

    void load();
    const timer = setInterval(loadIfVisible, intervalMs);
    document.addEventListener("visibilitychange", loadIfVisible);
    return () => {
      isStopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", loadIfVisible);
    };
  }, [url, refreshKey, intervalMs, getJson]);

  const current = result?.url === url ? result : null;
  return { data: current?.data ?? null, error: current?.error ?? null };
}
