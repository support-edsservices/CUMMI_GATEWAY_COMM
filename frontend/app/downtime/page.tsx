"use client";

// Downtime Analysis: how much time each machine lost (Idle + Stopped), at what time of the day,
// and the list of every stop. Same blocks as the Machine Timeline page. Data: /api/downtime
// Disconnected time is shown separately, because nobody knows what the machine did then.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, Download, RefreshCw, TimerOff } from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";
import FilterMenuButton, { filterMenuClass } from "@/components/FilterMenuButton";
import { useAuthedGet } from "@/hooks/useAuthedGet";
import { DEFAULT_SHIFTS, ShiftOption, downloadCsv } from "@/utils/efficiencyUi";
import { formatDateRange, formatDuration } from "@/utils/machineFormat";
import { STATUS_COLORS, getStatusStyle } from "@/utils/statusStyles";

type LostState = "Idle" | "Stopped";

interface Totals {
  running_s: number;
  idle_s: number;
  stopped_s: number;
  disconnected_s: number;
  lost_s: number;
  recorded_s: number; // running + idle + stopped
  lost_pct: number | null; // lost / recorded, null when nothing was recorded
  stops: number;
  longest_s: number;
  average_s: number;
}

interface MachineLoss extends Totals {
  machine_id: number;
  name: string;
  error: string | null;
}

interface Stop {
  machine_id: number;
  name: string;
  state: LostState;
  start: string; // "2026-12-10T10:36:00"
  end: string;
  duration_s: number;
  ongoing: boolean; // still not running now
  data_lost_after: boolean; // the data ends here, so the real stop may be longer
}

interface DowntimeResponse {
  from: string;
  to: string;
  shift_name: string;
  available_shifts: ShiftOption[];
  sample_seconds: number;
  total: Totals;
  machines: MachineLoss[];
  by_hour: { hour: number; idle_s: number; stopped_s: number }[];
  stops: Stop[];
  last_data: string | null; // only sent when the selected dates have no data
}

const API_URL = `${BASE_URL}/api/downtime`;
const DEFAULT_DAYS = 7;
const PAGE_ROWS = 20;
const MIN_LENGTHS = [0, 5, 15, 30, 60]; // minutes

/** Local date as "YYYY-MM-DD", moved by some days */
const isoDate = (base: Date, addDays = 0) =>
  new Date(base.getFullYear(), base.getMonth(), base.getDate() + addDays).toLocaleDateString("en-CA");

/** "2026-12-10T10:36:00" -> "10 Dec, 10:36" */
const formatStamp = (value: string) =>
  new Date(value).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Round steps for the hours axis: 2.7 -> [0, 1, 2, 3] */
const hourTicks = (maxHours: number) => {
  const step = [0.25, 0.5, 1, 2, 5, 10, 20, 50].find((s) => maxHours / s <= 5) ?? Math.ceil(maxHours / 5);
  return Array.from({ length: Math.max(1, Math.ceil(maxHours / step)) + 1 }, (_, i) => i * step);
};

const formatHour = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

