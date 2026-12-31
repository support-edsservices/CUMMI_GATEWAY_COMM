// frontend/hooks/useStatusWarnings.ts
"use client";

import { useEffect, useState } from "react";
import { BASE_URL } from "@/ENUM";
import { useAuthedGet } from "@/hooks/useAuthedGet";

const API_URL = `${BASE_URL}/api/machine-status`;
const POLL_INTERVAL_MS = 10000; // same as the Machine Status Checker page

/** Number of machines not updating, "failed" when the check itself did not work, null before the first answer */
export type StatusWarnings = number | "failed" | null;

/** Counts the machines the Machine Status Checker page shows as "Not Updating" or "No File". */
export function useStatusWarnings(enabled: boolean): StatusWarnings {
  const getJson = useAuthedGet();
  const [warnings, setWarnings] = useState<StatusWarnings>(null);

  useEffect(() => {
    if (!enabled) return;
    let isStopped = false;
    let isFetching = false;

    const check = async () => {
      if (isFetching || document.visibilityState !== "visible") return;
      isFetching = true;
      let result: StatusWarnings = "failed";
      try {
        const { machines }: { machines: { check: string }[] } = await getJson(API_URL);
        result = machines.filter((m) => m.check !== "updating").length;
      } catch {
        // Keep "failed": showing no warning would look like every machine is fine
      }
      isFetching = false;
      if (!isStopped) setWarnings(result);
    };

    void check();
    const timer = setInterval(check, POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      isStopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [enabled, getJson]);

  return enabled ? warnings : null;
}
