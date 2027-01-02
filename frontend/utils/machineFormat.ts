// utils/machineFormat.ts
import { getStatusStyle } from "@/utils/statusStyles";

export type LiveState = "Running" | "Idle" | "Stopped" | "Offline";

type StatusStyle = ReturnType<typeof getStatusStyle>;
type ThemeMode = Parameters<typeof getStatusStyle>[1];

/** 5400 -> "1h 30m", 45 -> "45s" */
export function formatDuration(seconds: number | null | undefined): string {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

export const toHours = (seconds: number): number =>
  Math.round(((Number(seconds) || 0) / 3600) * 100) / 100;

export const formatCount = (v: number | null | undefined): string =>
  v === null || v === undefined ? "—" : String(Math.round(v));

/** "2026-12-04", "2026-12-10" -> "04 Dec – 10 Dec 2026"; the same date twice -> "04 Dec 2026" */
export function formatDateRange(from: string, to: string): string {
  if (!from || !to) return "";
  const format = (value: string, options: Intl.DateTimeFormatOptions) =>
    new Date(`${value}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", ...options });
  const end = format(to, { year: "numeric" });
  return from === to ? end : `${format(from, from.slice(0, 4) === to.slice(0, 4) ? {} : { year: "numeric" })} – ${end}`;
}

export function formatAge(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "no data";
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 172800) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)} days ago`;
}

/** Reuses your shared palette for Running / Idle / Stopped; Offline gets a neutral grey. */
export function getStateStyle(state: LiveState, mode: ThemeMode): StatusStyle {
  if (state === "Offline") {
    return {
      cardBg: "rgba(100, 116, 139, 0.12)",
      border: "rgba(100, 116, 139, 0.45)",
      bannerBg: "#64748b",
      bannerText: "#ffffff",
      bannerShadow: "none",
      barColor: "#64748b",
      pctText: "#94a3b8",
    } as unknown as StatusStyle;
  }
  return getStatusStyle(state, mode);
}