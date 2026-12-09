"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  Gauge,
  Search,
  RefreshCw,
  Play,
  Pause,
  Power,
  WifiOff,
  Clock,
  Activity,
  Hourglass,
  Calendar,
  AlertTriangle,
  ChevronDown,
  Check,
} from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";
import {
  LiveState,
  formatAge,
  formatDuration,
  getStateStyle,
} from "@/utils/machineFormat";

interface MachineOption {
  machine_id: number;
  tag_no: number | null;
  name: string;
  prefix: string;
}

interface ShiftItem {
  shift_type: number;
  name: string;
  scheduled_min: number | null;
  uptime_min: number;
  runtime_min: number;
  idle_min: number;
  non_running_min: number;
  efficiency_pct: number;
}

interface MeterDashboardResponse {
  date: string;
  daywise_error: string | null;
  machines: MachineOption[];
  machine: {
    machine_id: number;
    tag_no: number | null;
    name: string;
    prefix: string;
    state: LiveState;
    online: boolean;
    is_on: boolean | null;
    is_running: boolean | null;
    extracted_at: string | null;
    data_age_seconds: number | null;
    on_count: number | null;
    run_count: number | null;
  };
  day_config: {
    shift_name: string;
    configured: boolean;
    scheduled_min: number;
    source: "optimizer" | "live" | "none";
  };
  today: {
    scheduled_min: number;
    uptime_min: number;
    uptime_pct: number;
    runtime_min: number;
    runtime_pct: number;
    total_idle_min: number;
    total_idle_pct: number;
    powered_idle_min: number;
    stopped_min: number;
  };
  month: {
    month_label: string;
    from_date: string;
    to_date: string;
    days_elapsed: number;
    days_with_data: number;
    scheduled_min: number;
    uptime_min: number;
    runtime_min: number;
    runtime_pct: number;
  };
  shifts: ShiftItem[];
}

type PieSliceKey = "Running" | "Idle" | "Stopped" | null;

const API_URL = `${BASE_URL}/api/machine-meter`;
const POLL_INTERVAL_MS = 10000;