export default function DowntimePage() {
  const { fonts, colors, mode } = useTheme();
  const { accessToken } = useAuth();
  const getJson = useAuthedGet();

  const [from, setFrom] = useState(() => isoDate(new Date(), 1 - DEFAULT_DAYS));
  const [to, setTo] = useState(() => isoDate(new Date()));
  const [shift, setShift] = useState(1);
  const [isMenuOpen, setIsMenuOpen] = useState(false); // phones and tablets: are the selections shown?

  const [data, setData] = useState<DowntimeResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filters of the stop list
  const [machineId, setMachineId] = useState(0); // 0 = all machines
  const [state, setState] = useState<LostState | "All">("All");
  const [minMinutes, setMinMinutes] = useState(0);
  const [sort, setSort] = useState<"longest" | "newest">("longest");
  const [visibleRows, setVisibleRows] = useState(PAGE_ROWS);

  const load = useCallback(
    async (fromDate: string, toDate: string) => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res: DowntimeResponse = await getJson(
          `${API_URL}?from=${fromDate}&to=${toDate}&shift_type=${shift}`
        );
        setData(res);
        setVisibleRows(PAGE_ROWS);
      } catch (err) {
        setData(null);
        setErrorMsg(err instanceof Error ? err.message : "Error loading downtime.");
      } finally {
        setIsLoading(false);
      }
    },
    [getJson, shift]
  );

  // Load once when the login token is available; after that only Submit loads
  const hasLoaded = useRef(false);
  useEffect(() => {
    if (hasLoaded.current) return;
    const token = accessToken || localStorage.getItem("access_token");
    if (!token) return;
    hasLoaded.current = true;
    load(from, to);
  }, [accessToken, load, from, to]);

  const showLastData = (lastData: string) => {
    const day = new Date(lastData);
    const range = [isoDate(day, 1 - DEFAULT_DAYS), isoDate(day)] as const;
    setFrom(range[0]);
    setTo(range[1]);
    load(...range);
  };

  const stops = useMemo(() => {
    const list = (data?.stops ?? []).filter(
      (s) =>
        (machineId === 0 || s.machine_id === machineId) &&
        (state === "All" || s.state === state) &&
        s.duration_s >= minMinutes * 60
    );
    // The API already sends the longest first
    return sort === "longest" ? list : list.sort((a, b) => b.start.localeCompare(a.start));
  }, [data, machineId, state, minMinutes, sort]);

  const changeFilter = (change: () => void) => {
    change();
    setVisibleRows(PAGE_ROWS);
  };

  const exportCsv = () => {
    if (!data) return;
    downloadCsv(
      `downtime_${data.shift_name.replace(/\s+/g, "_")}_${data.from}_to_${data.to}.csv`,
      ["Machine", "Type", "Start", "End", "Duration", "Duration (minutes)", "Note"],
      stops.map((s) => [
        s.name,
        s.state,
        s.start.replace("T", " "),
        s.end.replace("T", " "),
        formatDuration(s.duration_s),
        Math.round((s.duration_s / 60) * 10) / 10,
        s.ongoing ? "Still going on" : s.data_lost_after ? "Data lost after this" : "",
      ])
    );
  };

  const cardStyle = { backgroundColor: colors.bgCard, borderColor: colors.border };
  const boxStyle = { backgroundColor: colors.bgPrimary, borderColor: colors.border };
  const muted = { fontSize: fonts.xs, color: colors.textMuted };
  const inputStyle: React.CSSProperties = { ...boxStyle, color: colors.textPrimary, fontSize: fonts.xs };
  const inputClass = "px-3 py-1.5 rounded-xl border outline-none font-semibold";
  const btn =
    "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold text-white cursor-pointer disabled:opacity-40";

  const field = (label: string, control: React.ReactNode) => (
    <label className="flex items-center gap-1.5">
      <span style={muted} className="font-bold whitespace-nowrap">
        {label}:
      </span>
      {control}
    </label>
  );

  const sectionTitle = (title: string, note: string) => (
    <div>
      <h2 style={{ fontSize: fonts.base, color: colors.textPrimary }} className="font-extrabold">
        {title}
      </h2>
      <p style={muted}>{note}</p>
    </div>
  );

  const legend = (
    <div className="flex items-center gap-4">
      {(["Idle", "Stopped"] as const).map((name) => (
        <span
          key={name}
          style={{ fontSize: fonts.xs, color: colors.textSecondary }}
          className="inline-flex items-center gap-1.5 font-bold"
        >
          <span className="h-3.5 w-3.5 rounded-[3px]" style={{ backgroundColor: STATUS_COLORS[name] }} />
          {name}
        </span>
      ))}
    </div>
  );

  const th = (label: string, className = "") => (
    <th
      key={label}
      style={{ fontSize: fonts.xs, color: colors.textMuted }}
      className={`py-2 px-3 font-bold uppercase tracking-wider whitespace-nowrap ${className}`}
    >
      {label}
    </th>
  );
  const td = "py-2 px-3 whitespace-nowrap font-bold";

  const shiftList = data?.available_shifts?.length ? data.available_shifts : DEFAULT_SHIFTS;
  const total = data?.total;
  const hasRecords = Boolean(total && total.recorded_s > 0);
  const maxLost = Math.max(...(data?.machines ?? []).map((m) => m.lost_s), 1);
  const longest = data?.stops[0];
  const allTime = total ? total.recorded_s + total.disconnected_s : 0;
  const recordedPct = total && allTime > 0 ? (total.recorded_s / allTime) * 100 : 0;
  const peakHour = [...(data?.by_hour ?? [])].sort(
    (a, b) => b.idle_s + b.stopped_s - (a.idle_s + a.stopped_s)
  )[0];
  const yTicks = hourTicks(peakHour ? (peakHour.idle_s + peakHour.stopped_s) / 3600 : 0);

  const cards =
    total && hasRecords
      ? [
          {
            title: "Total Lost Time",
            value: formatDuration(total.lost_s),
            sub: `${total.lost_pct}% of the recorded time`,
            color: getStatusStyle("Stopped", mode).kpiText,
          },
          {
            title: "Number of Stops",
            value: String(total.stops),
            sub: total.stops ? `Average ${formatDuration(total.average_s)} each` : "No stops",
            color: colors.textPrimary,
          },
          {
            title: "Longest Stop",
            value: longest ? formatDuration(longest.duration_s) : "–",
            sub: longest ? `${longest.name} · ${formatStamp(longest.start)}` : "No stops",
            color: colors.textPrimary,
          },
          {
            title: "Time Recorded",
            value: `${recordedPct.toFixed(1)}%`,
            sub: `Disconnected ${formatDuration(total.disconnected_s)}, not counted`,
            color: colors.textPrimary,
          },
        ]
      : [];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const renderHourTooltip = ({ active, payload }: any) => {
    const row = active && payload?.[0]?.payload;
    if (!row) return null;
    return (
      <div style={{ ...cardStyle, fontSize: 12 }} className="rounded-xl border p-2.5 shadow-xl">
        <p style={{ color: colors.textPrimary }} className="font-bold mb-1">
          {formatHour(row.hour)} – {formatHour((row.hour + 1) % 24)}
        </p>
        {(
          [
            ["Idle", row.idle_s],
            ["Stopped", row.stopped_s],
          ] as const
        ).map(([name, seconds]) => (
          <p key={name} className="flex items-center justify-between gap-5">
            <span className="flex items-center gap-1.5" style={{ color: colors.textSecondary }}>
              <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: STATUS_COLORS[name] }} />
              {name}
            </span>
            <span style={{ color: colors.textPrimary }} className="font-bold">
              {formatDuration(seconds)}
            </span>
          </p>
        ))}
      </div>
    );
  };

  const machineRow = (m: MachineLoss) => {
    const selected = m.machine_id === machineId;
    return (
      <tr
        key={m.machine_id}
        style={{
          borderColor: colors.border,
          backgroundColor: selected ? colors.accentBg : undefined,
          fontSize: fonts.sm,
          color: m.recorded_s ? colors.textPrimary : colors.textMuted,
        }}
        className="border-t"
      >
        <td className={td}>
          <button
            type="button"
            aria-pressed={selected}
            title={selected ? "Show the stops of all machines" : `Show only the stops of ${m.name}`}
            onClick={() => changeFilter(() => setMachineId(selected ? 0 : m.machine_id))}
            className="font-bold cursor-pointer hover:underline"
          >
            {m.name || `Machine ${m.machine_id}`}
          </button>
        </td>
        {m.recorded_s ? (
          <>
            <td className={`${td} w-full min-w-[190px]`}>
              <div className="flex items-center gap-2.5">
                <div className="flex-1 flex gap-[2px] h-3.5" title={`Idle ${formatDuration(m.idle_s)}, Stopped ${formatDuration(m.stopped_s)}`}>
                  {(
                    [
                      ["Idle", m.idle_s],
                      ["Stopped", m.stopped_s],
                    ] as const
                  ).map(
                    ([name, seconds]) =>
                      seconds > 0 && (
                        <span
                          key={name}
                          className="h-full rounded-[3px]"
                          style={{
                            width: `${(seconds / maxLost) * 100}%`,
                            minWidth: 2,
                            backgroundColor: STATUS_COLORS[name],
                          }}
                        />
                      )
                  )}
                </div>
                <span className="font-extrabold w-[72px] text-right">{formatDuration(m.lost_s)}</span>
              </div>
            </td>
            <td className={`${td} text-right`}>{m.lost_pct}%</td>
            <td className={`${td} text-right`}>{m.stops}</td>
            <td className={`${td} text-right`}>{m.stops ? formatDuration(m.longest_s) : "–"}</td>
            <td className={`${td} text-right`}>{formatDuration(m.running_s)}</td>
          </>
        ) : (
          <td colSpan={5} className={`${td} font-semibold`} style={{ fontSize: fonts.xs }}>
            {m.error ? "Could not read the history of this machine" : "No data, disconnected all the time"}
          </td>
        )}
      </tr>
    );
  };

  const stopRow = (s: Stop) => {
    const st = getStatusStyle(s.state, mode);
    const note = s.ongoing ? "Still going on" : s.data_lost_after ? "Data lost after this" : null;
    return (
      <tr
        key={`${s.machine_id}-${s.start}`}
        style={{ borderColor: colors.border, fontSize: fonts.sm, color: colors.textPrimary }}
        className="border-t"
      >
        <td className={td}>{s.name}</td>
        <td className={td}>
          <span
            style={{ backgroundColor: st.bannerBg, color: st.bannerText, fontSize: fonts.xs }}
            className="px-2 py-0.5 rounded-md font-extrabold"
          >
            {s.state}
          </span>
        </td>
        <td className={td}>{formatStamp(s.start)}</td>
        <td className={td}>
          {s.ongoing ? "Now" : formatStamp(s.end)}
          {note && (
            <span style={muted} className="ml-2 font-semibold">
              {note}
            </span>
          )}
        </td>
        <td className={`${td} text-right font-extrabold`}>{formatDuration(s.duration_s)}</td>
      </tr>
    );
  };

  return (
    <div className="w-full space-y-3">
      {/* HEADER & CONTROLS */}
      <div style={cardStyle} className="border rounded-2xl p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <TimerOff style={{ color: colors.accent }} className="h-5 w-5 shrink-0" />
            <h1 style={{ fontSize: fonts.xl, color: colors.textPrimary }} className="font-extrabold">
              Downtime Analysis
            </h1>
          </div>
          <FilterMenuButton
            isOpen={isMenuOpen}
            onToggle={() => setIsMenuOpen((open) => !open)}
            summary={data ? `${data.shift_name} · ${formatDateRange(data.from, data.to)}` : ""}
          />

          <button
            type="button"
            onClick={exportCsv}
            disabled={stops.length === 0}
            style={{ fontSize: fonts.xs }}
            className={`${btn} bg-emerald-600 ${filterMenuClass(isMenuOpen)}`}
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
        </div>

        <div
          style={{ borderColor: colors.border }}
          className={`pt-3 border-t flex flex-wrap items-center justify-between gap-3 ${filterMenuClass(isMenuOpen)}`}
        >
          <div style={boxStyle} className="inline-flex flex-wrap p-1 rounded-xl border gap-1">
            {shiftList.map((s) => (
              <button
                key={s.shift_type}
                type="button"
                aria-pressed={s.shift_type === shift}
                onClick={() => setShift(s.shift_type)}
                style={{
                  backgroundColor: s.shift_type === shift ? colors.accent : "transparent",
                  color: s.shift_type === shift ? "#ffffff" : colors.textSecondary,
                  fontSize: fonts.xs,
                }}
                className="px-3 py-1.5 rounded-lg font-bold cursor-pointer whitespace-nowrap"
              >
                {s.name}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {field(
              "From",
              <input
                type="date"
                value={from}
                max={to}
                onChange={(e) => setFrom(e.target.value)}
                style={inputStyle}
                className={inputClass}
              />
            )}
            {field(
              "To",
              <input
                type="date"
                value={to}
                min={from}
                onChange={(e) => setTo(e.target.value)}
                style={inputStyle}
                className={inputClass}
              />
            )}
            <button
              type="button"
              onClick={() => {
                setIsMenuOpen(false);
                load(from, to);
              }}
              disabled={isLoading || !from || !to}
              style={{ fontSize: fonts.xs, backgroundColor: colors.accent }}
              className={btn}
            >
              {isLoading && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
              Submit
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div
          style={{ fontSize: fonts.xs }}
          className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-center gap-2 font-semibold"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" /> {errorMsg}
        </div>
      )}

      {!data && !errorMsg && (
        <p style={{ ...cardStyle, ...muted }} className="border rounded-2xl p-12 text-center font-semibold">
          {isLoading ? "Loading..." : "Select dates and click Submit."}
        </p>
      )}

      {/* NO DATA IN THESE DATES */}
      {data && !hasRecords && (
        <div style={cardStyle} className="border rounded-2xl p-10 text-center space-y-3">
          <p style={{ fontSize: fonts.base, color: colors.textPrimary }} className="font-extrabold">
            No machine data was recorded in these dates.
          </p>
          {data.last_data && (
            <>
              <p style={muted} className="font-semibold">
                The last recorded data is from {formatStamp(data.last_data)}.
              </p>
              <button
                type="button"
                onClick={() => data.last_data && showLastData(data.last_data)}
                disabled={isLoading}
                style={{ fontSize: fonts.xs, backgroundColor: colors.accent }}
                className={btn}
              >
                Show the last {DEFAULT_DAYS} days with data
              </button>
            </>
          )}
        </div>
      )}

      {data && hasRecords && (
        <>
          {/* TOTALS */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {cards.map((c) => (
              <div key={c.title} style={cardStyle} className="border rounded-2xl px-4 py-3 min-w-0">
                <p style={{ fontSize: fonts.xs, color: colors.textSecondary }} className="font-bold uppercase">
                  {c.title}
                </p>
                <p style={{ fontSize: fonts["2xl"], color: c.color }} className="font-extrabold leading-none mt-1.5">
                  {c.value}
                </p>
                <p style={muted} className="font-semibold mt-1.5">
                  {c.sub}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-5 gap-3">
            {/* MACHINES */}
            <section style={cardStyle} className="xl:col-span-3 border rounded-2xl p-4 space-y-3 min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-2">
                {sectionTitle("Lost Time by Machine", "")}
                {legend}
              </div>
              <div style={{ borderColor: colors.border }} className="border rounded-xl overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead style={{ backgroundColor: colors.bgSecondary }}>
                    <tr>
                      {th("Machine")}
                      {th("Lost Time")}
                      {th("Lost %", "text-right")}
                      {th("Stops", "text-right")}
                      {th("Longest", "text-right")}
                      {th("Running", "text-right")}
                    </tr>
                  </thead>
                  <tbody>{data.machines.map(machineRow)}</tbody>
                </table>
              </div>
            </section>

            {/* HOURS */}
            <section style={cardStyle} className="xl:col-span-2 border rounded-2xl p-4 space-y-3 min-w-0 flex flex-col">
              <div className="flex flex-wrap items-start justify-between gap-2">
                {sectionTitle(
                  "Lost Time by Hour",
                  total?.lost_s && peakHour
                    ? `Most time is lost from ${formatHour(peakHour.hour)} to ${formatHour((peakHour.hour + 1) % 24)}.`
                    : "No time was lost."
                )}
                {legend}
              </div>
              <div className="flex-1 min-h-[280px]">
                <ResponsiveContainer width="100%" height="100%" minHeight={280}>
                  <BarChart
                    data={data.by_hour.map((h) => ({ ...h, idle: h.idle_s / 3600, stopped: h.stopped_s / 3600 }))}
                    margin={{ top: 6, right: 8, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={colors.border} vertical={false} />
                    <XAxis
                      dataKey="hour"
                      tickFormatter={formatHour}
                      interval="preserveStartEnd"
                      tick={{ fill: colors.textMuted, fontSize: 11 }}
                    />
                    <YAxis
                      domain={[0, yTicks[yTicks.length - 1]]}
                      ticks={yTicks}
                      tickFormatter={(v) => `${v}h`}
                      tick={{ fill: colors.textMuted, fontSize: 11 }}
                    />
                    <Tooltip cursor={{ fill: colors.border, opacity: 0.4 }} content={renderHourTooltip} />
                    {(
                      [
                        ["idle", "Idle"],
                        ["stopped", "Stopped"],
                      ] as const
                    ).map(([key, name]) => (
                      <Bar
                        key={key}
                        dataKey={key}
                        name={name}
                        stackId="lost"
                        fill={STATUS_COLORS[name]}
                        stroke={colors.bgCard}
                        strokeWidth={1}
                        maxBarSize={28}
                        isAnimationActive={false}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* EVERY STOP */}
          <section style={cardStyle} className="border rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {sectionTitle(
                `Stops (${stops.length})`,
                `` +
                  (data.stops.length < data.total.stops
                    ? ` Only the longest ${data.stops.length} of ${data.total.stops} stops are listed.`
                    : "")
              )}
              <div className="flex flex-wrap items-center gap-2.5">
                {field(
                  "Machine",
                  <select
                    value={machineId}
                    onChange={(e) => changeFilter(() => setMachineId(Number(e.target.value)))}
                    style={inputStyle}
                    className={inputClass}
                  >
                    <option value={0}>All</option>
                    {[...data.machines]
                      .sort((a, b) => a.machine_id - b.machine_id)
                      .map((m) => (
                        <option key={m.machine_id} value={m.machine_id}>
                          {m.name || `Machine ${m.machine_id}`}
                        </option>
                      ))}
                  </select>
                )}
                {field(
                  "Type",
                  <select
                    value={state}
                    onChange={(e) => changeFilter(() => setState(e.target.value as LostState | "All"))}
                    style={inputStyle}
                    className={inputClass}
                  >
                    <option value="All">All</option>
                    <option value="Idle">Idle</option>
                    <option value="Stopped">Stopped</option>
                  </select>
                )}
                {field(
                  "Length",
                  <select
                    value={minMinutes}
                    onChange={(e) => changeFilter(() => setMinMinutes(Number(e.target.value)))}
                    style={inputStyle}
                    className={inputClass}
                  >
                    {MIN_LENGTHS.map((m) => (
                      <option key={m} value={m}>
                        {m === 0 ? "All" : `${m} min or more`}
                      </option>
                    ))}
                  </select>
                )}
                {field(
                  "Sort",
                  <select
                    value={sort}
                    onChange={(e) => changeFilter(() => setSort(e.target.value as "longest" | "newest"))}
                    style={inputStyle}
                    className={inputClass}
                  >
                    <option value="longest">Longest first</option>
                    <option value="newest">Newest first</option>
                  </select>
                )}
              </div>
            </div>

            <div style={{ borderColor: colors.border }} className="border rounded-xl overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead style={{ backgroundColor: colors.bgSecondary }}>
                  <tr>
                    {["Machine", "Type", "Start", "End"].map((label) => th(label))}
                    {th("Duration", "text-right")}
                  </tr>
                </thead>
                <tbody>
                  {stops.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={muted} className="p-8 text-center font-semibold">
                        No stops match these filters.
                      </td>
                    </tr>
                  ) : (
                    stops.slice(0, visibleRows).map(stopRow)
                  )}
                </tbody>
              </table>
            </div>
            {stops.length > visibleRows && (
              <button
                type="button"
                onClick={() => setVisibleRows((n) => n + PAGE_ROWS * 5)}
                style={{ fontSize: fonts.xs, color: colors.accent }}
                className="font-bold cursor-pointer hover:underline"
              >
                Show more ({stops.length - visibleRows} left)
              </button>
            )}
          </section>
        </>
      )}
    </div>
  );
}
