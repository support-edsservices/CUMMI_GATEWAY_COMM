"use client";

import React, { useMemo, useState } from "react";
import { Download } from "lucide-react";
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
import {
  LINE_COLORS,
  PLANT_COLOR_DARK,
  PLANT_COLOR_LIGHT,
  TrendResponse,
  downloadCsv,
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

  const handleExport = () => {
    const headers = [
      "Machine",
      ...data.plant.points.map((p) => `${data.x_axis_label} ${p.label} (%)`),
      `${data.summary_label}`,
      "Running Time",
    ];
    const rows = [
      ...data.machines.map((m) => [
        m.name,
        ...m.points.map((p) => p.efficiency_pct),
        m.summary.efficiency_pct,
        fmtMin(m.summary.runtime_min),
      ]),
      [
        "Total Plant",
        ...data.plant.points.map((p) => p.efficiency_pct),
        data.plant.summary.efficiency_pct,
        fmtMin(data.plant.summary.runtime_min),
      ],
    ];
    downloadCsv(
      `machine-efficiency_${data.view}_${data.shift_name.replace(/\s+/g, "_")}_${data.period_label.replace(
        /\s+/g,
        "-"
      )}.csv`,
      headers,
      rows
    );
  };

  const cardStyle = { backgroundColor: colors.bgCard, borderColor: colors.border };
  const labelStyle = { fontSize: fonts.sm, color: colors.textMuted };

  const Stat = ({ title, value, sub, color }: { title: string; value: string; sub?: string; color?: string }) => (
    <div className="rounded-xl border px-3 py-2" style={cardStyle}>
      <div style={labelStyle} className="font-semibold uppercase tracking-wide text-xs">
        {title}
      </div>
      <div style={{ fontSize: 22, color: color || colors.textPrimary }} className="font-extrabold leading-tight mt-0.5">
        {value}
      </div>
      {sub && <div style={labelStyle} className="text-xs">{sub}</div>}
    </div>
  );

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
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border, fontSize: 13 }}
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
    <div className="space-y-2">
      {/* Compact stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <Stat
          title="Total Plant Efficiency"
          value={fmtPct(data.plant.summary.efficiency_pct)}
          sub={`${data.period_label} · ${data.elapsed_days} day(s) · ${data.shift_name}`}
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

      {/* ---------------- CHART TAB ---------------- */}
      {view === "chart" && (
        <div className="rounded-xl border p-2.5" style={cardStyle}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mb-2">
            {series.map((s) => (
              <label
                key={s.key}
                className="inline-flex items-center gap-1 cursor-pointer select-none"
                style={{ fontSize: fonts.sm, color: colors.textPrimary }}
              >
                <input type="checkbox" checked={!hidden.has(s.key)} onChange={() => toggle(s.key)} />
                <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />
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
            <button
              onClick={handleExport}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold cursor-pointer border ml-auto"
              style={{ fontSize: fonts.sm, borderColor: colors.border, color: colors.textPrimary }}
            >
              <Download size={14} />
              Export CSV
            </button>
          </div>

          {/* On phones the colour legend is hidden: the checkboxes above already show the colours */}
          <div
            className="max-sm:[&_.recharts-legend-wrapper]:hidden"
            style={{ width: "100%", height: 360 }}
          >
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
                  tick={{ fill: colors.textMuted, fontSize: 12 }}
                  label={{
                    value: data.x_axis_label,
                    position: "insideBottom",
                    offset: -4,
                    fill: colors.textMuted,
                    fontSize: 12,
                  }}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fill: colors.textMuted, fontSize: 12 }}
                  label={{
                    value: "Percentage (%)",
                    angle: -90,
                    position: "insideLeft",
                    fill: colors.textMuted,
                    fontSize: 12,
                  }}
                />
                <Tooltip content={<ChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: 12, paddingTop: 4 }} />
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
        </div>
      )}

      {/* ---------------- TABLE TAB ---------------- */}
      {view === "table" && (
        <div className="rounded-xl border" style={cardStyle}>
          <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold" style={{ fontSize: fonts.sm, color: colors.textPrimary }}>
              {data.view === "daywise" ? "Date-wise" : "Month-wise"} efficiency (%) — {data.period_label} ·{" "}
              {data.shift_name}
            </div>
            <button
              onClick={handleExport}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold cursor-pointer border"
              style={{ fontSize: fonts.sm, borderColor: colors.border, color: colors.textPrimary }}
            >
              <Download size={14} />
              Export CSV
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="border-collapse" style={{ minWidth: "100%" }}>
              <thead>
                <tr style={{ color: colors.textMuted, fontSize: fonts.sm }}>
                  <th
                    className="py-1.5 px-2.5 text-left font-bold uppercase whitespace-nowrap sticky left-0 z-10"
                    style={{ backgroundColor: colors.bgCard, minWidth: 150 }}
                  >
                    Machine
                  </th>
                  {pointLabels.map((l, i) => (
                    <th key={i} className="py-1.5 px-1.5 font-bold text-center" style={{ minWidth: 48 }}>
                      {l}
                    </th>
                  ))}
                  <th className="py-1.5 px-2.5 font-bold uppercase whitespace-nowrap">{data.summary_label}</th>
                  <th className="py-1.5 px-2.5 font-bold uppercase whitespace-nowrap">Running</th>
                </tr>
              </thead>
              <tbody>
                {data.machines.map((m, i) => (
                  <tr key={m.machine_id} style={{ borderTop: `1px solid ${colors.border}` }}>
                    <td
                      className="py-1 px-2.5 font-bold whitespace-nowrap sticky left-0"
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
                        className="py-1 px-1 text-center font-semibold"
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
                      className="py-1 px-2.5 text-center font-extrabold"
                      style={{ fontSize: fonts.sm, color: tierText(m.summary.efficiency_pct) }}
                    >
                      {fmtPct(m.summary.efficiency_pct)}
                    </td>
                    <td
                      className="py-1 px-2.5 whitespace-nowrap"
                      style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                    >
                      {fmtMin(m.summary.runtime_min)}
                    </td>
                  </tr>
                ))}

                {/* Total plant row */}
                <tr style={{ borderTop: `2px solid ${colors.border}` }}>
                  <td
                    className="py-1.5 px-2.5 font-extrabold whitespace-nowrap sticky left-0"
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
                    className="py-1.5 px-2.5 text-center font-extrabold"
                    style={{ fontSize: fonts.sm, color: tierText(data.plant.summary.efficiency_pct) }}
                  >
                    {fmtPct(data.plant.summary.efficiency_pct)}
                  </td>
                  <td
                    className="py-1.5 px-2.5 whitespace-nowrap font-bold"
                    style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                  >
                    {fmtMin(data.plant.summary.runtime_min)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="px-3 py-2" style={labelStyle}>
            Efficiency = running time ÷ scheduled {data.shift_name} time ({fmtMin(data.scheduled_min_per_day)} per
            machine per day). Total Plant = all {data.plant.machine_count} machines together.
          </div>
        </div>
      )}
    </div>
  );
}