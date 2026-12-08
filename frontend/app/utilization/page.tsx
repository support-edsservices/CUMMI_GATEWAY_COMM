"use client";

import React, { useState, useEffect, useCallback } from "react";
import { History, RefreshCw, AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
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
import {
  LiveState,
  formatCount,
  formatDuration,
  getStateStyle,
  toHours,
} from "@/utils/machineFormat";

interface MachineOption {
  machine_id: number;
  tag_no: number | null;
  name: string;
  prefix: string;
}

interface Totals {
  samples: number;
  on_time_s: number;
  run_time_s: number;
  idle_time_s: number;
  utilization_pct: number;
  on_count: number;
  run_count: number;
  running_s: number;
  idle_s: number;
  stopped_s: number;
  availability_pct?: number;
}

interface OverviewRow extends Totals {
  machine_id: number;
  tag_no: number | null;
  name: string;
  prefix: string;
  error: string | null;
}

interface BucketRow extends Totals {
  bucket: string;
}

interface RecordRow {
  timestamp: string;
  state: LiveState;
  is_on: boolean | null;
  is_running: boolean | null;
  on_time_s: number;
  run_time_s: number;
  idle_time_s: number;
  on_count: number | null;
  run_count: number | null;
}

const API = `${BASE_URL}/api/machine-history`;
const PAGE_SIZE = 50;

const todayStr = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD in local time

export default function MachineHistoryPage() {
  const { fonts, colors, mode } = useTheme();
  const { accessToken } = useAuth();

  const [machineOptions, setMachineOptions] = useState<MachineOption[]>([]);
  const [machineId, setMachineId] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState<string>(todayStr());
  const [dateTo, setDateTo] = useState<string>(todayStr());
  const [group, setGroup] = useState<"day" | "hour">("day");
  const [page, setPage] = useState(1);

  const [overview, setOverview] = useState<OverviewRow[]>([]);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [buckets, setBuckets] = useState<BucketRow[]>([]);
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [recordTotal, setRecordTotal] = useState(0);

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

  // Machine dropdown
  useEffect(() => {
    getJson(`${API}/machines`)
      .then((d) => setMachineOptions(d.machines || []))
      .catch((e) => setErrorMsg(e instanceof Error ? e.message : "Could not load machines."));
  }, [getJson]);

  // Any filter change goes back to page 1
  useEffect(() => {
    setPage(1);
  }, [machineId, dateFrom, dateTo, group]);

  const load = useCallback(async () => {
    if (!dateFrom || !dateTo) return;
    setIsLoading(true);
    setErrorMsg(null);
    const range = `date_from=${dateFrom}&date_to=${dateTo}`;
    try {
      if (machineId === "all") {
        const d = await getJson(`${API}/overview?${range}`);
        setOverview(d.machines || []);
        setTotals(null);
        setBuckets([]);
        setRecords([]);
        setRecordTotal(0);
      } else {
        const [summary, recs] = await Promise.all([
          getJson(`${API}/machine/${machineId}?${range}&group=${group}`),
          getJson(`${API}/machine/${machineId}/records?${range}&page=${page}&page_size=${PAGE_SIZE}`),
        ]);
        setOverview([]);
        setTotals(summary.totals);
        setBuckets(summary.buckets || []);
        setRecords(recs.records || []);
        setRecordTotal(recs.total || 0);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error loading history.");
    } finally {
      setIsLoading(false);
    }
  }, [machineId, dateFrom, dateTo, group, page, getJson]);

  useEffect(() => {
    load();
  }, [load]);

  const chartData = buckets.map((b) => ({
    bucket: group === "hour" ? b.bucket.slice(5) : b.bucket,
    "On time (h)": toHours(b.on_time_s),
    "Run time (h)": toHours(b.run_time_s),
  }));

  const totalPages = Math.max(1, Math.ceil(recordTotal / PAGE_SIZE));

  const inputStyle: React.CSSProperties = {
    backgroundColor: colors.bgPrimary,
    borderColor: colors.border,
    color: colors.textPrimary,
    fontSize: fonts.sm,
  };

  const Th = ({ children }: { children: React.ReactNode }) => (
    <th style={{ fontSize: fonts.xs, color: colors.textMuted }} className="py-3 px-4 font-bold uppercase tracking-wider whitespace-nowrap">
      {children}
    </th>
  );
  const Td = ({ children, bold = true }: { children: React.ReactNode; bold?: boolean }) => (
    <td style={{ fontSize: fonts.sm, color: colors.textPrimary }} className={`py-2.5 px-4 whitespace-nowrap ${bold ? "font-bold" : ""}`}>
      {children}
    </td>
  );

  const kpis = totals
    ? [
        { label: "On time", value: formatDuration(totals.on_time_s) },
        { label: "Run time", value: formatDuration(totals.run_time_s) },
        { label: "Idle time (on, not running)", value: formatDuration(totals.idle_time_s) },
        { label: "Run / On", value: `${totals.utilization_pct}%` },
        { label: "Availability vs target", value: `${totals.availability_pct ?? 0}%` },
        { label: "On count", value: formatCount(totals.on_count) },
        { label: "Run count", value: formatCount(totals.run_count) },
        { label: "Logged samples", value: String(totals.samples) },
      ]
    : [];

  return (
    <div className="w-full space-y-3">
      {/* HEADER + FILTERS */}
      <div
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
        className="border rounded-2xl px-4 py-3 flex flex-wrap items-end justify-between gap-4"
      >
        <div className="flex items-center gap-3">
          <History style={{ color: colors.accent }} className="h-5 w-5" />
          <h1 style={{ fontSize: fonts.xl, color: colors.textPrimary }} className="font-extrabold">
            Machine History
          </h1>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-bold block">Machine</label>
            <select value={machineId} onChange={(e) => setMachineId(e.target.value)} style={inputStyle} className="px-3 py-2 rounded-xl border outline-none cursor-pointer min-w-[200px]">
              <option value="all">All machines</option>
              {machineOptions.map((m) => (
                <option key={m.machine_id} value={String(m.machine_id)}>
                  {m.name || `Machine ${m.machine_id}`} ({m.prefix})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-bold block">From</label>
            <input type="date" value={dateFrom} max={dateTo} onChange={(e) => setDateFrom(e.target.value)} style={inputStyle} className="px-3 py-2 rounded-xl border outline-none" />
          </div>
          <div className="space-y-1">
            <label style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-bold block">To</label>
            <input type="date" value={dateTo} min={dateFrom} onChange={(e) => setDateTo(e.target.value)} style={inputStyle} className="px-3 py-2 rounded-xl border outline-none" />
          </div>
          {machineId !== "all" && (
            <div className="space-y-1">
              <label style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-bold block">Group by</label>
              <select value={group} onChange={(e) => setGroup(e.target.value as "day" | "hour")} style={inputStyle} className="px-3 py-2 rounded-xl border outline-none cursor-pointer">
                <option value="day">Day</option>
                <option value="hour">Hour</option>
              </select>
            </div>
          )}
          <button
            onClick={load}
            disabled={isLoading}
            style={{ backgroundColor: colors.accent, color: "#ffffff", fontSize: fonts.sm }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold hover:opacity-90 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span style={{ fontSize: fonts.xs }} className="font-semibold">{errorMsg}</span>
        </div>
      )}

      {/* ALL MACHINES */}
      {machineId === "all" && (
        <section style={{ backgroundColor: colors.bgCard, borderColor: colors.border }} className="border rounded-2xl p-4">
          <h2 style={{ fontSize: fonts.base, color: colors.textPrimary }} className="font-extrabold mb-3">
            All Machines — {dateFrom === dateTo ? dateFrom : `${dateFrom} to ${dateTo}`}
          </h2>
          <div style={{ borderColor: colors.border }} className="border rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead style={{ backgroundColor: colors.bgSecondary }}>
                <tr>
                  <Th>Machine</Th><Th>On time</Th><Th>Run time</Th><Th>Idle time</Th>
                  <Th>Run / On</Th><Th>Availability</Th><Th>On count</Th><Th>Run count</Th>
                </tr>
              </thead>
              <tbody>
                {isLoading && overview.length === 0 ? (
                  <tr><td colSpan={8} style={{ fontSize: fonts.sm, color: colors.textMuted }} className="p-8 text-center">Loading...</td></tr>
                ) : overview.length === 0 ? (
                  <tr><td colSpan={8} style={{ fontSize: fonts.sm, color: colors.textMuted }} className="p-8 text-center">No machines found.</td></tr>
                ) : (
                  overview.map((m) => (
                    <tr
                      key={m.machine_id}
                      onClick={() => setMachineId(String(m.machine_id))}
                      style={{ borderColor: colors.border }}
                      className="border-t hover:bg-slate-500/10 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <p style={{ fontSize: fonts.sm, color: colors.textPrimary }} className="font-extrabold leading-tight">{m.name || `Machine ${m.machine_id}`}</p>
                        <p style={{ fontSize: "11px", color: m.error ? "#f43f5e" : colors.textMuted }} className="font-mono">
                          {m.error ? "Error reading history" : `ID ${m.machine_id} • ${m.prefix}`}
                        </p>
                      </td>
                      <Td>{formatDuration(m.on_time_s)}</Td>
                      <Td>{formatDuration(m.run_time_s)}</Td>
                      <Td>{formatDuration(m.idle_time_s)}</Td>
                      <Td>{m.utilization_pct}%</Td>
                      <Td>{m.availability_pct ?? 0}%</Td>
                      <Td>{formatCount(m.on_count)}</Td>
                      <Td>{formatCount(m.run_count)}</Td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <p style={{ fontSize: fonts.xs, color: colors.textMuted }} className="mt-2">Click a machine to see its day-by-day / hour-by-hour detail.</p>
        </section>
      )}

      {/* ONE MACHINE */}
      {machineId !== "all" && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {kpis.map((k) => (
              <div key={k.label} style={{ backgroundColor: colors.bgCard, borderColor: colors.border }} className="border rounded-xl px-4 py-3">
                <p style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-medium leading-none">{k.label}</p>
                <p style={{ fontSize: fonts.xl, color: colors.textPrimary }} className="font-extrabold mt-1.5 leading-none">{k.value}</p>
              </div>
            ))}
          </div>

          <section style={{ backgroundColor: colors.bgCard, borderColor: colors.border }} className="border rounded-2xl p-4">
            <h2 style={{ fontSize: fonts.base, color: colors.textPrimary }} className="font-extrabold mb-3">
              On time vs Run time (hours) per {group}
            </h2>
            {chartData.length === 0 ? (
              <p style={{ fontSize: fonts.sm, color: colors.textMuted }} className="p-8 text-center border rounded-xl border-dashed">
                No logged data for this machine in the selected dates.
              </p>
            ) : (
              <div style={{ width: "100%", height: 280 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={colors.border} />
                    <XAxis dataKey="bucket" tick={{ fill: colors.textMuted, fontSize: 11 }} />
                    <YAxis tick={{ fill: colors.textMuted, fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: colors.bgSecondary, borderColor: colors.border, borderRadius: 8, color: colors.textPrimary, fontSize: 12 }}
                      formatter={(v) => formatDuration(Number(v) * 3600)}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="On time (h)" fill="#3b82f6" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                    <Bar dataKey="Run time (h)" fill="#00e676" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <section style={{ backgroundColor: colors.bgCard, borderColor: colors.border }} className="border rounded-2xl p-4">
            <h2 style={{ fontSize: fonts.base, color: colors.textPrimary }} className="font-extrabold mb-3">
              {group === "day" ? "Daily" : "Hourly"} summary
            </h2>
            <div style={{ borderColor: colors.border }} className="border rounded-xl overflow-x-auto max-h-[360px] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead style={{ backgroundColor: colors.bgSecondary }} className="sticky top-0">
                  <tr>
                    <Th>{group === "day" ? "Date" : "Hour"}</Th><Th>On time</Th><Th>Run time</Th><Th>Idle time</Th>
                    <Th>Run / On</Th><Th>On count</Th><Th>Run count</Th><Th>Running</Th><Th>Idle</Th><Th>Stopped</Th>
                  </tr>
                </thead>
                <tbody>
                  {buckets.length === 0 ? (
                    <tr><td colSpan={10} style={{ fontSize: fonts.sm, color: colors.textMuted }} className="p-8 text-center">No data.</td></tr>
                  ) : (
                    buckets.map((b) => (
                      <tr key={b.bucket} style={{ borderColor: colors.border }} className="border-t">
                        <Td>{b.bucket}</Td>
                        <Td>{formatDuration(b.on_time_s)}</Td>
                        <Td>{formatDuration(b.run_time_s)}</Td>
                        <Td>{formatDuration(b.idle_time_s)}</Td>
                        <Td>{b.utilization_pct}%</Td>
                        <Td>{formatCount(b.on_count)}</Td>
                        <Td>{formatCount(b.run_count)}</Td>
                        <Td>{formatDuration(b.running_s)}</Td>
                        <Td>{formatDuration(b.idle_s)}</Td>
                        <Td>{formatDuration(b.stopped_s)}</Td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section style={{ backgroundColor: colors.bgCard, borderColor: colors.border }} className="border rounded-2xl p-4">
            <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
              <h2 style={{ fontSize: fonts.base, color: colors.textPrimary }} className="font-extrabold">
                Logged records ({recordTotal})
              </h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1 || isLoading}
                  style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border, color: colors.textPrimary }}
                  className="p-2 rounded-lg border hover:opacity-80 cursor-pointer disabled:opacity-40"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span style={{ fontSize: fonts.xs, color: colors.textSecondary }} className="font-semibold">
                  Page {page} / {totalPages}
                </span>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages || isLoading}
                  style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border, color: colors.textPrimary }}
                  className="p-2 rounded-lg border hover:opacity-80 cursor-pointer disabled:opacity-40"
                  aria-label="Next page"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div style={{ borderColor: colors.border }} className="border rounded-xl overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead style={{ backgroundColor: colors.bgSecondary }}>
                  <tr>
                    <Th>Timestamp</Th><Th>State</Th><Th>ON</Th><Th>RUN</Th><Th>On time</Th><Th>Run time</Th><Th>On count</Th><Th>Run count</Th>
                  </tr>
                </thead>
                <tbody>
                  {records.length === 0 ? (
                    <tr><td colSpan={8} style={{ fontSize: fonts.sm, color: colors.textMuted }} className="p-8 text-center">No records.</td></tr>
                  ) : (
                    records.map((r) => {
                      const st = getStateStyle(r.state, mode);
                      return (
                        <tr key={r.timestamp} style={{ borderColor: colors.border }} className="border-t">
                          <td style={{ fontSize: fonts.xs, color: colors.textSecondary }} className="py-2.5 px-4 font-mono whitespace-nowrap">{r.timestamp}</td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span style={{ backgroundColor: st.bannerBg, color: st.bannerText, fontSize: fonts.xs }} className="inline-block min-w-[80px] text-center py-1 px-2.5 rounded-md font-extrabold">
                              {r.state}
                            </span>
                          </td>
                          <Td>{r.is_on === null ? "—" : r.is_on ? "1" : "0"}</Td>
                          <Td>{r.is_running === null ? "—" : r.is_running ? "1" : "0"}</Td>
                          <Td>{formatDuration(r.on_time_s)}</Td>
                          <Td>{formatDuration(r.run_time_s)}</Td>
                          <Td>{formatCount(r.on_count)}</Td>
                          <Td>{formatCount(r.run_count)}</Td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}