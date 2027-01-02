"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  History, RefreshCw, AlertTriangle, Table as TableIcon, LayoutGrid,
  BarChart3, Download, Search, Cpu, CheckCircle2,
} from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";
import FilterMenuButton, { filterMenuClass } from "@/components/FilterMenuButton";
import { formatDateRange, formatDuration } from "@/utils/machineFormat";

// Values come from MachineOptimizer.dbo.MachineDataDayWise (already in minutes).
// Shift start to end total hours = 100%. Idle % = 100% - Running %.
interface ReportRow {
  uptime_min: number;
  runtime_min: number;
  idle_min: number;
  uptime_pct: number;
  run_pct: number;
  idle_pct: number;
}

interface OverviewRow extends ReportRow {
  machine_id: number;
  name: string;
  error: string | null;
}

interface ShiftOption {
  shift_type: number;
  name: string;
  scheduled_min: number;
}

type PeriodMode = "daily" | "monthly" | "custom";
type Query = { dateFrom: string; dateTo: string; shiftType: string };

const DEFAULT_SHIFTS: ShiftOption[] = [
  { shift_type: 1, name: "Day Overall", scheduled_min: 1440 },
  { shift_type: 2, name: "General Shift", scheduled_min: 480 },
  { shift_type: 3, name: "Shift 1", scheduled_min: 480 },
  { shift_type: 4, name: "Shift 2", scheduled_min: 480 },
  { shift_type: 5, name: "Shift 3", scheduled_min: 480 },
];

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
].map((label, i) => ({ value: i + 1, label }));

const toMetrics = (r: ReportRow, shiftTotalMin?: number) => {
  const runPct = r.run_pct;
  // Enforce Idle % = 100% - Running % across all views
  const idlePct = Number(Math.max(100 - runPct, 0).toFixed(1));
  const idleMin =
    shiftTotalMin && shiftTotalMin > 0
      ? Math.max(shiftTotalMin - r.runtime_min, 0)
      : r.idle_min;

  return {
    uptimeStr: formatDuration(Math.round(r.uptime_min * 60)),
    uptimePct: r.uptime_pct,
    runStr: formatDuration(Math.round(r.runtime_min * 60)),
    runPct,
    idleStr: formatDuration(Math.round(idleMin * 60)),
    idlePct,
  };
};

const API = `${BASE_URL}/api/machine-history`;
const todayStr = () => new Date().toLocaleDateString("en-CA");
const pad2 = (n: number) => String(n).padStart(2, "0");

