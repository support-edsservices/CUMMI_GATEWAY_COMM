"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Cpu,
  Play,
  Pause,
  AlertTriangle,
  Monitor,
  Bell,
  X,
  ArrowRight,
  Info,
  ShieldAlert,
  CheckCircle2,
  Maximize2,
  RefreshCw,
  LayoutGrid,
  Table as TableIcon,
  Wrench,
} from "lucide-react";
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";
import {
  MachineRunState,
  STATUS_COLORS,
  getStatusStyle,
} from "@/utils/statusStyles";

export type { MachineRunState };

export interface MachineAlarm {
  alarmNumber: string;
  severity: "CRITICAL" | "WARNING" | "INFO";
  title: string;
  description: string;
  timestamp: string;
  timeShort: string;
}

export interface LiveFleetMachine {
  sl_no: number;
  id: string; // TAG_NO (e.g., M01)
  order_no: number;
  deviceName: string;
  displayName: string;
  ip_address: string;
  port_no: number;
  jsonFound: boolean;
  extractedAt: string | null;
  status: MachineRunState;
  availability: string;
  controllerMode: string;
  program: string;
  spindleSpeed: number;
  spindleLoad: number;
  rapidOverride: number;
  feedrateOverride: number;
  xAxisLoad: number;
  yAxisLoad: number;
  zAxisLoad: number;
  xAxisPos: number;
  yAxisPos: number;
  zAxisPos: number;
  targetHoursToday: number;
  machineRunTimeHrs: number;
  accumulatedTimeHrs: number;
  m30Counter: number;
  emergencyStop: string;
  machineCondition: string;
  alarms: MachineAlarm[];
}

const POLL_INTERVAL_MS = 30000; // Fetch once every 30 seconds