export default function MeterWisePage() {
  const { fonts, colors, mode } = useTheme();
  const { accessToken } = useAuth();

  const [machines, setMachines] = useState<MachineOption[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [data, setData] = useState<MeterDashboardResponse | null>(null);

  // Searchable Meter Selector state
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [dropdownOpen, setDropdownOpen] = useState<boolean>(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  // Pie hover state
  const [hoveredSlice, setHoveredSlice] = useState<PieSliceKey>(null);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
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

  // Close searchable dropdown when clicking outside
  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const fetchMeterData = useCallback(
    async (targetId?: number | null) => {
      if (isFetchingRef.current) return;
      isFetchingRef.current = true;
      if (isFirstLoad.current) setIsLoading(true);
      else setIsRefreshing(true);

      try {
        const idToLoad = targetId !== undefined ? targetId : selectedId;
        const query = idToLoad !== null ? `?machine_id=${idToLoad}` : "";
        const res = await fetch(`${API_URL}${query}`, {
          method: "GET",
          headers: authHeaders(),
          credentials: "include",
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.detail || "Failed to load meter details.");
        }

        setData(json);
        if (Array.isArray(json.machines)) {
          setMachines(json.machines);
        }
        // Automatically lock onto the first meter on initial load
        if (idToLoad === null && json.machine?.machine_id) {
          setSelectedId(json.machine.machine_id);
        }
        setErrorMsg(null);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Error loading meter data.");
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
        isFirstLoad.current = false;
        isFetchingRef.current = false;
      }
    },
    [selectedId, authHeaders]
  );

  // Initial load & live 10s auto-refresh
  useEffect(() => {
    fetchMeterData(selectedId);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchMeterData(selectedId);
      }
    }, POLL_INTERVAL_MS);

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        fetchMeterData(selectedId);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [selectedId, fetchMeterData]);

  const filteredMachines = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return machines;
    return machines.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.prefix.toLowerCase().includes(q) ||
        String(m.machine_id).includes(q) ||
        (m.tag_no !== null && String(m.tag_no).includes(q))
    );
  }, [machines, searchTerm]);

  const handleSelectMeter = (id: number) => {
    setSelectedId(id);
    setDropdownOpen(false);
    setSearchTerm("");
    setHoveredSlice(null);
  };

  const roundMin = (val: number) => Math.round(val || 0);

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

  // Reusable 0% -> current% progress line for stat cards
  const StatProgressLine = ({
    pct,
    barColor,
  }: {
    pct: number;
    barColor: string;
  }) => {
    const clamped = Math.min(100, Math.max(0, pct || 0));
    return (
      <div className="pt-2.5 space-y-1">
        <div className="h-1.5 w-full rounded-full bg-slate-700/35 overflow-hidden">
          <div
            style={{ width: `${clamped}%`, backgroundColor: barColor }}
            className="h-full rounded-full transition-all duration-500"
          />
        </div>
        <div
          style={{ fontSize: "10px", color: colors.textMuted }}
          className="flex items-center justify-between font-bold"
        >
          <span>0%</span>
          <span style={{ color: barColor }}>{clamped}%</span>
        </div>
      </div>
    );
  };

  // Left Bottom Pie Chart: Total Time for Today (Running / Idle / Stopped)
  const TodayTimePieCard = () => {
    if (!data) return null;
    const { today, day_config } = data;
    const totalDayMin = Math.max(today.scheduled_min, 1);

    const runMin = roundMin(today.runtime_min);
    const idleMin = roundMin(today.powered_idle_min);
    const stoppedMin = roundMin(today.stopped_min);

    const runPct = Number(((today.runtime_min / totalDayMin) * 100).toFixed(1));
    const idlePct = Number(((today.powered_idle_min / totalDayMin) * 100).toFixed(1));
    const stoppedPct = Number(
      Math.max(0, 100 - runPct - idlePct).toFixed(1)
    );

    const slices = [
      {
        key: "Running" as const,
        label: "Running",
        mins: runMin,
        pct: runPct,
        color: "#00d26a",
      },
      {
        key: "Idle" as const,
        label: "Idle",
        mins: idleMin,
        pct: idlePct,
        color: "#ffca28",
      },
      {
        key: "Stopped" as const,
        label: "Stopped",
        mins: stoppedMin,
        pct: stoppedPct,
        color: "#ef4444",
      },
    ];

    const size = 186;
    const strokeWidth = 26;
    const radius = (size - strokeWidth) / 2;
    const circumference = 2 * Math.PI * radius;
    const activeSlices = slices.filter((s) => s.mins > 0);
    const gapPx = activeSlices.length > 1 ? 2.5 : 0;
    let cumulative = 0;

    const focused = slices.find((s) => s.key === hoveredSlice);

    return (
      <div
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
        className="border rounded-2xl overflow-hidden flex flex-col justify-between h-full"
      >
        {/* Header */}
        <div
          style={{ backgroundColor: colors.bgSecondary, borderColor: colors.border }}
          className="px-5 py-3.5 border-b flex items-center justify-between gap-2"
        >
          <h2
            style={{ fontSize: fonts.sm, color: colors.textPrimary }}
            className="font-extrabold uppercase tracking-wider"
          >
            TODAY&apos;S TIME DISTRIBUTION
          </h2>
          <span
            style={{ fontSize: fonts.xs, color: colors.textMuted }}
            className="font-semibold"
          >
            {day_config.shift_name}: {roundMin(today.scheduled_min).toLocaleString()} mins
          </span>
        </div>

        {/* Donut / Pie Graphic */}
        <div className="p-5 flex flex-col items-center justify-center gap-5 flex-1">
          <div
            className="relative flex items-center justify-center"
            style={{ width: size, height: size }}
          >
            <svg width={size} height={size} className="-rotate-90 transform overflow-visible">
              <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="transparent"
                stroke="rgba(148, 163, 184, 0.15)"
                strokeWidth={strokeWidth}
              />
              {activeSlices.map((slice) => {
                const fraction = slice.mins / totalDayMin;
                const arcLen = Math.max(0, fraction * circumference - gapPx);
                const strokeDasharray = `${arcLen} ${circumference}`;
                const strokeDashoffset = -(cumulative * circumference + gapPx / 2);
                cumulative += fraction;

                const isHighlighted =
                  hoveredSlice === null || hoveredSlice === slice.key;

                return (
                  <circle
                    key={slice.key}
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="transparent"
                    stroke={slice.color}
                    strokeWidth={hoveredSlice === slice.key ? strokeWidth + 4 : strokeWidth}
                    strokeDasharray={strokeDasharray}
                    strokeDashoffset={strokeDashoffset}
                    strokeLinecap="butt"
                    opacity={isHighlighted ? 1 : 0.28}
                    onMouseEnter={() => setHoveredSlice(slice.key)}
                    onMouseLeave={() => setHoveredSlice(null)}
                    className="transition-all duration-300 cursor-pointer"
                  />
                );
              })}
            </svg>

            {/* Center Label */}
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
              {focused ? (
                <>
                  <span
                    style={{ fontSize: fonts.xl, color: focused.color }}
                    className="font-extrabold leading-none"
                  >
                    {focused.pct}%
                  </span>
                  <span
                    style={{ fontSize: "11px", color: colors.textPrimary }}
                    className="font-extrabold uppercase mt-1"
                  >
                    {focused.label}
                  </span>
                  <span
                    style={{ fontSize: "10px", color: colors.textMuted }}
                    className="font-mono mt-0.5"
                  >
                    {focused.mins.toLocaleString()} mins
                  </span>
                </>
              ) : (
                <>
                  <span
                    style={{ fontSize: fonts.xl, color: colors.textPrimary }}
                    className="font-extrabold leading-none"
                  >
                    {roundMin(today.scheduled_min).toLocaleString()}
                  </span>
                  <span
                    style={{ fontSize: "10px", color: colors.textMuted }}
                    className="font-bold uppercase tracking-wider mt-1"
                  >
                    TOTAL MINS
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Interactive Legend Breakdown */}
          <div className="w-full grid grid-cols-3 gap-2.5">
            {slices.map((s) => {
              const active = hoveredSlice === s.key;
              return (
                <div
                  key={s.key}
                  onMouseEnter={() => setHoveredSlice(s.key)}
                  onMouseLeave={() => setHoveredSlice(null)}
                  style={{
                    backgroundColor: colors.bgPrimary,
                    borderColor: active ? s.color : colors.border,
                  }}
                  className="border rounded-xl p-2.5 transition-all cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: s.color }}
                      />
                      <span
                        style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                        className="font-bold"
                      >
                        {s.label}
                      </span>
                    </span>
                    <span
                      style={{ fontSize: fonts.xs, color: s.color }}
                      className="font-extrabold"
                    >
                      {s.pct}%
                    </span>
                  </div>
                  <p
                    style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                    className="font-extrabold font-mono mt-1"
                  >
                    {s.mins.toLocaleString()}{" "}
                    <span
                      style={{ fontSize: "10px", color: colors.textMuted }}
                      className="font-sans font-semibold"
                    >
                      mins
                    </span>
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  if (isLoading && !data) {
    return (
      <div
        style={{ color: colors.textMuted, fontSize: fonts.base }}
        className="w-full p-12 text-center font-semibold"
      >
        Loading meter dashboard...
      </div>
    );
  }

  const machine = data?.machine;
  const today = data?.today;
  const month = data?.month;
  const dayConfig = data?.day_config;
  const shifts = data?.shifts || [];
  const stateStyle = getStateStyle(machine?.state || "Offline", mode);

  return (
    <div className="w-full space-y-3">
      {/* TOP BAR: TITLE + SEARCHABLE METER SELECTOR + REFRESH */}
      <div
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
        className="border rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        {/* Page Title & Selected Meter Metadata */}
        <div className="flex items-center gap-3 min-w-0">
          <div
            style={{ backgroundColor: `${colors.accent}20`, color: colors.accent }}
            className="p-2 rounded-xl shrink-0"
          >
            <Gauge className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1
                style={{ fontSize: fonts.xl, color: colors.textPrimary }}
                className="font-extrabold leading-none"
              >
                Meter-Wise Monitoring
              </h1>
              {machine && (
                <span
                  style={{
                    backgroundColor: `${colors.accent}18`,
                    color: colors.accent,
                    fontSize: fonts.xs,
                  }}
                  className="px-2.5 py-0.5 rounded-md font-extrabold"
                >
                  {machine.name} ({machine.prefix})
                </span>
              )}
            </div>
            
          </div>
        </div>

        {/* Searchable Meter Dropdown + Refresh */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div ref={dropdownRef} className="relative min-w-[270px] sm:min-w-[310px]">
            <button
              type="button"
              onClick={() => setDropdownOpen((o) => !o)}
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: dropdownOpen ? colors.accent : colors.border,
                color: colors.textPrimary,
                fontSize: fonts.xs,
              }}
              className="w-full px-3.5 py-2 rounded-xl border font-bold flex items-center justify-between gap-2 cursor-pointer"
            >
              <span className="flex items-center gap-2 truncate">
                <Search style={{ color: colors.textMuted }} className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {machine
                    ? `${machine.name} (ID ${machine.machine_id} • ${machine.prefix})`
                    : "Select Meter..."}
                </span>
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 opacity-70" />
            </button>

            {dropdownOpen && (
              <div
                style={{
                  backgroundColor: colors.bgCard,
                  borderColor: colors.border,
                }}
                className="absolute right-0 mt-1.5 w-full rounded-xl border shadow-2xl z-40 overflow-hidden"
              >
                <div
                  style={{ borderColor: colors.border }}
                  className="p-2 border-b relative"
                >
                  <Search
                    style={{ color: colors.textMuted }}
                    className="h-3.5 w-3.5 absolute left-4 top-1/2 -translate-y-1/2"
                  />
                  <input
                    type="text"
                    autoFocus
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search meter by name, prefix, or ID..."
                    style={{
                      backgroundColor: colors.bgPrimary,
                      borderColor: colors.border,
                      color: colors.textPrimary,
                      fontSize: fonts.xs,
                    }}
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border outline-none"
                  />
                </div>

                <div className="max-h-64 overflow-y-auto p-1.5 space-y-1">
                  {filteredMachines.length === 0 ? (
                    <div
                      style={{ fontSize: fonts.xs, color: colors.textMuted }}
                      className="py-4 text-center"
                    >
                      No matching meter found.
                    </div>
                  ) : (
                    filteredMachines.map((m) => {
                      const isCurrent = m.machine_id === selectedId;
                      return (
                        <button
                          key={m.machine_id}
                          type="button"
                          onClick={() => handleSelectMeter(m.machine_id)}
                          style={{
                            backgroundColor: isCurrent
                              ? `${colors.accent}20`
                              : "transparent",
                            color: isCurrent ? colors.accent : colors.textPrimary,
                            fontSize: fonts.xs,
                          }}
                          className="w-full px-3 py-2 rounded-lg text-left font-bold flex items-center justify-between gap-2 hover:bg-slate-500/10 cursor-pointer"
                        >
                          <div className="truncate">
                            <span>{m.name || `Machine ${m.machine_id}`}</span>
                            <span
                              style={{ color: colors.textMuted }}
                              className="ml-2 font-mono text-[11px]"
                            >
                              #{m.machine_id} • {m.prefix}
                            </span>
                          </div>
                          {isCurrent && <Check className="h-3.5 w-3.5 shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => fetchMeterData(selectedId)}
            disabled={isRefreshing}
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
              color: colors.textPrimary,
              fontSize: fonts.xs,
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border font-bold hover:opacity-85 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* WARNINGS / ERRORS */}
      {errorMsg && (
        <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span style={{ fontSize: fonts.xs }} className="font-semibold">
              {errorMsg}
            </span>
          </div>
          <button
            onClick={() => fetchMeterData(selectedId)}
            style={{ fontSize: fonts.xs }}
            className="px-3 py-1 rounded-lg bg-rose-500/20 font-bold hover:bg-rose-500/30 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {dayConfig && !dayConfig.configured && (
        <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-400 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span style={{ fontSize: fonts.xs }} className="font-semibold">
            &quot;Day Overall&quot; is not configured in Shift Details yet — defaulting to{" "}
            {roundMin(dayConfig.scheduled_min)} mins (24h).
          </span>
        </div>
      )}

      {/* TOP 5 KPI STAT CARDS */}
      {machine && today && month && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* 1. LIVE STATUS CARD */}
          <div
            style={{
              background: stateStyle.cardBg,
              borderColor: stateStyle.border,
            }}
            className="border rounded-2xl p-4 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <span
                style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                className="font-bold uppercase tracking-wider"
              >
                Status
              </span>
              <span
                style={{
                  backgroundColor: stateStyle.bannerBg,
                  color: stateStyle.bannerText,
                }}
                className="p-1.5 rounded-lg"
              >
                {stateIcon(machine.state, "h-4 w-4")}
              </span>
            </div>

            <div className="my-2">
              <div
                style={{
                  backgroundColor: stateStyle.bannerBg,
                  color: stateStyle.bannerText,
                  boxShadow: stateStyle.bannerShadow,
                  fontSize: fonts.base,
                }}
                className="w-full py-1.5 px-3 rounded-lg font-extrabold flex items-center justify-center gap-2"
              >
                {stateIcon(machine.state, "h-4 w-4")}
                <span>{machine.state}</span>
              </div>
            </div>

            <div
              style={{ fontSize: "14px", color: colors.textMuted }}
              className="flex items-center justify-between font-semibold pt-1"
            >
              <span>
                Power:{" "}
                <strong style={{ color: machine.is_on ? "#00e676" : colors.textSecondary }}>
                  {machine.is_on === null ? "—" : machine.is_on ? "ON" : "OFF"}
                </strong>
              </span>
              <span>
                Cycle:{" "}
                <strong
                  style={{ color: machine.is_running ? "#00e676" : colors.textSecondary }}
                >
                  {machine.is_running === null
                    ? "—"
                    : machine.is_running
                    ? "RUN"
                    : "IDLE"}
                </strong>
              </span>
            </div>
          </div>

          {/* 2. TOTAL UPTIME TODAY */}
          <div
            style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
            className="border rounded-2xl p-4 flex flex-col justify-between"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p
                  style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                  className="font-bold uppercase tracking-wider"
                >
                  Total Uptime Today
                </p>
                <div className="flex items-baseline gap-2 mt-1.5">
                  <span
                    style={{ fontSize: fonts["2xl"], color: colors.textPrimary }}
                    className="font-extrabold leading-none font-mono"
                  >
                    {roundMin(today.uptime_min).toLocaleString()}
                  </span>
                  <span
                    style={{ fontSize: fonts.xs, color: colors.textMuted }}
                    className="font-bold"
                  >
                    / {roundMin(today.scheduled_min).toLocaleString()} mins
                  </span>
                </div>
                <p
                  style={{ fontSize: "14px", color: colors.textMuted }}
                  className="mt-1 font-medium"
                >
                  {formatDuration(Math.round(today.uptime_min * 60))}
                </p>
              </div>
              <span
                style={{ backgroundColor: "rgba(59, 130, 246, 0.16)", color: "#3b82f6" }}
                className="px-2 py-1 rounded-lg font-extrabold text-xs shrink-0 flex items-center gap-1"
              >
                <Clock className="h-3.5 w-3.5" />
                {today.uptime_pct}%
              </span>
            </div>
            <StatProgressLine pct={today.uptime_pct} barColor="#3b82f6" />
          </div>

          {/* 3. TOTAL RUNTIME TODAY */}
          <div
            style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
            className="border rounded-2xl p-4 flex flex-col justify-between"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p
                  style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                  className="font-bold uppercase tracking-wider"
                >
                  Total Runtime Today
                </p>
                <div className="flex items-baseline gap-2 mt-1.5">
                  <span
                    style={{ fontSize: fonts["2xl"], color: "#00e676" }}
                    className="font-extrabold leading-none font-mono"
                  >
                    {roundMin(today.runtime_min).toLocaleString()}
                  </span>
                  <span
                    style={{ fontSize: fonts.xs, color: colors.textMuted }}
                    className="font-bold"
                  >
                    / {roundMin(today.scheduled_min).toLocaleString()} mins
                  </span>
                </div>
                <p
                  style={{ fontSize: "14px", color: colors.textMuted }}
                  className="mt-1 font-medium"
                >
                  {formatDuration(Math.round(today.runtime_min * 60))}
                </p>
              </div>
              <span
                style={{ backgroundColor: "rgba(0, 230, 118, 0.16)", color: "#00e676" }}
                className="px-2 py-1 rounded-lg font-extrabold text-xs shrink-0 flex items-center gap-1"
              >
                <Activity className="h-3.5 w-3.5" />
                {today.runtime_pct}%
              </span>
            </div>
            <StatProgressLine pct={today.runtime_pct} barColor="#00e676" />
          </div>

          {/* 4. TOTAL IDLE TODAY (Day Overall Total - Running) */}
          <div
            style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
            className="border rounded-2xl p-4 flex flex-col justify-between"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p
                  style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                  className="font-bold uppercase tracking-wider"
                >
                  Total Idle Today
                </p>
                <div className="flex items-baseline gap-2 mt-1.5">
                  <span
                    style={{ fontSize: fonts["2xl"], color: "#ffca28" }}
                    className="font-extrabold leading-none font-mono"
                  >
                    {roundMin(today.total_idle_min).toLocaleString()}
                  </span>
                  <span
                    style={{ fontSize: fonts.xs, color: colors.textMuted }}
                    className="font-bold"
                  >
                    / {roundMin(today.scheduled_min).toLocaleString()} mins
                  </span>
                </div>
                
              </div>
              <span
                style={{ backgroundColor: "rgba(255, 202, 40, 0.16)", color: "#ffca28" }}
                className="px-2 py-1 rounded-lg font-extrabold text-xs shrink-0 flex items-center gap-1"
              >
                <Hourglass className="h-3.5 w-3.5" />
                {today.total_idle_pct}%
              </span>
            </div>
            <StatProgressLine pct={today.total_idle_pct} barColor="#ffca28" />
          </div>

          {/* 5. THIS MONTH TOTAL RUNNING */}
          <div
            style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
            className="border rounded-2xl p-4 flex flex-col justify-between"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p
                  style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                  className="font-bold uppercase tracking-wider"
                >
                  This Month Running
                </p>
                <div className="flex items-baseline gap-2 mt-1.5">
                  <span
                    style={{ fontSize: fonts["2xl"], color: colors.accent }}
                    className="font-extrabold leading-none font-mono"
                  >
                    {roundMin(month.runtime_min).toLocaleString()}
                  </span>
                  <span
                    style={{ fontSize: fonts.xs, color: colors.textMuted }}
                    className="font-bold"
                  >
                    / {roundMin(month.scheduled_min).toLocaleString()} mins
                  </span>
                </div>
                
              </div>
              <span
                style={{
                  backgroundColor: `${colors.accent}20`,
                  color: colors.accent,
                }}
                className="px-2 py-1 rounded-lg font-extrabold text-xs shrink-0 flex items-center gap-1"
              >
                <Calendar className="h-3.5 w-3.5" />
                {month.runtime_pct}%
              </span>
            </div>
            <StatProgressLine pct={month.runtime_pct} barColor={colors.accent} />
          </div>
        </div>
      )}

      {/* BOTTOM ROW: LEFT PIE CHART (TODAY'S TIME) + RIGHT SHIFT-WISE HORIZONTAL BARS */}
      {data && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
          {/* LEFT: PIE CHART WITH TOTAL TIME FOR TODAY (RUNNING / IDLE / STOPPED) */}
          <div className="xl:col-span-5">
            <TodayTimePieCard />
          </div>

          {/* RIGHT: DAY & SHIFT SUMMARY TABLE WITH HORIZONTAL EFFICIENCY BARS */}
          <div className="xl:col-span-7">
            <div
              style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
              className="border rounded-2xl overflow-hidden h-full flex flex-col"
            >
              <div
                style={{ backgroundColor: colors.bgSecondary, borderColor: colors.border }}
                className="px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-2"
              >
                <h2
                  style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                  className="font-extrabold uppercase tracking-wider"
                >
                  DAY &amp; SHIFT SUMMARY
                </h2>
                <span
                  style={{ fontSize: fonts.xs, color: colors.textMuted }}
                  className="font-semibold"
                >
                  {data.date} • minutes • efficiency = run ÷ shift total
                </span>
              </div>

              <div className="p-4 flex-1">
                <div
                  style={{ borderColor: colors.border }}
                  className="border rounded-xl overflow-x-auto"
                >
                  <table className="w-full text-left border-collapse">
                    <thead style={{ backgroundColor: colors.bgSecondary }}>
                      <tr>
                        {["SHIFT", "TOTAL", "UPTIME", "RUN", "IDLE", "EFFICIENCY"].map(
                          (header) => (
                            <th
                              key={header}
                              style={{ fontSize: fonts.xs, color: colors.textMuted }}
                              className="py-3 px-4 font-bold uppercase tracking-wider whitespace-nowrap"
                            >
                              {header}
                            </th>
                          )
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {shifts.length === 0 ? (
                        <tr style={{ borderColor: colors.border }} className="border-t">
                          <td
                            colSpan={6}
                            style={{ fontSize: fonts.xs, color: colors.textMuted }}
                            className="py-6 px-4 text-center"
                          >
                            No shift rows available for this date yet.
                          </td>
                        </tr>
                      ) : (
                        shifts.map((s) => {
                          const effClamped = Math.min(100, Math.max(0, s.efficiency_pct || 0));
                          return (
                            <tr
                              key={s.shift_type}
                              style={{ borderColor: colors.border }}
                              className="border-t hover:bg-slate-500/5 transition-colors"
                            >
                              <td
                                style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                                className="py-3.5 px-4 font-extrabold whitespace-nowrap"
                              >
                                {s.name}
                              </td>
                              <td
                                style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                                className="py-3.5 px-4 font-mono font-extrabold whitespace-nowrap"
                              >
                                {s.scheduled_min !== null
                                  ? roundMin(s.scheduled_min).toLocaleString()
                                  : "—"}
                              </td>
                              <td
                                style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                                className="py-3.5 px-4 font-mono font-extrabold whitespace-nowrap"
                              >
                                {roundMin(s.uptime_min).toLocaleString()}
                              </td>
                              <td
                                style={{ fontSize: fonts.sm, color: "#00e676" }}
                                className="py-3.5 px-4 font-mono font-extrabold whitespace-nowrap"
                              >
                                {roundMin(s.runtime_min).toLocaleString()}
                              </td>
                              <td
                                style={{ fontSize: fonts.sm, color: "#ffca28" }}
                                className="py-3.5 px-4 font-mono font-extrabold whitespace-nowrap"
                              >
                                {roundMin(s.idle_min).toLocaleString()}
                              </td>
                              <td className="py-3.5 px-4 whitespace-nowrap">
                                <div className="flex items-center gap-3">
                                  <div className="h-2 w-24 rounded-full bg-slate-700/40 overflow-hidden">
                                    <div
                                      style={{
                                        width: `${effClamped}%`,
                                        backgroundColor: "#00e676",
                                      }}
                                      className="h-full rounded-full transition-all duration-500"
                                    />
                                  </div>
                                  <span
                                    style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                                    className="font-extrabold min-w-[44px]"
                                  >
                                    {s.efficiency_pct}%
                                  </span>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}