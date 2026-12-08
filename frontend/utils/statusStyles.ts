import type { ThemeMode } from "@/context/ThemeContext";

export type MachineRunState = "Running" | "Idle" | "Stopped" | "Maintenance";

/**
 * Canonical fleet status palette matching the first page (Command Dashboard).
 * Idle is always bright golden yellow (#ffca28).
 */
export const STATUS_COLORS: Record<MachineRunState, string> = {
  Running: "#00e676",
  Idle: "#ffca28",
  Stopped: "#ff2e2e",
  Maintenance: "#5b8def",
};

export interface StatusVisualStyle {
  bannerBg: string;
  bannerText: string;
  bannerShadow: string;
  barColor: string;
  pctText: string;
  kpiText: string;
  border: string;
  cardBg: string;
}

export function getStatusStyle(
  status: MachineRunState,
  mode: ThemeMode
): StatusVisualStyle {
  switch (status) {
    case "Running":
      return {
        bannerBg: "#00e676",
        bannerText: "#032412",
        bannerShadow: "0 4px 14px rgba(0, 230, 118, 0.35)",
        barColor: "#00e676",
        pctText: "#00e676",
        kpiText: mode === "dark" ? "#00e676" : "#059669",
        border: "rgba(0, 230, 118, 0.45)",
        cardBg:
          mode === "dark"
            ? "linear-gradient(180deg, rgba(0, 230, 118, 0.14) 0%, rgba(13, 21, 38, 0.98) 100%)"
            : "linear-gradient(180deg, rgba(0, 230, 118, 0.14) 0%, #ffffff 100%)",
      };
    case "Idle":
      return {
        bannerBg: "#ffca28",
        bannerText: "#332100",
        bannerShadow: "0 4px 14px rgba(255, 202, 40, 0.35)",
        barColor: "#ffca28",
        pctText: "#ffca28",
        kpiText: mode === "dark" ? "#ffca28" : "#b45309",
        border: "rgba(255, 202, 40, 0.45)",
        cardBg:
          mode === "dark"
            ? "linear-gradient(180deg, rgba(255, 202, 40, 0.14) 0%, rgba(13, 21, 38, 0.98) 100%)"
            : "linear-gradient(180deg, rgba(255, 202, 40, 0.16) 0%, #ffffff 100%)",
      };
    case "Stopped":
      return {
        bannerBg: "#ff2e2e",
        bannerText: "#ffffff",
        bannerShadow: "0 4px 14px rgba(255, 46, 46, 0.38)",
        barColor: "#ff2e2e",
        pctText: "#ff4d4d",
        kpiText: mode === "dark" ? "#ff4d4d" : "#dc2626",
        border: "rgba(255, 46, 46, 0.45)",
        cardBg:
          mode === "dark"
            ? "linear-gradient(180deg, rgba(255, 46, 46, 0.16) 0%, rgba(13, 21, 38, 0.98) 100%)"
            : "linear-gradient(180deg, rgba(255, 46, 46, 0.12) 0%, #ffffff 100%)",
      };
    case "Maintenance":
      return {
        bannerBg: "#5b8def",
        bannerText: "#ffffff",
        bannerShadow: "0 4px 14px rgba(91, 141, 239, 0.35)",
        barColor: "#5b8def",
        pctText: "#5b8def",
        kpiText: "#5b8def",
        border: "rgba(91, 141, 239, 0.45)",
        cardBg:
          mode === "dark"
            ? "linear-gradient(180deg, rgba(91, 141, 239, 0.16) 0%, rgba(13, 21, 38, 0.98) 100%)"
            : "linear-gradient(180deg, rgba(91, 141, 239, 0.14) 0%, #ffffff 100%)",
      };
  }
}

/** Maps raw MTConnect RunStatus strings into the canonical MachineRunState. */
export function deriveStatusFromRunStatus(runStatus: string): MachineRunState {
  const upper = runStatus.trim().toUpperCase();
  if (upper === "ACTIVE" || upper === "EXECUTING" || upper === "RUNNING") {
    return "Running";
  }
  if (
    upper === "STOPPED" ||
    upper === "INTERRUPTED" ||
    upper === "PROGRAM_STOPPED" ||
    upper === "UNAVAILABLE" ||
    upper === ""
  ) {
    return "Stopped";
  }
  if (
    upper === "READY" ||
    upper === "IDLE" ||
    upper === "FEED_HOLD" ||
    upper === "OPTIONAL_STOP"
  ) {
    return "Idle";
  }
  if (upper === "MAINTENANCE") {
    return "Maintenance";
  }
  return "Idle";
}
