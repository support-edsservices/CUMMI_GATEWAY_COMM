"use client";

import React, { useState, useMemo } from "react";
import {
  Table2,
  LayoutGrid,
  BarChart3,
  Download,
  Search,
  Calendar,
  ChevronDown,
  Cpu,
  AlertTriangle,
  Clock,
  CheckCircle2,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { useTheme } from "@/context/ThemeContext";
import {
  generateMonthlyReportData,
  exportReportToExcelCsv,
  ShiftTabKey,
  MachineReportRow,
} from "@/utils/reportGenerator";
import { STATUS_COLORS, getStatusStyle } from "@/utils/statusStyles";

type ViewMode = "heatmap" | "table" | "chart";
type ThresholdFilter = "all" | "red" | "yellow" | "green";

const MONTHS = [
  { value: 0, label: "January", short: "Jan" },
  { value: 1, label: "February", short: "Feb" },
  { value: 2, label: "March", short: "Mar" },
  { value: 3, label: "April", short: "Apr" },
  { value: 4, label: "May", short: "May" },
  { value: 5, label: "June", short: "Jun" },
  { value: 6, label: "July", short: "Jul" },
  { value: 7, label: "August", short: "Aug" },
  { value: 8, label: "September", short: "Sep" },
  { value: 9, label: "October", short: "Oct" },
  { value: 10, label: "November", short: "Nov" },
  { value: 11, label: "December", short: "Dec" },
];

export default function MonthlyReportPage() {
  const { fonts, colors, mode } = useTheme();
  const runningStyle = getStatusStyle("Running", mode);
  const idleStyle = getStatusStyle("Idle", mode);

  // Month Dropdown + Year Input
  const [selectedMonth, setSelectedMonth] = useState<number>(11); // December
  const [enteredYear, setEnteredYear] = useState<number>(2026);

  // Heatmap is default
  const [viewMode, setViewMode] = useState<ViewMode>("heatmap");
  const [activeShift, setActiveShift] = useState<ShiftTabKey>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [thresholdFilter, setThresholdFilter] =
    useState<ThresholdFilter>("all");
  const [inspectedMachineId, setInspectedMachineId] = useState<string | null>(
    null
  );

  const monthLabel = `${MONTHS[selectedMonth]?.label || "December"} ${enteredYear}`;

  // Generate Monthly Rows
  const rawRows = useMemo(
    () => generateMonthlyReportData(selectedMonth, enteredYear),
    [selectedMonth, enteredYear]
  );

  // Search filter
  const searchedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rawRows;
    return rawRows.filter(
      (r) =>
        r.machineName.toLowerCase().includes(q) ||
        r.bay.toLowerCase().includes(q)
    );
  }, [rawRows, searchQuery]);

  const getMetricsForShift = (row: MachineReportRow) => {
    if (activeShift === "shift1") return row.shift1;
    if (activeShift === "shift2") return row.shift2;
    if (activeShift === "shift3") return row.shift3;
    if (activeShift === "general") return row.general;
    return row.overall;
  };

  // Threshold counts
  const thresholdCounts = useMemo(() => {
    let red = 0;
    let yellow = 0;
    let green = 0;
    searchedRows.forEach((r) => {
      const pct = getMetricsForShift(r).operatePct;
      if (pct < 25) red++;
      else if (pct < 50) yellow++;
      else green++;
    });
    return { total: searchedRows.length, red, yellow, green };
  }, [searchedRows, activeShift]);

  const heatmapRows = useMemo(() => {
    return searchedRows.filter((r) => {
      const pct = getMetricsForShift(r).operatePct;
      if (thresholdFilter === "red") return pct < 25;
      if (thresholdFilter === "yellow") return pct >= 25 && pct < 50;
      if (thresholdFilter === "green") return pct >= 50;
      return true;
    });
  }, [searchedRows, activeShift, thresholdFilter]);

  const inspectedRow = useMemo(() => {
    if (!inspectedMachineId) return searchedRows[0] || null;
    return (
      searchedRows.find((r) => r.machineId === inspectedMachineId) ||
      searchedRows[0] ||
      null
    );
  }, [inspectedMachineId, searchedRows]);

  // Stacked Bar Chart Data
  const chartData = useMemo(() => {
    return searchedRows.map((r) => {
      const m = getMetricsForShift(r);
      return {
        name: r.machineName,
        operatePct: m.operatePct,
        idlePct: m.idlePct,
        operateHrs: m.operateHrs,
        idleHrs: m.idleHrs,
      };
    });
  }, [searchedRows, activeShift]);

  const getPctBadgeStyle = (pct: number) => {
    if (pct < 25) {
      return {
        bg: "rgba(244, 63, 94, 0.16)",
        border: "#f43f5e",
        text: "#fb7185",
        solidBg: "#f43f5e",
      };
    }
    if (pct < 50) {
      return {
        bg: "rgba(245, 158, 11, 0.16)",
        border: "#f59e0b",
        text: "#fbbf24",
        solidBg: "#f59e0b",
      };
    }
    return {
      bg: "rgba(16, 185, 129, 0.16)",
      border: "#10b981",
      text: "#34d399",
      solidBg: "#10b981",
    };
  };

  const shiftTabs: { key: ShiftTabKey; label: string }[] = [
    { key: "all", label: "All Shifts" },
    { key: "overall", label: "MonthOverall" },
    { key: "shift1", label: "Shift 1" },
    { key: "shift2", label: "Shift 2" },
    { key: "shift3", label: "Shift 3" },
    { key: "general", label: "General Shift" },
  ];

  // Shift columns with label & timeRange separated so time renders below the title
  const visibleShiftColumns: {
    key: Exclude<ShiftTabKey, "all">;
    label: string;
    timeRange: string;
  }[] = useMemo(() => {
    const allCols: {
      key: Exclude<ShiftTabKey, "all">;
      label: string;
      timeRange: string;
    }[] = [
      {
        key: "overall",
        label: "MonthOverall",
        timeRange: `${monthLabel} • All 3 Shifts`,
      },
      {
        key: "shift1",
        label: "Shift 1",
        timeRange: `06:00 – 14:30 • ${monthLabel}`,
      },
      {
        key: "shift2",
        label: "Shift 2",
        timeRange: `14:30 – 23:00 • ${monthLabel}`,
      },
      {
        key: "shift3",
        label: "Shift 3",
        timeRange: `23:00 – 06:00 • ${monthLabel}`,
      },
      {
        key: "general",
        label: "General Shift",
        timeRange: `08:30 – 17:00 • ${monthLabel}`,
      },
    ];
    if (activeShift === "all") return allCols;
    return allCols.filter((c) => c.key === activeShift);
  }, [activeShift, monthLabel]);

  return (
    <div className="w-full space-y-4">
      {/* =====================================================================
          ROW 1: HEADER + VIEW SWITCHER + MONTH SELECTOR + YEAR INPUT + EXPORT
      ===================================================================== */}
      <div
        style={{
          backgroundColor: colors.bgCard,
          borderColor: colors.border,
        }}
        className="border rounded-2xl p-4 space-y-3.5"
      >
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div>
            <h1
              style={{ fontSize: fonts.xl, color: colors.textPrimary }}
              className="font-extrabold tracking-tight"
            >
              Monthly Custom Machine Report
            </h1>
          </div>

          {/* Right Toolbar */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Heatmap (First & Default) / Table / Chart Switcher */}
            <div
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
              }}
              className="inline-flex p-1 rounded-xl border"
            >
              {[
                { id: "heatmap", label: "Heatmap View", icon: LayoutGrid },
                { id: "table", label: "Table View", icon: Table2 },
                { id: "chart", label: "Chart View", icon: BarChart3 },
              ].map((v) => {
                const Icon = v.icon;
                const active = viewMode === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setViewMode(v.id as ViewMode)}
                    style={{
                      fontSize: fonts.xs,
                      backgroundColor: active ? "#0284c7" : "transparent",
                      color: active ? "#ffffff" : colors.textSecondary,
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition"
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{v.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Color Legend Pills */}
            <div
              style={{ fontSize: fonts.xs }}
              className="hidden 2xl:flex items-center gap-2 font-bold"
            >
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400">
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                &lt;25% Red
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-400">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                25% - &lt;50% Yellow
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-400">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                &gt;=50% Green
              </span>
            </div>

            {/* Month Dropdown */}
            <div className="relative">
              <Calendar
                style={{ color: colors.accent }}
                className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <select
                aria-label="Choose Report Month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                  fontSize: fonts.xs,
                }}
                className="appearance-none pl-9 pr-8 py-2 rounded-xl border font-bold outline-none cursor-pointer focus:ring-2 focus:ring-cyan-500/40"
              >
                {MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                style={{ color: colors.textMuted }}
                className="h-4 w-4 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              />
            </div>

            {/* Enter Year Input */}
            <input
              type="number"
              aria-label="Enter Report Year"
              min={2000}
              max={2100}
              value={enteredYear}
              onChange={(e) => setEnteredYear(Number(e.target.value))}
              placeholder="Year"
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
                color: colors.textPrimary,
                fontSize: fonts.xs,
              }}
              className="w-24 px-3 py-2 rounded-xl border font-bold outline-none focus:ring-2 focus:ring-cyan-500/40"
            />

            {/* Export Excel Button */}
            <button
              type="button"
              onClick={() =>
                exportReportToExcelCsv(
                  `Monthly_Machine_Report_${MONTHS[selectedMonth].short}_${enteredYear}`,
                  searchedRows,
                  monthLabel
                )
              }
              style={{ fontSize: fonts.xs }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition shadow-xs"
            >
              <Download className="h-4 w-4" />
              <span>Export Excel</span>
            </button>
          </div>
        </div>

        {/* Sub-Toolbar: Shift Filter Tabs + Machine Search */}
        <div
          style={{ borderColor: colors.border }}
          className="pt-3 border-t flex flex-col md:flex-row md:items-center justify-between gap-3"
        >
          {/* Shift Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {shiftTabs.map((tab) => {
              const active = activeShift === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveShift(tab.key)}
                  style={{
                    fontSize: fonts.xs,
                    backgroundColor: active ? "#0284c7" : colors.bgPrimary,
                    borderColor: active ? "#0284c7" : colors.border,
                    color: active ? "#ffffff" : colors.textSecondary,
                  }}
                  className="px-3.5 py-1.5 rounded-xl border font-bold transition"
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Search Machine Name */}
          <div className="relative w-full md:w-64">
            <Search
              style={{ color: colors.textMuted }}
              className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Machine Name..."
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
                color: colors.textPrimary,
                fontSize: fonts.xs,
              }}
              className="w-full pl-9 pr-3 py-2 rounded-xl border outline-none focus:ring-2 focus:ring-cyan-500/40"
            />
          </div>
        </div>
      </div>

      {/* =====================================================================
          VIEW 1 (DEFAULT): HEATMAP VIEW (4 Summary Filter Cards + Tiles)
      ===================================================================== */}
      {viewMode === "heatmap" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => setThresholdFilter("all")}
              style={{
                backgroundColor: colors.bgCard,
                borderColor:
                  thresholdFilter === "all" ? colors.accent : colors.border,
              }}
              className="border-2 rounded-2xl p-4 text-left transition"
            >
              <div className="flex items-center justify-between">
                <span
                  style={{ fontSize: fonts.xs, color: colors.accent }}
                  className="font-extrabold uppercase"
                >
                  ALL FLEET
                </span>
                <Cpu style={{ color: colors.accent }} className="h-4 w-4" />
              </div>
              <p
                style={{ fontSize: fonts["xl"], color: colors.textPrimary }}
                className="font-extrabold mt-1"
              >
                {thresholdCounts.total}{" "}
                <span
                  style={{ fontSize: fonts.xs, color: colors.textMuted }}
                  className="font-normal"
                >
                  Machines
                </span>
              </p>
            </button>

            <button
              type="button"
              onClick={() => setThresholdFilter("red")}
              style={{
                backgroundColor: colors.bgCard,
                borderColor:
                  thresholdFilter === "red" ? "#f43f5e" : colors.border,
              }}
              className="border-2 rounded-2xl p-4 text-left transition"
            >
              <div className="flex items-center justify-between">
                <span
                  style={{ fontSize: fonts.xs }}
                  className="font-extrabold uppercase text-rose-500"
                >
                  CRITICAL (&lt;25%)
                </span>
                <AlertTriangle className="h-4 w-4 text-rose-500" />
              </div>
              <p
                style={{ fontSize: fonts["xl"] }}
                className="font-extrabold text-rose-500 mt-1"
              >
                {thresholdCounts.red}{" "}
                <span
                  style={{ fontSize: fonts.xs, color: colors.textMuted }}
                  className="font-normal"
                >
                  Machines
                </span>
              </p>
            </button>

            <button
              type="button"
              onClick={() => setThresholdFilter("yellow")}
              style={{
                backgroundColor: colors.bgCard,
                borderColor:
                  thresholdFilter === "yellow" ? "#f59e0b" : colors.border,
              }}
              className="border-2 rounded-2xl p-4 text-left transition"
            >
              <div className="flex items-center justify-between">
                <span
                  style={{ fontSize: fonts.xs }}
                  className="font-extrabold uppercase text-amber-500"
                >
                  MODERATE (25% - 50%)
                </span>
                <Clock className="h-4 w-4 text-amber-500" />
              </div>
              <p
                style={{ fontSize: fonts["xl"] }}
                className="font-extrabold text-amber-500 mt-1"
              >
                {thresholdCounts.yellow}{" "}
                <span
                  style={{ fontSize: fonts.xs, color: colors.textMuted }}
                  className="font-normal"
                >
                  Machines
                </span>
              </p>
            </button>

            <button
              type="button"
              onClick={() => setThresholdFilter("green")}
              style={{
                backgroundColor: colors.bgCard,
                borderColor:
                  thresholdFilter === "green" ? "#10b981" : colors.border,
              }}
              className="border-2 rounded-2xl p-4 text-left transition"
            >
              <div className="flex items-center justify-between">
                <span
                  style={{ fontSize: fonts.xs }}
                  className="font-extrabold uppercase text-emerald-500"
                >
                  OPTIMAL (&gt;=50%)
                </span>
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              </div>
              <p
                style={{ fontSize: fonts["xl"] }}
                className="font-extrabold text-emerald-500 mt-1"
              >
                {thresholdCounts.green}{" "}
                <span
                  style={{ fontSize: fonts.xs, color: colors.textMuted }}
                  className="font-normal"
                >
                  Machines
                </span>
              </p>
            </button>
          </div>

          {inspectedRow && (
            <div
              style={{
                backgroundColor: colors.bgCard,
                borderColor: colors.border,
                fontSize: fonts.xs,
              }}
              className="border rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
            >
              <span style={{ color: colors.textSecondary }}>
                Inspecting:{" "}
                <strong style={{ color: colors.textPrimary }}>
                  {inspectedRow.machineName}
                </strong>{" "}
                • Monthly Operate:{" "}
                <strong style={{ color: runningStyle.kpiText }}>
                  {getMetricsForShift(inspectedRow).operateHrs} hrs (
                  {getMetricsForShift(inspectedRow).operatePct}%)
                </strong>{" "}
                • Monthly Idle:{" "}
                <strong style={{ color: idleStyle.kpiText }}>
                  {getMetricsForShift(inspectedRow).idleHrs} hrs
                </strong>
              </span>
              <span style={{ color: colors.accent }} className="font-bold">
                Showing: {thresholdFilter.toUpperCase()} ({heatmapRows.length}{" "}
                Units)
              </span>
            </div>
          )}

          {/* Compact Small Heatmap Tiles */}
          <div
            style={{
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
            }}
            className="border rounded-2xl p-4"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              {heatmapRows.map((row) => {
                const m = getMetricsForShift(row);
                const badge = getPctBadgeStyle(m.operatePct);
                const isInspected = inspectedRow?.machineId === row.machineId;

                return (
                  <button
                    key={row.machineId}
                    type="button"
                    onMouseEnter={() => setInspectedMachineId(row.machineId)}
                    onClick={() => setInspectedMachineId(row.machineId)}
                    style={{
                      backgroundColor: badge.solidBg,
                      fontSize: fonts.xs,
                    }}
                    className={`w-28 sm:w-32 rounded-lg px-2.5 py-2 text-center text-slate-950 font-extrabold shadow-xs hover:scale-105 transition ${
                      isInspected ? "ring-2 ring-white scale-105" : ""
                    }`}
                  >
                    <p className="truncate text-[11px] leading-tight">
                      {row.machineName}
                    </p>
                    <p className="text-sm font-black leading-tight mt-0.5">
                      {m.operatePct}%
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          VIEW 2: TABLE VIEW (Stacked Shift Time & Stacked % / (hrs) Headers)
      ===================================================================== */}
      {viewMode === "table" && (
        <div
          style={{
            backgroundColor: colors.bgCard,
            borderColor: colors.border,
          }}
          className="border rounded-2xl overflow-hidden"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  style={{
                    backgroundColor: colors.bgSecondary,
                    borderColor: colors.border,
                  }}
                  className="border-b"
                >
                  <th
                    rowSpan={2}
                    style={{
                      fontSize: fonts.xs,
                      color: colors.textPrimary,
                      borderColor: colors.border,
                    }}
                    className="p-2 border-r font-extrabold text-center w-10"
                  >
                    No.
                  </th>
                  <th
                    rowSpan={2}
                    style={{
                      fontSize: fonts.xs,
                      color: colors.textPrimary,
                      borderColor: colors.border,
                    }}
                    className="p-2.5 border-r font-extrabold whitespace-nowrap"
                  >
                    Machine Name
                  </th>
                  {visibleShiftColumns.map((col) => (
                    <th
                      key={col.key}
                      colSpan={3}
                      style={{
                        fontSize: fonts.xs,
                        color: colors.textPrimary,
                        borderColor: colors.border,
                      }}
                      className="px-2 py-2 border-r last:border-r-0 font-extrabold text-center"
                    >
                      <div className="leading-tight">{col.label}</div>
                      <div
                        style={{ color: colors.textMuted }}
                        className="text-[13px] font-semibold leading-tight mt-0.5"
                      >
                        ({col.timeRange})
                      </div>
                    </th>
                  ))}
                </tr>

                <tr
                  style={{
                    backgroundColor: colors.bgPrimary,
                    borderColor: colors.border,
                  }}
                  className="border-b"
                >
                  {visibleShiftColumns.map((col) => (
                    <React.Fragment key={`${col.key}-sub`}>
                      <th
                        style={{
                          fontSize: fonts.xs,
                          color: colors.textSecondary,
                          borderColor: colors.border,
                        }}
                        className="px-1.5 py-1.5 border-r font-bold text-center leading-tight"
                      >
                        <div>Operate</div>
                        <div
                          style={{ color: colors.textMuted }}
                          className="text-[10px] font-semibold"
                        >
                          (%)
                        </div>
                      </th>
                      <th
                        style={{
                          fontSize: fonts.xs,
                          color: colors.textSecondary,
                          borderColor: colors.border,
                        }}
                        className="px-1.5 py-1.5 border-r font-bold text-center leading-tight"
                      >
                        <div>Operate</div>
                        <div
                          style={{ color: colors.textMuted }}
                          className="text-[10px] font-semibold"
                        >
                          (hrs)
                        </div>
                      </th>
                      <th
                        style={{
                          fontSize: fonts.xs,
                          color: colors.textSecondary,
                          borderColor: colors.border,
                        }}
                        className="px-1.5 py-1.5 border-r last:border-r-0 font-bold text-center leading-tight"
                      >
                        <div>Idle</div>
                        <div
                          style={{ color: colors.textMuted }}
                          className="text-[10px] font-semibold"
                        >
                          (hrs)
                        </div>
                      </th>
                    </React.Fragment>
                  ))}
                </tr>
              </thead>

              <tbody>
                {searchedRows.map((row) => (
                  <tr
                    key={row.machineId}
                    style={{ borderColor: colors.border }}
                    className="border-b last:border-none hover:bg-black/5 dark:hover:bg-white/5 transition"
                  >
                    <td
                      style={{
                        fontSize: fonts.xs,
                        color: colors.textMuted,
                        borderColor: colors.border,
                      }}
                      className="p-2 border-r text-center font-bold"
                    >
                      {row.slNo}
                    </td>
                    <td
                      style={{
                        fontSize: fonts.xs,
                        color: colors.textPrimary,
                        borderColor: colors.border,
                      }}
                      className="p-2.5 border-r font-extrabold whitespace-nowrap"
                    >
                      {row.machineName}
                    </td>

                    {visibleShiftColumns.map((col) => {
                      const m = row[col.key];
                      const badge = getPctBadgeStyle(m.operatePct);
                      return (
                        <React.Fragment key={`${row.machineId}-${col.key}`}>
                          <td
                            style={{
                              fontSize: fonts.xs,
                              borderColor: colors.border,
                            }}
                            className="px-1.5 py-2 border-r text-center whitespace-nowrap"
                          >
                            <span
                              style={{
                                backgroundColor: badge.bg,
                                borderColor: badge.border,
                                color: badge.text,
                              }}
                              className="inline-block px-2 py-0.5 rounded-full border font-extrabold"
                            >
                              {m.operatePct}%
                            </span>
                          </td>
                          <td
                            style={{
                              fontSize: fonts.xs,
                              color: runningStyle.kpiText,
                              borderColor: colors.border,
                            }}
                            className="px-1.5 py-2 border-r text-center font-bold whitespace-nowrap"
                          >
                            {m.operateHrs.toFixed(1)}h
                          </td>
                          <td
                            style={{
                              fontSize: fonts.xs,
                              color: idleStyle.kpiText,
                              borderColor: colors.border,
                            }}
                            className="px-1.5 py-2 border-r last:border-r-0 text-center font-semibold whitespace-nowrap"
                          >
                            {m.idleHrs.toFixed(1)}h
                          </td>
                        </React.Fragment>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =====================================================================
          VIEW 3: CHART VIEW (Stacked Bar Chart: Operate % vs Idle % + Hours)
      ===================================================================== */}
      {viewMode === "chart" && (
        <div className="space-y-5">
          {/* Chart 1: Stacked Bar Chart Operate % vs Idle % */}
          <div
            style={{
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
            }}
            className="border rounded-2xl p-5"
          >
            <h2
              style={{ fontSize: fonts.base, color: colors.textPrimary }}
              className="font-extrabold mb-4"
            >
              Stacked Bar Chart: Operate % vs Idle % ({monthLabel})
            </h2>

            <div className="h-[380px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  margin={{ top: 10, right: 16, left: 4, bottom: 28 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={colors.chartGrid}
                  />
                  <XAxis
                    dataKey="name"
                    stroke={colors.textMuted}
                    style={{ fontSize: fonts.xs }}
                    angle={-25}
                    textAnchor="end"
                    interval={0}
                  />
                  <YAxis
                    domain={[0, 100]}
                    ticks={[0, 30, 60, 100]}
                    unit="%"
                    stroke={colors.textMuted}
                    style={{ fontSize: fonts.xs }}
                    label={{
                      value: "Percentage (%)",
                      angle: -90,
                      position: "insideLeft",
                      fill: colors.textSecondary,
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  />
                  <Tooltip
                    formatter={(value: any, name: any) => [`${value}%`, name]}
                    contentStyle={{
                      backgroundColor: colors.bgSecondary,
                      borderColor: colors.border,
                      borderRadius: "12px",
                      color: colors.textPrimary,
                      fontSize: fonts.xs,
                    }}
                  />
                  <Legend
                    verticalAlign="bottom"
                    wrapperStyle={{ paddingTop: "20px", fontSize: fonts.xs }}
                  />
                  <Bar
                    dataKey="operatePct"
                    name="Operate %"
                    stackId="a"
                    fill={STATUS_COLORS.Running}
                  />
                  <Bar
                    dataKey="idlePct"
                    name="Idle %"
                    stackId="a"
                    fill={STATUS_COLORS.Idle}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 2: Stacked Bar Chart Monthly Operate Hours vs Idle Hours */}
          <div
            style={{
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
            }}
            className="border rounded-2xl p-5"
          >
            <h2
              style={{ fontSize: fonts.base, color: colors.textPrimary }}
              className="font-extrabold mb-4"
            >
              Stacked Bar Chart: Monthly Operate Hours vs Idle Hours (hrs)
            </h2>

            <div className="h-[350px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  margin={{ top: 10, right: 16, left: 4, bottom: 28 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={colors.chartGrid}
                  />
                  <XAxis
                    dataKey="name"
                    stroke={colors.textMuted}
                    style={{ fontSize: fonts.xs }}
                    angle={-25}
                    textAnchor="end"
                    interval={0}
                  />
                  <YAxis
                    unit="h"
                    stroke={colors.textMuted}
                    style={{ fontSize: fonts.xs }}
                    label={{
                      value: "Hours (hrs)",
                      angle: -90,
                      position: "insideLeft",
                      fill: colors.textSecondary,
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  />
                  <Tooltip
                    formatter={(value: any, name: any) => [`${value} hrs`, name]}
                    contentStyle={{
                      backgroundColor: colors.bgSecondary,
                      borderColor: colors.border,
                      borderRadius: "12px",
                      color: colors.textPrimary,
                      fontSize: fonts.xs,
                    }}
                  />
                  <Legend
                    verticalAlign="bottom"
                    wrapperStyle={{ paddingTop: "20px", fontSize: fonts.xs }}
                  />
                  <Bar
                    dataKey="operateHrs"
                    name="Operate (hrs)"
                    stackId="hrs"
                    fill={STATUS_COLORS.Running}
                  />
                  <Bar
                    dataKey="idleHrs"
                    name="Idle (hrs)"
                    stackId="hrs"
                    fill={STATUS_COLORS.Idle}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}