export default function MachineHistoryPage() {
  const { fonts, colors } = useTheme();
  const { accessToken } = useAuth();

  const now = useMemo(() => new Date(), []);
  const [periodMode, setPeriodMode] = useState<PeriodMode>("daily");
  const [dailyDate, setDailyDate] = useState<string>(todayStr());
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth() + 1);
  const [customFrom, setCustomFrom] = useState<string>(todayStr());
  const [customTo, setCustomTo] = useState<string>(todayStr());

  const [draftShift, setDraftShift] = useState<string>("1");
  // Last submitted filters. Reports and export use these.
  const [applied, setApplied] = useState<Query | null>(null);
  const dateFrom = applied?.dateFrom ?? "";
  const dateTo = applied?.dateTo ?? "";
  const shiftType = applied?.shiftType ?? "1";

  const [shiftOptions, setShiftOptions] = useState<ShiftOption[]>([]);
  const [viewMode, setViewMode] = useState<"heatmap" | "table" | "chart">("heatmap");
  const [tierFilter, setTierFilter] = useState<"all" | "critical" | "moderate" | "optimal">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [isMenuOpen, setIsMenuOpen] = useState(false); // phones and tablets: are the selections shown?
  const [hoveredTile, setHoveredTile] = useState<string | null>(null);

  const [overview, setOverview] = useState<OverviewRow[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { dateFrom: draftFrom, dateTo: draftTo } = useMemo(() => {
    if (periodMode === "daily") {
      const d = dailyDate || todayStr();
      return { dateFrom: d, dateTo: d };
    }
    if (periodMode === "monthly") {
      const year =
        Number.isFinite(selectedYear) && selectedYear >= 2000 && selectedYear <= 2100
          ? selectedYear
          : new Date().getFullYear();
      const month = Math.min(Math.max(selectedMonth, 1), 12);
      const start = `${year}-${pad2(month)}-01`;
      const lastDay = new Date(year, month, 0).getDate();
      const monthEnd = `${year}-${pad2(month)}-${pad2(lastDay)}`;
      const today = todayStr();
      // Cap the current month at today so upcoming days don't skew %
      const end = monthEnd > today && start <= today ? today : monthEnd;
      return { dateFrom: start, dateTo: end };
    }
    const from = customFrom || todayStr();
    const to = customTo && customTo >= from ? customTo : from;
    return { dateFrom: from, dateTo: to };
  }, [periodMode, dailyDate, selectedYear, selectedMonth, customFrom, customTo]);

  const authHeaders = useCallback((): HeadersInit => {
    const token =
      accessToken ||
      (typeof window !== "undefined" ? localStorage.getItem("access_token") : null);
    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, [accessToken]);

  const getJson = useCallback(
    async (url: string) => {
      const res = await fetch(url, { method: "GET", headers: authHeaders(), credentials: "include" });
      const data = await res.json();
      if (!res.ok) {
        const detail = Array.isArray(data.detail)
          ? data.detail.map((d: { msg: string }) => d.msg).join(", ")
          : data.detail;
        throw new Error(detail || "Request failed.");
      }
      return data;
    },
    [authHeaders]
  );

  useEffect(() => {
    setTierFilter("all");
    setHoveredTile(null);
  }, [dateFrom, dateTo, shiftType]);

  // Runs only from Submit or Refresh
  const load = useCallback(
    async (q: Query) => {
      setIsLoading(true);
      setErrorMsg(null);
      setOverview([]);
      try {
        const d = await getJson(
          `${API}/daywise/overview?date_from=${q.dateFrom}&date_to=${q.dateTo}&shift_type=${q.shiftType}`
        );
        setOverview(d.machines || []);
        if (Array.isArray(d.available_shifts) && d.available_shifts.length > 0) {
          setShiftOptions(d.available_shifts);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Error loading history.");
      } finally {
        setIsLoading(false);
      }
    },
    [getJson]
  );

  const handleSubmit = () => {
    const q = { dateFrom: draftFrom, dateTo: draftTo, shiftType: draftShift };
    setApplied(q);
    load(q);
  };

    // Fetch once on page load, as soon as the login token is available
  const hasLoaded = useRef(false);

  useEffect(() => {
    if (hasLoaded.current) return;
    const token = accessToken || localStorage.getItem("access_token");
    if (!token) return;

    hasLoaded.current = true;
    handleSubmit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);


  const activeShiftList = shiftOptions.length > 0 ? shiftOptions : DEFAULT_SHIFTS;
  const selectedShift = activeShiftList.find((s) => String(s.shift_type) === shiftType);
  const selectedShiftName =
    selectedShift?.name || (shiftType === "1" ? "Day Overall" : `Shift ${shiftType}`);
  const scheduledMinPerDay = selectedShift?.scheduled_min ?? 1440;

  const numDays = useMemo(() => {
    if (!dateFrom || !dateTo) return 1;
    const start = new Date(`${dateFrom}T00:00:00`);
    const end = new Date(`${dateTo}T00:00:00`);
    const diff = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
    return Math.max(diff, 1);
  }, [dateFrom, dateTo]);

  const reportItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const totalWindowMin = scheduledMinPerDay * numDays;
    return overview
      .filter((m) => (m.name || `Machine ${m.machine_id}`).toLowerCase().includes(q))
      .map((m) => ({
        key: String(m.machine_id),
        machineId: m.machine_id,
        title: m.name || `Machine ${m.machine_id}`,
        hasError: Boolean(m.error),
        ...toMetrics(m, totalWindowMin),
      }));
  }, [overview, searchQuery, scheduledMinPerDay, numDays]);

  const tierStats = useMemo(() => {
    const critical = reportItems.filter((i) => i.runPct < 25).length;
    const moderate = reportItems.filter((i) => i.runPct >= 25 && i.runPct < 50).length;
    const total = reportItems.length;
    return { total, critical, moderate, optimal: total - critical - moderate };
  }, [reportItems]);

  const filteredItems = useMemo(() => {
    const tier = viewMode === "heatmap" ? tierFilter : "all";
    return reportItems.filter((item) => {
      if (tier === "critical") return item.runPct < 25;
      if (tier === "moderate") return item.runPct >= 25 && item.runPct < 50;
      if (tier === "optimal") return item.runPct >= 50;
      return true;
    });
  }, [reportItems, tierFilter, viewMode]);

  const getTileColors = (runPct: number) => {
    if (runPct < 25) return { bg: "#f43f5e", text: "#ffffff", border: "#fb7185" };
    if (runPct < 50) return { bg: "#f59e0b", text: "#111827", border: "#fbbf24" };
    return { bg: "#10b981", text: "#ffffff", border: "#34d399" };
  };

  const chartData = useMemo(
    () =>
      filteredItems.map((item) => ({
        name: item.title,
        "Running %": item.runPct,
        "Idle %": item.idlePct,
        uptimeStr: item.uptimeStr,
        uptimePct: item.uptimePct,
        runStr: item.runStr,
        idleStr: item.idleStr,
      })),
    [filteredItems]
  );

  const handleExport = () => {
    if (filteredItems.length === 0) return;
    const headers = [
      "Machine Name",
      "Uptime",
      `Uptime % (${selectedShiftName} total)`,
      "Total Running Time",
      `Running % (${selectedShiftName} total)`,
      "Total Idle Time",
      "Idle % (100% - Running %)",
    ];
    const rows = filteredItems.map((r) => [
      `"${r.title.replace(/"/g, '""')}"`,
      `"${r.uptimeStr}"`,
      `${r.uptimePct}%`,
      `"${r.runStr}"`,
      `${r.runPct}%`,
      `"${r.idleStr}"`,
      `${r.idlePct}%`,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `machine-history-report_${selectedShiftName.replace(/\s+/g, "_")}_${dateFrom}_to_${dateTo}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const inspectedItem =
    filteredItems.find((i) => i.key === hoveredTile) || filteredItems[0] || null;

  const inputStyle: React.CSSProperties = {
    backgroundColor: colors.bgPrimary,
    borderColor: colors.border,
    color: colors.textPrimary,
    fontSize: fonts.xs,
  };

  const Th = ({ children }: { children: React.ReactNode }) => (
    <th
      style={{ fontSize: fonts.xs, color: colors.textMuted }}
      className="py-2 px-3 font-bold uppercase tracking-wider whitespace-nowrap"
    >
      {children}
    </th>
  );

  const Td = ({ children, bold = true }: { children: React.ReactNode; bold?: boolean }) => (
    <td
      style={{ fontSize: fonts.sm, color: colors.textPrimary }}
      className={`py-1.5 px-3 whitespace-nowrap ${bold ? "font-bold" : ""}`}
    >
      {children}
    </td>
  );
    const cardStyle = { backgroundColor: colors.bgCard, borderColor: colors.border };
  const boxStyle = { backgroundColor: colors.bgPrimary, borderColor: colors.border };
  const muted = { fontSize: fonts.xs, color: colors.textMuted };
  const emptyText = (msg: string) => (applied ? msg : "Select filters and click Submit.");
  const btn = "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold text-white cursor-pointer disabled:opacity-40";

  const tabButton = (key: React.Key, active: boolean, onClick: () => void, content: React.ReactNode) => (
    <button
      key={key}
      type="button"
      aria-pressed={active}
      onClick={onClick}
      style={{
        backgroundColor: active ? colors.accent : "transparent",
        color: active ? "#ffffff" : colors.textSecondary,
        fontSize: fonts.xs,
      }}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold cursor-pointer whitespace-nowrap"
    >
      {content}
    </button>
  );

  const field = (label: string, control: React.ReactNode) => (
    <label className="flex items-center gap-1.5">
      <span style={muted} className="font-bold">{label}:</span>
      {control}
    </label>
  );

  const dateInput = (value: string, onChange: (v: string) => void) => (
    <input
      type="date"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={inputStyle}
      className="px-3 py-1.5 rounded-xl border outline-none font-semibold"
    />
  );

  const tierCards = [
    { id: "all", label: "ALL FLEET", count: tierStats.total, color: "#3b82f6", Icon: Cpu },
    { id: "critical", label: "CRITICAL (<25%)", count: tierStats.critical, color: "#f43f5e", Icon: AlertTriangle },
    { id: "moderate", label: "MODERATE (25%-50%)", count: tierStats.moderate, color: "#f59e0b", Icon: History },
    { id: "optimal", label: "OPTIMAL (>=50%)", count: tierStats.optimal, color: "#10b981", Icon: CheckCircle2 },
  ] as const;

  return (
    <div className="w-full space-y-3">
      {/* HEADER & CONTROLS */}
      <div style={cardStyle} className="border rounded-2xl p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <History style={{ color: colors.accent }} className="h-5 w-5" />
            <h1 style={{ fontSize: fonts.xl, color: colors.textPrimary }} className="font-extrabold">
              Machine History Report
            </h1>
          </div>

          <FilterMenuButton
            isOpen={isMenuOpen}
            onToggle={() => setIsMenuOpen((open) => !open)}
            summary={applied ? `${selectedShiftName} · ${formatDateRange(dateFrom, dateTo)}` : ""}
          />

          <div className={`flex flex-wrap items-center gap-2 ${filterMenuClass(isMenuOpen)}`}>
            <div style={boxStyle} className="inline-flex flex-wrap p-1 rounded-xl border">
              {([
                ["table", "Table View", TableIcon],
                ["heatmap", "Heatmap View", LayoutGrid],
                ["chart", "Chart View", BarChart3],
              ] as const).map(([id, label, Icon]) =>
                tabButton(id, viewMode === id, () => setViewMode(id), <><Icon className="h-3.5 w-3.5" />{label}</>)
              )}
            </div>

            <div className="hidden xl:flex items-center gap-3 font-bold" style={muted}>
              <span className="text-rose-400">● &lt;25% Red</span>
              <span className="text-amber-400">● 25% - &lt;50% Yellow</span>
              <span className="text-emerald-400">● &gt;=50% Green</span>
            </div>

            <button onClick={handleExport} disabled={filteredItems.length === 0}
              style={{ fontSize: fonts.xs }} className={`${btn} bg-emerald-600`}>
              <Download className="h-3.5 w-3.5" /> Export Excel
            </button>

            <button onClick={() => applied && load(applied)} disabled={isLoading || !applied}
              style={{ fontSize: fonts.xs, backgroundColor: colors.accent }} className={btn}>
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} /> Refresh
            </button>
          </div>
        </div>

        <div style={{ borderColor: colors.border }} className={`pt-3 border-t flex flex-wrap items-center justify-between gap-3 ${filterMenuClass(isMenuOpen)}`}>
          <div style={boxStyle} className="inline-flex flex-wrap p-1 rounded-xl border gap-1">
            {activeShiftList.map((s) =>
              tabButton(s.shift_type, String(s.shift_type) === draftShift,
                () => setDraftShift(String(s.shift_type)), s.name)
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div style={boxStyle} className="inline-flex p-1 rounded-xl border gap-1">
              {([["daily", "Daily"], ["monthly", "Monthly"], ["custom", "Custom"]] as const).map(([id, label]) =>
                tabButton(id, periodMode === id, () => setPeriodMode(id), label)
              )}
            </div>

            {periodMode === "daily" && field("Date", dateInput(dailyDate, setDailyDate))}

            {periodMode === "monthly" && (
              <>
                {field("Year",
                  <input type="number" min={2000} max={2100} value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    style={inputStyle} className="w-[88px] px-3 py-1.5 rounded-xl border font-semibold" />
                )}
                {field("Month",
                  <select value={selectedMonth} onChange={(e) => setSelectedMonth(Number(e.target.value))}
                    style={inputStyle} className="px-3 py-1.5 rounded-xl border font-semibold">
                    {MONTHS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </select>
                )}
              </>
            )}

            {periodMode === "custom" && (
              <>
                {field("From", dateInput(customFrom, (v) => {
                  setCustomFrom(v);
                  if (customTo && v > customTo) setCustomTo(v);
                }))}
                {field("To", dateInput(customTo, setCustomTo))}
              </>
            )}

            <button onClick={() => { setIsMenuOpen(false); handleSubmit(); }} disabled={isLoading}
              style={{ fontSize: fonts.xs, backgroundColor: colors.accent }} className={btn}>
              Submit
            </button>

            <div className="relative min-w-[200px]">
              <Search style={{ color: colors.textMuted }} className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2" />
              <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Machine Name..." style={inputStyle}
                className="w-full pl-8 pr-3 py-2 rounded-xl border outline-none" />
            </div>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div style={{ fontSize: fonts.xs }} className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-center gap-2 font-semibold">
          <AlertTriangle className="h-4 w-4" /> {errorMsg}
        </div>
      )}

      {/* HEATMAP VIEW */}
      {viewMode === "heatmap" && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {tierCards.map(({ id, label, count, color, Icon }) => (
              <button key={id}
                onClick={() => setTierFilter((prev) => (prev === id && id !== "all" ? "all" : id))}
                style={{ ...cardStyle, borderColor: tierFilter === id ? color : colors.border }}
                className="border-2 rounded-2xl px-4 py-3.5 text-left cursor-pointer">
                <span style={{ fontSize: fonts.xs, color }} className="font-extrabold flex items-center gap-1.5">
                  <Icon className="h-4 w-4" /> {label}
                </span>
                <span style={{ fontSize: fonts["2xl"], color }} className="font-extrabold mr-2">{count}</span>
                <span style={muted}>{id === "all" ? "Machines" : "Units"}</span>
              </button>
            ))}
          </div>

          <section style={cardStyle} className="border rounded-2xl p-4 space-y-3">
            <div style={{ ...boxStyle, ...muted }} className="border rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-4 font-semibold">
              {inspectedItem ? (
                <>
                  <strong style={{ fontSize: fonts.sm, color: colors.textPrimary }}>{inspectedItem.title}</strong>
                  <span>Uptime: <strong style={{ color: colors.textPrimary }}>{inspectedItem.uptimeStr} ({inspectedItem.uptimePct}%)</strong></span>
                  <span>Running: <strong className="text-emerald-400">{inspectedItem.runStr} ({inspectedItem.runPct}%)</strong></span>
                  <span>Idle: <strong className="text-amber-400">{inspectedItem.idleStr} ({inspectedItem.idlePct}%)</strong></span>
                </>
              ) : (
                <span>Hover or tap any tile to inspect it.</span>
              )}
              <span style={{ color: colors.accent }} className="ml-auto font-bold">
                Showing: {tierFilter.toUpperCase()} ({filteredItems.length})
              </span>
            </div>

            {filteredItems.length === 0 ? (
              <div style={muted} className="p-10 text-center border rounded-xl border-dashed">
                {isLoading ? "Loading report data..." : emptyText("No records match the current filter.")}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-7 xl:grid-cols-8 gap-2.5">
                {filteredItems.map((item) => {
                  const t = getTileColors(item.runPct);
                  return (
                    <button key={item.key} type="button" title={item.title}
                      onMouseEnter={() => setHoveredTile(item.key)}
                      onClick={() => setHoveredTile(item.key)}
                      style={{ backgroundColor: t.bg, color: t.text, borderColor: t.border }}
                      className="rounded-xl border p-3 min-h-[68px] min-w-0 font-extrabold cursor-pointer hover:scale-[1.03] transition-transform">
                      <span className="block truncate uppercase text-[11px]">{item.title}</span>
                      <span style={{ fontSize: fonts.base }}>{item.runPct}%</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* CHART VIEW */}
      {viewMode === "chart" && (
        <section style={cardStyle} className="border rounded-2xl p-5">
          <h2 style={{ fontSize: fonts.base, color: colors.textPrimary }} className="font-extrabold">
            Stacked Bar Chart: Running % vs Idle % ({selectedShiftName})
          </h2>
          <p style={muted} className="mb-4">Shift total = 100%. Idle % = 100% − Running %</p>

          {chartData.length === 0 ? (
            <p style={muted} className="p-10 text-center border rounded-xl border-dashed">
              {isLoading ? "Loading..." : emptyText("No logged data available for chart in selected dates.")}
            </p>
          ) : (
            <ResponsiveContainer width="100%" height={340}>
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 35 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={colors.border} />
                <XAxis dataKey="name" angle={-30} textAnchor="end" interval={0}
                  tick={{ fill: colors.textMuted, fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fill: colors.textMuted, fontSize: 11 }}
                  label={{ value: `${selectedShiftName} (%)`, angle: -90, position: "insideLeft", fill: colors.textMuted, fontSize: 11 }} />
                <Tooltip
                  contentStyle={{ backgroundColor: colors.bgSecondary, borderColor: colors.border, borderRadius: 10, color: colors.textPrimary, fontSize: 12 }}
                  formatter={(value, name, props) => {
                    const p = props?.payload;
                    return name === "Running %"
                      ? [`${value}% (${p?.runStr ?? ""}) | Uptime: ${p?.uptimePct ?? 0}% (${p?.uptimeStr ?? ""})`, "Running"]
                      : [`${value}% (${p?.idleStr ?? ""})`, "Idle (100% - Running)"];
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12, paddingTop: 12 }} />
                <Bar dataKey="Running %" stackId="a" fill="#10b981" isAnimationActive={false} />
                <Bar dataKey="Idle %" stackId="a" fill="#f43f5e" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </section>
      )}

      {/* TABLE VIEW */}
      {viewMode === "table" && (
        <section style={cardStyle} className="border rounded-2xl p-2">
          <div style={{ borderColor: colors.border }} className="border rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead style={{ backgroundColor: colors.bgSecondary }}>
                <tr>
                  <Th>Machine</Th>
                  <Th>Uptime (%)</Th>
                  <Th>Total Running Time (%)</Th>
                  <Th>Total Idle Time (%)</Th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={muted} className="p-8 text-center">
                      {isLoading ? "Loading..." : emptyText("No report rows found.")}
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => {
                    const t = getTileColors(item.runPct);
                    const badge = "ml-2 px-2 py-0.5 rounded-md font-extrabold text-xs";
                    return (
                      <tr key={item.key} style={{ borderColor: colors.border }} className="border-t">
                        <Td>
                          {item.title}
                          {item.hasError && <span className="ml-2 text-rose-400 text-[11px]">error reading data</span>}
                        </Td>
                        <Td>
                          {item.uptimeStr}
                          <span className={`${badge} bg-blue-500/15 text-blue-400`}>{item.uptimePct}%</span>
                        </Td>
                        <Td>
                          {item.runStr}
                          <span style={{ backgroundColor: t.bg, color: t.text }} className={badge}>{item.runPct}%</span>
                        </Td>
                        <Td>
                          {item.idleStr}
                          <span className={`${badge} bg-amber-500/15 text-amber-400`}>{item.idlePct}%</span>
                        </Td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}