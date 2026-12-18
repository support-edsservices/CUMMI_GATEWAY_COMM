"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { TrendingUp, RefreshCw, AlertTriangle, Download, BarChart3, Table as TableIcon } from "lucide-react";
import {
  LineChart,
  Line,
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
import { useAuthedGet } from "@/hooks/useAuthedGet";
import {
  DEFAULT_SHIFTS,
  LINE_COLORS,
  Metrics,
  PLANT_COLOR,
  ShiftOption,
  downloadCsv,
  fmtMin,
  fmtPct,
  tierBg,
  tierText,
} from "@/utils/efficiencyUi";

interface DayPoint {
  day: number;
  date: string;
  efficiency_pct: number | null; // null = day not started yet
  runtime_min: number;
  uptime_min: number;
  has_data: boolean;
}

interface MachineMonth {
  machine_id: number;
  name: string;
  days_with_data: number;
  summary: Metrics;
  daily: DayPoint[];
}

interface MonthResponse {
  year: number;
  month: number;
  month_label: string;
  days_in_month: number;
  elapsed_days: number;
  shift_type: number;
  shift_name: string;
  scheduled_min_per_day: number;
  available_shifts: ShiftOption[];
  machines: MachineMonth[];
  plant: { machine_count: number; summary: Metrics; daily: DayPoint[] };
}

const API = `${BASE_URL}/api/machine-efficiency`;
const PLANT_KEY = "plant";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
].map((label, i) => ({ value: i + 1, label }));