export default function FirstPageCommandDashboard() {
  const { fonts, colors, mode } = useTheme();
  const { accessToken } = useAuth();

  const [machines, setMachines] = useState<LiveFleetMachine[]>([]);
  const [selectedSlNo, setSelectedSlNo] = useState<number | null>(null);
  const [hoveredStatKey, setHoveredStatKey] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"card" | "table">("card");

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Dialog States
  const [isMachineDetailModalOpen, setIsMachineDetailModalOpen] = useState(false);
  const [isAllMachinesModalOpen, setIsAllMachinesModalOpen] = useState(false);
  const [isAlarmsModalOpen, setIsAlarmsModalOpen] = useState(false);

  const isFirstLoad = useRef(true);
  const isFetchingRef = useRef(false);

  const authHeaders = useCallback((): HeadersInit => {
    const token =
      accessToken ||
      (typeof window !== "undefined"
        ? localStorage.getItem("access_token")
        : null);
    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, [accessToken]);

  const fetchLiveDashboard = useCallback(async () => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;

    if (isFirstLoad.current) {
      setIsLoading(true);
    } else {
      setIsRefreshing(true);
    }

    try {
      const res = await fetch(`${BASE_URL}/api/live/dashboard`, {
        method: "GET",
        headers: authHeaders(),
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to fetch live machine telemetry.");
      }

      const list: LiveFleetMachine[] = data.machines || [];
      setMachines(list);
      setErrorMsg(null);

      setSelectedSlNo((prevSl) => {
        if (prevSl !== null && list.some((m) => m.sl_no === prevSl)) {
          return prevSl;
        }
        return list.length > 0 ? list[0].sl_no : null;
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error loading live machine data."
      );
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
      isFirstLoad.current = false;
      isFetchingRef.current = false;
    }
  }, [authHeaders]);

  // Initial fetch + 30-second live polling (pauses when tab is hidden)
  useEffect(() => {
    fetchLiveDashboard();

    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchLiveDashboard();
      }
    }, POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        fetchLiveDashboard();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [fetchLiveDashboard]);

  const selectedMachine =
    machines.find((m) => m.sl_no === selectedSlNo) || machines[0] || null;

  // Status counts & percentages for Top Header Cards & Fleet Status Pie Chart
  const totalCount = machines.length;
  const runningCount = machines.filter((m) => m.status === "Running").length;
  const idleCount = machines.filter((m) => m.status === "Idle").length;
  const stoppedCount = machines.filter((m) => m.status === "Stopped").length;
  const maintenanceCount = machines.filter(
    (m) => m.status === "Maintenance"
  ).length;

  const calcPct = (count: number) =>
    totalCount > 0 ? Math.round((count / totalCount) * 100) : 0;

  const statusMetrics = [
    {
      name: "Total",
      count: totalCount,
      pct: totalCount > 0 ? 100 : 0,
      color: "#3b82f6",
    },
    {
      name: "Running",
      count: runningCount,
      pct: calcPct(runningCount),
      color: STATUS_COLORS.Running,
    },
    {
      name: "Idle",
      count: idleCount,
      pct: calcPct(idleCount),
      color: STATUS_COLORS.Idle,
    },
    {
      name: "Stopped",
      count: stoppedCount,
      pct: calcPct(stoppedCount),
      color: STATUS_COLORS.Stopped,
    },
    ...(maintenanceCount > 0
      ? [
          {
            name: "Maintenance",
            count: maintenanceCount,
            pct: calcPct(maintenanceCount),
            color: STATUS_COLORS.Maintenance,
          },
        ]
      : []),
  ];

  const fleetPieData = statusMetrics
    .filter((m) => m.name !== "Total" && m.count > 0)
    .map((m) => ({
      name: m.name,
      value: m.count,
      pct: m.pct,
      color: m.color,
    }));

  const activeCenterMetric =
    statusMetrics.find((m) => m.name === hoveredStatKey) ||
    statusMetrics.find((m) => m.name === "Running") || {
      name: "Running",
      pct: 0,
      count: 0,
      color: "#00e676",
    };

  // KPI cards (count + percentage)
  const kpiCards = [
    {
      key: "Total",
      label: "Total Machines",
      count: totalCount,
      pct: totalCount > 0 ? 100 : 0,
      bg:
        mode === "dark"
          ? "linear-gradient(135deg, #0d3b73 0%, #092142 100%)"
          : "linear-gradient(135deg, #dbeafe 0%, #eff6ff 100%)",
      border: "rgba(59, 130, 246, 0.55)",
      pctColor: "#3b82f6",
      iconWrap: "bg-blue-500/25 border-blue-400/40",
      icon: <Cpu className="h-5 w-5 text-blue-400" />,
    },
    {
      key: "Running",
      label: "Running",
      count: runningCount,
      pct: calcPct(runningCount),
      bg:
        mode === "dark"
          ? "linear-gradient(135deg, #074a34 0%, #05291d 100%)"
          : "linear-gradient(135deg, #bbf7d0 0%, #dcfce7 100%)",
      border: "rgba(0, 230, 118, 0.55)",
      pctColor: mode === "dark" ? "#00e676" : "#059669",
      iconWrap: "bg-[#00e676]/25 border-[#00e676]/45",
      icon: <Play className="h-5 w-5 text-[#00e676] fill-[#00e676]" />,
    },
    {
      key: "Idle",
      label: "Idle",
      count: idleCount,
      pct: calcPct(idleCount),
      bg:
        mode === "dark"
          ? "linear-gradient(135deg, #573607 0%, #2e1b04 100%)"
          : "linear-gradient(135deg, #fef08a 0%, #fef9c3 100%)",
      border: "rgba(255, 202, 40, 0.55)",
      pctColor: mode === "dark" ? "#ffca28" : "#b45309",
      iconWrap: "bg-[#ffca28]/25 border-[#ffca28]/45",
      icon: <Pause className="h-5 w-5 text-[#ffca28] fill-[#ffca28]" />,
    },
    {
      key: "Stopped",
      label: "Stopped",
      count: stoppedCount,
      pct: calcPct(stoppedCount),
      bg:
        mode === "dark"
          ? "linear-gradient(135deg, #630f1e 0%, #330710 100%)"
          : "linear-gradient(135deg, #fecdd3 0%, #ffe4e6 100%)",
      border: "rgba(255, 46, 46, 0.55)",
      pctColor: mode === "dark" ? "#ff4d4d" : "#dc2626",
      iconWrap: "bg-[#ff2e2e]/25 border-[#ff2e2e]/45",
      icon: <AlertTriangle className="h-5 w-5 text-[#ff4d4d]" />,
    },
  ];

  // All active alarms across every machine (independent of the selected machine)
  const allActiveAlarms = machines.flatMap((m) =>
    m.alarms.map((a) => ({ ...a, machineId: m.id, sl_no: m.sl_no }))
  );

  // Bright, high-contrast status palette shared via utils/statusStyles.ts
  const getStatusBannerStyle = (status: MachineRunState) => {
    const base = getStatusStyle(status, mode);
    const icon =
      status === "Running" ? (
        <Play className="h-4 w-4 fill-current shrink-0" />
      ) : status === "Idle" ? (
        <Pause className="h-4 w-4 fill-current shrink-0" />
      ) : status === "Stopped" ? (
        <AlertTriangle className="h-4 w-4 shrink-0" />
      ) : (
        <Wrench className="h-4 w-4 shrink-0" />
      );
    return { ...base, icon };
  };

  const handleMachineClick = (machine: LiveFleetMachine) => {
    setSelectedSlNo(machine.sl_no);
    setIsMachineDetailModalOpen(true);
  };

  const renderMachineCard = (machine: LiveFleetMachine) => {
    const st = getStatusBannerStyle(machine.status);
    const targetHrs = machine.targetHoursToday ?? 24;
    const actualHrs = machine.machineRunTimeHrs ?? 0;

    return (
      <button
        key={machine.sl_no}
        onClick={() => handleMachineClick(machine)}
        style={{
          background: st.cardBg,
          borderColor: st.border,
        }}
        className="rounded-xl border p-2 text-center transition-all hover:scale-[1.015] flex flex-col justify-between cursor-pointer focus:outline-none"
      >
        {/* Top Header: Machine Name + Controller Mode */}
        <div className="w-full mb-1">
          <div className="flex items-center justify-center gap-1.5">
            <span
              style={{ fontSize: fonts.base, color: colors.textPrimary }}
              className="font-extrabold tracking-tight truncate"
            >
              {machine.displayName || machine.id}
            </span>
          </div>
          <p
            style={{ fontSize: "13px", color: colors.textMuted }}
            className="font-mono uppercase mt-0.1 truncate"
          >
            {machine.id} • {machine.controllerMode}
          </p>
        </div>

        {/* Center Machine Image */}
        <div className="w-full flex justify-center my-1">
          <img
            src="/machine-status.png"
            alt={machine.displayName || machine.id}
            className="h-20 w-28 rounded-lg object-cover border border-slate-700/50"
          />
        </div>

        {/* Bright Status Pill Banner */}
        <div
          style={{
            backgroundColor: st.bannerBg,
            color: st.bannerText,
            boxShadow: st.bannerShadow,
            fontSize: fonts.sm,
          }}
          className="w-full py-1 px-3 rounded-lg font-extrabold flex items-center justify-center gap-2 my-1"
        >
          {st.icon}
          <span>{machine.status}</span>
        </div>

        {/* Bottom Target (Today Total Hours) vs Actual (Running Hours) */}
        <div
          style={{ borderColor: colors.border }}
          className="w-full  border-t grid grid-cols-1 gap-1 text-center"
        >
          <div className="flex justify-center items-center gap-2">
            <p
              style={{ fontSize: "15px", color: colors.textMuted }}
              className="font-medium"
            >
              Target : 
            </p>
            <p
              style={{ fontSize: fonts.base, color: colors.textPrimary }}
              className=" leading-tight"
            >
              {targetHrs}h
            </p>
          </div>

          <div className="flex justify-center items-center gap-2">
            <p
              style={{ fontSize: "15px", color: colors.textMuted }}
              className="font-medium"
            >
              Actual :
            </p>
            <p
              style={{ fontSize: fonts.base, color: colors.textPrimary }}
              className="leading-tight"
            >
              {actualHrs}h
            </p>
          </div>
        </div>
      </button>
    );
  };

  if (isLoading && machines.length === 0) {
    return (
      <div
        style={{ color: colors.textMuted, fontSize: fonts.base }}
        className="w-full p-12 text-center font-semibold"
      >
        Loading live machine telemetry from Machine Master & OnlineJson...
      </div>
    );
  }

  return (
    <div className="w-full h-[calc(100vh-5rem)] flex flex-col gap-2 overflow-hidden">
      {errorMsg && (
        <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span style={{ fontSize: fonts.xs }} className="font-semibold">
              {errorMsg}
            </span>
          </div>
          <button
            onClick={fetchLiveDashboard}
            style={{ fontSize: fonts.xs }}
            className="px-3 py-1 rounded-lg bg-rose-500/20 font-bold hover:bg-rose-500/30 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* =====================================================================
          ROW 1: COMPACT HEADER KPI STRIP (4 Status Cards + Donut only)
      ===================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 w-full shrink-0">
        {/* Left 9 Columns: 4 KPI Cards with count + percentage */}
        <div
          style={{
            backgroundColor: colors.bgCard,
            borderColor: colors.border,
          }}
          className="xl:col-span-9 border rounded-2xl p-2.5 grid grid-cols-2 lg:grid-cols-4 gap-2.5 items-center"
        >
          {kpiCards.map((card) => (
            <div
              key={card.key}
              onMouseEnter={() => setHoveredStatKey(card.key)}
              onMouseLeave={() => setHoveredStatKey(null)}
              style={{ background: card.bg, borderColor: card.border }}
              className="border rounded-xl px-3.5 py-2.5 flex items-center gap-3 transition-transform hover:scale-[1.01]"
            >
              <div
                className={`h-10 w-10 rounded-lg border flex items-center justify-center shrink-0 ${card.iconWrap}`}
              >
                {card.icon}
              </div>
              <div className="min-w-0">
                <p
                  style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                  className="font-medium leading-none"
                >
                  {card.label}
                </p>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <p
                    style={{ fontSize: fonts["2xl"], color: colors.textPrimary }}
                    className="font-extrabold leading-tight"
                  >
                    {card.count}
                  </p>
                  <span
                    style={{ fontSize: fonts.sm, color: card.pctColor }}
                    className="font-bold"
                  >
                    {card.pct}%
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Right 3 Columns: Donut only */}
        <div
          style={{
            backgroundColor: colors.bgCard,
            borderColor: colors.border,
          }}
          className="xl:col-span-3 border rounded-2xl p-2.5 flex items-center justify-center"
        >
          <div className="relative shrink-0" style={{ width: 128, height: 128 }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={
                    fleetPieData.length > 0
                      ? fleetPieData
                      : [{ name: "None", value: 1, pct: 0, color: "#334155" }]
                  }
                  dataKey="value"
                  nameKey="name"
                  innerRadius={42}
                  outerRadius={60}
                  paddingAngle={3}
                  stroke="none"
                  isAnimationActive={false}
                  onMouseEnter={(_, idx) => {
                    if (fleetPieData[idx]) {
                      setHoveredStatKey(fleetPieData[idx].name);
                    }
                  }}
                  onMouseLeave={() => setHoveredStatKey(null)}
                >
                  {(fleetPieData.length > 0
                    ? fleetPieData
                    : [{ name: "None", value: 1, pct: 0, color: "#334155" }]
                  ).map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value, name) => {
                    const num = Number(value) || 0;
                    return [`${calcPct(num)}% (${num})`, name];
                  }}
                  contentStyle={{
                    backgroundColor: colors.bgSecondary,
                    borderColor: colors.border,
                    borderRadius: "8px",
                    color: colors.textPrimary,
                    fontSize: fonts.xs,
                    padding: "4px 8px",
                  }}
                />
              </PieChart>
            </ResponsiveContainer>

            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center leading-none text-center px-1">
              <span
                style={{ fontSize: fonts.lg, color: colors.textPrimary }}
                className="font-extrabold"
              >
                {activeCenterMetric.pct}%
              </span>
              <span
                style={{ fontSize: "10px", color: colors.textMuted }}
                className="font-bold uppercase mt-0.5 truncate max-w-[64px]"
              >
                {activeCenterMetric.name}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================================
          ROW 2 & ROW 3 COMBINED LAYOUT:
          - Left 9 Cols: Machine Overview (Card Grid OR Table Mode)
          - Right 3 Cols: Active Alarms (all machines, independent of selection)
      ===================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 w-full flex-1 min-h-0">
        {/* Left 9 Columns: Machine Overview */}
        <section
          style={{
            backgroundColor: colors.bgCard,
            borderColor: colors.border,
          }}
          className="xl:col-span-9 border rounded-2xl px-4 py-3 flex flex-col min-h-0 overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-2 shrink-0">
            <div className="flex items-center gap-2.5">
              <Monitor style={{ color: colors.accent }} className="h-5 w-5" />
              <h2
                style={{ fontSize: fonts.lg, color: colors.textPrimary }}
                className="font-bold"
              >
                Machine Overview
              </h2>
            </div>

            <div className="flex items-center gap-3">
              {/* View Mode Switcher: Card View vs Table Mode */}
              <div
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                }}
                className="inline-flex items-center p-0.5 rounded-xl border"
              >
                <button
                  onClick={() => setViewMode("card")}
                  style={{
                    backgroundColor:
                      viewMode === "card" ? colors.accent : "transparent",
                    color:
                      viewMode === "card" ? "#ffffff" : colors.textSecondary,
                    fontSize: fonts.xs,
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition cursor-pointer"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>Cards</span>
                </button>
                <button
                  onClick={() => setViewMode("table")}
                  style={{
                    backgroundColor:
                      viewMode === "table" ? colors.accent : "transparent",
                    color:
                      viewMode === "table" ? "#ffffff" : colors.textSecondary,
                    fontSize: fonts.xs,
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition cursor-pointer"
                >
                  <TableIcon className="h-3.5 w-3.5" />
                  <span>Table</span>
                </button>
              </div>

              {/* <button
                onClick={fetchLiveDashboard}
                disabled={isRefreshing}
                style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                className="inline-flex items-center gap-1.5 font-semibold hover:opacity-80 transition cursor-pointer disabled:opacity-50"
                title="Refresh Now"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
                />
                <span>Sync</span>
              </button> */}

              {/* <button
                onClick={() => setIsAllMachinesModalOpen(true)}
                style={{ fontSize: fonts.sm, color: colors.accent }}
                className="inline-flex items-center gap-1.5 font-semibold hover:opacity-80 transition cursor-pointer"
              >
                <span>View All</span>
                <ArrowRight className="h-4 w-4" />
              </button> */}
            </div>
          </div>

          {/* Scrollable Content Area (Card Grid or Table View) */}
          {machines.length === 0 ? (
            <div
              style={{ fontSize: fonts.sm, color: colors.textMuted }}
              className="p-8 text-center border rounded-xl border-dashed"
            >
              No machines configured in Machine Master yet.
            </div>
          ) : viewMode === "card" ? (
            <div className="flex-1 overflow-y-auto pr-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 w-full">
                {machines.map((machine) => renderMachineCard(machine))}
              </div>
            </div>
          ) : (
            <div
              style={{ borderColor: colors.border }}
              className="flex-1 overflow-auto border rounded-xl"
            >
              <table className="w-full text-left border-collapse">
                <thead
                  style={{
                    backgroundColor: colors.bgSecondary,
                    borderColor: colors.border,
                  }}
                  className="sticky top-0 z-10 border-b"
                >
                  <tr>
                    {[
                      "MACHINE",
                      "STATUS",
                      "CONTROLLER MODE",
                      "PROGRAM",
                      "TARGET (H)",
                      "ACTUAL (H)",
                      "EFFICIENCY",
                    ].map((header) => (
                      <th
                        key={header}
                        style={{
                          fontSize: fonts.xs,
                          color: colors.textMuted,
                        }}
                        className="py-3.5 px-4 font-bold uppercase tracking-wider whitespace-nowrap"
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {machines.map((machine) => {
                    const st = getStatusBannerStyle(machine.status);
                    const targetHrs = machine.targetHoursToday ?? 24;
                    const actualHrs = machine.machineRunTimeHrs ?? 0;
                    const efficiencyPct =
                      targetHrs > 0
                        ? Math.min(100, Math.round((actualHrs / targetHrs) * 100))
                        : 0;

                    return (
                      <tr
                        key={machine.sl_no}
                        onClick={() => handleMachineClick(machine)}
                        style={{ borderColor: colors.border }}
                        className="border-b last:border-none hover:bg-slate-500/10 transition-colors cursor-pointer"
                      >
                        {/* MACHINE */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-3">
                            <img
                              src="/machine-status.png"
                              alt={machine.id}
                              className="h-9 w-11 rounded object-cover border border-slate-700/50 shrink-0"
                            />
                            <div>
                              <p
                                style={{
                                  fontSize: fonts.sm,
                                  color: colors.textPrimary,
                                }}
                                className="font-extrabold leading-tight"
                              >
                                {machine.displayName || machine.id}
                              </p>
                              <p
                                style={{
                                  fontSize: "11px",
                                  color: colors.textMuted,
                                }}
                                className="font-mono"
                              >
                                {machine.id} • #{machine.sl_no}
                              </p>
                            </div>
                          </div>
                        </td>

                        {/* STATUS */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            style={{
                              backgroundColor: st.bannerBg,
                              color: st.bannerText,
                              boxShadow: st.bannerShadow,
                              fontSize: fonts.xs,
                            }}
                            className="inline-flex items-center justify-center gap-1.5 min-w-[115px] py-1.5 px-3 rounded-lg font-extrabold"
                          >
                            {st.icon}
                            <span>{machine.status}</span>
                          </span>
                        </td>

                        {/* CONTROLLER MODE */}
                        <td
                          style={{
                            fontSize: fonts.sm,
                            color: colors.textPrimary,
                          }}
                          className="py-3 px-4 font-semibold whitespace-nowrap"
                        >
                          {machine.controllerMode}
                        </td>

                        {/* PROGRAM */}
                        <td
                          style={{
                            fontSize: fonts.xs,
                            color: colors.accent,
                          }}
                          className="py-3 px-4 font-mono font-bold whitespace-nowrap"
                        >
                          {machine.program}
                        </td>

                        {/* TARGET */}
                        <td
                          style={{
                            fontSize: fonts.sm,
                            color: colors.textPrimary,
                          }}
                          className="py-3 px-4 font-bold whitespace-nowrap"
                        >
                          {targetHrs}h
                        </td>

                        {/* ACTUAL */}
                        <td
                          style={{
                            fontSize: fonts.sm,
                            color: colors.textPrimary,
                          }}
                          className="py-3 px-4 font-bold whitespace-nowrap"
                        >
                          {actualHrs}h
                        </td>

                        {/* PROGRESS BAR + PERCENTAGE */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-3 min-w-[150px]">
                            <div className="flex-1 h-3 rounded-sm bg-slate-700/40 overflow-hidden">
                              <div
                                style={{
                                  width: `${efficiencyPct}%`,
                                  backgroundColor: st.barColor,
                                }}
                                className="h-full rounded-sm transition-all duration-300"
                              />
                            </div>
                            <span
                              style={{
                                fontSize: fonts.sm,
                                color: st.pctText,
                              }}
                              className="font-extrabold w-10 text-right"
                            >
                              {efficiencyPct}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right 3 Columns: Active Alarms (ALL machines) */}
        <aside
          style={{
            backgroundColor: colors.bgCard,
            borderColor: colors.border,
          }}
          className="xl:col-span-3 border rounded-2xl p-5 flex flex-col justify-between min-h-0 overflow-hidden"
        >
          <div className="flex flex-col min-h-0 flex-1">
            <div className="flex items-center justify-between mb-4 shrink-0">
              <div className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-amber-400 fill-amber-400" />
                <h2
                  style={{ fontSize: fonts.lg, color: colors.textPrimary }}
                  className="font-bold"
                >
                  Active Alarms ({allActiveAlarms.length})
                </h2>
              </div>

              <button
                onClick={() => setIsAlarmsModalOpen(true)}
                style={{ fontSize: fonts.xs, color: colors.accent }}
                className="inline-flex items-center gap-1 font-bold hover:opacity-80 transition cursor-pointer"
              >
                <span>View More</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {allActiveAlarms.length === 0 ? (
              <div
                style={{ fontSize: fonts.xs, color: colors.textMuted }}
                className="py-8 text-center"
              >
                No active alarms across machines.
              </div>
            ) : (
              <div className="space-y-3 overflow-y-auto pr-1 flex-1">
                {allActiveAlarms.map((alert, idx) => (
                  <div
                    key={`${alert.sl_no}-${alert.alarmNumber}-${idx}`}
                    style={{ borderColor: colors.border }}
                    className="pb-2.5 border-b last:border-none flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {alert.severity === "CRITICAL" ? (
                        <AlertTriangle className="h-4 w-4 text-rose-500 shrink-0" />
                      ) : alert.severity === "WARNING" ? (
                        <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                      ) : (
                        <Info className="h-4 w-4 text-sky-400 shrink-0" />
                      )}

                      <span
                        style={{ fontSize: fonts.xs }}
                        className={`font-bold shrink-0 ${
                          alert.severity === "CRITICAL"
                            ? "text-rose-500"
                            : alert.severity === "WARNING"
                            ? "text-amber-400"
                            : "text-sky-400"
                        }`}
                      >
                        {alert.machineId}
                      </span>

                      <span
                        style={{
                          fontSize: fonts.xs,
                          color: colors.textPrimary,
                        }}
                        className="truncate font-medium"
                      >
                        {alert.title}
                      </span>
                    </div>

                    <span
                      style={{ fontSize: fonts.xs, color: colors.textMuted }}
                      className="shrink-0"
                    >
                      {alert.timeShort}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={() => setIsAlarmsModalOpen(true)}
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
              color: colors.textSecondary,
              fontSize: fonts.xs,
            }}
            className="mt-4 w-full py-2.5 rounded-xl border font-semibold flex items-center justify-center gap-1.5 hover:opacity-85 transition cursor-pointer shrink-0"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Open Full Alarm Details ({allActiveAlarms.length})</span>
          </button>
        </aside>
      </div>

      {/* =====================================================================
          MODAL 1: SELECTED MACHINE DETAILS DIALOG (Opens on Machine Click)
      ===================================================================== */}
      {isMachineDetailModalOpen && selectedMachine && (
        <div
          onClick={() => setIsMachineDetailModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
            }}
            className="w-full max-w-3xl border rounded-2xl p-6 shadow-2xl space-y-5"
          >
            <div
              style={{ borderColor: colors.border }}
              className="flex items-center justify-between pb-4 border-b gap-2"
            >
              <div className="flex items-center gap-2.5">
                <Cpu style={{ color: colors.accent }} className="h-5 w-5" />
                <div>
                  <h2
                    style={{ fontSize: fonts.lg, color: colors.textPrimary }}
                    className="font-bold leading-none"
                  >
                    Selected Machine Details —{" "}
                    {selectedMachine.displayName || selectedMachine.id}
                  </h2>
                  <p
                    style={{ fontSize: fonts.xs, color: colors.textMuted }}
                    className="font-mono mt-1"
                  >
                    SL: {selectedMachine.sl_no} •{" "}
                    {selectedMachine.deviceName || selectedMachine.id}
                  </p>
                </div>
              </div>

              <button
                onClick={() => setIsMachineDetailModalOpen(false)}
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                }}
                className="p-2 rounded-xl border hover:opacity-80 cursor-pointer"
                title="Close Details"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!selectedMachine.jsonFound && (
              <div
                style={{ fontSize: fonts.xs }}
                className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400 font-semibold"
              >
                JSON file{" "}
                <span className="font-mono">{selectedMachine.sl_no}.json</span>{" "}
                not found in OnlineJson folder.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
              <div className="sm:col-span-4 flex sm:flex-col items-center sm:items-start gap-3">
                <img
                  src="/machine-status.png"
                  alt={selectedMachine.id}
                  className="w-32 h-28 rounded-xl object-cover border border-slate-700/60"
                />
                <div>
                  <p
                    style={{
                      fontSize: fonts["2xl"],
                      color: colors.textPrimary,
                    }}
                    className="font-extrabold leading-none"
                  >
                    {selectedMachine.id}
                  </p>
                  <span
                    style={{
                      fontSize: fonts.xs,
                      backgroundColor: getStatusBannerStyle(
                        selectedMachine.status
                      ).bannerBg,
                      color: getStatusBannerStyle(selectedMachine.status)
                        .bannerText,
                    }}
                    className="inline-block mt-2 px-3.5 py-1 rounded-full font-bold"
                  >
                    {selectedMachine.status}
                  </span>
                </div>
              </div>

              <div
                style={{ fontSize: fonts.sm }}
                className="sm:col-span-5 space-y-2.5"
              >
                <div className="flex justify-between">
                  <span style={{ color: colors.textMuted }}>Controller Mode</span>
                  <span
                    style={{ color: colors.textPrimary }}
                    className="font-bold"
                  >
                    : {selectedMachine.controllerMode}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: colors.textMuted }}>Program</span>
                  <span
                    style={{ color: colors.accent }}
                    className="font-mono font-bold truncate ml-1"
                  >
                    : {selectedMachine.program}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: colors.textMuted }}>Spindle Speed</span>
                  <span
                    style={{ color: colors.textPrimary }}
                    className="font-bold"
                  >
                    : {selectedMachine.spindleSpeed} RPM
                  </span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: colors.textMuted }}>Rapid Override</span>
                  <span
                    style={{ color: colors.textPrimary }}
                    className="font-bold"
                  >
                    : {selectedMachine.rapidOverride}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: colors.textMuted }}>
                    Feedrate Override
                  </span>
                  <span
                    style={{ color: colors.textPrimary }}
                    className="font-bold"
                  >
                    : {selectedMachine.feedrateOverride}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: colors.textMuted }}>
                    Target / Actual Hrs
                  </span>
                  <span
                    style={{ color: colors.textPrimary }}
                    className="font-bold"
                  >
                    : {selectedMachine.targetHoursToday ?? 24}h /{" "}
                    {selectedMachine.machineRunTimeHrs}h
                  </span>
                </div>
              </div>

              <div
                style={{
                  fontSize: fonts.sm,
                  borderColor: colors.border,
                }}
                className="sm:col-span-3 sm:border-l sm:pl-4 space-y-3"
              >
                <div>
                  <p style={{ color: colors.textMuted }}>X_Axis_Load</p>
                  <p
                    style={{ color: colors.textPrimary }}
                    className="font-bold"
                  >
                    : {selectedMachine.xAxisLoad}%
                  </p>
                </div>
                <div>
                  <p style={{ color: colors.textMuted }}>Y_Axis_Load</p>
                  <p
                    style={{ color: colors.textPrimary }}
                    className="font-bold"
                  >
                    : {selectedMachine.yAxisLoad}%
                  </p>
                </div>
                <div>
                  <p style={{ color: colors.textMuted }}>Z_Axis_Load</p>
                  <p
                    style={{ color: colors.textPrimary }}
                    className="font-bold"
                  >
                    : {selectedMachine.zAxisLoad}%
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: FULL-SCREEN MACHINE OVERVIEW DIALOG ("View All ->")
      ===================================================================== */}
      {isAllMachinesModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 md:p-6">
          <div
            style={{
              backgroundColor: colors.bgSecondary,
              borderColor: colors.border,
            }}
            className="w-full h-full border rounded-2xl flex flex-col overflow-hidden shadow-2xl"
          >
            <div
              style={{ borderColor: colors.border }}
              className="px-6 py-4 border-b flex items-center justify-between shrink-0"
            >
              <div className="flex items-center gap-3">
                <Monitor style={{ color: colors.accent }} className="h-6 w-6" />
                <div>
                  <h2
                    style={{ fontSize: fonts["2xl"], color: colors.textPrimary }}
                    className="font-bold"
                  >
                    Full-Screen Fleet Machine Overview ({machines.length}{" "}
                    Machines)
                  </h2>
                  <p style={{ fontSize: fonts.xs, color: colors.textMuted }}>
                    Click any machine to inspect its detailed telemetry
                  </p>
                </div>
              </div>

              <button
                onClick={() => setIsAllMachinesModalOpen(false)}
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                  fontSize: fonts.sm,
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border font-bold hover:opacity-80 cursor-pointer"
              >
                <X className="h-4 w-4" />
                <span>Close Full Screen</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5 w-full">
                {machines.map((machine) => (
                  <div
                    key={machine.sl_no}
                    onClick={() => setIsAllMachinesModalOpen(false)}
                  >
                    {renderMachineCard(machine)}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 3: FULL-SIZE ACTIVE ALARMS DIALOG BOX ("View More ->")
      ===================================================================== */}
      {isAlarmsModalOpen && selectedMachine && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 md:p-6">
          <div
            style={{
              backgroundColor: colors.bgSecondary,
              borderColor: colors.border,
            }}
            className="w-full h-full border rounded-2xl flex flex-col overflow-hidden shadow-2xl"
          >
            <div
              style={{ borderColor: colors.border }}
              className="px-4 py-2 border-b flex items-center justify-between shrink-0"
            >
              <div className="flex items-center gap-3">
                <ShieldAlert className="h-6 w-6 text-rose-500" />
                <div>
                  <h2
                    style={{ fontSize: fonts["xl"], color: colors.textPrimary }}
                    className="font-bold"
                  >
                    Complete Machine Alarms & Fault Diagnostics
                  </h2>
                </div>
              </div>

              <button
                onClick={() => setIsAlarmsModalOpen(false)}
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                  fontSize: fonts.sm,
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border font-bold hover:opacity-80 cursor-pointer"
              >
                <X className="h-4 w-4" />
                <span>Close Dialog</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              <div className="space-y-3">
                <h3
                  style={{ fontSize: fonts.lg, color: colors.textPrimary }}
                  className="font-bold"
                >
                  All Active Alarms ({allActiveAlarms.length})
                </h3>

                <div
                  style={{
                    backgroundColor: colors.bgPrimary,
                    borderColor: colors.border,
                  }}
                  className="border rounded-xl overflow-x-auto"
                >
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr
                        style={{ borderColor: colors.border }}
                        className="border-b"
                      >
                        {[
                          "Machine ID",
                          "Alarm Number",
                          "Title",
                          "Timestamp",
                        ].map((col) => (
                          <th
                            key={col}
                            style={{
                              fontSize: fonts.xs,
                              color: colors.textMuted,
                            }}
                            className="p-4 font-bold"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {allActiveAlarms.map((item, idx) => (
                        <tr
                          key={idx}
                          style={{ borderColor: colors.border }}
                          className="border-b last:border-none"
                        >
                          <td
                            style={{
                              fontSize: fonts.sm,
                              color: colors.accent,
                            }}
                            className="p-4 font-extrabold"
                          >
                            {item.machineId}
                          </td>

                          <td
                            style={{
                              fontSize: fonts.xs,
                              color: colors.textPrimary,
                            }}
                            className="p-4 font-mono font-bold"
                          >
                            #{item.alarmNumber}
                          </td>
                          <td
                            style={{
                              fontSize: fonts.sm,
                              color: colors.textPrimary,
                            }}
                            className="p-4 font-bold"
                          >
                            {item.title}
                          </td>
                          <td
                            style={{
                              fontSize: fonts.xs,
                              color: colors.textMuted,
                            }}
                            className="p-4 font-mono whitespace-nowrap"
                          >
                            {item.timestamp}
                          </td>
                        </tr>
                      ))}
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