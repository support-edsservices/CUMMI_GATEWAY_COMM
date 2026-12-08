"use client";

import React, { useState, useMemo } from "react";
import {
  Search,
  Calendar,
  ChevronDown,
  Clock,
  Percent,
  CheckSquare,
  Square,
  Activity,
} from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { useTheme } from "@/context/ThemeContext";
import { FLEET_MACHINES_10 } from "@/data/mockMachines";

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

// Distinct high-contrast colors matching the multi-line reference chart
const MACHINE_LINE_COLORS: Record<string, string> = {
  M01: "#06b6d4", // Cyan
  M02: "#84cc16", // Lime Green
  M03: "#10b981", // Emerald
  M04: "#ef4444", // Red
  M05: "#a855f7", // Purple
  M06: "#eab308", // Yellow/Amber
  M07: "#3b82f6", // Royal Blue
  M08: "#f97316", // Orange
  M09: "#ec4899", // Pink
  M10: "#14b8a6", // Teal
};

// Keys of the fixed "Overall Fleet" line (calculated across all machines)
const OVERALL_PCT = "OVERALL_pct";
const OVERALL_HRS = "OVERALL_hrs";

// Longest Start → End range that will be drawn
const MAX_RANGE_DAYS = 366;

const pad2 = (n: number) => String(n).padStart(2, "0");

// "2026-11-05" -> Date (local time). Returns null if the text is not a date.
function parseInputDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function formatShortDate(d: Date): string {
  return `${pad2(d.getDate())} ${MONTHS[d.getMonth()].short} ${d.getFullYear()}`;
}

// Builds ONE day row (all machines) – used by Day-Wise and Date Range views
function buildDayRow(
  dateObj: Date,
  label: string,
  fullLabel: string,
  beyondCutoff: boolean
): Record<string, any> {
  const day = dateObj.getDate();
  const month = dateObj.getMonth();
  const dayOfWeek = dateObj.getDay(); // 0 = Sun

  const row: Record<string, any> = { label, fullLabel };

  FLEET_MACHINES_10.forEach((machine, mIdx) => {
    if (beyondCutoff) {
      row[`${machine.id}_pct`] = null;
      row[`${machine.id}_hrs`] = null;
      return;
    }

    // Realistic shop-floor dip on Sundays/shutdowns
    const isShutdownDay =
      dayOfWeek === 0 || day === 2 || day === 3 || day === 19;

    const basePct =
      machine.status === "Running"
        ? 46 + (mIdx % 4) * 5
        : machine.status === "Idle"
        ? 28 + (mIdx % 3) * 4
        : machine.status === "Maintenance"
        ? 18 + (mIdx % 3) * 3
        : 34 + (mIdx % 4) * 4;

    const wave =
      Math.sin((day + mIdx * 2 + month) * 0.75) * 9 +
      Math.cos((day * 1.5 + mIdx) * 0.5) * 5;

    const pct = isShutdownDay
      ? mIdx === 0 && day === 18
        ? 19
        : 0
      : Math.min(96, Math.max(6, Number((basePct + wave).toFixed(1))));

    // Scheduled shift capacity = 16 hrs/day
    const hrs = Number(((pct / 100) * 16).toFixed(1));

    row[`${machine.id}_pct`] = pct;
    row[`${machine.id}_hrs`] = hrs;
  });

  return row;
}

