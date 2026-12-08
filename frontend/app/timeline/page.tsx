"use client";

import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import {
  Layers,
  Cpu,
  Calendar,
  Clock,
  RefreshCw,
  Download,
  Filter,
  Search,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { STATUS_COLORS as FLEET_STATUS_COLORS } from "@/utils/statusStyles";

type ShiftOption = "Shift 1" | "Shift 2" | "Shift 3" | "DayOverall" | "General Shift";
type MachineStatusType = "Running" | "Idle" | "Stopped";

interface StatusSegment {
  startMin: number; // minutes from 06:00 AM (0 to 1440)
  endMin: number;
  status: MachineStatusType;
  program?: string;
  alarmCode?: string;
}

interface MachineRow {
  id: string;
  model: string;
  segments: StatusSegment[];
}

const STATUS_COLORS: Record<MachineStatusType, string> = {
  Running: FLEET_STATUS_COLORS.Running, // Bright Neon Green
  Idle: FLEET_STATUS_COLORS.Idle, // Bright Golden Yellow
  Stopped: FLEET_STATUS_COLORS.Stopped, // Bright Crimson Red
};

const HAAS_MACHINES: { id: string; model: string }[] = [
  { id: "HAAS-VF2SS-01", model: "VF-2SS" },
  { id: "HAAS-VF2SS-02", model: "VF-2SS" },
  { id: "HAAS-VF4SS-01", model: "VF-4SS" },
  { id: "HAAS-VF4SS-02", model: "VF-4SS" },
  { id: "HAAS-UMC750-01", model: "UMC-750" },
  { id: "HAAS-UMC750-02", model: "UMC-750" },
  { id: "HAAS-UMC1000-01", model: "UMC-1000" },
  { id: "HAAS-ST20Y-01", model: "ST-20Y" },
  { id: "HAAS-ST30-01", model: "ST-30" },
  { id: "HAAS-EC400-01", model: "EC-400" },
  { id: "HAAS-DT2-01", model: "DT-2" },
  { id: "HAAS-VF6SS-01", model: "VF-6SS" },
];

function generateDummySegments(seedStr: string): StatusSegment[] {
  let seed = seedStr.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const rand = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };

  const segments: StatusSegment[] = [];
  let cursor = 0;
  const totalMinutes = 1440;

  while (cursor < totalMinutes) {
    // Scheduled break / shift handover mapped to Stopped
    if (cursor >= 665 && cursor < 735) {
      segments.push({
        startMin: cursor,
        endMin: 735,
        status: "Stopped",
        program: "O00000 (SHIFT_BREAK)",
      });
      cursor = 735;
      continue;
    }

    const r = rand();
    let status: MachineStatusType = "Running";
    let duration = Math.floor(8 + rand() * 35);

    if (r < 0.56) {
      status = "Running";
      duration = Math.floor(15 + rand() * 60);
    } else if (r < 0.84) {
      status = "Idle";
      duration = Math.floor(8 + rand() * 45);
    } else {
      status = "Stopped";
      duration = Math.floor(6 + rand() * 35);
    }

    let end = Math.min(totalMinutes, cursor + duration);
    if (cursor < 675 && end > 675) {
      end = 675;
    }

    segments.push({
      startMin: cursor,
      endMin: end,
      status,
      program: `O0${1000 + Math.floor(rand() * 8999)}`,
      alarmCode:
        status === "Stopped" && rand() > 0.45
          ? `HAAS AL-${101 + Math.floor(rand() * 890)}`
          : undefined,
    });

    cursor = end;
  }

  return segments;
}

function formatOffsetTime(
  baseDateStr: string,
  baseTimeStr: string,
  offsetMinutes: number,
  includeSeconds = false
): { time: string; dateShort: string; full: string } {
  const [y, m, d] = baseDateStr.split("-").map(Number);
  const [hh, mm] = baseTimeStr.split(":").map(Number);
  const dt = new Date(y || 2026, (m || 10) - 1, d || 23, hh || 6, mm || 0, 0);
  dt.setMinutes(dt.getMinutes() + Math.round(offsetMinutes));

  const pad = (n: number) => String(n).padStart(2, "0");
  const time = includeSeconds
    ? `${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`
    : `${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  const dateShort = `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}`;
  const full = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(
    dt.getDate()
  )} ${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`;

  return { time, dateShort, full };
}

