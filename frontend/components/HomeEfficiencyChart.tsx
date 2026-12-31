"use client";

// First page: efficiency of every machine for today (by hour), this month or selected dates (by day).
// Data: /api/home/efficiency. Machines that were off or disconnected the whole time are not drawn.

import React, { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { TrendingUp } from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { BASE_URL } from "@/ENUM";
import { usePolledJson } from "@/hooks/usePolledJson";
import { LINE_COLORS, LINE_COLORS_DARK } from "@/utils/efficiencyUi";

type View = "day" | "month" | "custom";

interface EfficiencyResponse {
  period_label: string;
  points: { label: string; title: string }[];
  machines: {
    machine_id: number;
    name: string;
    has_data: boolean;
    values: (number | null)[]; // one per point, null = no data or still in the future
  }[];
}

const VIEWS: { id: View; label: string }[] = [
  { id: "day", label: "Day" },
  { id: "month", label: "Month" },
  { id: "custom", label: "Custom" },
];

/** Local date as "YYYY-MM-DD", some days ago */
const daysAgo = (days: number) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).toLocaleDateString("en-CA");
};

export default function HomeEfficiencyChart({ refreshKey }: { refreshKey: number }) {
  const { fonts, colors, mode } = useTheme();
  const [view, setView] = useState<View>("day");
  const [from, setFrom] = useState(() => daysAgo(6));
  const [to, setTo] = useState(() => daysAgo(0));
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [focused, setFocused] = useState<number | null>(null); // legend name under the mouse

  const datesReady = Boolean(from && to && from <= to);
  const query = view === "custom" ? (datesReady ? `custom&from=${from}&to=${to}` : null) : view;
  const { data, error } = usePolledJson<EfficiencyResponse>(
    query && `${BASE_URL}/api/home/efficiency?view=${query}`,
    refreshKey
  );

  // A machine keeps its colour of the Machine Efficiency pages, also when others are not drawn
  const lineColors = mode === "dark" ? LINE_COLORS_DARK : LINE_COLORS;
  const machines = (data?.machines ?? [])
    .map((m, i) => ({
      id: m.machine_id,
      name: m.name || `Machine ${m.machine_id}`,
      color: lineColors[i % lineColors.length],
      hasData: m.has_data,
    }))
    .filter((m) => m.hasData);
  const withoutData = (data?.machines ?? []).filter((m) => !m.has_data);

  const rows = useMemo(
    () =>
      (data?.points ?? []).map((p, i) => {
        const row: Record<string, string | number | null> = { label: p.label, title: p.title };
        data?.machines.forEach((m) => {
          row[`m_${m.machine_id}`] = m.values[i];
        });
        return row;
      }),
    [data]
  );

  const toggle = (id: number) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const boxStyle = { backgroundColor: colors.bgPrimary, borderColor: colors.border };
  const muted = { fontSize: fonts.xs, color: colors.textMuted };

  const dateInput = (label: string, value: string, onChange: (v: string) => void) => (
    <input
      type="date"
      aria-label={label}
      title={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={{ ...boxStyle, color: colors.textPrimary, fontSize: fonts.xs }}
      className="px-2 py-1 rounded-lg border outline-none font-semibold"
    />
  );

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const renderTooltip = ({ active, payload }: any) => {
    const items = active
      ? [...(payload ?? [])].filter((p) => p.value !== null).sort((a, b) => b.value - a.value)
      : [];
    if (!items.length) return null;
    return (
      <div
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border, fontSize: 12 }}
        className="rounded-xl border px-2.5 py-2 shadow-xl"
      >
        <p style={{ color: colors.textPrimary }} className="font-bold mb-0.5">
          {items[0].payload.title}
        </p>
        {/* Two columns for many machines, so the box stays inside the small chart */}
        <div className={`grid gap-x-4 leading-snug ${items.length > 5 ? "grid-cols-2" : ""}`}>
          {items.map((p) => (
            <p key={p.dataKey} className="flex items-center justify-between gap-3">
              <span style={{ color: colors.textSecondary }} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: p.color }} />
                {p.name}
              </span>
              <span style={{ color: colors.textPrimary }} className="font-bold">
                {p.value}%
              </span>
            </p>
          ))}
        </div>
      </div>
    );
  };

  const message = error
    ? error
    : !query
    ? "Select a 'From' date that is not after the 'To' date."
    : !data
    ? "Loading..."
    : machines.length === 0
    ? view === "day"
      ? `No machine data recorded today (${data.period_label}).`
      : "No machine data recorded in these dates."
    : null;

  return (
    <section
      style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
      className="lg:col-span-3 border rounded-2xl p-4 flex flex-col gap-2 min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          style={{ fontSize: fonts.base, color: colors.textPrimary }}
          className="font-extrabold flex items-center gap-2 whitespace-nowrap"
        >
          <TrendingUp style={{ color: colors.accent }} className="h-4 w-4 shrink-0" />
          Machine Efficiency
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {view === "custom" && (
            <>
              {dateInput("From", from, setFrom)}
              {dateInput("To", to, setTo)}
            </>
          )}
          <div style={boxStyle} className="inline-flex p-0.5 rounded-lg border">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={view === v.id}
                onClick={() => setView(v.id)}
                style={{
                  backgroundColor: view === v.id ? colors.accent : "transparent",
                  color: view === v.id ? "#ffffff" : colors.textSecondary,
                  fontSize: fonts.xs,
                }}
                className="px-3 py-1 rounded-md font-bold cursor-pointer"
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {message ? (
        <p style={muted} className="flex-1 min-h-[250px] flex items-center justify-center text-center font-semibold">
          {message}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5">
            {machines.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={!hidden.has(m.id)}
                title={hidden.has(m.id) ? `Show ${m.name}` : `Hide ${m.name}`}
                onClick={() => toggle(m.id)}
                onMouseEnter={() => setFocused(m.id)}
                onMouseLeave={() => setFocused(null)}
                style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                className={`inline-flex items-center gap-1.5 font-bold whitespace-nowrap cursor-pointer ${
                  hidden.has(m.id) ? "opacity-40" : ""
                }`}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: m.color }} />
                {m.name}
              </button>
            ))}
            {withoutData.length > 0 && (
              <span style={muted} title={withoutData.map((m) => m.name).join(", ")}>
                +{withoutData.length} with no data
              </span>
            )}
          </div>

          {/* The chart takes all the height that is left in the panel */}
          <div className="relative flex-1 min-h-[220px]">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={rows} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={colors.border} />
                  <XAxis
                    dataKey="label"
                    height={20}
                    minTickGap={16}
                    interval="preserveStartEnd"
                    tick={{ fill: colors.textMuted, fontSize: 11 }}
                  />
                  <YAxis
                    width={38}
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 100]}
                    interval={0}
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fill: colors.textMuted, fontSize: 11 }}
                  />
                  {/* Opens upwards: below the chart it would make the page scroll */}
                  <Tooltip
                    content={renderTooltip}
                    wrapperStyle={{ zIndex: 10 }}
                    allowEscapeViewBox={{ y: true }}
                    reverseDirection={{ y: true }}
                  />
                  {machines
                    .filter((m) => !hidden.has(m.id))
                    .map((m) => (
                      <Line
                        key={m.id}
                        dataKey={`m_${m.id}`}
                        name={m.name}
                        type="monotone"
                        stroke={m.color}
                        strokeWidth={focused === m.id ? 3.5 : 2}
                        strokeOpacity={focused === null || focused === m.id ? 1 : 0.2}
                        dot={{ r: 2 }}
                        activeDot={{ r: 5 }}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                    ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
