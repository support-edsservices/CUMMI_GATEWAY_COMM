// frontend/utils/efficiencyUi.ts
// Shared types + helpers for the Day-wise and Month-wise efficiency pages.

import { formatDuration } from "@/utils/machineFormat";

export interface Metrics {
  scheduled_min: number;
  uptime_min: number;
  runtime_min: number;
  idle_min: number;
  uptime_pct: number;
  efficiency_pct: number;
  idle_pct: number;
}

export interface ShiftOption {
  shift_type: number;
  name: string;
  scheduled_min: number;
}

/** One date (day-wise) or one month (month-wise). efficiency_pct = null -> period not started yet. */
export interface TrendPoint {
  index: number;   // 1..31 for dates, 1..12 for months
  label: string;   // "1" ... "31"  or  "Jan" ... "Dec"
  title: string;   // "2026-12-05"  or  "December 2026"
  efficiency_pct: number | null;
  runtime_min: number;
  uptime_min: number;
  has_data: boolean;
}

export interface MachineTrend {
  machine_id: number;
  name: string;
  periods_with_data: number;
  summary: Metrics;
  points: TrendPoint[];
}

export interface TrendResponse {
  view: "daywise" | "monthwise";
  period_label: string;    // "December 2026"  or  "2026"
  x_axis_label: string;    // "Day" | "Month"
  summary_label: string;   // "Month %" | "Year %"
  shift_type: number;
  shift_name: string;
  scheduled_min_per_day: number;
  elapsed_days: number;
  available_shifts: ShiftOption[];
  machines: MachineTrend[];
  plant: { machine_count: number; summary: Metrics; points: TrendPoint[] };
}

export const DEFAULT_SHIFTS: ShiftOption[] = [
  { shift_type: 1, name: "Day Overall", scheduled_min: 1440 },
  { shift_type: 2, name: "General Shift", scheduled_min: 480 },
  { shift_type: 3, name: "Shift 1", scheduled_min: 480 },
  { shift_type: 4, name: "Shift 2", scheduled_min: 480 },
  { shift_type: 5, name: "Shift 3", scheduled_min: 480 },
];

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
].map((label, i) => ({ value: i + 1, label }));

// Line colours, assigned to machines in order
export const LINE_COLORS = [
  "#0e7490", // muted cyan
  "#65a30d", // muted lime
  "#15803d", // muted green
  "#b91c1c", // muted red
  "#7e22ce", // muted purple
  "#b45309", // muted amber
  "#4338ca", // muted indigo
  "#be185d", // muted pink
  "#0f766e", // muted teal
  "#c2410c", // muted orange
  "#1d4ed8", // muted blue
  "#a21caf", // muted fuchsia
];

// The same colours in the same order, brighter: for thin lines on the dark background
export const LINE_COLORS_DARK = [
  "#22b8ff", // cyan
  "#c6f24e", // lime
  "#22c55e", // green
  "#ff6b6b", // red
  "#c084fc", // purple
  "#fbbf24", // amber
  "#818cf8", // indigo
  "#f472b6", // pink
  "#2dd4bf", // teal
  "#fb923c", // orange
  "#60a5fa", // blue
  "#e879f9", // fuchsia
];

// Same tiers as the history heat-map: < 25 critical, < 50 moderate, >= 50 optimal
// Muted tier text colors for the stat cards & table
export const tierText = (pct: number) =>
  pct < 25 ? "#e11d48" : pct < 50 ? "#d97706" : "#059669";

export const tierBg = (pct: number) =>
  pct < 25
    ? "rgba(225,29,72,0.10)"
    : pct < 50
    ? "rgba(217,119,6,0.10)"
    : "rgba(5,150,105,0.10)";

export const fmtPct = (v: number | null | undefined) =>
  v === null || v === undefined ? "–" : `${v.toFixed(1)}%`;

// minutes -> "12h 30m" (uses the project's formatDuration, which takes seconds)
export const fmtMin = (min: number) => formatDuration(Math.round((min || 0) * 60));

type CsvCell = string | number | null;

export function downloadCsv(filename: string, headers: string[], rows: CsvCell[][]) {
  const esc = (v: CsvCell) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** Downloads the shown efficiency report (every machine + Total Plant) as a CSV file. */
export function exportTrendCsv(data: TrendResponse) {
  const headers = [
    "Machine",
    ...data.plant.points.map((p) => `${data.x_axis_label} ${p.label} (%)`),
    data.summary_label,
    "Running Time",
  ];
  const rows = [
    ...data.machines.map((m) => ({ name: m.name, points: m.points, summary: m.summary })),
    { name: "Total Plant", points: data.plant.points, summary: data.plant.summary },
  ].map((r) => [
    r.name,
    ...r.points.map((p) => p.efficiency_pct),
    r.summary.efficiency_pct,
    fmtMin(r.summary.runtime_min),
  ]);
  const shift = data.shift_name.replace(/\s+/g, "_");
  const period = data.period_label.replace(/\s+/g, "-");
  downloadCsv(`machine-efficiency_${data.view}_${shift}_${period}.csv`, headers, rows);
}
