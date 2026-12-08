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

  const kpis = [
    { label: "Total Machines", count: summary.total, pct: 100, state: null as LiveState | null, color: "#3b82f6", icon: <Cpu className="h-5 w-5" /> },
    { label: "Running", count: summary.running, pct: pct(summary.running), state: "Running" as LiveState, color: "#00e676", icon: <Play className="h-5 w-5 fill-current" /> },
    { label: "Idle (ON, not running)", count: summary.idle, pct: pct(summary.idle), state: "Idle" as LiveState, color: "#ffca28", icon: <Pause className="h-5 w-5 fill-current" /> },
    { label: "Stopped (OFF)", count: summary.stopped, pct: pct(summary.stopped), state: "Stopped" as LiveState, color: "#ff4d4d", icon: <Power className="h-5 w-5" /> },
    { label: "Offline (no data)", count: summary.offline, pct: pct(summary.offline), state: "Offline" as LiveState, color: "#94a3b8", icon: <WifiOff className="h-5 w-5" /> },
  ];

  const stateIcon = (state: LiveState) =>
    state === "Running" ? (
      <Play className="h-4 w-4 fill-current shrink-0" />
    ) : state === "Idle" ? (
      <Pause className="h-4 w-4 fill-current shrink-0" />
    ) : state === "Stopped" ? (
      <Power className="h-4 w-4 shrink-0" />
    ) : (
      <WifiOff className="h-4 w-4 shrink-0" />
    );

  const StatusChip = ({ label, active }: { label: string; active: boolean | null }) => (
    <span
      style={{
        fontSize: fonts.xs,
        borderColor: colors.border,
        color: active ? "#00e676" : colors.textMuted,
      }}
      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border font-bold"
    >
      <span
        className="h-2 w-2 rounded-full"
        style={{ backgroundColor: active === null ? "#64748b" : active ? "#00e676" : "#ff4d4d" }}
      />
      {label} {active === null ? "—" : active ? "1" : "0"}
    </span>
  );

  const Metric = ({ label, value }: { label: string; value: string }) => (
    <div className="text-left">
      <p style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-medium leading-none">
        {label}
      </p>
      <p style={{ fontSize: fonts.base, color: colors.textPrimary }} className="font-extrabold mt-1 leading-tight">
        {value}
      </p>
    </div>
  );

  const renderCard = (m: LiveMachine) => {
    const st = getStateStyle(m.state, mode);
    return (
      <button
        key={m.machine_id}
        onClick={() => setSelectedId(m.machine_id)}
        style={{ background: st.cardBg, borderColor: st.border }}
        className="rounded-xl border p-3 flex flex-col gap-2.5 text-left transition-all hover:scale-[1.015] cursor-pointer focus:outline-none"
      >
        <div className="min-w-0">
          <p style={{ fontSize: fonts.base, color: colors.textPrimary }} className="font-extrabold truncate">
            {m.name || `Machine ${m.machine_id}`}
          </p>
          <p style={{ fontSize: "12px", color: colors.textMuted }} className="font-mono uppercase truncate">
            ID {m.machine_id} • Tag {m.tag_no ?? "—"} • {m.prefix}
          </p>
        </div>

        <div
          style={{ backgroundColor: st.bannerBg, color: st.bannerText, boxShadow: st.bannerShadow, fontSize: fonts.sm }}
          className="w-full py-1 px-3 rounded-lg font-extrabold flex items-center justify-center gap-2"
        >
          {stateIcon(m.state)}
          <span>{m.state}</span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <StatusChip label="ON" active={m.is_on} />
          <StatusChip label="RUN" active={m.is_running} />
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          <Metric label="On time (today)" value={formatDuration(m.on_time_s)} />
          <Metric label="Run time (today)" value={formatDuration(m.run_time_s)} />
          <Metric label="On count" value={formatCount(m.on_count)} />
          <Metric label="Run count" value={formatCount(m.run_count)} />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <span style={{ fontSize: fonts.xs, color: colors.textMuted }}>Run / On</span>
            <span style={{ fontSize: fonts.xs, color: st.pctText }} className="font-extrabold">
              {m.utilization_pct}%
            </span>
          </div>
          <div className="h-2 rounded-sm bg-slate-700/40 overflow-hidden">
            <div
              style={{ width: `${m.utilization_pct}%`, backgroundColor: st.barColor }}
              className="h-full rounded-sm transition-all duration-300"
            />
          </div>
        </div>

        <p style={{ fontSize: "11px", color: colors.textMuted }}>
          Updated {formatAge(m.data_age_seconds)}
        </p>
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

      {/* KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {kpis.map((k) => {
          const st = k.state ? getStateStyle(k.state, mode) : null;
          return (
            <div
              key={k.label}
              style={{ background: st ? st.cardBg : colors.bgCard, borderColor: st ? st.border : colors.border }}
              className="border rounded-xl px-3.5 py-2.5 flex items-center gap-3"
            >
              <div style={{ color: k.color }} className="shrink-0">{k.icon}</div>
              <div className="min-w-0">
                <p style={{ fontSize: fonts.xs, color: colors.textSecondary }} className="font-medium leading-none truncate">
                  {k.label}
                </p>
                <div className="flex items-baseline gap-2 mt-1">
                  <p style={{ fontSize: fonts["2xl"], color: colors.textPrimary }} className="font-extrabold leading-none">
                    {k.count}
                  </p>
                  <span style={{ fontSize: fonts.sm, color: k.color }} className="font-bold">{k.pct}%</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* MACHINES */}
      <section
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
        className="border rounded-2xl p-4"
      >
        {machines.length === 0 ? (
          <div style={{ fontSize: fonts.sm, color: colors.textMuted }} className="p-8 text-center border rounded-xl border-dashed">
            No machines configured in Machine Master yet.
          </div>
        ) : viewMode === "card" ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
            {machines.map(renderCard)}
          </div>
        ) : (
          <div style={{ borderColor: colors.border }} className="border rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead style={{ backgroundColor: colors.bgSecondary }}>
                <tr>
                  {["MACHINE", "STATE", "ON", "RUN", "ON TIME", "RUN TIME", "IDLE TIME", "RUN / ON", "ON COUNT", "RUN COUNT", "UPDATED"].map((h) => (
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
                        <p style={{ fontSize: "11px", color: colors.textMuted }} className="font-mono">
                          ID {m.machine_id} • {m.prefix}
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
                      <td className="py-3 px-4"><StatusChip label="ON" active={m.is_on} /></td>
                      <td className="py-3 px-4"><StatusChip label="RUN" active={m.is_running} /></td>
                      {[formatDuration(m.on_time_s), formatDuration(m.run_time_s), formatDuration(m.idle_time_s)].map((v, i) => (
                        <td key={i} style={{ fontSize: fonts.sm, color: colors.textPrimary }} className="py-3 px-4 font-bold whitespace-nowrap">
                          {v}
                        </td>
                      ))}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2 min-w-[130px]">
                          <div className="flex-1 h-2.5 rounded-sm bg-slate-700/40 overflow-hidden">
                            <div style={{ width: `${m.utilization_pct}%`, backgroundColor: st.barColor }} className="h-full rounded-sm" />
                          </div>
                          <span style={{ fontSize: fonts.sm, color: st.pctText }} className="font-extrabold w-12 text-right">
                            {m.utilization_pct}%
                          </span>
                        </div>
                      </td>
                      <td style={{ fontSize: fonts.sm, color: colors.textPrimary }} className="py-3 px-4 font-bold">{formatCount(m.on_count)}</td>
                      <td style={{ fontSize: fonts.sm, color: colors.textPrimary }} className="py-3 px-4 font-bold">{formatCount(m.run_count)}</td>
                      <td style={{ fontSize: fonts.xs, color: colors.textMuted }} className="py-3 px-4 whitespace-nowrap">
                        {formatAge(m.data_age_seconds)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* DETAIL MODAL: every <prefix>_ value from the JSON */}
      {selected && (
        <div
          onClick={() => setSelectedId(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
            className="w-full max-w-2xl max-h-[85vh] border rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          >
            <div style={{ borderColor: colors.border }} className="px-6 py-4 border-b flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 style={{ fontSize: fonts.lg, color: colors.textPrimary }} className="font-extrabold leading-none">
                  {selected.name || `Machine ${selected.machine_id}`}
                </h2>
                <p style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-mono mt-1">
                  S1N{selected.tag_no}.json • prefix {selected.prefix}_ • {selected.state}
                  {selected.source_status ? ` • source: ${selected.source_status}` : ""}
                </p>
              </div>
              <button
                onClick={() => setSelectedId(null)}
                style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border, color: colors.textPrimary }}
                className="p-2 rounded-xl border hover:opacity-80 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto">
              {!selected.json_found ? (
                <p style={{ fontSize: fonts.sm }} className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400 font-semibold">
                  Source file for Tag {selected.tag_no ?? "—"} was not found.
                </p>
              ) : Object.keys(selected.parameters).length === 0 ? (
                <p style={{ fontSize: fonts.sm, color: colors.textMuted }}>
                  No parameters starting with {selected.prefix}_ in the file.
                </p>
              ) : (
                <div style={{ borderColor: colors.border }} className="border rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead style={{ backgroundColor: colors.bgSecondary }}>
                      <tr>
                        <th style={{ fontSize: fonts.xs, color: colors.textMuted }} className="py-2.5 px-4 font-bold uppercase">Parameter</th>
                        <th style={{ fontSize: fonts.xs, color: colors.textMuted }} className="py-2.5 px-4 font-bold uppercase">Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(selected.parameters).map(([key, value]) => (
                        <tr key={key} style={{ borderColor: colors.border }} className="border-t">
                          <td style={{ fontSize: fonts.sm, color: colors.accent }} className="py-2.5 px-4 font-mono font-bold">
                            {selected.prefix}_{key}
                          </td>
                          <td style={{ fontSize: fonts.sm, color: colors.textPrimary }} className="py-2.5 px-4 font-mono font-bold">
                            {value === null ? "—" : String(value)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}