export default function OperatingHoursAndPercentagePage() {
  const { fonts, colors } = useTheme();

  // View Mode: "day" (Day-Wise) | "month" (Month-Wise) | "range" (Start → End date)
  const [viewType, setViewType] = useState<"day" | "month" | "range">("day");

  // Metric Mode: "percentage" | "hours" | "both"
  const [metricMode, setMetricMode] = useState<"percentage" | "hours" | "both">(
    "both"
  );

  // Day-Wise inputs (Month dropdown + Year input)
  const [selectedMonth, setSelectedMonth] = useState<number>(10); // November
  const [dayWiseYear, setDayWiseYear] = useState<number>(2026);

  // Month-Wise input (Year input)
  const [monthWiseYear, setMonthWiseYear] = useState<number>(2026);

  // Date Range inputs (Start date + End date)
  const [rangeStart, setRangeStart] = useState<string>("2026-11-01");
  const [rangeEnd, setRangeEnd] = useState<string>("2026-11-24");

  // Machine search + multi-select checkboxes (All checked by default)
  const [machineSearch, setMachineSearch] = useState<string>("");
  const [checkedMachineIds, setCheckedMachineIds] = useState<string[]>(() =>
    FLEET_MACHINES_10.map((m) => m.id)
  );

  // Legend toggle state (stores dataKeys hidden by clicking the legend items)
  const [hiddenSeries, setHiddenSeries] = useState<Record<string, boolean>>({});

  const toggleLegendSeries = (dataKey: string) => {
    setHiddenSeries((prev) => ({
      ...prev,
      [dataKey]: !prev[dataKey],
    }));
  };

  // Filtered machines for the checkbox strip
  const visibleCheckboxMachines = useMemo(() => {
    const q = machineSearch.trim().toLowerCase();
    if (!q) return FLEET_MACHINES_10;
    return FLEET_MACHINES_10.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        m.deviceName.toLowerCase().includes(q) ||
        m.bay.toLowerCase().includes(q)
    );
  }, [machineSearch]);

  const toggleMachineCheckbox = (id: string) => {
    setCheckedMachineIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    setCheckedMachineIds(FLEET_MACHINES_10.map((m) => m.id));
    setHiddenSeries({}); // Also re-enable any lines hidden via legend clicks
  };

  const handleClearAll = () => {
    setCheckedMachineIds([]);
  };

  // Build Day-Wise Multi-Machine Dataset (Days 1..28/30/31)
  const dayWiseChartData = useMemo(() => {
    const safeYear =
      dayWiseYear >= 2000 && dayWiseYear <= 2100 ? dayWiseYear : 2026;
    const daysInMonth = new Date(safeYear, selectedMonth + 1, 0).getDate();
    const monthShort = MONTHS[selectedMonth]?.short || "Nov";

    // Simulate current date cutoff (Nov 24, 2026) so future days show blank axis ticks
    const isCurrentMonthYear = safeYear === 2026 && selectedMonth === 10;
    const activeCutoffDay = isCurrentMonthYear ? 24 : daysInMonth;

    return Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      const dateObj = new Date(safeYear, selectedMonth, day);
      return buildDayRow(
        dateObj,
        String(day),
        `${monthShort} ${pad2(day)}, ${safeYear}`,
        day > activeCutoffDay
      );
    });
  }, [selectedMonth, dayWiseYear]);

  // Build Month-Wise Multi-Machine Dataset (Jan..Dec for entered Year)
  const monthWiseChartData = useMemo(() => {
    const safeYear =
      monthWiseYear >= 2000 && monthWiseYear <= 2100 ? monthWiseYear : 2026;

    return MONTHS.map((m) => {
      const daysInMonth = new Date(safeYear, m.value + 1, 0).getDate();
      const maxMonthlyHours = Math.round(daysInMonth * 0.86) * 16; // ~26 working days * 16 hrs

      const row: Record<string, any> = {
        label: m.short,
        fullLabel: `${m.label} ${safeYear}`,
      };

      FLEET_MACHINES_10.forEach((machine, mIdx) => {
        const basePct =
          machine.status === "Running"
            ? 68 + (mIdx % 4) * 5
            : machine.status === "Idle"
            ? 44 + (mIdx % 3) * 4
            : machine.status === "Maintenance"
            ? 32 + (mIdx % 3) * 4
            : 52 + (mIdx % 4) * 4;

        const seasonalWave =
          Math.sin((m.value + 1 + mIdx * 1.8) * 0.65) * 10 +
          ((safeYear % 4) - 1.5) * 2;

        const pct = Math.min(
          97,
          Math.max(15, Number((basePct + seasonalWave).toFixed(1)))
        );
        const hrs = Number(((pct / 100) * maxMonthlyHours).toFixed(1));

        row[`${machine.id}_pct`] = pct;
        row[`${machine.id}_hrs`] = hrs;
      });

      return row;
    });
  }, [monthWiseYear]);

  // Build Date-Range Dataset (every day from Start date to End date)
  const rangeResult = useMemo(() => {
    const s = parseInputDate(rangeStart);
    const e = parseInputDate(rangeEnd);
    if (!s || !e) {
      return {
        rows: [] as Record<string, any>[],
        from: null as Date | null,
        to: null as Date | null,
        swapped: false,
        clamped: false,
      };
    }

    // If End is before Start, swap them
    const swapped = s.getTime() > e.getTime();
    const from = swapped ? e : s;
    let to = swapped ? s : e;

    // Limit the range so the chart stays readable
    const totalDays =
      Math.round((to.getTime() - from.getTime()) / 86400000) + 1;
    const clamped = totalDays > MAX_RANGE_DAYS;
    if (clamped) {
      to = new Date(
        from.getFullYear(),
        from.getMonth(),
        from.getDate() + MAX_RANGE_DAYS - 1
      );
    }
    const count = clamped ? MAX_RANGE_DAYS : totalDays;

    const sameMonth =
      from.getMonth() === to.getMonth() &&
      from.getFullYear() === to.getFullYear();

    const rows = Array.from({ length: count }, (_, i) => {
      const d = new Date(
        from.getFullYear(),
        from.getMonth(),
        from.getDate() + i
      );
      const short = MONTHS[d.getMonth()].short;
      const label = sameMonth
        ? String(d.getDate())
        : `${pad2(d.getDate())} ${short}`;
      const fullLabel = `${short} ${pad2(d.getDate())}, ${d.getFullYear()}`;

      // Same simulated "today" cutoff as the Day-Wise view (Nov 24, 2026)
      const beyondCutoff =
        d.getFullYear() === 2026 && d.getMonth() === 10 && d.getDate() > 24;

      return buildDayRow(d, label, fullLabel, beyondCutoff);
    });

    return { rows, from, to, swapped, clamped };
  }, [rangeStart, rangeEnd]);

  const activeData =
    viewType === "day"
      ? dayWiseChartData
      : viewType === "month"
      ? monthWiseChartData
      : rangeResult.rows;

  // Machines that are currently ticked
  const selectedMachines = useMemo(
    () => FLEET_MACHINES_10.filter((m) => checkedMachineIds.includes(m.id)),
    [checkedMachineIds]
  );

  // Fixed "Overall Fleet" values across ALL machines (independent of selected machines)
  const chartData = useMemo(
    () =>
      activeData.map((row) => {
        let sumPct = 0;
        let sumHrs = 0;
        let count = 0;
        FLEET_MACHINES_10.forEach((m) => {
          const p = row[`${m.id}_pct`];
          const h = row[`${m.id}_hrs`];
          if (typeof p === "number" && typeof h === "number") {
            sumPct += p;
            sumHrs += h;
            count += 1;
          }
        });
        return {
          ...row,
          [OVERALL_PCT]: count ? Number((sumPct / count).toFixed(1)) : null,
          [OVERALL_HRS]: count ? Number((sumHrs / count).toFixed(1)) : null,
        } as Record<string, any>;
      }),
    [activeData]
  );

  // Interactive & Responsive Legend renderer (click any item to enable/disable its line)
  const renderInteractiveLegend = (props: any) => {
    const { payload } = props;
    if (!payload || payload.length === 0) return null;

    return (
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 pt-4 px-1 sm:px-3 max-h-28 overflow-y-auto">
        {payload.map((entry: any, index: number) => {
          const dataKey = String(entry.dataKey || "");
          const isHidden = Boolean(hiddenSeries[dataKey]);
          const isOverall =
            dataKey === OVERALL_PCT || dataKey === OVERALL_HRS;

          return (
            <button
              key={`legend-${dataKey || index}`}
              type="button"
              onClick={() => dataKey && toggleLegendSeries(dataKey)}
              title={
                isHidden
                  ? `Click to show ${entry.value}`
                  : `Click to hide ${entry.value}`
              }
              style={{
                borderColor: isHidden ? colors.border : "transparent",
                backgroundColor: isHidden ? "transparent" : colors.bgPrimary,
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition cursor-pointer select-none shrink-0 ${
                isHidden
                  ? "opacity-45 hover:opacity-75"
                  : "opacity-100 hover:opacity-85"
              }`}
            >
              {isOverall ? (
                <span
                  style={{ borderColor: entry.color }}
                  className="w-4 border-t-2 border-dashed inline-block"
                />
              ) : (
                <span
                  style={{ backgroundColor: entry.color }}
                  className="h-2.5 w-2.5 rounded-full inline-block"
                />
              )}
              <span
                style={{
                  fontSize: fonts.xs,
                  color: isHidden ? colors.textMuted : colors.textPrimary,
                }}
                className={`font-bold whitespace-nowrap ${
                  isHidden ? "line-through" : ""
                }`}
              >
                {entry.value}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  // Text used in the header and chart sub-titles
  const rangeText =
    rangeResult.from && rangeResult.to
      ? `${formatShortDate(rangeResult.from)} to ${formatShortDate(
          rangeResult.to
        )}`
      : "select Start and End date";

  const pctSubtitle =
    viewType === "day"
      ? `Daily operating percentage across ${MONTHS[selectedMonth].label} ${dayWiseYear}`
      : viewType === "month"
      ? `Monthly operating percentage across Year ${monthWiseYear}`
      : `Daily operating percentage from ${rangeText}`;

  const hrsSubtitle =
    viewType === "day"
      ? `Daily operating runtime hours across ${MONTHS[selectedMonth].label} ${dayWiseYear}`
      : viewType === "month"
      ? `Monthly operating runtime hours across Year ${monthWiseYear}`
      : `Daily operating runtime hours from ${rangeText}`;

  const xAxisTitle =
    viewType === "day" ? "Day" : viewType === "month" ? "Month" : "Date";

  // For long ranges, skip some X labels so they do not overlap
  const xAxisInterval: number | "preserveEnd" =
    viewType === "range" && chartData.length > 31
      ? Math.ceil(chartData.length / 15) - 1
      : "preserveEnd";

  // Slightly smaller dots on long ranges
  const dotRadius = viewType === "range" && chartData.length > 62 ? 0 : 3;

  return (
    <div className="w-full space-y-2">
      {/* =====================================================================
          ROW 1: HEADER + DAY-WISE / MONTH-WISE / DATE RANGE CONTROLS
      ===================================================================== */}
      <div
        style={{
          backgroundColor: colors.bgCard,
          borderColor: colors.border,
        }}
        className="border rounded-2xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4"
      >
        <div className="flex items-center gap-3">
          <div
            style={{
              backgroundColor: colors.accentBg,
              borderColor: colors.accent,
            }}
            className="h-11 w-11 rounded-xl border flex items-center justify-center shrink-0"
          >
            <Activity style={{ color: colors.accent }} className="h-5 w-5" />
          </div>
          <div>
            <h1
              style={{ fontSize: fonts.xl, color: colors.textPrimary }}
              className="font-extrabold tracking-tight"
            >
              Machine Utilization Report
            </h1>
          </div>
        </div>

        {/* Controls: Metric Switcher + Period Switcher + Date Inputs */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Metric Display Filter: Both | Percentage (%) | Hours (hrs) */}
          <div
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
            }}
            className="inline-flex p-1 rounded-xl border"
          >
            {[
              { id: "both", label: "Hours & %" },
              { id: "percentage", label: "Percentage (%)" },
              { id: "hours", label: "Hours (hrs)" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() =>
                  setMetricMode(tab.id as "percentage" | "hours" | "both")
                }
                style={{
                  fontSize: fonts.xs,
                  backgroundColor:
                    metricMode === tab.id ? colors.accentBg : "transparent",
                  color:
                    metricMode === tab.id
                      ? colors.accent
                      : colors.textSecondary,
                }}
                className="px-3 py-1.5 rounded-lg font-bold transition"
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Period Switcher: Day-Wise | Month-Wise | Date Range */}
          <div
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
            }}
            className="inline-flex p-1 rounded-xl border"
          >
            <button
              type="button"
              onClick={() => setViewType("day")}
              style={{
                fontSize: fonts.xs,
                backgroundColor:
                  viewType === "day" ? colors.accentBg : "transparent",
                color:
                  viewType === "day" ? colors.accent : colors.textSecondary,
              }}
              className="px-3.5 py-1.5 rounded-lg font-bold transition"
            >
              Day-Wise
            </button>
            <button
              type="button"
              onClick={() => setViewType("month")}
              style={{
                fontSize: fonts.xs,
                backgroundColor:
                  viewType === "month" ? colors.accentBg : "transparent",
                color:
                  viewType === "month" ? colors.accent : colors.textSecondary,
              }}
              className="px-3.5 py-1.5 rounded-lg font-bold transition"
            >
              Month-Wise
            </button>
            <button
              type="button"
              onClick={() => setViewType("range")}
              style={{
                fontSize: fonts.xs,
                backgroundColor:
                  viewType === "range" ? colors.accentBg : "transparent",
                color:
                  viewType === "range" ? colors.accent : colors.textSecondary,
              }}
              className="px-3.5 py-1.5 rounded-lg font-bold transition"
            >
              Date Range
            </button>
          </div>

          {/* Conditional Inputs */}
          {viewType === "day" && (
            <div className="flex items-center gap-2">
              <div className="relative">
                <Calendar
                  style={{ color: colors.textMuted }}
                  className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                />
                <select
                  aria-label="Select Month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  style={{
                    backgroundColor: colors.bgPrimary,
                    borderColor: colors.border,
                    color: colors.textPrimary,
                    fontSize: fonts.xs,
                  }}
                  className="appearance-none pl-9 pr-8 py-2 rounded-xl border font-bold outline-none cursor-pointer"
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

              <input
                type="number"
                aria-label="Enter Year"
                min={2000}
                max={2100}
                value={dayWiseYear}
                onChange={(e) => setDayWiseYear(Number(e.target.value))}
                placeholder="Year"
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                  fontSize: fonts.xs,
                }}
                className="w-24 px-3 py-2 rounded-xl border font-bold outline-none focus:ring-2 focus:ring-cyan-500/40"
              />
            </div>
          )}

          {viewType === "month" && (
            <div className="flex items-center gap-2">
              <span
                style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                className="font-bold"
              >
                Enter Year:
              </span>
              <input
                type="number"
                aria-label="Enter Year for Month-Wise"
                min={2000}
                max={2100}
                value={monthWiseYear}
                onChange={(e) => setMonthWiseYear(Number(e.target.value))}
                placeholder="YYYY"
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                  fontSize: fonts.xs,
                }}
                className="w-28 px-3 py-2 rounded-xl border font-bold outline-none focus:ring-2 focus:ring-cyan-500/40"
              />
            </div>
          )}

          {viewType === "range" && (
            <div className="flex flex-wrap items-center gap-2">
              <span
                style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                className="font-bold"
              >
                Start:
              </span>
              <input
                type="date"
                aria-label="Start date"
                value={rangeStart}
                max={rangeEnd || undefined}
                onChange={(e) => setRangeStart(e.target.value)}
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                  fontSize: fonts.xs,
                }}
                className="px-3 py-2 rounded-xl border font-bold outline-none focus:ring-2 focus:ring-cyan-500/40"
              />
              <span
                style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                className="font-bold"
              >
                End:
              </span>
              <input
                type="date"
                aria-label="End date"
                value={rangeEnd}
                min={rangeStart || undefined}
                onChange={(e) => setRangeEnd(e.target.value)}
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                  fontSize: fonts.xs,
                }}
                className="px-3 py-2 rounded-xl border font-bold outline-none focus:ring-2 focus:ring-cyan-500/40"
              />
            </div>
          )}
        </div>
      </div>

      {/* Notes for the Date Range view */}
      {viewType === "range" &&
        (!rangeResult.from ||
          rangeResult.swapped ||
          rangeResult.clamped) && (
          <div
            style={{
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
              color: colors.textSecondary,
              fontSize: fonts.xs,
            }}
            className="border rounded-2xl px-4 py-2.5 font-bold"
          >
            {!rangeResult.from
              ? "Please select both a Start date and an End date."
              : rangeResult.swapped
              ? "End date was before Start date, so the dates were swapped."
              : `Range is limited to ${MAX_RANGE_DAYS} days, showing ${rangeText}.`}
          </div>
        )}

      {/* =====================================================================
          ROW 2: SEARCH BAR + MACHINE CHECKBOX FILTER STRIP
      ===================================================================== */}
      <div
        style={{
          backgroundColor: colors.bgCard,
          borderColor: colors.border,
        }}
        className="border rounded-2xl p-4 space-y-3.5"
      >
        {/* Top Search Input + Select All / Clear Quick Actions */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1">
            <Search
              style={{ color: colors.textMuted }}
              className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2"
            />
            <input
              type="text"
              value={machineSearch}
              onChange={(e) => setMachineSearch(e.target.value)}
              placeholder="Search machines (e.g., M01, VF-2SS, Milling)..."
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
                color: colors.textPrimary,
                fontSize: fonts.xs,
              }}
              className="w-full pl-10 pr-4 py-2 rounded-xl border outline-none focus:ring-2 focus:ring-cyan-500/40"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSelectAll}
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
                color: colors.accent,
                fontSize: fonts.xs,
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border font-bold hover:opacity-85 transition"
            >
              <CheckSquare className="h-3.5 w-3.5" />
              <span>Select All</span>
            </button>

            <button
              type="button"
              onClick={handleClearAll}
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
                color: colors.textSecondary,
                fontSize: fonts.xs,
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border font-bold hover:opacity-85 transition"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        {/* Horizontal Machine Checkbox List (All Checked by Default) */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 pt-1">
          {visibleCheckboxMachines.map((m) => {
            const isChecked = checkedMachineIds.includes(m.id);
            const lineColor = MACHINE_LINE_COLORS[m.id] || "#06b6d4";

            return (
              <label
                key={m.id}
                className="inline-flex items-center gap-2 cursor-pointer select-none group"
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggleMachineCheckbox(m.id)}
                  className="h-4 w-4 rounded accent-blue-500 cursor-pointer"
                />
                <span
                  style={{ backgroundColor: lineColor }}
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                />
                <span
                  style={{
                    fontSize: fonts.xs,
                    color: isChecked ? colors.textPrimary : colors.textMuted,
                  }}
                  className="font-bold tracking-wide uppercase group-hover:opacity-85 transition"
                >
                  {m.id} – {m.deviceName}
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {/* =====================================================================
          ROW 3: MULTI-MACHINE SMOOTH LINE CHART — OPERATE IN PERCENTAGE (%)
      ===================================================================== */}
      {(metricMode === "both" || metricMode === "percentage") && (
        <div
          style={{
            backgroundColor: colors.bgCard,
            borderColor: colors.border,
          }}
          className="border rounded-2xl p-4 sm:p-5"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Percent style={{ color: colors.accent }} className="h-5 w-5" />
              <div>
                <h2
                  style={{ fontSize: fonts.base, color: colors.textPrimary }}
                  className="font-extrabold"
                >
                  Operate in Percentage (%) — All Selected Machines
                </h2>
                <p style={{ fontSize: fonts.xs, color: colors.textMuted }}>
                  {pctSubtitle}
                </p>
              </div>
            </div>
          </div>

          <div className="h-[430px] sm:h-[390px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={chartData}
                margin={{ top: 10, right: 16, left: 4, bottom: 16 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={colors.chartGrid}
                />
                <XAxis
                  dataKey="label"
                  interval={xAxisInterval}
                  stroke={colors.textMuted}
                  style={{ fontSize: fonts.xs }}
                  label={{
                    value: xAxisTitle,
                    position: "insideBottom",
                    offset: -10,
                    fill: colors.textSecondary,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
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
                  labelFormatter={(_, payload) =>
                    payload?.[0]?.payload?.fullLabel || ""
                  }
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
                  content={renderInteractiveLegend}
                />

                {selectedMachines.map((m) => {
                  const strokeColor = MACHINE_LINE_COLORS[m.id] || "#06b6d4";
                  const dataKey = `${m.id}_pct`;
                  return (
                    <Line
                      key={m.id}
                      type="monotone"
                      dataKey={dataKey}
                      name={`${m.id} (${m.deviceName})`}
                      stroke={strokeColor}
                      strokeWidth={2.2}
                      hide={Boolean(hiddenSeries[dataKey])}
                      connectNulls={false}
                      dot={
                        dotRadius > 0
                          ? {
                              r: dotRadius,
                              fill: strokeColor,
                              strokeWidth: 1.5,
                              stroke: colors.bgCard,
                            }
                          : false
                      }
                      activeDot={{ r: 5 }}
                    />
                  );
                })}

                {/* Fixed Overall Fleet line (always available, clickable in legend) */}
                <Line
                  key="overall-pct"
                  type="monotone"
                  dataKey={OVERALL_PCT}
                  name="Overall Fleet (Avg)"
                  stroke={colors.textPrimary}
                  strokeWidth={3.5}
                  strokeDasharray="8 4"
                  hide={Boolean(hiddenSeries[OVERALL_PCT])}
                  connectNulls={false}
                  dot={false}
                  activeDot={{ r: 6 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* =====================================================================
          ROW 4: MULTI-MACHINE SMOOTH LINE CHART — OPERATE IN HOURS (HRS)
      ===================================================================== */}
      {(metricMode === "both" || metricMode === "hours") && (
        <div
          style={{
            backgroundColor: colors.bgCard,
            borderColor: colors.border,
          }}
          className="border rounded-2xl p-4 sm:p-5"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-emerald-500" />
              <div>
                <h2
                  style={{ fontSize: fonts.base, color: colors.textPrimary }}
                  className="font-extrabold"
                >
                  Operate in Hours (hrs) — All Selected Machines
                </h2>
                <p style={{ fontSize: fonts.xs, color: colors.textMuted }}>
                  {hrsSubtitle}
                </p>
              </div>
            </div>
          </div>

          <div className="h-[430px] sm:h-[390px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={chartData}
                margin={{ top: 10, right: 16, left: 4, bottom: 16 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={colors.chartGrid}
                />
                <XAxis
                  dataKey="label"
                  interval={xAxisInterval}
                  stroke={colors.textMuted}
                  style={{ fontSize: fonts.xs }}
                  label={{
                    value: xAxisTitle,
                    position: "insideBottom",
                    offset: -10,
                    fill: colors.textSecondary,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                />
                <YAxis
                  unit="h"
                  stroke={colors.textMuted}
                  style={{ fontSize: fonts.xs }}
                  label={{
                    value: "Operating Hours (hrs)",
                    angle: -90,
                    position: "insideLeft",
                    fill: colors.textSecondary,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                />
                <Tooltip
                  labelFormatter={(_, payload) =>
                    payload?.[0]?.payload?.fullLabel || ""
                  }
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
                  content={renderInteractiveLegend}
                />

                {selectedMachines.map((m) => {
                  const strokeColor = MACHINE_LINE_COLORS[m.id] || "#10b981";
                  const dataKey = `${m.id}_hrs`;
                  return (
                    <Line
                      key={m.id}
                      type="monotone"
                      dataKey={dataKey}
                      name={`${m.id} (${m.deviceName})`}
                      stroke={strokeColor}
                      strokeWidth={2.2}
                      hide={Boolean(hiddenSeries[dataKey])}
                      connectNulls={false}
                      dot={
                        dotRadius > 0
                          ? {
                              r: dotRadius,
                              fill: strokeColor,
                              strokeWidth: 1.5,
                              stroke: colors.bgCard,
                            }
                          : false
                      }
                      activeDot={{ r: 5 }}
                    />
                  );
                })}

                {/* Fixed Overall Fleet line (always available, clickable in legend) */}
                <Line
                  key="overall-hrs"
                  type="monotone"
                  dataKey={OVERALL_HRS}
                  name="Overall Fleet (Avg per machine)"
                  stroke={colors.textPrimary}
                  strokeWidth={3.5}
                  strokeDasharray="8 4"
                  hide={Boolean(hiddenSeries[OVERALL_HRS])}
                  connectNulls={false}
                  dot={false}
                  activeDot={{ r: 6 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}