export default function MachineStatusLineGraphPage() {
  const { fonts, colors, mode } = useTheme();

  // Top Filter States
  const [activeShift, setActiveShift] = useState<ShiftOption>("DayOverall");
  const [fromDate, setFromDate] = useState("2026-10-23");
  const [fromTime, setFromTime] = useState("06:00");
  const [toDate, setToDate] = useState("2026-10-24");
  const [toTime, setToTime] = useState("06:00");

  // Sidebar States
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [multiSelectMode, setMultiSelectMode] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    HAAS_MACHINES.slice(0, 7).map((m) => m.id)
  );

  // Zoom & Pan Viewport State (in minutes from 0 to 1440)
  const TOTAL_MINUTES = 1440;
  const [viewStart, setViewStart] = useState<number>(0);
  const [viewEnd, setViewEnd] = useState<number>(TOTAL_MINUTES);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartX = useRef<number>(0);
  const dragStartView = useRef<{ start: number; end: number }>({
    start: 0,
    end: TOTAL_MINUTES,
  });

  // Hover Tooltip State
  const [hoveredInfo, setHoveredInfo] = useState<{
    machineId: string;
    model: string;
    segment: StatusSegment;
    x: number;
    y: number;
  } | null>(null);

  const chartAreaRef = useRef<HTMLDivElement | null>(null);

  // Build All HAAS Machines Dataset
  const allMachines: MachineRow[] = useMemo(() => {
    return HAAS_MACHINES.map((m) => ({
      id: m.id,
      model: m.model,
      segments: generateDummySegments(`${m.id}-${fromDate}-${activeShift}`),
    }));
  }, [fromDate, activeShift]);

  const handleShiftChange = (shift: ShiftOption) => {
    setActiveShift(shift);
    if (shift === "Shift 1") {
      setFromTime("06:00");
      setToDate(fromDate);
      setToTime("14:30");
    } else if (shift === "Shift 2") {
      setFromTime("14:30");
      setToDate(fromDate);
      setToTime("23:00");
    } else if (shift === "Shift 3") {
      setFromTime("23:00");
      setToDate("2026-10-24");
      setToTime("06:00");
    } else if (shift === "General Shift") {
      setFromTime("08:30");
      setToDate(fromDate);
      setToTime("17:00");
    } else {
      setFromTime("06:00");
      setToDate("2026-10-24");
      setToTime("06:00");
    }
  };

  const filteredSidebarMachines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allMachines;
    return allMachines.filter(
      (m) =>
        m.id.toLowerCase().includes(q) || m.model.toLowerCase().includes(q)
    );
  }, [allMachines, searchQuery]);

  const activeMachines = useMemo(() => {
    return allMachines.filter((m) => selectedIds.includes(m.id));
  }, [allMachines, selectedIds]);

  const toggleMachine = (id: string) => {
    if (!multiSelectMode) {
      setSelectedIds([id]);
      return;
    }
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    setSelectedIds(allMachines.map((m) => m.id));
  };

  const handleResetSelection = () => {
    setSelectedIds([]);
  };

  // Zoom & Pan Calculations
  const viewSpan = Math.max(15, viewEnd - viewStart);
  const zoomPct = Math.round((TOTAL_MINUTES / viewSpan) * 100);

  const clampViewport = useCallback((start: number, end: number) => {
    const span = Math.max(15, Math.min(TOTAL_MINUTES, end - start));
    let s = Math.max(0, start);
    let e = s + span;
    if (e > TOTAL_MINUTES) {
      e = TOTAL_MINUTES;
      s = Math.max(0, e - span);
    }
    setViewStart(s);
    setViewEnd(e);
  }, []);

  const applyZoomFactor = (factor: number, centerRatio = 0.5) => {
    const center = viewStart + viewSpan * centerRatio;
    const nextSpan = Math.max(15, Math.min(TOTAL_MINUTES, viewSpan * factor));
    const nextStart = center - nextSpan * centerRatio;
    clampViewport(nextStart, nextStart + nextSpan);
  };

  const resetZoom = () => {
    setViewStart(0);
    setViewEnd(TOTAL_MINUTES);
  };

  useEffect(() => {
    const el = chartAreaRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(
        0,
        Math.min(1, (e.clientX - rect.left) / rect.width)
      );
      const factor = e.deltaY < 0 ? 0.8 : 1.25;
      applyZoomFactor(factor, ratio);
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setIsDragging(true);
    dragStartX.current = e.clientX;
    dragStartView.current = { start: viewStart, end: viewEnd };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDragging || !chartAreaRef.current) return;
    const rect = chartAreaRef.current.getBoundingClientRect();
    const deltaPx = e.clientX - dragStartX.current;
    const deltaMinutes = (deltaPx / rect.width) * viewSpan;
    clampViewport(
      dragStartView.current.start - deltaMinutes,
      dragStartView.current.end - deltaMinutes
    );
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const xAxisTicks = useMemo(() => {
    let step = 120;
    if (viewSpan <= 90) step = 10;
    else if (viewSpan <= 180) step = 15;
    else if (viewSpan <= 360) step = 30;
    else if (viewSpan <= 720) step = 60;

    const firstTick =
      step === 120
        ? Math.ceil((viewStart - 90) / 120) * 120 + 90
        : Math.ceil(viewStart / step) * step;

    const ticks: number[] = [];
    for (let t = firstTick; t <= viewEnd; t += step) {
      if (t >= viewStart && t <= viewEnd) {
        ticks.push(t);
      }
    }
    return ticks;
  }, [viewStart, viewEnd, viewSpan]);

  const handleExportCSV = () => {
    const rows = [
      [
        "Machine ID",
        "HAAS Model",
        "Controller",
        "Status",
        "Start Time",
        "End Time",
        "Duration (min)",
      ],
    ];
    activeMachines.forEach((m) => {
      m.segments.forEach((seg) => {
        const s = formatOffsetTime(fromDate, fromTime, seg.startMin, true).full;
        const e = formatOffsetTime(fromDate, fromTime, seg.endMin, true).full;
        rows.push([
          m.id,
          m.model,
          "HAAS",
          seg.status,
          s,
          e,
          String(seg.endMin - seg.startMin),
        ]);
      });
    });

    const csv = rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `haas_status_timeline_${fromDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const fullStartLabel = formatOffsetTime(fromDate, fromTime, 0, true).full;
  const fullEndLabel = formatOffsetTime(
    fromDate,
    fromTime,
    TOTAL_MINUTES,
    true
  ).full;
  const zoomStartLabel = formatOffsetTime(
    fromDate,
    fromTime,
    viewStart,
    true
  ).full;
  const zoomEndLabel = formatOffsetTime(
    fromDate,
    fromTime,
    viewEnd,
    true
  ).full;

  return (
    <div className="w-full space-y-2 select-text">
      {/* =====================================================================
          TOP FILTER CARD
      ===================================================================== */}
      <div
        style={{
          backgroundColor: colors.bgCard,
          borderColor: colors.border,
        }}
        className="w-full border rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3"
      >
        {/* Left: Page Title + HAAS Badge */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
              <Layers className="h-5 w-5 text-sky-500" />
            </div>
            <div>
              <h1
                style={{ fontSize: fonts.lg, color: colors.textPrimary }}
                className="font-bold tracking-tight leading-tight"
              >
                HAAS Machine Status Line Graph
              </h1>
            </div>
          </div>

          <span
            style={{ fontSize: fonts.xs }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500 text-white font-bold shadow-sm"
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>HAAS CNC</span>
          </span>
        </div>

        {/* Center: Shift Selector Pills */}
        <div
          style={{
            backgroundColor: colors.bgPrimary,
            borderColor: colors.border,
            fontSize: fonts.xs,
          }}
          className="flex flex-wrap items-center gap-1 border rounded-xl px-2.5 py-1"
        >
          <span
            style={{ color: colors.textMuted }}
            className="font-semibold mr-1"
          >
            Shifts:
          </span>
          {(
            [
              "Shift 1",
              "Shift 2",
              "Shift 3",
              "DayOverall",
              "General Shift",
            ] as ShiftOption[]
          ).map((shift) => {
            const isActive = activeShift === shift;
            return (
              <button
                key={shift}
                onClick={() => handleShiftChange(shift)}
                style={{
                  backgroundColor: isActive ? colors.bgCard : "transparent",
                  borderColor: isActive ? colors.border : "transparent",
                  color: isActive ? colors.textPrimary : colors.textSecondary,
                }}
                className="px-2.5 py-1 rounded-lg border font-semibold transition cursor-pointer"
              >
                {shift}
              </button>
            );
          })}
        </div>

        {/* Right: From / To Date-Time + Submit + Export */}
        <div className="flex flex-wrap items-center gap-2">
          {/* From Box */}
          <div
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
              fontSize: fonts.xs,
            }}
            className="flex items-center gap-1.5 border rounded-xl px-3 py-1.5"
          >
            <Calendar className="h-3.5 w-3.5 text-sky-500 shrink-0" />
            <span
              style={{ color: colors.textMuted }}
              className="font-semibold"
            >
              From:
            </span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              style={{ color: colors.textPrimary, colorScheme: mode }}
              className="bg-transparent font-mono font-bold outline-none cursor-pointer"
            />
            <Clock className="h-3.5 w-3.5 text-amber-500 shrink-0 ml-1" />
            <input
              type="time"
              value={fromTime}
              onChange={(e) => setFromTime(e.target.value)}
              style={{ color: colors.textPrimary, colorScheme: mode }}
              className="bg-transparent font-mono font-bold outline-none cursor-pointer"
            />
          </div>

          {/* To Box */}
          <div
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
              fontSize: fonts.xs,
            }}
            className="flex items-center gap-1.5 border rounded-xl px-3 py-1.5"
          >
            <Calendar className="h-3.5 w-3.5 text-sky-500 shrink-0" />
            <span
              style={{ color: colors.textMuted }}
              className="font-semibold"
            >
              To:
            </span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              style={{ color: colors.textPrimary, colorScheme: mode }}
              className="bg-transparent font-mono font-bold outline-none cursor-pointer"
            />
            <Clock className="h-3.5 w-3.5 text-amber-500 shrink-0 ml-1" />
            <input
              type="time"
              value={toTime}
              onChange={(e) => setToTime(e.target.value)}
              style={{ color: colors.textPrimary, colorScheme: mode }}
              className="bg-transparent font-mono font-bold outline-none cursor-pointer"
            />
          </div>

          {/* Submit Button */}
          <button
            onClick={resetZoom}
            style={{ fontSize: fonts.xs }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-bold transition shadow-sm cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Submit</span>
          </button>

          {/* Export Button */}
          <button
            onClick={handleExportCSV}
            style={{ fontSize: fonts.xs }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-500 font-bold transition cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {/* =====================================================================
          MAIN WORKSPACE: LEFT HAAS MACHINE SELECTOR + RIGHT TIMELINE CARD
      ===================================================================== */}
      <div className="flex flex-col lg:flex-row gap-2 w-full">
        {/* LEFT SIDEBAR: HAAS MACHINE SELECTION CARD */}
        <aside
          style={{
            backgroundColor: colors.bgCard,
            borderColor: colors.border,
          }}
          className={`${
            sidebarOpen ? "w-full lg:w-64" : "w-full lg:w-12"
          } border rounded-2xl flex flex-col transition-all duration-200 shrink-0 overflow-hidden`}
        >
          {sidebarOpen ? (
            <>
              {/* Sidebar Header */}
              <div
                style={{ borderColor: colors.border }}
                className="p-3 border-b flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Filter className="h-4 w-4 text-sky-500 shrink-0" />
                  <span
                    style={{ fontSize: fonts.xs, color: colors.textPrimary }}
                    className="font-extrabold uppercase tracking-wider leading-tight"
                  >
                    HAAS
                    <br />
                    MACHINES
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-500/35 text-sky-500 text-[11px] font-bold leading-tight text-center">
                    {selectedIds.length}/{allMachines.length}
                    <br />
                    selected
                  </span>
                  <button
                    onClick={() => setSidebarOpen(false)}
                    style={{ color: colors.textMuted }}
                    className="p-1 rounded-lg hover:bg-slate-500/10 cursor-pointer"
                    title="Collapse Sidebar"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Search Input + Multi-Select Controls */}
              <div className="p-3 pb-2">
                <div className="relative">
                  <Search
                    style={{ color: colors.textMuted }}
                    className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search HAAS machines..."
                    style={{
                      backgroundColor: colors.bgPrimary,
                      borderColor: colors.border,
                      color: colors.textPrimary,
                      fontSize: fonts.xs,
                    }}
                    className="w-full border rounded-xl pl-8 pr-3 py-2 outline-none focus:border-sky-500"
                  />
                </div>

                <div
                  style={{ fontSize: fonts.xs }}
                  className="flex items-center justify-between mt-2.5 px-0.5"
                >
                  <label
                    style={{ color: colors.textSecondary }}
                    className="inline-flex items-center gap-1.5 cursor-pointer font-semibold"
                  >
                    <input
                      type="checkbox"
                      checked={multiSelectMode}
                      onChange={(e) => setMultiSelectMode(e.target.checked)}
                      className="rounded accent-sky-500 cursor-pointer"
                    />
                    <span>Multi-select mode</span>
                  </label>

                  <div className="flex items-center gap-1.5 font-bold">
                    <button
                      onClick={handleSelectAll}
                      className="text-sky-500 hover:underline cursor-pointer"
                    >
                      All
                    </button>
                    <span style={{ color: colors.textMuted }}>|</span>
                    <button
                      onClick={handleResetSelection}
                      style={{ color: colors.textMuted }}
                      className="hover:opacity-80 cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                </div>
              </div>

              {/* Scrollable HAAS Machine List */}
              <div className="max-h-[540px] overflow-y-auto px-3 pb-3 space-y-1.5">
                {filteredSidebarMachines.map((m) => {
                  const checked = selectedIds.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      onClick={() => toggleMachine(m.id)}
                      style={{
                        backgroundColor: checked
                          ? "rgba(14, 165, 233, 0.12)"
                          : "transparent",
                        borderColor: checked
                          ? "rgba(14, 165, 233, 0.45)"
                          : "transparent",
                        color: checked ? "#0ea5e9" : colors.textPrimary,
                        fontSize: fonts.xs,
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border text-left font-mono font-bold transition hover:bg-slate-500/10 cursor-pointer"
                    >
                      <span
                        style={{
                          borderColor: checked ? "#0ea5e9" : colors.border,
                          backgroundColor: checked
                            ? "#0ea5e9"
                            : colors.bgPrimary,
                        }}
                        className="h-4 w-4 rounded flex items-center justify-center border text-[10px] text-white shrink-0"
                      >
                        {checked && "✓"}
                      </span>
                      <span className="truncate">{m.id}</span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="flex lg:flex-col items-center justify-between lg:justify-start p-2 lg:py-3 gap-3">
              <button
                onClick={() => setSidebarOpen(true)}
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                }}
                className="p-1.5 rounded-lg border text-sky-500 hover:opacity-80 cursor-pointer"
                title="Expand HAAS Machine List"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <span
                style={{ color: colors.textMuted }}
                className="lg:[writing-mode:vertical-rl] lg:rotate-180 text-[11px] font-bold tracking-widest uppercase lg:mt-2"
              >
                HAAS Machines ({selectedIds.length})
              </span>
            </div>
          )}
        </aside>

        {/* RIGHT PANEL: STATUS LINE GRAPH CARD */}
        <main
          style={{
            backgroundColor: colors.bgCard,
            borderColor: colors.border,
          }}
          className="flex-1 border rounded-2xl p-3 flex flex-col justify-between overflow-hidden"
        >
          {/* Compact Graph Header & Zoom Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                style={{ fontSize: fonts.base, color: colors.textPrimary }}
                className="font-extrabold uppercase tracking-wider"
              >
                HAAS STATUS LINE GRAPH
              </h2>
              <span
                style={{ fontSize: fonts.xs }}
                className="px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/35 text-sky-500 font-bold"
              >
                {activeMachines.length} Machines Active
              </span>

              {/* Status Legend (Running, Stopped, Idle only) */}
              <div
                style={{ fontSize: "12px", color: colors.textSecondary }}
                className="flex items-center gap-3.5 ml-2"
              >
                {(["Running", "Idle", "Stopped"] as MachineStatusType[]).map(
                  (st) => (
                    <span
                      key={st}
                      className="inline-flex items-center gap-1.5 font-semibold"
                    >
                      <span
                        style={{ backgroundColor: STATUS_COLORS[st] }}
                        className="h-2.5 w-2.5 rounded-sm"
                      />
                      <span>{st}</span>
                    </span>
                  )
                )}
              </div>
            </div>

            {/* Zoom Controls Only */}
            <div
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
                fontSize: fonts.xs,
              }}
              className="flex items-center gap-1 border rounded-xl px-2.5 py-1"
            >
              <span
                style={{ color: colors.textMuted }}
                className="font-semibold"
              >
                Zoom:
              </span>
              <button
                onClick={() => applyZoomFactor(0.75)}
                style={{ color: colors.textSecondary }}
                className="p-1 rounded hover:bg-slate-500/10 cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono font-bold text-sky-500 min-w-[42px] text-center">
                {zoomPct}%
              </span>
              <button
                onClick={() => applyZoomFactor(1.33)}
                style={{ color: colors.textSecondary }}
                className="p-1 rounded hover:bg-slate-500/10 cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={resetZoom}
                style={{ color: colors.textSecondary }}
                className="p-1 rounded hover:bg-slate-500/10 cursor-pointer"
                title="Reset Zoom"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Inner Plot Box */}
          <div
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
            }}
            className="border rounded-xl flex flex-col overflow-hidden"
          >
            {/* Axis Titles Row */}
            <div
              style={{ color: colors.textMuted }}
              className="flex items-center justify-between px-4 pt-2 pb-0.5 text-[11px] font-bold tracking-wider uppercase"
            >
              <span>MACHINE NAME (Y)</span>
              <span>TIME (X)</span>
            </div>

            {/* Chart Plot Area */}
            <div className="flex overflow-hidden px-4 pb-2 min-h-[460px]">
              {/* Left Y-Axis Labels Column */}
              <div
                style={{ borderColor: colors.border }}
                className="w-36 shrink-0 flex flex-col justify-around py-1.5 pr-3 border-r"
              >
                {activeMachines.length === 0 ? (
                  <span
                    style={{ fontSize: fonts.xs, color: colors.textMuted }}
                  >
                    No selection
                  </span>
                ) : (
                  activeMachines.map((m) => (
                    <div
                      key={m.id}
                      style={{
                        fontSize: fonts.xs,
                        color: colors.textPrimary,
                      }}
                      className="h-12 flex items-center justify-end font-mono font-extrabold whitespace-nowrap"
                    >
                      {m.id}
                    </div>
                  ))
                )}
              </div>

              {/* Right Interactive Timeline Canvas */}
              <div
                ref={chartAreaRef}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={() => {
                  handleMouseUp();
                  setHoveredInfo(null);
                }}
                onDoubleClick={() => applyZoomFactor(0.6)}
                style={{ borderColor: colors.border }}
                className={`flex-1 relative flex flex-col justify-around py-1.5 overflow-hidden border-b ${
                  isDragging ? "cursor-grabbing" : "cursor-grab"
                }`}
              >
                {/* Vertical Dashed Grid Lines */}
                {xAxisTicks.map((tickMin) => {
                  const leftPct = ((tickMin - viewStart) / viewSpan) * 100;
                  return (
                    <div
                      key={`grid-${tickMin}`}
                      style={{
                        left: `${leftPct}%`,
                        borderColor: colors.border,
                      }}
                      className="absolute top-0 bottom-0 border-l border-dashed pointer-events-none"
                    />
                  );
                })}

                {/* Horizontal Machine Timeline Bars */}
                {activeMachines.length === 0 ? (
                  <div
                    style={{ fontSize: fonts.xs, color: colors.textMuted }}
                    className="flex-1 flex items-center justify-center"
                  >
                    Select one or more HAAS machines from the left sidebar to render timeline bars.
                  </div>
                ) : (
                  activeMachines.map((machine) => (
                    <div
                      key={machine.id}
                      className="h-12 w-full relative flex items-center"
                    >
                      {/* Horizontal Center Guide Line */}
                      <div
                        style={{ borderColor: colors.border }}
                        className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t border-dashed opacity-60 pointer-events-none"
                      />

                      {/* Status Segments */}
                      {machine.segments.map((seg, idx) => {
                        if (seg.endMin <= viewStart || seg.startMin >= viewEnd) {
                          return null;
                        }
                        const clampedStart = Math.max(viewStart, seg.startMin);
                        const clampedEnd = Math.min(viewEnd, seg.endMin);
                        const leftPct =
                          ((clampedStart - viewStart) / viewSpan) * 100;
                        const widthPct =
                          ((clampedEnd - clampedStart) / viewSpan) * 100;

                        return (
                          <div
                            key={`${machine.id}-${idx}`}
                            onMouseEnter={(e) =>
                              setHoveredInfo({
                                machineId: machine.id,
                                model: machine.model,
                                segment: seg,
                                x: e.clientX,
                                y: e.clientY,
                              })
                            }
                            onMouseMove={(e) =>
                              setHoveredInfo((prev) =>
                                prev
                                  ? { ...prev, x: e.clientX, y: e.clientY }
                                  : null
                              )
                            }
                            onMouseLeave={() => setHoveredInfo(null)}
                            style={{
                              left: `${leftPct}%`,
                              width: `${Math.max(widthPct, 0.15)}%`,
                              backgroundColor: STATUS_COLORS[seg.status],
                            }}
                            className="absolute h-9 transition-opacity hover:brightness-110"
                          />
                        );
                      })}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* X-Axis Time & Date Labels */}
            <div className="flex px-4 pb-2.5">
              <div className="w-36 shrink-0" />
              <div className="flex-1 relative h-8">
                {xAxisTicks.map((tickMin) => {
                  const leftPct = ((tickMin - viewStart) / viewSpan) * 100;
                  const lbl = formatOffsetTime(fromDate, fromTime, tickMin);
                  return (
                    <div
                      key={`lbl-${tickMin}`}
                      style={{ left: `${leftPct}%` }}
                      className="absolute -translate-x-1/2 flex flex-col items-center text-[10px] font-mono leading-tight"
                    >
                      <span
                        style={{ color: colors.textPrimary }}
                        className="font-bold"
                      >
                        {lbl.time}
                      </span>
                      <span style={{ color: colors.textMuted }}>
                        {lbl.dateShort}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bottom Full-Range & Zoom-Range Footer + Scrubber Bar */}
          <div className="mt-2 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between text-[11px] font-mono">
              <span style={{ color: colors.textMuted }}>
                Full: {fullStartLabel}
              </span>
              <span className="text-sky-500 font-bold">
                Zoom Range: {zoomStartLabel} → {zoomEndLabel}
              </span>
              <span style={{ color: colors.textMuted }}>{fullEndLabel}</span>
            </div>

            <div
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
              }}
              className="w-full h-3.5 border rounded-md relative overflow-hidden"
            >
              <div
                style={{
                  left: `${(viewStart / TOTAL_MINUTES) * 100}%`,
                  width: `${(viewSpan / TOTAL_MINUTES) * 100}%`,
                }}
                className="absolute top-0 bottom-0 bg-sky-500/80 border-x-2 border-sky-200 rounded-sm"
              />
            </div>
          </div>
        </main>
      </div>

      {/* =====================================================================
          FLOATING HOVER TOOLTIP (Theme Aware)
      ===================================================================== */}
      {hoveredInfo && (
        <div
          style={{
            left: Math.min(
              typeof window !== "undefined" ? window.innerWidth - 240 : 800,
              hoveredInfo.x + 14
            ),
            top: Math.max(12, hoveredInfo.y - 85),
            backgroundColor: colors.bgCard,
            borderColor: colors.border,
            fontSize: fonts.xs,
          }}
          className="fixed z-50 pointer-events-none border rounded-xl px-3.5 py-2.5 shadow-xl space-y-1"
        >
          <div className="flex items-center justify-between gap-4">
            <span
              style={{ color: colors.textPrimary }}
              className="font-mono font-extrabold"
            >
              {hoveredInfo.machineId}
            </span>
            <span
              style={{ color: STATUS_COLORS[hoveredInfo.segment.status] }}
              className="font-bold"
            >
              ● {hoveredInfo.segment.status}
            </span>
          </div>
          <p
            style={{ color: colors.textSecondary }}
            className="font-mono text-[11px]"
          >
            {
              formatOffsetTime(
                fromDate,
                fromTime,
                hoveredInfo.segment.startMin
              ).time
            }{" "}
            –{" "}
            {
              formatOffsetTime(fromDate, fromTime, hoveredInfo.segment.endMin)
                .time
            }{" "}
            ({hoveredInfo.segment.endMin - hoveredInfo.segment.startMin} min)
          </p>
          {hoveredInfo.segment.program && (
            <p
              style={{ color: colors.textMuted }}
              className="font-mono text-[11px]"
            >
              Program:{" "}
              <span className="text-sky-500 font-semibold">
                {hoveredInfo.segment.program}
              </span>
            </p>
          )}
          {hoveredInfo.segment.alarmCode && (
            <p className="text-rose-500 font-mono font-bold text-[11px]">
              Alarm: {hoveredInfo.segment.alarmCode}
            </p>
          )}
        </div>
      )}
    </div>
  );
}