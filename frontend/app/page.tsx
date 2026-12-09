"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Cpu,
  Play,
  Pause,
  Power,
  WifiOff,
  X,
  LayoutGrid,
  Table as TableIcon,
  RefreshCw,
  AlertTriangle,
  Clock,
  Activity,
  ArrowLeft,
  Info,
} from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";
import {
  LiveState,
  formatAge,
  formatCount,
  formatDuration,
  getStateStyle,
} from "@/utils/machineFormat";

interface LiveMachine {
  machine_id: number;
  tag_no: number | null;
  name: string;
  prefix: string;
  state: LiveState;
  online: boolean;
  json_found: boolean;
  source_status: string | null;
  extracted_at: string | null;
  data_age_seconds: number | null;
  is_on: boolean | null;
  is_running: boolean | null;
  on_time_s: number;
  run_time_s: number;
  idle_time_s: number;
  utilization_pct: number;
  on_count: number | null;
  run_count: number | null;
  target_hours: number;
  parameters: Record<string, number | string | null>;
}

interface LiveSummary {
  total: number;
  running: number;
  idle: number;
  stopped: number;
  offline: number;
}

type HoveredStatKey = "Total Machines" | "Running" | "Idle" | "Stopped" | "Offline" | null;

const API_URL = `${BASE_URL}/api/machine-live`;
const POLL_INTERVAL_MS = 10000;