export default function MonthwiseEfficiencyPage() {
  const { fonts, colors } = useTheme();
  const { accessToken } = useAuth();
  const getJson = useAuthedGet();

  const now = useMemo(() => new Date(), []);
  const [year, setYear] = useState<number>(now.getFullYear());
  const [month, setMonth] = useState<number>(now.getMonth() + 1);
  const [shift, setShift] = useState<string>("1");

  const [data, setData] = useState<MonthResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [view, setView] = useState<"chart" | "table">("chart"); // default = chart

  const load = useCallback(
    async (y: number, m: number, s: string) => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const d: MonthResponse = await getJson(
          `${API}/monthwise?year=${y}&month=${m}&shift_type=${s}`
        );
        setData(d);
      } catch (err) {
        setData(null);
        setErrorMsg(err instanceof Error ? err.message : "Error loading efficiency.");
      } finally {
        setIsLoading(false);
      }
    },
    [getJson]
  );

  // Load once when the login token is available
  const hasLoaded = useRef(false);
  useEffect(() => {
    if (hasLoaded.current) return;
    const token = accessToken || localStorage.getItem("access_token");
    if (!token) return;
    hasLoaded.current = true;
    load(year, month, shift);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const shiftList = data?.available_shifts?.length ? data.available_shifts : DEFAULT_SHIFTS;

  // One line per machine + the Total Plant line
  const series = useMemo(() => {
    if (!data) return [];
    return [
      ...data.machines.map((m, i) => ({
        key: `m_${m.machine_id}`,
        name: m.name || `Machine ${m.machine_id}`,
        color: LINE_COLORS[i % LINE_COLORS.length],
        isPlant: false,
      })),
      { key: PLANT_KEY, name: "Total Plant", color: PLANT_COLOR, isPlant: true },
    ];
  }, [data]);

  const chartData = useMemo(() => {
    if (!data) return [];
    return Array.from({ length: data.days_in_month }, (_, i) => {
      const row: Record<string, number | null> = { day: i + 1 };
      data.machines.forEach((m) => {
        row[`m_${m.machine_id}`] = m.daily[i]?.efficiency_pct ?? null;
      });
      row[PLANT_KEY] = data.plant.daily[i]?.efficiency_pct ?? null;
      return row;
    });
  }, [data]);

  const dayTicks = useMemo(
    () => Array.from({ length: data?.days_in_month ?? 31 }, (_, i) => i + 1),
    [data]
  );

  const toggle = (key: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const best = useMemo(() => {
    if (!data || data.machines.length === 0) return null;
    const sorted = [...data.machines].sort(
      (a, b) => b.summary.efficiency_pct - a.summary.efficiency_pct
    );
    return { top: sorted[0], low: sorted[sorted.length - 1] };
  }, [data]);

  const handleExport = () => {
    if (!data) return;
    const headers = [
      "Machine",
      ...dayTicks.map((d) => `Day ${d} (%)`),
      "Month Efficiency (%)",
      "Running Time",
    ];
    const rows = [
      ...data.machines.map((m) => [
        m.name,
        ...m.daily.map((p) => p.efficiency_pct),
        m.summary.efficiency_pct,
        fmtMin(m.summary.runtime_min),
      ]),
      [
        "Total Plant",
        ...data.plant.daily.map((p) => p.efficiency_pct),
        data.plant.summary.efficiency_pct,
        fmtMin(data.plant.summary.runtime_min),
      ],
    ];
    downloadCsv(
      `machine-efficiency_${data.shift_name.replace(/\s+/g, "_")}_${data.year}-${String(
        data.month
      ).padStart(2, "0")}.csv`,
      headers,
      rows
    );
  };

  // ---------- styles ----------
  const cardStyle = { backgroundColor: colors.bgCard, borderColor: colors.border };
  const inputStyle: React.CSSProperties = {
    backgroundColor: colors.bgPrimary,
    borderColor: colors.border,
    color: colors.textPrimary,
    fontSize: fonts.sm,
  };
  const labelStyle = { fontSize: fonts.sm, color: colors.textMuted };
  const btn =
    "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold cursor-pointer disabled:opacity-40";

  const Stat = ({ title, value, sub, color }: { title: string; value: string; sub?: string; color?: string }) => (
    <div className="rounded-2xl border p-4" style={cardStyle}>
      <div style={labelStyle} className="font-semibold uppercase tracking-wide">
        {title}
      </div>
      <div style={{ fontSize: 26, color: color || colors.textPrimary }} className="font-extrabold mt-1">
        {value}
      </div>
      {sub && <div style={labelStyle} className="mt-0.5">{sub}</div>}
    </div>
  );

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ChartTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload?.length) return null;
    const rows = [...payload]
      .filter((p) => p.value !== null && p.value !== undefined)
      .sort((a, b) => b.value - a.value);
    const dateIso = data?.plant.daily[(label as number) - 1]?.date;
    return (
      <div
        className="rounded-xl border p-3 shadow-xl"
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border, fontSize: 13 }}
      >
        <div className="font-bold mb-1" style={{ color: colors.textPrimary }}>
          Day {label}
          {dateIso ? ` · ${dateIso}` : ""}
        </div>
        {rows.map((p) => (
          <div key={p.dataKey} className="flex items-center justify-between gap-6">
            <span className="flex items-center gap-1.5" style={{ color: p.color }}>
              <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ backgroundColor: p.color }} />
              {p.name}
            </span>
            <span className="font-bold" style={{ color: colors.textPrimary }}>
              {Number(p.value).toFixed(1)}%
            </span>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="eff-page p-4 space-y-4">
      {/* Calibri only, everywhere on this page (inputs, buttons, chart text) */}
      <style>{`.eff-page, .eff-page * { font-family: Calibri, Carlito, sans-serif !important; }`}</style>
      {/* Header */}
      <div className="flex items-center gap-2">
        <TrendingUp size={24} color="#38bdf8" />
        <h1 style={{ fontSize: 22, color: colors.textPrimary }} className="font-extrabold">
          Month-wise Machine Efficiency
        </h1>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border p-4 flex flex-wrap items-end gap-4" style={cardStyle}>
        <div className="flex flex-col gap-1">
          <label style={labelStyle}>Year</label>
          <input
            type="number"
            min={2000}
            max={2100}
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="border rounded-xl px-3 py-2 w-28"
            style={inputStyle}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label style={labelStyle}>Month</label>
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="border rounded-xl px-3 py-2"
            style={inputStyle}
          >
            {MONTHS.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label style={labelStyle}>Shift</label>
          <select
            value={shift}
            onChange={(e) => setShift(e.target.value)}
            className="border rounded-xl px-3 py-2"
            style={inputStyle}
          >
            {shiftList.map((s) => (
              <option key={s.shift_type} value={s.shift_type}>
                {s.name} ({Math.round(s.scheduled_min / 60 * 10) / 10} h)
              </option>
            ))}
          </select>
        </div>
        <button
          onClick={() => load(year, month, shift)}
          disabled={isLoading}
          className={`${btn} text-white`}
          style={{ backgroundColor: "#0ea5e9", fontSize: fonts.sm }}
        >
          <RefreshCw size={16} className={isLoading ? "animate-spin" : ""} />
          Submit
        </button>
        <button
          onClick={handleExport}
          disabled={!data}
          className={`${btn} border`}
          style={{ borderColor: colors.border, color: colors.textPrimary, fontSize: fonts.sm }}
        >
          <Download size={16} />
          Export CSV
        </button>
      </div>

      {errorMsg && (
        <div
          className="rounded-xl border p-3 flex items-center gap-2"
          style={{ borderColor: "#f43f5e", color: "#fb7185", fontSize: fonts.sm }}
        >
          <AlertTriangle size={16} /> {errorMsg}
        </div>
      )}

      {!data && !errorMsg && (
        <div style={labelStyle} className="p-6 text-center">
          {isLoading ? "Loading…" : "Select the month and click Submit."}
        </div>
      )}

      {data && (
        <>
          {/* Stat cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat
              title="Total Plant Efficiency"
              value={fmtPct(data.plant.summary.efficiency_pct)}
              sub={`${data.month_label} · ${data.elapsed_days} day(s) · ${data.shift_name}`}
              color={tierText(data.plant.summary.efficiency_pct)}
            />
            <Stat
              title="Plant Running Time"
              value={fmtMin(data.plant.summary.runtime_min)}
              sub={`of ${fmtMin(data.plant.summary.scheduled_min)} scheduled`}
            />
            <Stat
              title="Best Machine"
              value={best ? fmtPct(best.top.summary.efficiency_pct) : "–"}
              sub={best?.top.name}
              color="#34d399"
            />
            <Stat
              title="Lowest Machine"
              value={best ? fmtPct(best.low.summary.efficiency_pct) : "–"}
              sub={best?.low.name}
              color="#fb7185"
            />
          </div>

          {/* View tabs */}
          <div className="flex gap-2">
            {([["chart", "Chart", BarChart3], ["table", "Table", TableIcon]] as const).map(([key, label, Icon]) => (
              <button
                key={key}
                onClick={() => setView(key)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold cursor-pointer border"
                style={{
                  fontSize: fonts.sm,
                  backgroundColor: view === key ? "#0ea5e9" : "transparent",
                  color: view === key ? "#ffffff" : colors.textPrimary,
                  borderColor: view === key ? "#0ea5e9" : colors.border,
                }}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </div>

          {/* Chart */}
          {view === "chart" && (
          <div className="rounded-2xl border p-4" style={cardStyle}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
              {series.map((s) => (
                <label
                  key={s.key}
                  className="inline-flex items-center gap-1.5 cursor-pointer select-none"
                  style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                >
                  <input
                    type="checkbox"
                    checked={!hidden.has(s.key)}
                    onChange={() => toggle(s.key)}
                  />
                  <span className="inline-block w-3 h-3 rounded-full" style={{ backgroundColor: s.color }} />
                  <span className={s.isPlant ? "font-extrabold" : "font-semibold"}>{s.name}</span>
                </label>
              ))}
              <button
                className="underline cursor-pointer"
                style={{ fontSize: fonts.sm, color: "#38bdf8" }}
                onClick={() => setHidden(new Set())}
              >
                Show all
              </button>
              <button
                className="underline cursor-pointer"
                style={{ fontSize: fonts.sm, color: "#38bdf8" }}
                onClick={() => setHidden(new Set(series.filter((s) => !s.isPlant).map((s) => s.key)))}
              >
                Plant only
              </button>
            </div>

            <div style={{ width: "100%", height: 420 }}>
              <ResponsiveContainer>
                <LineChart data={chartData} margin={{ top: 10, right: 20, left: 10, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={colors.border} />
                  <XAxis
                    dataKey="day"
                    type="number"
                    domain={[1, data.days_in_month]}
                    ticks={dayTicks}
                    interval={0}
                    tick={{ fill: colors.textMuted, fontSize: 13 }}
                    label={{ value: "Day", position: "insideBottom", offset: -4, fill: colors.textMuted, fontSize: 13 }}
                  />
                  <YAxis
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 100]}
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fill: colors.textMuted, fontSize: 13 }}
                    label={{ value: "Percentage (%)", angle: -90, position: "insideLeft", fill: colors.textMuted, fontSize: 13 }}
                  />
                  <Tooltip content={<ChartTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 13, paddingTop: 8 }} />
                  {series
                    .filter((s) => !hidden.has(s.key))
                    .map((s) => (
                      <Line
                        key={s.key}
                        dataKey={s.key}
                        name={s.name}
                        type="monotone"
                        stroke={s.color}
                        strokeWidth={s.isPlant ? 4 : 2}
                        strokeDasharray={s.isPlant ? "8 4" : undefined}
                        dot={{ r: s.isPlant ? 4 : 3 }}
                        activeDot={{ r: 6 }}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                    ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
          )}

          {/* Table */}
          {view === "table" && (
          <div className="rounded-2xl border" style={cardStyle}>
            <div className="p-3 font-bold" style={{ fontSize: fonts.sm, color: colors.textPrimary }}>
              Daily efficiency (%) — {data.month_label} · {data.shift_name}
            </div>
            <div className="overflow-x-auto">
              <table className="border-collapse" style={{ minWidth: "100%" }}>
                <thead>
                  <tr style={{ color: colors.textMuted, fontSize: fonts.sm }}>
                    <th
                      className="py-2 px-3 text-left font-bold uppercase whitespace-nowrap sticky left-0 z-10"
                      style={{ backgroundColor: colors.bgCard, minWidth: 170 }}
                    >
                      Machine
                    </th>
                    {dayTicks.map((d) => (
                      <th key={d} className="py-2 px-2 font-bold text-center" style={{ minWidth: 56 }}>
                        {d}
                      </th>
                    ))}
                    <th className="py-2 px-3 font-bold uppercase whitespace-nowrap">Month %</th>
                    <th className="py-2 px-3 font-bold uppercase whitespace-nowrap">Running</th>
                  </tr>
                </thead>
                <tbody>
                  {data.machines.map((m, i) => (
                    <tr key={m.machine_id} style={{ borderTop: `1px solid ${colors.border}` }}>
                      <td
                        className="py-1.5 px-3 font-bold whitespace-nowrap sticky left-0"
                        style={{ backgroundColor: colors.bgCard, color: colors.textPrimary, fontSize: fonts.sm }}
                      >
                        <span
                          className="inline-block w-2.5 h-2.5 rounded-full mr-2"
                          style={{ backgroundColor: LINE_COLORS[i % LINE_COLORS.length] }}
                        />
                        {m.name || `Machine ${m.machine_id}`}
                      </td>
                      {m.daily.map((p) => (
                        <td
                          key={p.day}
                          className="py-1.5 px-1 text-center font-semibold"
                          style={{
                            fontSize: fonts.sm,
                            backgroundColor: p.efficiency_pct === null ? "transparent" : tierBg(p.efficiency_pct),
                            color: p.efficiency_pct === null ? colors.textMuted : tierText(p.efficiency_pct),
                          }}
                          title={`${p.date} · running ${fmtMin(p.runtime_min)}`}
                        >
                          {p.efficiency_pct === null ? "–" : p.efficiency_pct.toFixed(1)}
                        </td>
                      ))}
                      <td
                        className="py-1.5 px-3 text-center font-extrabold"
                        style={{ fontSize: fonts.sm, color: tierText(m.summary.efficiency_pct) }}
                      >
                        {fmtPct(m.summary.efficiency_pct)}
                      </td>
                      <td
                        className="py-1.5 px-3 whitespace-nowrap"
                        style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                      >
                        {fmtMin(m.summary.runtime_min)}
                      </td>
                    </tr>
                  ))}

                  {/* Total plant row */}
                  <tr style={{ borderTop: `2px solid ${colors.border}` }}>
                    <td
                      className="py-2 px-3 font-extrabold whitespace-nowrap sticky left-0"
                      style={{ backgroundColor: colors.bgCard, color: colors.textPrimary, fontSize: fonts.sm }}
                    >
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-full mr-2"
                        style={{ backgroundColor: PLANT_COLOR }}
                      />
                      Total Plant
                    </td>
                    {data.plant.daily.map((p) => (
                      <td
                        key={p.day}
                        className="py-2 px-1 text-center font-extrabold"
                        style={{
                          fontSize: fonts.sm,
                          color: p.efficiency_pct === null ? colors.textMuted : tierText(p.efficiency_pct),
                        }}
                        title={`${p.date} · running ${fmtMin(p.runtime_min)}`}
                      >
                        {p.efficiency_pct === null ? "–" : p.efficiency_pct.toFixed(1)}
                      </td>
                    ))}
                    <td
                      className="py-2 px-3 text-center font-extrabold"
                      style={{ fontSize: fonts.sm, color: tierText(data.plant.summary.efficiency_pct) }}
                    >
                      {fmtPct(data.plant.summary.efficiency_pct)}
                    </td>
                    <td
                      className="py-2 px-3 whitespace-nowrap font-bold"
                      style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                    >
                      {fmtMin(data.plant.summary.runtime_min)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="p-3" style={labelStyle}>
              Efficiency = running time ÷ scheduled {data.shift_name} time per day
              ({fmtMin(data.scheduled_min_per_day)}). Total Plant = all machines together.
            </div>
          </div>
          )}
        </>
      )}
    </div>
  );
}