"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Gauge, RefreshCw, AlertTriangle, Download, ArrowUpDown, BarChart3, Table as TableIcon } from "lucide-react";
import {
  BarChart,
  Bar,
  Cell,
  LabelList,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";
import { useAuthedGet } from "@/hooks/useAuthedGet";
import {
  DEFAULT_SHIFTS,
  Metrics,
  PLANT_COLOR,
  ShiftOption,
  downloadCsv,
  fmtMin,
  fmtPct,
  tierBg,
  tierText,
  todayStr,
} from "@/utils/efficiencyUi";

interface ShiftEff {
  shift_type: number;
  name: string;
  efficiency_pct: number;
  has_data: boolean;
}

interface MachineDay extends Metrics {
  machine_id: number;
  name: string;
  has_data: boolean;
  shifts: ShiftEff[];
}

interface DayResponse {
  date: string;
  shift_type: number;
  shift_name: string;
  scheduled_min_per_day: number;
  available_shifts: ShiftOption[];
  machines: MachineDay[];
  plant: Metrics & { machine_count: number; machines_with_data: number };
}

const API = `${BASE_URL}/api/machine-efficiency`;

export default function DaywiseEfficiencyPage() {
  const { fonts, colors } = useTheme();
  const { accessToken } = useAuth();
  const getJson = useAuthedGet();

  const [date, setDate] = useState<string>(todayStr());
  const [shift, setShift] = useState<string>("1");
  const [data, setData] = useState<DayResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"none" | "desc" | "asc">("none");
  const [view, setView] = useState<"chart" | "table">("chart"); // default = chart

  const load = useCallback(
    async (d: string, s: string) => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res: DayResponse = await getJson(`${API}/daywise?date=${d}&shift_type=${s}`);
        setData(res);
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
    load(date, shift);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const shiftList = data?.available_shifts?.length ? data.available_shifts : DEFAULT_SHIFTS;

  const rows = useMemo(() => {
    if (!data) return [];
    const list = [...data.machines];
    if (sortDir === "desc") list.sort((a, b) => b.efficiency_pct - a.efficiency_pct);
    if (sortDir === "asc") list.sort((a, b) => a.efficiency_pct - b.efficiency_pct);
    return list;
  }, [data, sortDir]);

  // Bars: every machine + Total Plant at the end
  const chartData = useMemo(() => {
    if (!data) return [];
    return [
      ...rows.map((m) => ({
        name: m.name || `Machine ${m.machine_id}`,
        efficiency: m.efficiency_pct,
        uptime: m.uptime_pct,
        running: fmtMin(m.runtime_min),
        isPlant: false,
      })),
      {
        name: "Total Plant",
        efficiency: data.plant.efficiency_pct,
        uptime: data.plant.uptime_pct,
        running: fmtMin(data.plant.runtime_min),
        isPlant: true,
      },
    ];
  }, [data, rows]);

  // Shift columns shown in the table (same for every machine)
  const shiftCols = data?.machines[0]?.shifts ?? [];

  const handleExport = () => {
    if (!data) return;
    const headers = [
      "Machine",
      "Scheduled",
      "Uptime",
      "Uptime %",
      "Running",
      `Efficiency % (${data.shift_name})`,
      "Idle",
      "Idle %",
      ...shiftCols.map((s) => `${s.name} Eff %`),
    ];
    const toRow = (name: string, m: Metrics, shifts?: ShiftEff[]) => [
      name,
      fmtMin(m.scheduled_min),
      fmtMin(m.uptime_min),
      m.uptime_pct,
      fmtMin(m.runtime_min),
      m.efficiency_pct,
      fmtMin(m.idle_min),
      m.idle_pct,
      ...(shifts ? shifts.map((s) => s.efficiency_pct) : shiftCols.map(() => "")),
    ];
    downloadCsv(
      `machine-efficiency_${data.shift_name.replace(/\s+/g, "_")}_${data.date}.csv`,
      headers,
      [
        ...rows.map((m) => toRow(m.name, m, m.shifts)),
        toRow("Total Plant", data.plant),
      ]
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

  const Th = ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <th
      onClick={onClick}
      style={{ fontSize: fonts.sm, color: colors.textMuted, cursor: onClick ? "pointer" : "default" }}
      className="py-2 px-3 font-bold uppercase tracking-wide whitespace-nowrap text-left"
    >
      {children}
    </th>
  );

  const Td = ({ children, color, bold }: { children: React.ReactNode; color?: string; bold?: boolean }) => (
    <td
      className={`py-1.5 px-3 whitespace-nowrap ${bold ? "font-bold" : ""}`}
      style={{ fontSize: fonts.sm, color: color || colors.textPrimary }}
    >
      {children}
    </td>
  );

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const BarTooltip = ({ active, payload }: any) => {
    if (!active || !payload?.length) return null;
    const p = payload[0].payload;
    return (
      <div
        className="rounded-xl border p-3 shadow-xl"
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border, fontSize: 13, color: colors.textPrimary }}
      >
        <div className="font-bold mb-1">{p.name}</div>
        <div>Efficiency: <b>{p.efficiency.toFixed(1)}%</b></div>
        <div>Uptime: <b>{p.uptime.toFixed(1)}%</b></div>
        <div>Running: <b>{p.running}</b></div>
      </div>
    );
  };

  return (
    <div className="eff-page p-4 space-y-4">
      {/* Calibri only, everywhere on this page (inputs, buttons, chart text) */}
      <style>{`.eff-page, .eff-page * { font-family: Calibri, Carlito, sans-serif !important; }`}</style>
      {/* Header */}
      <div className="flex items-center gap-2">
        <Gauge size={24} color="#38bdf8" />
        <h1 style={{ fontSize: 22, color: colors.textPrimary }} className="font-extrabold">
          Day-wise Machine Efficiency
        </h1>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border p-4 flex flex-wrap items-end gap-4" style={cardStyle}>
        <div className="flex flex-col gap-1">
          <label style={labelStyle}>Date</label>
          <input
            type="date"
            value={date}
            max={todayStr()}
            onChange={(e) => setDate(e.target.value)}
            className="border rounded-xl px-3 py-2"
            style={inputStyle}
          />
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
                {s.name} ({Math.round((s.scheduled_min / 60) * 10) / 10} h)
              </option>
            ))}
          </select>
        </div>
        <button
          onClick={() => load(date, shift)}
          disabled={isLoading || !date}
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
          {isLoading ? "Loading…" : "Select the date and click Submit."}
        </div>
      )}

      {data && (
        <>
          {/* Stat cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat
              title="Total Plant Efficiency"
              value={fmtPct(data.plant.efficiency_pct)}
              sub={`${data.date} · ${data.shift_name}`}
              color={tierText(data.plant.efficiency_pct)}
            />
            <Stat
              title="Plant Running Time"
              value={fmtMin(data.plant.runtime_min)}
              sub={`of ${fmtMin(data.plant.scheduled_min)} scheduled`}
            />
            <Stat
              title="Plant Uptime"
              value={fmtMin(data.plant.uptime_min)}
              sub={`${fmtPct(data.plant.uptime_pct)} of scheduled`}
            />
            <Stat
              title="Plant Idle Time"
              value={fmtMin(data.plant.idle_min)}
              sub={`${data.plant.machines_with_data} of ${data.plant.machine_count} machines have data`}
              color="#fbbf24"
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

          {/* Bar chart */}
          {view === "chart" && (
          <div className="rounded-2xl border p-4" style={cardStyle}>
            <div className="font-bold mb-2" style={{ fontSize: fonts.sm, color: colors.textPrimary }}>
              Efficiency % by machine — {data.date} · {data.shift_name}
            </div>
            <div style={{ width: "100%", height: 400 }}>
              <ResponsiveContainer>
                <BarChart data={chartData} margin={{ top: 28, right: 20, left: 10, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={colors.border} />
                  <XAxis
                    dataKey="name"
                    interval={0}
                    angle={-20}
                    textAnchor="end"
                    height={70}
                    tick={{ fill: colors.textMuted, fontSize: 13 }}
                  />
                  <YAxis
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 100]}
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fill: colors.textMuted, fontSize: 13 }}
                    label={{ value: "Efficiency (%)", angle: -90, position: "insideLeft", fill: colors.textMuted, fontSize: 13 }}
                  />
                  <Tooltip content={<BarTooltip />} cursor={{ fill: "rgba(148,163,184,0.12)" }} />
                  <Bar dataKey="efficiency" radius={[6, 6, 0, 0]} isAnimationActive={false}>
                    {chartData.map((d, i) => (
                      <Cell key={i} fill={d.isPlant ? PLANT_COLOR : tierText(d.efficiency)} />
                    ))}
                    <LabelList
                    dataKey="efficiency"
                    position="top"
                    formatter={(v) => {
                        const n = Number(v);
                        return Number.isFinite(n) ? `${n.toFixed(1)}%` : '';
                    }}
                    style={{ fill: colors.textPrimary, fontSize: 13, fontWeight: 700 }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          )}

          {/* Table */}
          {view === "table" && (
          <div className="rounded-2xl border" style={cardStyle}>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <Th>Machine</Th>
                    <Th>Uptime</Th>
                    <Th>Uptime %</Th>
                    <Th>Running</Th>
                    <Th
                      onClick={() =>
                        setSortDir((s) => (s === "none" ? "desc" : s === "desc" ? "asc" : "none"))
                      }
                    >
                      <span className="inline-flex items-center gap-1">
                        Efficiency % <ArrowUpDown size={14} />
                      </span>
                    </Th>
                    <Th>Idle</Th>
                    <Th>Idle %</Th>
                    {shiftCols.map((s) => (
                      <Th key={s.shift_type}>{s.name} %</Th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((m) => (
                    <tr key={m.machine_id} style={{ borderTop: `1px solid ${colors.border}` }}>
                      <Td bold>{m.name || `Machine ${m.machine_id}`}</Td>
                      <Td>{fmtMin(m.uptime_min)}</Td>
                      <Td>{fmtPct(m.uptime_pct)}</Td>
                      <Td>{fmtMin(m.runtime_min)}</Td>
                      <td
                        className="py-1.5 px-3 font-extrabold whitespace-nowrap"
                        style={{
                          fontSize: fonts.sm,
                          color: tierText(m.efficiency_pct),
                          backgroundColor: tierBg(m.efficiency_pct),
                        }}
                      >
                        {fmtPct(m.efficiency_pct)}
                      </td>
                      <Td>{fmtMin(m.idle_min)}</Td>
                      <Td>{fmtPct(m.idle_pct)}</Td>
                      {m.shifts.map((s) => (
                        <Td key={s.shift_type} color={s.has_data ? tierText(s.efficiency_pct) : colors.textMuted} bold>
                          {s.has_data ? fmtPct(s.efficiency_pct) : "–"}
                        </Td>
                      ))}
                    </tr>
                  ))}

                  {/* Total plant row */}
                  <tr style={{ borderTop: `2px solid ${colors.border}` }}>
                    <Td bold>Total Plant</Td>
                    <Td bold>{fmtMin(data.plant.uptime_min)}</Td>
                    <Td bold>{fmtPct(data.plant.uptime_pct)}</Td>
                    <Td bold>{fmtMin(data.plant.runtime_min)}</Td>
                    <td
                      className="py-2 px-3 font-extrabold whitespace-nowrap"
                      style={{
                        fontSize: fonts.sm,
                        color: tierText(data.plant.efficiency_pct),
                        backgroundColor: tierBg(data.plant.efficiency_pct),
                      }}
                    >
                      {fmtPct(data.plant.efficiency_pct)}
                    </td>
                    <Td bold>{fmtMin(data.plant.idle_min)}</Td>
                    <Td bold>{fmtPct(data.plant.idle_pct)}</Td>
                    {shiftCols.map((s) => (
                      <Td key={s.shift_type}>{""}</Td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="p-3" style={labelStyle}>
              Efficiency = running time ÷ scheduled {data.shift_name} time ({fmtMin(data.scheduled_min_per_day)} per
              machine). Total Plant = all {data.plant.machine_count} machines together. Click “Efficiency %” to sort.
            </div>
          </div>
          )}
        </>
      )}
    </div>
  );
}