"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  History,
  RefreshCw,
  AlertTriangle,
  Table as TableIcon,
  LayoutGrid,
  BarChart3,
  Download,
  Search,
  Cpu,
  CheckCircle2,
  ArrowLeft,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";
import { formatDuration } from "@/utils/machineFormat";

interface MachineOption {
  machine_id: number;
  tag_no: number | null;
  name: string;
  prefix: string;
}

// Values come from MachineOptimizer.dbo.MachineDataDayWise (already in minutes). The API works out
// every percentage against the selected shift's total time (Day Overall = 24h per day).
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

interface BucketRow extends ReportRow {
  bucket: string;
  has_data: boolean;
}

interface ShiftOption {
  shift_type: number;
  name: string;
  scheduled_min: number;
}

const toMetrics = (r: ReportRow) => ({
  uptimeStr: formatDuration(Math.round(r.uptime_min * 60)),
  uptimePct: r.uptime_pct,
  runStr: formatDuration(Math.round(r.runtime_min * 60)),
  runPct: r.run_pct,
  idleMins: Math.round(r.idle_min),
  idlePct: r.idle_pct,
});

const API = `${BASE_URL}/api/machine-history`;
const todayStr = () => new Date().toLocaleDateString("en-CA");

export default function MachineHistoryPage() {
  const { fonts, colors } = useTheme();
  const { accessToken } = useAuth();

  const [machineOptions, setMachineOptions] = useState<MachineOption[]>([]);
  const [machineId, setMachineId] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState<string>(todayStr());
  const [dateTo, setDateTo] = useState<string>(todayStr());
  const [shiftType, setShiftType] = useState<string>("1");
  const [shiftOptions, setShiftOptions] = useState<ShiftOption[]>([]);
  const [viewMode, setViewMode] = useState<"heatmap" | "table" | "chart">("heatmap");
  const [tierFilter, setTierFilter] = useState<"all" | "critical" | "moderate" | "optimal">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [hoveredTile, setHoveredTile] = useState<string | null>(null);

  const [overview, setOverview] = useState<OverviewRow[]>([]);
  const [totals, setTotals] = useState<ReportRow | null>(null);
  const [buckets, setBuckets] = useState<BucketRow[]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
    getJson(`${API}/machines`)
      .then((d) => setMachineOptions(d.machines || []))
      .catch((e) => setErrorMsg(e instanceof Error ? e.message : "Could not load machines."));
  }, [getJson]);

  useEffect(() => {
    setTierFilter("all");
    setHoveredTile(null);
  }, [machineId, dateFrom, dateTo, shiftType]);

  // Fetch ONLY aggregated summary data (no raw records fetch)
  const load = useCallback(async () => {
    if (!dateFrom || !dateTo) return;
    setIsLoading(true);
    setErrorMsg(null);
    const range = `date_from=${dateFrom}&date_to=${dateTo}`;
    try {
      if (machineId === "all") {
        const d = await getJson(`${API}/daywise/overview?${range}&shift_type=${shiftType}`);
        setOverview(d.machines || []);
        setShiftOptions(d.available_shifts || []);
        setTotals(null);
        setBuckets([]);
      } else {
        const summary = await getJson(`${API}/daywise/machine/${machineId}?${range}&shift_type=${shiftType}`);
        setOverview([]);
        setShiftOptions(summary.available_shifts || []);
        setTotals(summary.totals);
        setBuckets(summary.buckets || []);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error loading history.");
    } finally {
      setIsLoading(false);
    }
  }, [machineId, dateFrom, dateTo, shiftType, getJson]);

  useEffect(() => {
    load();
  }, [load]);

  const selectedShiftName =
    shiftOptions.find((s) => String(s.shift_type) === shiftType)?.name ||
    (shiftType === "1" ? "Day Overall" : `Shift ${shiftType}`);

  const reportItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (machineId === "all") {
      return overview
        .filter((m) => (m.name || `Machine ${m.machine_id}`).toLowerCase().includes(q))
        .map((m) => ({
          key: String(m.machine_id),
          machineId: m.machine_id,
          title: m.name || `Machine ${m.machine_id}`,
          hasError: Boolean(m.error),
          ...toMetrics(m),
        }));
    }
    return buckets
      .filter((b) => b.bucket.toLowerCase().includes(q))
      .map((b) => ({
        key: b.bucket,
        machineId: Number(machineId),
        title: b.bucket,
        hasError: false,
        ...toMetrics(b),
      }));
  }, [machineId, overview, buckets, searchQuery]);

  const tierStats = useMemo(() => {
    let critical = 0;
    let moderate = 0;
    let optimal = 0;
    for (const item of reportItems) {
      if (item.runPct < 25) critical++;
      else if (item.runPct < 50) moderate++;
      else optimal++;
    }
    return { total: reportItems.length, critical, moderate, optimal };
  }, [reportItems]);

  const filteredItems = useMemo(() => {
    // The tier cards only exist in Heatmap view, so no hidden filter may apply in Table / Chart view
    const tier = viewMode === "heatmap" ? tierFilter : "all";
    return reportItems.filter((item) => {
      if (tier === "critical") return item.runPct < 25;
      if (tier === "moderate") return item.runPct >= 25 && item.runPct < 50;
      if (tier === "optimal") return item.runPct >= 50;
      return true;
    });
  }, [reportItems, tierFilter, viewMode]);

  const getTileColors = (runPct: number) => {
    if (runPct < 25) {
      return {
        bg: "#f43f5e",
        text: "#ffffff",
        border: "#fb7185",
      };
    }
    if (runPct < 50) {
      return {
        bg: "#f59e0b",
        text: "#111827",
        border: "#fbbf24",
      };
    }
    return {
      bg: "#10b981",
      text: "#ffffff",
      border: "#34d399",
    };
  };

  // Stacked Bar Chart Data (Running % vs Idle % of Day Overall)
  const chartData = useMemo(() => {
    return filteredItems.map((item) => ({
      name: item.title,
      "Running %": item.runPct,
      "Idle %": item.idlePct,
      uptimeStr: item.uptimeStr,
      uptimePct: item.uptimePct,
      runStr: item.runStr,
      idleMins: item.idleMins,
    }));
  }, [filteredItems]);

  const handleExport = () => {
    if (filteredItems.length === 0) return;
    const headers = [
      machineId === "all" ? "Machine Name" : "Date",
      "Uptime",
      `Uptime % (${selectedShiftName} total)`,
      "Total Running Time",
      `Running % (${selectedShiftName} total)`,
      "Idle Minutes",
      `Idle % (${selectedShiftName} total)`,
    ];
    const rows = filteredItems.map((r) => [
      `"${r.title.replace(/"/g, '""')}"`,
      `"${r.uptimeStr}"`,
      `${r.uptimePct}%`,
      `"${r.runStr}"`,
      `${r.runPct}%`,
      `${r.idleMins} mins`,
      `${r.idlePct}%`,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `machine-history-report_${dateFrom}_to_${dateTo}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const inspectedItem =
    filteredItems.find((i) => i.key === hoveredTile) || filteredItems[0] || null;

  const selectedMachineName =
    machineId === "all"
      ? "All Machines"
      : machineOptions.find((m) => String(m.machine_id) === machineId)?.name ||
        `Machine ${machineId}`;

  const singleTotalsMetrics = totals ? toMetrics(totals) : null;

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

  const Td = ({
    children,
    bold = true,
  }: {
    children: React.ReactNode;
    bold?: boolean;
  }) => (
    <td
      style={{ fontSize: fonts.sm, color: colors.textPrimary }}
      className={`py-1.5 px-3 whitespace-nowrap ${bold ? "font-bold" : ""}`}
    >
      {children}
    </td>
  );

  return (
    <div className="w-full space-y-3">
      {/* TOP REPORT HEADER & CONTROLS */}
      <div
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
        className="border rounded-2xl p-4 space-y-3"
      >
        {/* Row 1: Title + View Switcher + Threshold Legend + Export */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {machineId !== "all" && (
              <button
                onClick={() => setMachineId("all")}
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                  fontSize: fonts.xs,
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border font-bold hover:opacity-80 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>All</span>
              </button>
            )}
            <History style={{ color: colors.accent }} className="h-5 w-5 shrink-0" />
            <div>
              <h1
                style={{ fontSize: fonts.xl, color: colors.textPrimary }}
                className="font-extrabold leading-none"
              >
                Machine History Report
              </h1>
              <p
                style={{ fontSize: fonts.xs, color: colors.textMuted }}
                className="mt-1"
              >
                {selectedMachineName} •{" "}
                {dateFrom === dateTo ? dateFrom : `${dateFrom} to ${dateTo}`} • % of {selectedShiftName} total time
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* View Mode Toggle: Table View | Heatmap View | Chart View */}
            <div
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
              }}
              className="inline-flex items-center p-1 rounded-xl border"
            >
              {(
                [
                  { id: "table", label: "Table View", icon: TableIcon },
                  { id: "heatmap", label: "Heatmap View", icon: LayoutGrid },
                  { id: "chart", label: "Chart View", icon: BarChart3 },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => setViewMode(id)}
                  style={{
                    backgroundColor:
                      viewMode === id ? colors.accent : "transparent",
                    color: viewMode === id ? "#ffffff" : colors.textSecondary,
                    fontSize: fonts.xs,
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition cursor-pointer"
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Color Legend Pills */}
            <div className="hidden xl:flex items-center gap-1.5">
              <span
                style={{ fontSize: "11px" }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 font-bold"
              >
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                &lt;25% Red
              </span>
              <span
                style={{ fontSize: "11px" }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400 font-bold"
              >
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                25% - &lt;50% Yellow
              </span>
              <span
                style={{ fontSize: "11px" }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 font-bold"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                &gt;=50% Green
              </span>
            </div>

            {/* Export Excel/CSV */}
            <button
              onClick={handleExport}
              disabled={filteredItems.length === 0}
              style={{ fontSize: fonts.xs }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Excel</span>
            </button>

            {/* Refresh */}
            <button
              onClick={load}
              disabled={isLoading}
              style={{
                backgroundColor: colors.accent,
                color: "#ffffff",
                fontSize: fonts.xs,
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold hover:opacity-90 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Row 2: Machine Filter + Date Range + Group By + Search Input */}
        <div
          style={{ borderColor: colors.border }}
          className="pt-3 border-t flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={machineId}
              onChange={(e) => setMachineId(e.target.value)}
              style={inputStyle}
              className="px-3 py-2 rounded-xl border outline-none cursor-pointer font-semibold min-w-[190px]"
            >
              <option value="all">All Machines</option>
              {machineOptions.map((m) => (
                <option key={m.machine_id} value={String(m.machine_id)}>
                  {m.name || `Machine ${m.machine_id}`} ({m.prefix})
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5">
              <span
                style={{ fontSize: fonts.xs, color: colors.textMuted }}
                className="font-bold"
              >
                From:
              </span>
              <input
                type="date"
                value={dateFrom}
                max={dateTo}
                onChange={(e) => setDateFrom(e.target.value)}
                style={inputStyle}
                className="px-3 py-1.5 rounded-xl border outline-none font-semibold"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <span
                style={{ fontSize: fonts.xs, color: colors.textMuted }}
                className="font-bold"
              >
                To:
              </span>
              <input
                type="date"
                value={dateTo}
                min={dateFrom}
                onChange={(e) => setDateTo(e.target.value)}
                style={inputStyle}
                className="px-3 py-1.5 rounded-xl border outline-none font-semibold"
              />
            </div>

            <select
              value={shiftType}
              onChange={(e) => setShiftType(e.target.value)}
              style={inputStyle}
              title="Shift"
              className="px-3 py-2 rounded-xl border outline-none cursor-pointer font-semibold"
            >
              {(shiftOptions.length > 0
                ? shiftOptions
                : [{ shift_type: 1, name: "Day Overall", scheduled_min: 1440 }]
              ).map((s) => (
                <option key={s.shift_type} value={String(s.shift_type)}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="relative min-w-[220px] flex-1 sm:flex-initial">
            <Search
              style={{ color: colors.textMuted }}
              className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                machineId === "all" ? "Search Machine Name..." : "Search date..."
              }
              style={inputStyle}
              className="w-full pl-8 pr-3 py-2 rounded-xl border outline-none"
            />
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span style={{ fontSize: fonts.xs }} className="font-semibold">
            {errorMsg}
          </span>
        </div>
      )}

      {/* 4 FLEET / TIER KPI CARDS - Heatmap view only */}
      {viewMode === "heatmap" && (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            id: "all" as const,
            label: machineId === "all" ? "ALL FLEET" : "TOTAL DAYS",
            count: tierStats.total,
            unit: machineId === "all" ? "Machines" : "days",
            color: "#3b82f6",
            borderActive: "#3b82f6",
            icon: <Cpu className="h-4 w-4" />,
          },
          {
            id: "critical" as const,
            label: "CRITICAL (<25%)",
            count: tierStats.critical,
            unit: "Units",
            color: "#f43f5e",
            borderActive: "#f43f5e",
            icon: <AlertTriangle className="h-4 w-4" />,
          },
          {
            id: "moderate" as const,
            label: "MODERATE (25%-50%)",
            count: tierStats.moderate,
            unit: "Units",
            color: "#f59e0b",
            borderActive: "#f59e0b",
            icon: <History className="h-4 w-4" />,
          },
          {
            id: "optimal" as const,
            label: "OPTIMAL (>=50%)",
            count: tierStats.optimal,
            unit: "Units",
            color: "#10b981",
            borderActive: "#10b981",
            icon: <CheckCircle2 className="h-4 w-4" />,
          },
        ].map((card) => {
          const isSelected = tierFilter === card.id;
          return (
            <button
              key={card.id}
              onClick={() =>
                setTierFilter((prev) =>
                  prev === card.id && card.id !== "all" ? "all" : card.id
                )
              }
              style={{
                backgroundColor: colors.bgCard,
                borderColor: isSelected ? card.borderActive : colors.border,
              }}
              className="border-2 rounded-2xl px-4 py-3.5 text-left transition-all hover:opacity-95 cursor-pointer flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between w-full">
                <span
                  style={{ fontSize: fonts.xs, color: card.color }}
                  className="font-extrabold uppercase tracking-wider flex items-center gap-1.5"
                >
                  {card.icon}
                  {card.label}
                </span>
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: card.color }}
                />
              </div>
              <div className="flex items-baseline gap-2">
                <span
                  style={{ fontSize: fonts["2xl"], color: card.color }}
                  className="font-extrabold leading-none"
                >
                  {card.count}
                </span>
                <span
                  style={{ fontSize: fonts.xs, color: colors.textMuted }}
                  className="font-semibold"
                >
                  {card.unit}
                </span>
              </div>
            </button>
          );
        })}
      </div>
      )}

      {/* SINGLE MACHINE AGGREGATE REPORT BANNER */}
      {machineId !== "all" && singleTotalsMetrics && (
        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="border rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3"
        >
          <div
            style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border }}
            className="border rounded-xl p-3.5 flex items-center justify-between"
          >
            <div>
              <p style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-bold uppercase">
                Total Uptime
              </p>
              <p style={{ fontSize: fonts.xl, color: colors.textPrimary }} className="font-extrabold mt-1">
                {singleTotalsMetrics.uptimeStr}
              </p>
            </div>
            <span
              style={{ fontSize: fonts.base }}
              className="px-3 py-1 rounded-lg bg-blue-500/15 text-blue-400 font-extrabold"
            >
              {singleTotalsMetrics.uptimePct}%
            </span>
          </div>

          <div
            style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border }}
            className="border rounded-xl p-3.5 flex items-center justify-between"
          >
            <div>
              <p style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-bold uppercase">
                Total Running Time
              </p>
              <p style={{ fontSize: fonts.xl, color: "#10b981" }} className="font-extrabold mt-1">
                {singleTotalsMetrics.runStr}
              </p>
            </div>
            <span
              style={{ fontSize: fonts.base }}
              className="px-3 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 font-extrabold"
            >
              {singleTotalsMetrics.runPct}%
            </span>
          </div>

          <div
            style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border }}
            className="border rounded-xl p-3.5 flex items-center justify-between"
          >
            <div>
              <p style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-bold uppercase">
                Idle Minutes
              </p>
              <p style={{ fontSize: fonts.xl, color: "#f59e0b" }} className="font-extrabold mt-1">
                {singleTotalsMetrics.idleMins.toLocaleString()} mins
              </p>
            </div>
            <span
              style={{ fontSize: fonts.base }}
              className="px-3 py-1 rounded-lg bg-amber-500/15 text-amber-400 font-extrabold"
            >
              {singleTotalsMetrics.idlePct}%
            </span>
          </div>
        </div>
      )}

      {/* VIEW 1: HEATMAP VIEW */}
      {viewMode === "heatmap" && (
        <section
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="border rounded-2xl p-4 space-y-3"
        >
          <div
            style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border }}
            className="border rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
          >
            {inspectedItem ? (
              <div className="flex flex-wrap items-center gap-4">
                <span
                  style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                  className="font-extrabold"
                >
                  {inspectedItem.title}
                </span>
                <span style={{ fontSize: fonts.xs, color: colors.textSecondary }} className="font-semibold">
                  Uptime:{" "}
                  <strong style={{ color: colors.textPrimary }}>
                    {inspectedItem.uptimeStr} ({inspectedItem.uptimePct}%)
                  </strong>
                </span>
                <span style={{ fontSize: fonts.xs, color: colors.textSecondary }} className="font-semibold">
                  Running:{" "}
                  <strong className="text-emerald-400">
                    {inspectedItem.runStr} ({inspectedItem.runPct}%)
                  </strong>
                </span>
                <span style={{ fontSize: fonts.xs, color: colors.textSecondary }} className="font-semibold">
                  Idle:{" "}
                  <strong className="text-amber-400">
                    {inspectedItem.idleMins.toLocaleString()} mins ({inspectedItem.idlePct}%)
                  </strong>
                </span>
              </div>
            ) : (
              <span style={{ fontSize: fonts.xs, color: colors.textMuted }}>
                Hover or tap any tile below to inspect Uptime, Running Time, and Idle Minutes.
              </span>
            )}
            <span
              style={{ fontSize: fonts.xs, color: colors.accent }}
              className="font-bold"
            >
              Showing: {tierFilter.toUpperCase()} ({filteredItems.length})
            </span>
          </div>

          {isLoading && filteredItems.length === 0 ? (
            <div style={{ fontSize: fonts.sm, color: colors.textMuted }} className="p-10 text-center">
              Loading report data...
            </div>
          ) : filteredItems.length === 0 ? (
            <div style={{ fontSize: fonts.sm, color: colors.textMuted }} className="p-10 text-center border rounded-xl border-dashed">
              No records match the current filter.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-7 xl:grid-cols-8 gap-2.5">
              {filteredItems.map((item) => {
                const tileStyle = getTileColors(item.runPct);
                return (
                  <button
                    key={item.key}
                    onMouseEnter={() => setHoveredTile(item.key)}
                    onClick={() => {
                      if (machineId === "all") {
                        setMachineId(String(item.machineId));
                      } else {
                        setHoveredTile(item.key);
                      }
                    }}
                    style={{
                      backgroundColor: tileStyle.bg,
                      color: tileStyle.text,
                      borderColor: tileStyle.border,
                    }}
                    className="rounded-xl border px-3 py-3 text-center transition-transform hover:scale-[1.03] shadow-sm cursor-pointer flex flex-col items-center justify-center min-h-[68px]"
                  >
                    <span
                      style={{ fontSize: "11px" }}
                      className="font-extrabold uppercase tracking-tight truncate w-full"
                      title={item.title}
                    >
                      {item.title}
                    </span>
                    <span style={{ fontSize: fonts.base }} className="font-extrabold mt-0.5 leading-none">
                      {item.runPct}%
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* VIEW 2: CHART VIEW (Stacked Bar Chart: Running % vs Idle % of Day Overall) */}
      {viewMode === "chart" && (
        <section
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="border rounded-2xl p-5"
        >
          <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
            <h2 style={{ fontSize: fonts.base, color: colors.textPrimary }} className="font-extrabold">
              Stacked Bar Chart: Running % vs Idle % ({selectedShiftName})
            </h2>
            <span style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-semibold">
              Calculated out of 100% of the shift&apos;s total time
            </span>
          </div>

          {chartData.length === 0 ? (
            <p style={{ fontSize: fonts.sm, color: colors.textMuted }} className="p-10 text-center border rounded-xl border-dashed">
              No logged data available for chart in selected dates.
            </p>
          ) : (
            <div style={{ width: "100%", height: 340 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 35 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={colors.border} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: colors.textMuted, fontSize: 11 }}
                    angle={-30}
                    textAnchor="end"
                    interval={0}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: colors.textMuted, fontSize: 11 }}
                    label={{
                      value: `${selectedShiftName} (%)`,
                      angle: -90,
                      position: "insideLeft",
                      fill: colors.textMuted,
                      fontSize: 11,
                    }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: colors.bgSecondary,
                      borderColor: colors.border,
                      borderRadius: 10,
                      color: colors.textPrimary,
                      fontSize: 12,
                    }}
                    formatter={(value, name, props) => {
                      const p = props?.payload;
                      if (name === "Running %") {
                        return [`${value}% (${p?.runStr ?? ""})`, "Total Running"];
                      }
                      return [`${value}% (${p?.idleMins ?? 0} mins)`, "Idle"];
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12, paddingTop: 12 }} />
                  <Bar
                    dataKey="Running %"
                    stackId="a"
                    fill="#10b981"
                    radius={[0, 0, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="Idle %"
                    stackId="a"
                    fill="#f43f5e"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      )}

      {/* VIEW 3: REPORT TABLE VIEW (Time & Percentage Combined in the Same Column) */}
      {viewMode === "table" && (
        <section
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="border rounded-2xl p-2"
        >
          <div style={{ borderColor: colors.border }} className="border rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead style={{ backgroundColor: colors.bgSecondary }}>
                <tr>
                  <Th>{machineId === "all" ? "Machine" : "Date"}</Th>
                  <Th>Uptime (%)</Th>
                  <Th>Total Running Time (%)</Th>
                  <Th>Idle Minutes (%)</Th>
                </tr>
              </thead>
              <tbody>
                {isLoading && filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ fontSize: fonts.sm, color: colors.textMuted }} className="p-8 text-center">
                      Loading...
                    </td>
                  </tr>
                ) : filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ fontSize: fonts.sm, color: colors.textMuted }} className="p-8 text-center">
                      No report rows found.
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => {
                    const badgeStyle = getTileColors(item.runPct);
                    return (
                      <tr
                        key={item.key}
                        onClick={() => {
                          if (machineId === "all") setMachineId(String(item.machineId));
                        }}
                        style={{ borderColor: colors.border }}
                        className={`border-t transition-colors ${
                          machineId === "all" ? "hover:bg-slate-500/10 cursor-pointer" : ""
                        }`}
                      >
                        <td className="py-1.5 px-3 whitespace-nowrap">
                          <span style={{ fontSize: fonts.sm, color: colors.textPrimary }} className="font-extrabold">
                            {item.title}
                          </span>
                          {item.hasError && (
                            <span style={{ fontSize: "11px" }} className="ml-2 text-rose-400 font-semibold">
                              error reading data
                            </span>
                          )}
                        </td>

                        {/* Uptime + % in Same Column */}
                        <Td>
                          <div className="inline-flex items-center gap-2">
                            <span>{item.uptimeStr}</span>
                            <span className="px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-400 font-extrabold text-xs">
                              {item.uptimePct}%
                            </span>
                          </div>
                        </Td>

                        {/* Total Running Time + % in Same Column */}
                        <Td>
                          <div className="inline-flex items-center gap-2">
                            <span>{item.runStr}</span>
                            <span
                              style={{ backgroundColor: badgeStyle.bg, color: badgeStyle.text }}
                              className="px-2.5 py-0.5 rounded-md font-extrabold text-xs"
                            >
                              {item.runPct}%
                            </span>
                          </div>
                        </Td>

                        {/* Idle Minutes + % in Same Column */}
                        <Td>
                          <div className="inline-flex items-center gap-2">
                            <span>{item.idleMins.toLocaleString()} mins</span>
                            <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-400 font-extrabold text-xs">
                              {item.idlePct}%
                            </span>
                          </div>
                        </Td>

                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {machineId === "all" && (
            <p style={{ fontSize: fonts.xs, color: colors.textMuted }} className="mt-2">
              Click a machine row to view its day-by-day report.
            </p>
          )}
        </section>
      )}
    </div>
  );
}