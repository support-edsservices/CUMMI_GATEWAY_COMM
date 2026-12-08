"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  BarChart3,
  PieChart as PieChartIcon,
  ShieldAlert,
  Calendar,
  CalendarDays,
  Flame,
  TrendingUp,
  Filter,
  AlertTriangle,
} from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const DYNAMIC_PALETTE = [
  "#f43f5e",
  "#06b6d4",
  "#ef4444",
  "#f59e0b",
  "#8b5cf6",
  "#10b981",
  "#3b82f6",
  "#ec4899",
  "#14b8a6",
  "#eab308",
  "#6366f1",
  "#f97316",
];

interface MachineOption {
  sl_no: number;
  tagNo: string;
  machineName: string;
}

interface DayPoint {
  day: number;
  count: number;
}

interface MonthPoint {
  monthIndex: number;
  label: string;
  count: number;
}

interface CategoryPoint {
  category: string;
  count: number;
  pct: number;
  color: string;
}

function getTodayIST(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export default function AlarmGraphicalAnalyticsPage() {
  const { fonts, colors, mode } = useTheme();
  const { accessToken } = useAuth();

  // Fixed reference date for Top KPI Stats (Today & Current Month)
  const todayDate = useMemo(() => getTodayIST(), []);
  const [todayYear, todayMonth] = useMemo(() => {
    const [y, m] = todayDate.split("-").map(Number);
    return [y || 2026, m || 12];
  }, [todayDate]);

  // Controls ONLY Row 1 (Day-Wise & Month-Wise charts)
  const [selectedYear, setSelectedYear] = useState<number>(todayYear);
  const [selectedMonth, setSelectedMonth] = useState<number>(todayMonth);

  // Controls ONLY Row 2 (Alarm by Category)
  const [chosenDate, setChosenDate] = useState<string>(todayDate);

  // Global Machine Filter
  const [selectedMachine, setSelectedMachine] = useState<string>("ALL");

  const [machines, setMachines] = useState<MachineOption[]>([]);

  // Section 1 State: Top KPI Stats
  const [todayTotal, setTodayTotal] = useState<number>(0);
  const [monthTotal, setMonthTotal] = useState<number>(0);
  const [topAlarm, setTopAlarm] = useState<{
    num: string;
    title: string;
    count: number;
  }>({ num: "-", title: "None", count: 0 });
  const [isLoadingKpis, setIsLoadingKpis] = useState<boolean>(true);

  // Section 2 State: Day-Wise & Month-Wise Charts
  const [dayWiseItems, setDayWiseItems] = useState<DayPoint[]>([]);
  const [monthWiseItems, setMonthWiseItems] = useState<MonthPoint[]>([]);
  const [isLoadingCharts, setIsLoadingCharts] = useState<boolean>(true);

  // Section 3 State: Alarm by Category (Chosen Date)
  const [rawCategories, setRawCategories] = useState<
    { category: string; count: number; pct: number }[]
  >([]);
  const [isLoadingCategory, setIsLoadingCategory] = useState<boolean>(true);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [hoveredDay, setHoveredDay] = useState<{ day: number; count: number } | null>(null);
  const [hoveredMonth, setHoveredMonth] = useState<{ label: string; count: number } | null>(null);
  const [hoveredCategory, setHoveredCategory] = useState<{
    category: string;
    count: number;
    pct: number;
  } | null>(null);

  const validYear =
    selectedYear >= 1000 && selectedYear <= 9999 ? selectedYear : todayYear;

  const getAuthToken = useCallback(() => {
    return (
      accessToken ||
      (typeof window !== "undefined"
        ? localStorage.getItem("access_token")
        : null)
    );
  }, [accessToken]);

  // 1. Fetch ONLY Top KPI Stats (tied strictly to todayDate & selectedMachine)
  const fetchTopKpis = useCallback(async () => {
    setIsLoadingKpis(true);
    try {
      const token = getAuthToken();
      const params = new URLSearchParams({
        year: String(todayYear),
        month: String(todayMonth),
        chosen_date: todayDate,
        tag_no: selectedMachine,
      });

      const res = await fetch(
        `${BASE_URL}/api/history/alarms/analytics?${params.toString()}`,
        {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          credentials: "include",
        }
      );

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to load KPI stats.");
      }

      setMachines(data.machines || []);
      setTodayTotal(data.kpis?.todayTotal ?? 0);
      setMonthTotal(data.kpis?.monthTotal ?? 0);
      setTopAlarm(
        data.kpis?.topAlarm || { num: "-", title: "None", count: 0 }
      );
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error loading KPI stats."
      );
    } finally {
      setIsLoadingKpis(false);
    }
  }, [getAuthToken, todayYear, todayMonth, todayDate, selectedMachine]);

  // 2. Fetch ONLY Day-Wise & Month-Wise Charts (tied strictly to validYear, selectedMonth, selectedMachine)
  const fetchPeriodCharts = useCallback(async () => {
    setIsLoadingCharts(true);
    try {
      const token = getAuthToken();
      const params = new URLSearchParams({
        year: String(validYear),
        month: String(selectedMonth),
        chosen_date: todayDate,
        tag_no: selectedMachine,
      });

      const res = await fetch(
        `${BASE_URL}/api/history/alarms/analytics?${params.toString()}`,
        {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          credentials: "include",
        }
      );

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to load chart analytics.");
      }

      setDayWiseItems(data.dayWise || []);
      setMonthWiseItems(data.monthWise || []);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error loading chart analytics."
      );
    } finally {
      setIsLoadingCharts(false);
    }
  }, [getAuthToken, validYear, selectedMonth, todayDate, selectedMachine]);

  // 3. Fetch ONLY Bottom Category Breakdown (tied strictly to chosenDate & selectedMachine)
  const fetchCategoryBreakdown = useCallback(async () => {
    setIsLoadingCategory(true);
    try {
      const token = getAuthToken();
      const [cYear, cMonth] = chosenDate.split("-").map(Number);
      const params = new URLSearchParams({
        year: String(cYear || todayYear),
        month: String(cMonth || todayMonth),
        chosen_date: chosenDate,
        tag_no: selectedMachine,
      });

      const res = await fetch(
        `${BASE_URL}/api/history/alarms/analytics?${params.toString()}`,
        {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          credentials: "include",
        }
      );

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to load category breakdown.");
      }

      setRawCategories(data.categoryBreakdown?.rows || []);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error loading category breakdown."
      );
    } finally {
      setIsLoadingCategory(false);
    }
  }, [getAuthToken, chosenDate, todayYear, todayMonth, selectedMachine]);

  useEffect(() => {
    fetchTopKpis();
  }, [fetchTopKpis]);

  useEffect(() => {
    fetchPeriodCharts();
  }, [fetchPeriodCharts]);

  useEffect(() => {
    fetchCategoryBreakdown();
  }, [fetchCategoryBreakdown]);

  // Changing Year or Month ONLY affects Day-Wise & Month-Wise charts
  const handleYearChange = (newYear: number) => {
    setSelectedYear(newYear);
  };

  const handleMonthChange = (newMonth: number) => {
    setSelectedMonth(newMonth);
  };

  // Changing chosenDate ONLY affects Row 2 (Alarm by Category)
  const handleChosenDateChange = (newDate: string) => {
    if (newDate) {
      setChosenDate(newDate);
    }
  };

  const dayMaxCount = useMemo(
    () => Math.max(1, ...dayWiseItems.map((c) => c.count)),
    [dayWiseItems]
  );

  const monthMaxCount = useMemo(
    () => Math.max(1, ...monthWiseItems.map((c) => c.count)),
    [monthWiseItems]
  );

  const yearTotal = useMemo(
    () => monthWiseItems.reduce((acc, c) => acc + c.count, 0),
    [monthWiseItems]
  );

  const categoryBreakdown = useMemo(() => {
    const rows: CategoryPoint[] = rawCategories.map((item, idx) => ({
      ...item,
      color: DYNAMIC_PALETTE[idx % DYNAMIC_PALETTE.length],
    }));
    const total = rows.reduce((acc, r) => acc + r.count, 0);
    const maxCount = Math.max(1, ...rows.map((r) => r.count));
    return { rows, total, maxCount };
  }, [rawCategories]);

  const donutRadius = 64;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let cumulativeFraction = 0;

  return (
    <div className="w-full space-y-2">
      {/* HEADER + MACHINE FILTER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1
            style={{ fontSize: fonts["3xl"], color: colors.textPrimary }}
            className="font-bold tracking-tight mt-1 flex items-center gap-2.5"
          >
            <BarChart3 className="h-7 w-7 text-rose-500" />
            Alarm Dashboard & Analytics
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <Filter className="h-4 w-4 text-amber-500" />
          <select
            value={selectedMachine}
            onChange={(e) => setSelectedMachine(e.target.value)}
            style={{
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
              color: colors.textPrimary,
              fontSize: fonts.xs,
            }}
            className="px-3.5 py-2 rounded-xl border font-bold outline-none cursor-pointer"
          >
            <option value="ALL">All Configured Machines</option>
            {machines.map((m) => (
              <option key={m.sl_no} value={m.tagNo}>
                {m.tagNo} – {m.machineName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ERROR BANNER */}
      {errorMsg && (
        <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span style={{ fontSize: fonts.xs }} className="font-semibold">
              {errorMsg}
            </span>
          </div>
          <button
            onClick={() => {
              fetchTopKpis();
              fetchPeriodCharts();
              fetchCategoryBreakdown();
            }}
            style={{ fontSize: fonts.xs }}
            className="px-3 py-1 rounded-lg bg-rose-500/20 font-bold hover:bg-rose-500/30 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* TOP KPI STATS (3 CARDS — Independent of Chart & Category Filters) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 w-full">
        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="border rounded-2xl p-3 flex items-center justify-between"
        >
          <div>
            <p
              style={{ fontSize: fonts.xs, color: colors.textMuted }}
              className="font-bold uppercase tracking-wider"
            >
              Today Alarms Total ({todayDate})
            </p>
            <p
              style={{ fontSize: fonts["3xl"], color: "#f43f5e" }}
              className="font-extrabold mt-1.5 font-mono"
            >
              {isLoadingKpis ? "..." : todayTotal}
            </p>
          </div>
          <div className="h-12 w-12 rounded-2xl bg-rose-500/15 flex items-center justify-center shrink-0">
            <ShieldAlert className="h-6 w-6 text-rose-500" />
          </div>
        </div>

        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="border rounded-2xl p-3 flex items-center justify-between"
        >
          <div>
            <p
              style={{ fontSize: fonts.xs, color: colors.textMuted }}
              className="font-bold uppercase tracking-wider"
            >
              This Month Alarms ({MONTH_NAMES[todayMonth - 1]} {todayYear})
            </p>
            <p
              style={{ fontSize: fonts["3xl"], color: colors.accent }}
              className="font-extrabold mt-1.5 font-mono"
            >
              {isLoadingKpis ? "..." : monthTotal}
            </p>
          </div>
          <div className="h-12 w-12 rounded-2xl bg-cyan-500/15 flex items-center justify-center shrink-0">
            <CalendarDays className="h-6 w-6 text-cyan-500" />
          </div>
        </div>

        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="border rounded-2xl p-3 flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <p
              style={{ fontSize: fonts.xs, color: colors.textMuted }}
              className="font-bold uppercase tracking-wider"
            >
              Most Frequent Alarm
            </p>
            <div className="flex items-center gap-2 mt-1.5">
              <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-500 font-mono font-extrabold text-xs shrink-0">
                #{topAlarm.num}
              </span>
              <p
                style={{ fontSize: fonts.lg, color: colors.textPrimary }}
                className="font-extrabold truncate"
                title={topAlarm.title}
              >
                {topAlarm.title}
              </p>
            </div>
            <p
              style={{ fontSize: fonts.xs, color: colors.textSecondary }}
              className="mt-1 font-semibold"
            >
              Occurred{" "}
              <span className="text-amber-500 font-extrabold">
                {topAlarm.count} times
              </span>{" "}
              in {MONTH_NAMES[todayMonth - 1]} {todayYear}
            </p>
          </div>
          <div className="h-12 w-12 rounded-2xl bg-amber-500/15 flex items-center justify-center shrink-0">
            <Flame className="h-6 w-6 text-amber-500" />
          </div>
        </div>
      </div>

      {/* ROW 1 (TWO COLUMNS): DAY-WISE ALARMS & YEAR MONTH-WISE ALARMS */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-2 w-full">
        {/* COLUMN 1 (6 Cols): Day-Wise Total Alarms */}
        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="xl:col-span-6 border rounded-2xl p-3 flex flex-col justify-between"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-rose-500" />
                <h2
                  style={{ fontSize: fonts.base, color: colors.textPrimary }}
                  className="font-bold"
                >
                  Day-Wise Total Alarms
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="number"
                min={2000}
                max={2100}
                value={selectedYear || ""}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (!Number.isNaN(val)) {
                    handleYearChange(val);
                  }
                }}
                onBlur={() => {
                  if (
                    !selectedYear ||
                    selectedYear < 1900 ||
                    selectedYear > 2200
                  ) {
                    handleYearChange(todayYear);
                  }
                }}
                placeholder="Year"
                aria-label="Year"
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                  fontSize: fonts.xs,
                }}
                className="w-24 px-3 py-1.5 rounded-xl border font-mono font-bold outline-none focus:ring-2 focus:ring-rose-500/40"
              />

              <select
                value={selectedMonth}
                onChange={(e) => handleMonthChange(Number(e.target.value))}
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                  fontSize: fonts.xs,
                }}
                className="px-3 py-1.5 rounded-xl border font-bold outline-none cursor-pointer"
              >
                {MONTH_NAMES.map((mName, idx) => (
                  <option key={mName} value={idx + 1}>
                    {mName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
            }}
            className="border rounded-xl p-4 pt-6"
          >
            <div className="h-52 flex items-end gap-1">
              {dayWiseItems.map((item) => {
                const heightPct =
                  item.count === 0
                    ? 4
                    : Math.max(
                        12,
                        Math.round((item.count / dayMaxCount) * 100)
                      );
                const dateStr = `${validYear}-${String(selectedMonth).padStart(
                  2,
                  "0"
                )}-${String(item.day).padStart(2, "0")}`;
                const isChosenDay = dateStr === chosenDate;
                const showLabel =
                  item.day % 2 === 1 || item.day === dayWiseItems.length;

                return (
                  <div
                    key={item.day}
                    onMouseEnter={() => setHoveredDay(item)}
                    onMouseLeave={() => setHoveredDay(null)}
                    onClick={() => handleChosenDateChange(dateStr)}
                    title={`Day ${item.day}: ${item.count} alarms`}
                    className="flex-1 h-full flex flex-col items-center justify-end group cursor-pointer"
                  >
                    <span
                      style={{
                        fontSize: "9px",
                        color: isChosenDay ? "#f43f5e" : colors.textMuted,
                      }}
                      className="font-mono font-bold mb-1 h-3 leading-none opacity-80 group-hover:opacity-100"
                    >
                      {item.count > 0 ? item.count : "\u00A0"}
                    </span>
                    <div
                      style={{
                        height: `${heightPct}%`,
                        backgroundColor:
                          item.count === 0
                            ? mode === "dark"
                              ? "#1e293b"
                              : "#e2e8f0"
                            : isChosenDay
                            ? "#f43f5e"
                            : "#fb7185",
                      }}
                      className="w-full rounded-t transition-all duration-200 group-hover:brightness-110"
                    />
                    <span
                      style={{
                        fontSize: "9px",
                        color: isChosenDay ? "#f43f5e" : colors.textMuted,
                      }}
                      className="font-mono mt-1.5 h-3.5 leading-none font-semibold"
                    >
                      {showLabel ? item.day : "\u00A0"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* COLUMN 2 (6 Cols): Year Month-Wise Alarms */}
        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="xl:col-span-6 border rounded-2xl p-3 flex flex-col justify-between"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-cyan-500" />
                <h2
                  style={{ fontSize: fonts.base, color: colors.textPrimary }}
                  className="font-bold"
                >
                  Year Month-Wise Alarms ({validYear})
                </h2>
              </div>
            </div>

            <span
              style={{
                fontSize: fonts.xs,
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
                color: colors.accent,
              }}
              className="px-3 py-1 rounded-xl border font-mono font-bold self-start sm:self-auto"
            >
              {isLoadingCharts
                ? `FY ${validYear} • Loading...`
                : `FY ${validYear} • Total: ${yearTotal}`}
            </span>
          </div>

          <div
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
            }}
            className="border rounded-xl p-4 pt-6"
          >
            <div className="h-52 flex items-end gap-2.5">
              {monthWiseItems.map((mItem) => {
                const heightPct =
                  mItem.count === 0
                    ? 4
                    : Math.max(
                        12,
                        Math.round((mItem.count / monthMaxCount) * 100)
                      );
                const isSelectedMonth = mItem.monthIndex === selectedMonth;

                return (
                  <div
                    key={mItem.label}
                    onMouseEnter={() =>
                      setHoveredMonth({ label: mItem.label, count: mItem.count })
                    }
                    onMouseLeave={() => setHoveredMonth(null)}
                    onClick={() => handleMonthChange(mItem.monthIndex)}
                    title={`${mItem.label} ${validYear}: ${mItem.count} alarms`}
                    className="flex-1 h-full flex flex-col items-center justify-end group cursor-pointer"
                  >
                    <span
                      style={{
                        fontSize: fonts.xs,
                        color: isSelectedMonth ? colors.accent : colors.textMuted,
                      }}
                      className="font-mono font-bold mb-1"
                    >
                      {mItem.count}
                    </span>
                    <div
                      style={{
                        height: `${heightPct}%`,
                        backgroundColor: isSelectedMonth ? "#06b6d4" : "#38bdf8",
                        opacity: isSelectedMonth ? 1 : 0.65,
                      }}
                      className="w-full rounded-t-md transition-all duration-200 group-hover:opacity-100"
                    />
                    <span
                      style={{
                        fontSize: fonts.xs,
                        color: isSelectedMonth ? colors.accent : colors.textMuted,
                      }}
                      className="font-bold mt-1.5"
                    >
                      {mItem.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* ROW 2: ALARM BY CATEGORY ON CHOSEN DATE (Controlled ONLY by chosenDate) */}
      <div
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
        className="border rounded-2xl p-3"
      >
        <div
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b"
          style={{ borderColor: colors.border }}
        >
          <div>
            <div className="flex items-center gap-2">
              <PieChartIcon className="h-5 w-5 text-amber-500" />
              <h2
                style={{ fontSize: fonts.lg, color: colors.textPrimary }}
                className="font-bold"
              >
                Alarm by Category (Chosen Date)
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label
              style={{ fontSize: fonts.xs, color: colors.textMuted }}
              className="font-bold flex items-center gap-1.5"
            >
              <Calendar className="h-4 w-4 text-amber-500" />
              <span>Choose Date:</span>
            </label>
            <input
              type="date"
              value={chosenDate}
              onChange={(e) => handleChosenDateChange(e.target.value)}
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
                color: colors.textPrimary,
                fontSize: fonts.xs,
              }}
              className="px-3 py-2 rounded-xl border font-mono font-bold outline-none focus:ring-2 focus:ring-amber-500/40"
            />
          </div>
        </div>

        {isLoadingCategory ? (
          <div
            style={{ fontSize: fonts.base, color: colors.textMuted }}
            className="py-12 text-center font-semibold"
          >
            Loading category breakdown for{" "}
            <span className="font-mono">{chosenDate}</span>...
          </div>
        ) : categoryBreakdown.total === 0 ? (
          <div
            style={{ fontSize: fonts.base, color: colors.textMuted }}
            className="py-12 text-center font-semibold"
          >
            Zero alarms recorded on{" "}
            <span className="font-mono">{chosenDate}</span>.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center pt-5">
            {/* Left (4 Cols): SVG Donut Pie Chart */}
            <div className="lg:col-span-4 flex flex-col items-center justify-center">
              <div className="relative w-52 h-52">
                <svg viewBox="0 0 180 180" className="w-full h-full -rotate-90">
                  <circle
                    cx="90"
                    cy="90"
                    r={donutRadius}
                    fill="none"
                    stroke={mode === "dark" ? "#1e293b" : "#e2e8f0"}
                    strokeWidth="22"
                  />
                  {categoryBreakdown.rows.map((seg) => {
                    const fraction = seg.count / categoryBreakdown.total;
                    const strokeDasharray = `${
                      fraction * donutCircumference
                    } ${donutCircumference}`;
                    const strokeDashoffset =
                      -cumulativeFraction * donutCircumference;
                    cumulativeFraction += fraction;

                    const isDimmed =
                      hoveredCategory &&
                      hoveredCategory.category !== seg.category;

                    return (
                      <circle
                        key={seg.category}
                        cx="90"
                        cy="90"
                        r={donutRadius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="22"
                        strokeDasharray={strokeDasharray}
                        strokeDashoffset={strokeDashoffset}
                        style={{
                          opacity: isDimmed ? 0.35 : 1,
                          transition: "opacity 0.2s ease",
                        }}
                      />
                    );
                  })}
                </svg>

                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span
                    style={{
                      fontSize: fonts["2xl"],
                      color: colors.textPrimary,
                    }}
                    className="font-extrabold font-mono leading-none"
                  >
                    {hoveredCategory
                      ? hoveredCategory.count
                      : categoryBreakdown.total}
                  </span>
                  <span
                    style={{ fontSize: fonts.xs, color: colors.textMuted }}
                    className="font-semibold mt-1 px-3 truncate max-w-[130px]"
                  >
                    {hoveredCategory
                      ? hoveredCategory.category
                      : "Total Alarms"}
                  </span>
                </div>
              </div>
            </div>

            {/* Right (8 Cols): Vertical Bar Chart */}
            <div
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
              }}
              className="lg:col-span-8 border rounded-xl p-4 pt-6 overflow-x-auto"
            >
              <div
                style={{
                  minWidth: `${Math.max(
                    480,
                    categoryBreakdown.rows.length * 95
                  )}px`,
                }}
                className="h-60 flex items-end gap-4 px-2"
              >
                {categoryBreakdown.rows.map((item) => {
                  const heightPct = Math.max(
                    12,
                    Math.round(
                      (item.count / categoryBreakdown.maxCount) * 100
                    )
                  );
                  const isHovered =
                    hoveredCategory?.category === item.category;

                  return (
                    <div
                      key={item.category}
                      onMouseEnter={() =>
                        setHoveredCategory({
                          category: item.category,
                          count: item.count,
                          pct: item.pct,
                        })
                      }
                      onMouseLeave={() => setHoveredCategory(null)}
                      title={`${item.category}: ${item.count} alarms (${item.pct}%)`}
                      className="flex-1 min-w-[78px] h-full flex flex-col items-center justify-end group cursor-pointer"
                    >
                      <span
                        style={{
                          fontSize: fonts.xs,
                          color: colors.textPrimary,
                        }}
                        className="font-mono font-extrabold mb-1.5 whitespace-nowrap"
                      >
                        {item.count}{" "}
                        <span
                          style={{ color: colors.textMuted }}
                          className="font-semibold"
                        >
                          ({item.pct}%)
                        </span>
                      </span>

                      <div
                        style={{
                          height: `${heightPct}%`,
                          backgroundColor: item.color,
                          transform: isHovered ? "scaleY(1.03)" : "scaleY(1)",
                          transformOrigin: "bottom",
                        }}
                        className="w-full max-w-[52px] rounded-t-lg transition-all duration-200 group-hover:brightness-110 shadow-sm"
                      />

                      <div className="mt-2 w-full text-center">
                        <div className="flex items-center justify-center gap-1">
                          <span
                            style={{ backgroundColor: item.color }}
                            className="h-2 w-2 rounded-full shrink-0"
                          />
                          <span
                            style={{
                              fontSize: "11px",
                              color: isHovered
                                ? colors.textPrimary
                                : colors.textSecondary,
                            }}
                            className="font-bold truncate block max-w-[92px]"
                            title={item.category}
                          >
                            {item.category}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}