export default function MachineLiveStatusPage() {
  const { fonts, colors, mode } = useTheme();
  const { accessToken } = useAuth();

  const [machines, setMachines] = useState<LiveMachine[]>([]);
  const [summary, setSummary] = useState<LiveSummary>({
    total: 0,
    running: 0,
    idle: 0,
    stopped: 0,
    offline: 0,
  });
  const [generatedAt, setGeneratedAt] = useState<string>("");
  const [viewMode, setViewMode] = useState<"card" | "table">("card");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [hoveredStat, setHoveredStat] = useState<HoveredStatKey>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isFirstLoad = useRef(true);
  const isFetchingRef = useRef(false);

  const authHeaders = useCallback((): HeadersInit => {
    const token =
      accessToken ||
      (typeof window !== "undefined" ? localStorage.getItem("access_token") : null);
    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, [accessToken]);

  const fetchLive = useCallback(async () => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    if (isFirstLoad.current) setIsLoading(true);
    else setIsRefreshing(true);

    try {
      const res = await fetch(API_URL, {
        method: "GET",
        headers: authHeaders(),
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Failed to load live machine data.");
      setMachines(data.machines || []);
      setSummary(data.summary);
      setGeneratedAt(data.generated_at || "");
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error loading live machine data.");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
      isFirstLoad.current = false;
      isFetchingRef.current = false;
    }
  }, [authHeaders]);

  useEffect(() => {
    fetchLive();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") fetchLive();
    }, POLL_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") fetchLive();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [fetchLive]);

  const selected = machines.find((m) => m.machine_id === selectedId) || null;
  const pct = (n: number) => (summary.total > 0 ? Math.round((n / summary.total) * 100) : 0);
  const toMinutes = (seconds: number) => Math.round((seconds || 0) / 60);

  const kpis = [
    {
      label: "Total Machines" as const,
      shortLabel: "TOTAL",
      count: summary.total,
      pct: summary.total > 0 ? 100 : 0,
      state: null as LiveState | null,
      color: "#3b82f6",
      iconBg: "rgba(59, 130, 246, 0.16)",
      defaultCardBg: "linear-gradient(135deg, rgba(59,130,246,0.12), rgba(59,130,246,0.03))",
      defaultBorder: "rgba(59, 130, 246, 0.35)",
      icon: <Cpu className="h-5 w-5" />,
    },
    {
      label: "Running" as const,
      shortLabel: "RUNNING",
      count: summary.running,
      pct: pct(summary.running),
      state: "Running" as LiveState,
      color: "#00c853",
      iconBg: "rgba(0, 200, 83, 0.16)",
      defaultCardBg: "transparent",
      defaultBorder: colors.border,
      icon: <Play className="h-5 w-5 fill-current" />,
    },
    {
      label: "Idle" as const,
      shortLabel: "IDLE",
      count: summary.idle,
      pct: pct(summary.idle),
      state: "Idle" as LiveState,
      color: "#f59e0b",
      iconBg: "rgba(245, 158, 11, 0.16)",
      defaultCardBg: "transparent",
      defaultBorder: colors.border,
      icon: <Pause className="h-5 w-5 fill-current" />,
    },
    {
      label: "Stopped" as const,
      shortLabel: "STOPPED",
      count: summary.stopped,
      pct: pct(summary.stopped),
      state: "Stopped" as LiveState,
      color: "#ef4444",
      iconBg: "rgba(239, 68, 68, 0.16)",
      defaultCardBg: "transparent",
      defaultBorder: colors.border,
      icon: <AlertTriangle className="h-5 w-5" />,
    },
    ...(summary.offline > 0
      ? [
          {
            label: "Offline" as const,
            shortLabel: "OFFLINE",
            count: summary.offline,
            pct: pct(summary.offline),
            state: "Offline" as LiveState,
            color: "#64748b",
            iconBg: "rgba(100, 116, 139, 0.16)",
            defaultCardBg: "transparent",
            defaultBorder: colors.border,
            icon: <WifiOff className="h-5 w-5" />,
          },
        ]
      : []),
  ];

  const pieSlices = [
    { label: "Running" as const, count: summary.running, color: "#00d26a" },
    { label: "Idle" as const, count: summary.idle, color: "#ffca28" },
    { label: "Stopped" as const, count: summary.stopped, color: "#ff2e2e" },
    { label: "Offline" as const, count: summary.offline, color: "#94a3b8" },
  ];

  const stateIcon = (state: LiveState, size = "h-4 w-4") =>
    state === "Running" ? (
      <Play className={`${size} fill-current shrink-0`} />
    ) : state === "Idle" ? (
      <Pause className={`${size} fill-current shrink-0`} />
    ) : state === "Stopped" ? (
      <Power className={`${size} shrink-0`} />
    ) : (
      <WifiOff className={`${size} shrink-0`} />
    );

  const StatusChip = ({ label, active }: { label: string; active: boolean | null }) => (
    <span
      style={{
        fontSize: fonts.xs,
        borderColor: colors.border,
        color: active ? "#00e676" : colors.textMuted,
      }}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-bold"
    >
      <span
        className="h-2 w-2 rounded-full"
        style={{ backgroundColor: active === null ? "#64748b" : active ? "#00e676" : "#ff4d4d" }}
      />
      {label}: {active === null ? "—" : active ? "ON (1)" : "OFF (0)"}
    </span>
  );

  // Clean Donut Chart on the right of KPI row (defaults to Running %, updates dynamically on stat/slice hover)
  const FleetDonutCard = () => {
    const size = 112;
    const strokeWidth = 17;
    const radius = (size - strokeWidth) / 2;
    const circumference = 2 * Math.PI * radius;
    const activeSlices = pieSlices.filter((s) => s.count > 0);
    const hasMultiple = activeSlices.length > 1;
    const gapPx = hasMultiple ? 2.5 : 0;
    let cumulativePercent = 0;

    // Default to Running when nothing is hovered
    const activeKey: HoveredStatKey = hoveredStat ?? "Running";

    const centerDisplay = (() => {
      switch (activeKey) {
        case "Total Machines":
          return {
            pct: summary.total > 0 ? 100 : 0,
            label: "TOTAL",
            color: "#3b82f6",
          };
        case "Idle":
          return {
            pct: pct(summary.idle),
            label: "IDLE",
            color: "#ffca28",
          };
        case "Stopped":
          return {
            pct: pct(summary.stopped),
            label: "STOPPED",
            color: "#ff2e2e",
          };
        case "Offline":
          return {
            pct: pct(summary.offline),
            label: "OFFLINE",
            color: "#94a3b8",
          };
        case "Running":
        default:
          return {
            pct: pct(summary.running),
            label: "RUNNING",
            color: hoveredStat === "Running" ? "#00d26a" : colors.textPrimary,
          };
      }
    })();

    return (
      <div
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
        className="border rounded-2xl px-6 py-4 flex items-center justify-center shrink-0 lg:w-[270px]"
        title={`Running: ${summary.running} (${pct(summary.running)}%) | Idle: ${summary.idle} (${pct(summary.idle)}%) | Stopped: ${summary.stopped} (${pct(summary.stopped)}%) | Offline: ${summary.offline} (${pct(summary.offline)}%)`}
      >
        <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
          <svg width={size} height={size} className="-rotate-90 transform overflow-visible">
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="transparent"
              stroke="rgba(148, 163, 184, 0.15)"
              strokeWidth={strokeWidth}
            />
            {summary.total > 0 &&
              activeSlices.map((slice) => {
                const fraction = slice.count / summary.total;
                const arcLen = Math.max(0, fraction * circumference - gapPx);
                const strokeDasharray = `${arcLen} ${circumference}`;
                const strokeDashoffset = -(cumulativePercent * circumference + gapPx / 2);
                cumulativePercent += fraction;

                const isHighlighted =
                  hoveredStat === null ||
                  hoveredStat === "Total Machines" ||
                  hoveredStat === slice.label;

                return (
                  <circle
                    key={slice.label}
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="transparent"
                    stroke={slice.color}
                    strokeWidth={hoveredStat === slice.label ? strokeWidth + 3 : strokeWidth}
                    strokeDasharray={strokeDasharray}
                    strokeDashoffset={strokeDashoffset}
                    strokeLinecap="butt"
                    opacity={isHighlighted ? 1 : 0.28}
                    onMouseEnter={() => setHoveredStat(slice.label)}
                    onMouseLeave={() => setHoveredStat(null)}
                    className="transition-all duration-300 cursor-pointer"
                  />
                );
              })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-2">
            <span
              style={{ fontSize: fonts.lg, color: centerDisplay.color }}
              className="font-extrabold leading-none transition-colors duration-200"
            >
              {centerDisplay.pct}%
            </span>
            <span
              style={{ fontSize: "9px", color: colors.textMuted }}
              className="font-bold uppercase tracking-wider mt-1 truncate max-w-[68px]"
            >
              {centerDisplay.label}
            </span>
          </div>
        </div>
      </div>
    );
  };

  // Individual Machine Card (Name + Status + Total Running Minutes Today)
  const renderCard = (m: LiveMachine) => {
    const st = getStateStyle(m.state, mode);
    const runMins = toMinutes(m.run_time_s);

    return (
      <button
        key={m.machine_id}
        onClick={() => setSelectedId(m.machine_id)}
        style={{ background: st.cardBg, borderColor: st.border }}
        className="rounded-xl border p-4 flex flex-col justify-between gap-3.5 text-left transition-all hover:scale-[1.02] hover:shadow-lg cursor-pointer focus:outline-none"
      >
        <p
          style={{ fontSize: fonts.base, color: colors.textPrimary }}
          className="font-extrabold truncate w-full"
          title={m.name || `Machine ${m.machine_id}`}
        >
          {m.name || `Machine ${m.machine_id}`}
        </p>

        <div
          style={{
            backgroundColor: st.bannerBg,
            color: st.bannerText,
            boxShadow: st.bannerShadow,
            fontSize: fonts.sm,
          }}
          className="w-full py-1.5 px-3 rounded-lg font-extrabold flex items-center justify-center gap-2"
        >
          {stateIcon(m.state)}
          <span>{m.state}</span>
        </div>

        <div
          style={{ borderColor: colors.border }}
          className="pt-2.5 border-t flex items-center justify-between w-full"
        >
          <span style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-medium flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            Running Today
          </span>
          <span style={{ fontSize: fonts.base, color: colors.textPrimary }} className="font-extrabold">
            {runMins.toLocaleString()}{" "}
            <span style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-semibold">
              mins
            </span>
          </span>
        </div>
      </button>
    );
  };

  if (isLoading && machines.length === 0) {
    return (
      <div style={{ color: colors.textMuted, fontSize: fonts.base }} className="w-full p-12 text-center font-semibold">
        Loading live machine values...
      </div>
    );
  }

  return (
    <div className="w-full space-y-3">
      {/* HEADER */}
      <div
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
        className="border rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3">
          <Cpu style={{ color: colors.accent }} className="h-5 w-5" />
          <div>
            <h1 style={{ fontSize: fonts.xl, color: colors.textPrimary }} className="font-extrabold leading-none">
              Live Machine Status
            </h1>
            <p style={{ fontSize: fonts.xs, color: colors.textMuted }} className="mt-1">
              {generatedAt ? `Last refresh ${generatedAt}` : "—"} • auto-refresh every {POLL_INTERVAL_MS / 1000}s
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div
            style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border }}
            className="inline-flex items-center p-0.5 rounded-xl border"
          >
            {(["card", "table"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setViewMode(v)}
                style={{
                  backgroundColor: viewMode === v ? colors.accent : "transparent",
                  color: viewMode === v ? "#ffffff" : colors.textSecondary,
                  fontSize: fonts.xs,
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition cursor-pointer"
              >
                {v === "card" ? <LayoutGrid className="h-3.5 w-3.5" /> : <TableIcon className="h-3.5 w-3.5" />}
                <span>{v === "card" ? "Cards" : "Table"}</span>
              </button>
            ))}
          </div>
          <button
            onClick={fetchLive}
            disabled={isRefreshing}
            style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border, color: colors.textPrimary, fontSize: fonts.xs }}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border font-bold hover:opacity-85 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span style={{ fontSize: fonts.xs }} className="font-semibold">{errorMsg}</span>
          </div>
          <button onClick={fetchLive} style={{ fontSize: fonts.xs }} className="px-3 py-1 rounded-lg bg-rose-500/20 font-bold hover:bg-rose-500/30 cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {/* TOP OVERVIEW: KPI CONTAINER (LEFT) + DONUT CHART CARD (RIGHT) */}
      <div className="flex flex-col lg:flex-row items-stretch gap-3">
        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="flex-1 border rounded-2xl p-4 flex items-center"
        >
          <div
            className={`w-full grid grid-cols-2 ${
              kpis.length > 4 ? "xl:grid-cols-5" : "sm:grid-cols-4"
            } gap-3`}
          >
            {kpis.map((k) => {
              const st = k.state ? getStateStyle(k.state, mode) : null;
              const isHovered = hoveredStat === k.label;
              return (
                <div
                  key={k.label}
                  onMouseEnter={() => setHoveredStat(k.label)}
                  onMouseLeave={() => setHoveredStat(null)}
                  style={{
                    background: st ? st.cardBg : k.defaultCardBg,
                    borderColor: isHovered ? k.color : st ? st.border : k.defaultBorder,
                  }}
                  className="border rounded-2xl px-4 py-3.5 flex items-center gap-3.5 transition-all duration-200 hover:scale-[1.02] cursor-pointer"
                >
                  <div
                    style={{ backgroundColor: k.iconBg, color: k.color }}
                    className="h-11 w-11 rounded-xl flex items-center justify-center shrink-0"
                  >
                    {k.icon}
                  </div>
                  <div className="min-w-0">
                    <p
                      style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                      className="font-semibold leading-tight truncate"
                    >
                      {k.label}
                    </p>
                    <div className="flex items-baseline gap-2 mt-1">
                      <span
                        style={{ fontSize: fonts["2xl"], color: colors.textPrimary }}
                        className="font-extrabold leading-none"
                      >
                        {k.count}
                      </span>
                      <span
                        style={{ fontSize: fonts.sm, color: k.color }}
                        className="font-extrabold leading-none"
                      >
                        {k.pct}%
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <FleetDonutCard />
      </div>

      {/* SECOND ROW: INDIVIDUAL MACHINES */}
      <section
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
        className="border rounded-2xl p-4"
      >
        {machines.length === 0 ? (
          <div style={{ fontSize: fonts.sm, color: colors.textMuted }} className="p-8 text-center border rounded-xl border-dashed">
            No machines configured in Machine Master yet.
          </div>
        ) : viewMode === "card" ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
            {machines.map(renderCard)}
          </div>
        ) : (
          <div style={{ borderColor: colors.border }} className="border rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead style={{ backgroundColor: colors.bgSecondary }}>
                <tr>
                  {["MACHINE", "STATUS", "RUNNING TODAY (MINS)"].map((h) => (
                    <th key={h} style={{ fontSize: fonts.xs, color: colors.textMuted }} className="py-3 px-4 font-bold uppercase tracking-wider whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {machines.map((m) => {
                  const st = getStateStyle(m.state, mode);
                  return (
                    <tr
                      key={m.machine_id}
                      onClick={() => setSelectedId(m.machine_id)}
                      style={{ borderColor: colors.border }}
                      className="border-t hover:bg-slate-500/10 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p style={{ fontSize: fonts.sm, color: colors.textPrimary }} className="font-extrabold leading-tight">
                          {m.name || `Machine ${m.machine_id}`}
                        </p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          style={{ backgroundColor: st.bannerBg, color: st.bannerText, boxShadow: st.bannerShadow, fontSize: fonts.xs }}
                          className="inline-flex items-center justify-center gap-1.5 min-w-[105px] py-1.5 px-3 rounded-lg font-extrabold"
                        >
                          {stateIcon(m.state)}
                          <span>{m.state}</span>
                        </span>
                      </td>
                      <td style={{ fontSize: fonts.sm, color: colors.textPrimary }} className="py-3 px-4 font-extrabold whitespace-nowrap">
                        {toMinutes(m.run_time_s).toLocaleString()} mins
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* FULL-PAGE GRAPHICAL MACHINE STATUS VIEW ON CLICK */}
      {selected && (() => {
        const st = getStateStyle(selected.state, mode);
        const runMins = toMinutes(selected.run_time_s);
        const idleMins = toMinutes(selected.idle_time_s);
        const onMins = toMinutes(selected.on_time_s);
        const targetMins = Math.max((selected.target_hours || 24) * 60, onMins, 1);

        const runPctBar = Math.min(100, Math.round((runMins / targetMins) * 100));
        const idlePctBar = Math.min(100 - runPctBar, Math.round((idleMins / targetMins) * 100));
        const offPctBar = Math.max(0, 100 - runPctBar - idlePctBar);

        const gaugeSize = 152;
        const gaugeStroke = 15;
        const gaugeRadius = (gaugeSize - gaugeStroke) / 2;
        const gaugeCirc = 2 * Math.PI * gaugeRadius;
        const utilClamped = Math.min(100, Math.max(0, selected.utilization_pct || 0));
        const gaugeOffset = gaugeCirc - (utilClamped / 100) * gaugeCirc;

        // Pair Extra Information parameters into rows of 2 items (4 columns: Param 1 | Val 1 | Param 2 | Val 2)
        const paramEntries = Object.entries(selected.parameters || {});
        const pairedParams: Array<[[string, number | string | null], [string, number | string | null] | null]> = [];
        for (let i = 0; i < paramEntries.length; i += 2) {
          pairedParams.push([paramEntries[i], paramEntries[i + 1] ?? null]);
        }

        return (
          <div
            style={{ backgroundColor: colors.bgPrimary }}
            className="fixed inset-0 z-50 flex flex-col overflow-hidden"
          >
            {/* Full-Page Top Header Bar */}
            <div
              style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
              className="px-6 py-3.5 border-b flex items-center justify-between gap-4 shrink-0"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <button
                  onClick={() => setSelectedId(null)}
                  style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border, color: colors.textPrimary, fontSize: fonts.xs }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border font-bold hover:opacity-80 cursor-pointer shrink-0"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back</span>
                </button>

                <div
                  style={{ backgroundColor: st.bannerBg, color: st.bannerText }}
                  className="p-2.5 rounded-xl shrink-0"
                >
                  {stateIcon(selected.state, "h-5 w-5")}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 style={{ fontSize: fonts.xl, color: colors.textPrimary }} className="font-extrabold leading-none truncate">
                      {selected.name || `Machine ${selected.machine_id}`}
                    </h2>
                    <span
                      style={{ backgroundColor: st.bannerBg, color: st.bannerText, fontSize: fonts.xs }}
                      className="px-2.5 py-0.5 rounded-md font-extrabold uppercase"
                    >
                      {selected.state}
                    </span>
                  </div>
                  <p style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-mono mt-1">
                    ID {selected.machine_id} • Tag {selected.tag_no ?? "—"} • Updated {formatAge(selected.data_age_seconds)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  onClick={fetchLive}
                  disabled={isRefreshing}
                  style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border, color: colors.textPrimary, fontSize: fonts.xs }}
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border font-bold hover:opacity-85 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
                <button
                  onClick={() => setSelectedId(null)}
                  style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border, color: colors.textPrimary }}
                  className="p-2 rounded-xl border hover:opacity-80 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Full-Page Body: Left Graphical Status | Right Extra Information (2-Column Table) */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <div className="max-w-[1600px] mx-auto grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                {/* LEFT SIDE: GRAPHICAL STATUS & METRICS (6 Cols) */}
                <div className="xl:col-span-6 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    {/* Radial Utilization Gauge */}
                    <div
                      style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
                      className="md:col-span-5 border rounded-2xl p-5 flex flex-col items-center justify-center text-center"
                    >
                      <p style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-bold uppercase tracking-wider mb-3">
                        Run / On Efficiency
                      </p>
                      <div className="relative flex items-center justify-center" style={{ width: gaugeSize, height: gaugeSize }}>
                        <svg width={gaugeSize} height={gaugeSize} className="-rotate-90 transform">
                          <circle
                            cx={gaugeSize / 2}
                            cy={gaugeSize / 2}
                            r={gaugeRadius}
                            fill="transparent"
                            stroke="rgba(148, 163, 184, 0.15)"
                            strokeWidth={gaugeStroke}
                          />
                          <circle
                            cx={gaugeSize / 2}
                            cy={gaugeSize / 2}
                            r={gaugeRadius}
                            fill="transparent"
                            stroke={st.barColor}
                            strokeWidth={gaugeStroke}
                            strokeDasharray={gaugeCirc}
                            strokeDashoffset={gaugeOffset}
                            strokeLinecap="round"
                            className="transition-all duration-500"
                          />
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span style={{ fontSize: fonts["2xl"], color: st.pctText }} className="font-extrabold leading-none">
                            {utilClamped}%
                          </span>
                          <span style={{ fontSize: "11px", color: colors.textMuted }} className="font-semibold mt-1">
                            Utilization
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Graphical Stacked Bar & Signal States */}
                    <div
                      style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
                      className="md:col-span-7 border rounded-2xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-center justify-between mb-2.5">
                          <span style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-bold uppercase tracking-wider flex items-center gap-1.5">
                            <Activity className="h-3.5 w-3.5" />
                            Today&apos;s Time Distribution
                          </span>
                          <span style={{ fontSize: fonts.xs, color: colors.textSecondary }} className="font-bold">
                            Target: {selected.target_hours || 24}h
                          </span>
                        </div>

                        <div className="h-4 w-full rounded-full bg-slate-700/30 overflow-hidden flex">
                          <div
                            style={{ width: `${runPctBar}%`, backgroundColor: "#00e676" }}
                            title={`Running: ${runMins} mins`}
                            className="h-full transition-all duration-500"
                          />
                          <div
                            style={{ width: `${idlePctBar}%`, backgroundColor: "#ffca28" }}
                            title={`Idle: ${idleMins} mins`}
                            className="h-full transition-all duration-500"
                          />
                          <div
                            style={{ width: `${offPctBar}%`, backgroundColor: "rgba(148, 163, 184, 0.2)" }}
                            title="Remaining / Off"
                            className="h-full transition-all duration-500"
                          />
                        </div>

                        <div className="grid grid-cols-3 gap-2 mt-3.5">
                          <div className="flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-full bg-[#00e676] shrink-0" />
                            <div>
                              <p style={{ fontSize: "11px", color: colors.textMuted }}>Running</p>
                              <p style={{ fontSize: fonts.xs, color: colors.textPrimary }} className="font-extrabold">
                                {runMins} mins
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-full bg-[#ffca28] shrink-0" />
                            <div>
                              <p style={{ fontSize: "11px", color: colors.textMuted }}>Idle</p>
                              <p style={{ fontSize: fonts.xs, color: colors.textPrimary }} className="font-extrabold">
                                {idleMins} mins
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-full bg-slate-400/50 shrink-0" />
                            <div>
                              <p style={{ fontSize: "11px", color: colors.textMuted }}>Total ON</p>
                              <p style={{ fontSize: fonts.xs, color: colors.textPrimary }} className="font-extrabold">
                                {onMins} mins
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div style={{ borderColor: colors.border }} className="pt-3 border-t flex items-center justify-between flex-wrap gap-2">
                        <span style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-semibold">
                          Live Signals:
                        </span>
                        <div className="flex items-center gap-2">
                          <StatusChip label="POWER" active={selected.is_on} />
                          <StatusChip label="CYCLE" active={selected.is_running} />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Metric Summary Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      { label: "Run Time", value: `${runMins} mins`, sub: formatDuration(selected.run_time_s), accent: "#00e676" },
                      { label: "Idle Time", value: `${idleMins} mins`, sub: formatDuration(selected.idle_time_s), accent: "#ffca28" },
                      { label: "Power On Count", value: formatCount(selected.on_count), sub: "Cycles today", accent: "#3b82f6" },
                      { label: "Run Count", value: formatCount(selected.run_count), sub: "Starts today", accent: colors.accent },
                    ].map((item) => (
                      <div
                        key={item.label}
                        style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
                        className="border rounded-2xl p-4"
                      >
                        <p style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-semibold">
                          {item.label}
                        </p>
                        <p style={{ fontSize: fonts.xl, color: item.accent }} className="font-extrabold mt-1.5">
                          {item.value}
                        </p>
                        <p style={{ fontSize: "11px", color: colors.textSecondary }} className="mt-1">
                          {item.sub}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* RIGHT SIDE: EXTRA INFORMATION (TWO-POINT / 2-COLUMN TABLE) (6 Cols) */}
                <div
                  style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
                  className="xl:col-span-6 border rounded-2xl overflow-hidden"
                >
                  <div
                    style={{ backgroundColor: colors.bgSecondary, borderColor: colors.border }}
                    className="px-5 py-3.5 border-b flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2">
                      <Info style={{ color: colors.accent }} className="h-4 w-4" />
                      <h3 style={{ fontSize: fonts.sm, color: colors.textPrimary }} className="font-extrabold uppercase tracking-wider">
                        Extra Information
                      </h3>
                    </div>
                    <span style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-semibold">
                      {paramEntries.length} items
                    </span>
                  </div>

                  <div className="p-4">
                    {!selected.json_found ? (
                      <p style={{ fontSize: fonts.sm }} className="px-3 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 font-semibold">
                        Source data for Tag {selected.tag_no ?? "—"} was not found.
                      </p>
                    ) : pairedParams.length === 0 ? (
                      <p style={{ fontSize: fonts.sm, color: colors.textMuted }} className="py-6 text-center">
                        No extra information available for this machine.
                      </p>
                    ) : (
                      <div style={{ borderColor: colors.border }} className="border rounded-xl overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead style={{ backgroundColor: colors.bgSecondary }}>
                            <tr>
                              <th style={{ fontSize: fonts.xs, color: colors.textMuted }} className="py-2.5 px-3 font-bold uppercase">
                                Parameter
                              </th>
                              <th
                                style={{ fontSize: fonts.xs, color: colors.textMuted, borderColor: colors.border }}
                                className="py-2.5 px-3 font-bold uppercase border-r"
                              >
                                Value
                              </th>
                              <th style={{ fontSize: fonts.xs, color: colors.textMuted }} className="py-2.5 px-3 font-bold uppercase">
                                Parameter
                              </th>
                              <th style={{ fontSize: fonts.xs, color: colors.textMuted }} className="py-2.5 px-3 font-bold uppercase">
                                Value
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {pairedParams.map(([first, second], idx) => (
                              <tr key={idx} style={{ borderColor: colors.border }} className="border-t hover:bg-slate-500/5">
                                {/* Point 1 */}
                                <td style={{ fontSize: fonts.xs, color: colors.accent }} className="py-2.5 px-3 font-mono font-bold whitespace-nowrap">
                                  {first[0]}
                                </td>
                                <td
                                  style={{ fontSize: fonts.xs, color: colors.textPrimary, borderColor: colors.border }}
                                  className="py-2.5 px-3 font-mono font-extrabold border-r whitespace-nowrap"
                                >
                                  {first[1] === null ? "—" : String(first[1])}
                                </td>

                                {/* Point 2 */}
                                {second ? (
                                  <>
                                    <td style={{ fontSize: fonts.xs, color: colors.accent }} className="py-2.5 px-3 font-mono font-bold whitespace-nowrap">
                                      {second[0]}
                                    </td>
                                    <td style={{ fontSize: fonts.xs, color: colors.textPrimary }} className="py-2.5 px-3 font-mono font-extrabold whitespace-nowrap">
                                      {second[1] === null ? "—" : String(second[1])}
                                    </td>
                                  </>
                                ) : (
                                  <>
                                    <td className="py-2.5 px-3" />
                                    <td className="py-2.5 px-3" />
                                  </>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}