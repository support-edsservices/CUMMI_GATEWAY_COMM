"use client";

import React, { useMemo, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { useTheme } from "@/context/ThemeContext";
import {
  LINE_COLORS,
  TrendResponse,
  fmtMin,
  fmtPct,
  tierBg,
  tierText,
} from "@/utils/efficiencyUi";

const PLANT_KEY = "plant";

export default function EfficiencyTrendView({
  data,
  view = "chart",
}: {
  data: TrendResponse;
  view?: "chart" | "table";
}) {
  const { fonts, colors } = useTheme();
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  // Automatically visible in BOTH light mode (dark text) and dark mode (light text)
  const plantColor = colors.textPrimary;

  const pointLabels = useMemo(() => data.plant.points.map((p) => p.label), [data]);
  const ticks = useMemo(() => data.plant.points.map((p) => p.index), [data]);
  const maxIndex = ticks.length;

  const series = useMemo(
    () => [
      ...data.machines.map((m, i) => ({
        key: `m_${m.machine_id}`,
        name: m.name || `Machine ${m.machine_id}`,
        color: LINE_COLORS[i % LINE_COLORS.length],
        isPlant: false,
      })),
      { key: PLANT_KEY, name: "Total Plant", color: plantColor, isPlant: true },
    ],
    [data, plantColor]
  );

  const chartData = useMemo(
    () =>
      data.plant.points.map((p, i) => {
        const row: Record<string, number | null> = { index: p.index };
        data.machines.forEach((m) => {
          row[`m_${m.machine_id}`] = m.points[i]?.efficiency_pct ?? null;
        });
        row[PLANT_KEY] = p.efficiency_pct;
        return row;
      }),
    [data]
  );

  const best = useMemo(() => {
    if (data.machines.length === 0) return null;
    const sorted = [...data.machines].sort(
      (a, b) => b.summary.efficiency_pct - a.summary.efficiency_pct
    );
    return { top: sorted[0], low: sorted[sorted.length - 1] };
  }, [data]);

  const toggle = (key: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const cardStyle = { backgroundColor: colors.bgCard, borderColor: colors.border };
  const muted = { fontSize: fonts.xs, color: colors.textMuted };

  const stats = [
    {
      title: "Total Plant Efficiency",
      value: fmtPct(data.plant.summary.efficiency_pct),
      sub: `${data.period_label} · ${data.elapsed_days} day(s) · ${data.shift_name}`,
      color: tierText(data.plant.summary.efficiency_pct),
    },
    {
      title: "Plant Running Time",
      value: fmtMin(data.plant.summary.runtime_min),
      sub: `of ${fmtMin(data.plant.summary.scheduled_min)} scheduled`,
      color: colors.textPrimary,
    },
    {
      title: "Best Machine",
      value: best ? fmtPct(best.top.summary.efficiency_pct) : "–",
      sub: best?.top.name,
      color: "#10b981",
    },
    {
      title: "Lowest Machine",
      value: best ? fmtPct(best.low.summary.efficiency_pct) : "–",
      sub: best?.low.name,
      color: "#f43f5e",
    },
  ];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ChartTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload?.length) return null;
    const rows = [...payload]
      .filter((p) => p.value !== null && p.value !== undefined)
      .sort((a, b) => b.value - a.value);
    const title = data.plant.points[(label as number) - 1]?.title ?? label;
    return (
      <div
        className="rounded-xl border p-2.5 shadow-xl"
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border, fontSize: 12 }}
      >
        <div className="font-bold mb-1" style={{ color: colors.textPrimary }}>
          {data.x_axis_label} {pointLabels[(label as number) - 1]} · {title}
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
    <div className="space-y-3">
      {/* STAT CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {stats.map((st) => (
          <div key={st.title} style={cardStyle} className="border rounded-2xl px-4 py-3 min-w-0">
            <p style={{ fontSize: fonts.xs, color: colors.textSecondary }} className="font-bold uppercase">
              {st.title}
            </p>
            <p style={{ fontSize: fonts["2xl"], color: st.color }} className="font-extrabold leading-none mt-1.5">
              {st.value}
            </p>
            {st.sub && (
              <p style={muted} className="font-semibold mt-1.5">
                {st.sub}
              </p>
            )}
          </div>
        ))}
      </div>

      {/* ---------------- CHART TAB ---------------- */}
      {view === "chart" && (
        <section className="border rounded-2xl p-4" style={cardStyle}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mb-3">
            {series.map((s) => (
              <label
                key={s.key}
                className="hidden sm:inline-flex items-center gap-1.5 cursor-pointer select-none"
                style={{ fontSize: fonts.xs, color: colors.textPrimary }}
              >
                <input type="checkbox" checked={!hidden.has(s.key)} onChange={() => toggle(s.key)} />
                <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                <span className={s.isPlant ? "font-extrabold" : "font-bold"}>{s.name}</span>
              </label>
            ))}
            <button
              type="button"
              className="font-bold cursor-pointer hover:underline"
              style={{ fontSize: fonts.xs, color: colors.accent }}
              onClick={() => setHidden(new Set())}
            >
              Show all
            </button>
            <button
              type="button"
              className="font-bold cursor-pointer hover:underline"
              style={{ fontSize: fonts.xs, color: colors.accent }}
              onClick={() => setHidden(new Set(series.filter((s) => !s.isPlant).map((s) => s.key)))}
            >
              Plant only
            </button>
          </div>

          <div style={{ width: "100%", height: 360 }}>
            <ResponsiveContainer>
              <LineChart data={chartData} margin={{ top: 6, right: 16, left: 6, bottom: 6 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={colors.border} />
                <XAxis
                  dataKey="index"
                  type="number"
                  domain={[1, maxIndex]}
                  ticks={ticks}
                  interval="equidistantPreserveStart"
                  padding={{ left: 8, right: 8 }}
                  tickFormatter={(v) => pointLabels[Number(v) - 1] ?? String(v)}
                  tick={{ fill: colors.textMuted, fontSize: 11 }}
                  label={{
                    value: data.x_axis_label,
                    position: "insideBottom",
                    offset: -4,
                    fill: colors.textMuted,
                    fontSize: 11,
                  }}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fill: colors.textMuted, fontSize: 11 }}
                  label={{
                    value: "Percentage (%)",
                    angle: -90,
                    position: "insideLeft",
                    fill: colors.textMuted,
                    fontSize: 11,
                  }}
                />
                <Tooltip content={<ChartTooltip />} />
                {series
                  .filter((s) => !hidden.has(s.key))
                  .map((s) => (
                    <Line
                      key={s.key}
                      dataKey={s.key}
                      name={s.name}
                      type="monotone"
                      stroke={s.color}
                      strokeWidth={s.isPlant ? 3 : 2}
                      strokeDasharray={s.isPlant ? "6 4" : undefined}
                      dot={{ r: s.isPlant ? 4 : 3 }}
                      activeDot={{ r: 6 }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  ))}
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* Legend: outside the chart, so it wraps to any width without making the chart smaller.
              Tapping a name hides / shows its line, same as the checkboxes above. */}
          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
            {series.map((s) => (
              <button
                key={s.key}
                type="button"
                aria-pressed={!hidden.has(s.key)}
                onClick={() => toggle(s.key)}
                style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                className={`inline-flex items-center gap-1.5 font-bold whitespace-nowrap cursor-pointer transition-opacity ${
                  hidden.has(s.key) ? "opacity-40" : ""
                }`}
              >
                <span className="h-3.5 w-3.5 rounded-[3px] shrink-0" style={{ backgroundColor: s.color }} />
                {s.name}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* ---------------- TABLE TAB ---------------- */}
      {view === "table" && (
        <section className="border rounded-2xl p-4 space-y-3" style={cardStyle}>
          <h2 className="font-extrabold" style={{ fontSize: fonts.base, color: colors.textPrimary }}>
            {data.view === "daywise" ? "Date-wise" : "Month-wise"} efficiency (%) — {data.period_label} ·{" "}
            {data.shift_name}
          </h2>
          <div style={{ borderColor: colors.border }} className="border rounded-xl overflow-x-auto">
            <table className="w-full border-collapse">
              <thead style={{ backgroundColor: colors.bgSecondary }}>
                <tr style={muted}>
                  <th
                    className="py-2 px-3 text-left font-bold uppercase tracking-wider whitespace-nowrap sticky left-0 z-10"
                    style={{ backgroundColor: colors.bgSecondary, minWidth: 150 }}
                  >
                    Machine
                  </th>
                  {pointLabels.map((l, i) => (
                    <th key={i} className="py-2 px-1.5 font-bold text-center" style={{ minWidth: 48 }}>
                      {l}
                    </th>
                  ))}
                  <th className="py-2 px-3 font-bold uppercase tracking-wider whitespace-nowrap">{data.summary_label}</th>
                  <th className="py-2 px-3 font-bold uppercase tracking-wider whitespace-nowrap">Running</th>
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
                    {m.points.map((p) => (
                      <td
                        key={p.index}
                        className="py-1.5 px-1 text-center font-bold"
                        style={{
                          fontSize: fonts.sm,
                          backgroundColor: p.efficiency_pct === null ? "transparent" : tierBg(p.efficiency_pct),
                          color: p.efficiency_pct === null ? colors.textMuted : tierText(p.efficiency_pct),
                        }}
                        title={`${p.title} · running ${fmtMin(p.runtime_min)}`}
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
                      className="py-1.5 px-3 whitespace-nowrap font-bold"
                      style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                    >
                      {fmtMin(m.summary.runtime_min)}
                    </td>
                  </tr>
                ))}

                {/* Total plant row */}
                <tr style={{ borderTop: `2px solid ${colors.border}` }}>
                  <td
                    className="py-1.5 px-3 font-extrabold whitespace-nowrap sticky left-0"
                    style={{ backgroundColor: colors.bgCard, color: colors.textPrimary, fontSize: fonts.sm }}
                  >
                    <span
                      className="inline-block w-2.5 h-2.5 rounded-full mr-2"
                      style={{ backgroundColor: plantColor }}
                    />
                    Total Plant
                  </td>
                  {data.plant.points.map((p) => (
                    <td
                      key={p.index}
                      className="py-1.5 px-1 text-center font-extrabold"
                      style={{
                        fontSize: fonts.sm,
                        color: p.efficiency_pct === null ? colors.textMuted : tierText(p.efficiency_pct),
                      }}
                      title={`${p.title} · running ${fmtMin(p.runtime_min)}`}
                    >
                      {p.efficiency_pct === null ? "–" : p.efficiency_pct.toFixed(1)}
                    </td>
                  ))}
                  <td
                    className="py-1.5 px-3 text-center font-extrabold"
                    style={{ fontSize: fonts.sm, color: tierText(data.plant.summary.efficiency_pct) }}
                  >
                    {fmtPct(data.plant.summary.efficiency_pct)}
                  </td>
                  <td
                    className="py-1.5 px-3 whitespace-nowrap font-bold"
                    style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                  >
                    {fmtMin(data.plant.summary.runtime_min)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p style={muted}>
            Efficiency = running time ÷ scheduled {data.shift_name} time ({fmtMin(data.scheduled_min_per_day)} per
            machine per day). Total Plant = all {data.plant.machine_count} machines together.
          </p>
        </section>
      )}
    </div>
  );
}