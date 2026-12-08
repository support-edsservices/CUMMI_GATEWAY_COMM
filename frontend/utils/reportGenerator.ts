import { FLEET_MACHINES_10, FleetMachine } from "@/data/mockMachines";

export type ShiftTabKey =
  | "all"
  | "overall"
  | "shift1"
  | "shift2"
  | "shift3"
  | "general";

export interface ShiftMetrics {
  operateHrs: number;
  idleHrs: number;
  operatePct: number;
  idlePct: number;
}

export interface MachineReportRow {
  slNo: number;
  machineId: string;
  machineName: string;
  bay: string;
  overall: ShiftMetrics;
  shift1: ShiftMetrics;
  shift2: ShiftMetrics;
  shift3: ShiftMetrics;
  general: ShiftMetrics;
}

function buildShiftMetrics(
  totalShiftHours: number,
  seed: number,
  baseFactor: number
): ShiftMetrics {
  const wave = Math.sin(seed * 0.85) * 0.18 + Math.cos(seed * 0.45) * 0.08;
  const ratio = Math.min(0.98, Math.max(0.0, baseFactor + wave));
  const operateHrs = Number((totalShiftHours * ratio).toFixed(1));
  const idleHrs = Number(Math.max(0, totalShiftHours - operateHrs).toFixed(1));
  const operatePct =
    totalShiftHours > 0 ? Math.round((operateHrs / totalShiftHours) * 100) : 0;
  const idlePct = Math.max(0, 100 - operatePct);

  return {
    operateHrs,
    idleHrs,
    operatePct,
    idlePct,
  };
}

function getBaseFactor(machine: FleetMachine): number {
  if (machine.status === "Running") return 0.72;
  if (machine.status === "Idle") return 0.34;
  if (machine.status === "Maintenance") return 0.14;
  return 0.18;
}

/**
 * Generates Daily Shift-wise Report rows for a selected date (YYYY-MM-DD)
 */
export function generateDailyReportData(dateStr: string): MachineReportRow[] {
  const parts = dateStr.split("-").map(Number);
  const dateSeed =
    parts.length === 3 ? parts[0] * 31 + parts[1] * 12 + parts[2] : 20261201;

  return FLEET_MACHINES_10.map((m, idx) => {
    const base = getBaseFactor(m);
    const s1 = buildShiftMetrics(8.5, dateSeed + idx * 3 + 1, base);
    const s2 = buildShiftMetrics(8.5, dateSeed + idx * 3 + 2, base * 0.92);
    const s3 = buildShiftMetrics(7.0, dateSeed + idx * 3 + 3, base * 0.78);
    const gen = buildShiftMetrics(8.5, dateSeed + idx * 3 + 4, base * 0.96);

    const totalOp = Number((s1.operateHrs + s2.operateHrs + s3.operateHrs).toFixed(1));
    const totalIdle = Number((24 - totalOp).toFixed(1));
    const overallPct = Math.round((totalOp / 24) * 100);

    return {
      slNo: idx + 1,
      machineId: m.id,
      machineName: `${m.id} (${m.deviceName})`,
      bay: m.bay,
      overall: {
        operateHrs: totalOp,
        idleHrs: Math.max(0, totalIdle),
        operatePct: overallPct,
        idlePct: Math.max(0, 100 - overallPct),
      },
      shift1: s1,
      shift2: s2,
      shift3: s3,
      general: gen,
    };
  });
}

/**
 * Generates Monthly Shift-wise Report rows for a selected Month (0-11) and Year
 */
export function generateMonthlyReportData(
  monthIndex: number,
  year: number
): MachineReportRow[] {
  const safeYear = year >= 2000 && year <= 2100 ? year : 2026;
  const daysInMonth = new Date(safeYear, monthIndex + 1, 0).getDate();
  const workingDays = Math.max(20, Math.round(daysInMonth * 0.86));
  const monthSeed = safeYear * 12 + monthIndex;

  const s1Cap = workingDays * 8.5;
  const s2Cap = workingDays * 8.5;
  const s3Cap = workingDays * 7.0;
  const genCap = workingDays * 8.5;
  const overallCap = s1Cap + s2Cap + s3Cap;

  return FLEET_MACHINES_10.map((m, idx) => {
    const base = getBaseFactor(m);
    const s1 = buildShiftMetrics(s1Cap, monthSeed + idx * 5 + 1, base);
    const s2 = buildShiftMetrics(s2Cap, monthSeed + idx * 5 + 2, base * 0.93);
    const s3 = buildShiftMetrics(s3Cap, monthSeed + idx * 5 + 3, base * 0.8);
    const gen = buildShiftMetrics(genCap, monthSeed + idx * 5 + 4, base * 0.97);

    const totalOp = Number((s1.operateHrs + s2.operateHrs + s3.operateHrs).toFixed(1));
    const totalIdle = Number(Math.max(0, overallCap - totalOp).toFixed(1));
    const overallPct = Math.round((totalOp / overallCap) * 100);

    return {
      slNo: idx + 1,
      machineId: m.id,
      machineName: `${m.id} (${m.deviceName})`,
      bay: m.bay,
      overall: {
        operateHrs: totalOp,
        idleHrs: totalIdle,
        operatePct: overallPct,
        idlePct: Math.max(0, 100 - overallPct),
      },
      shift1: s1,
      shift2: s2,
      shift3: s3,
      general: gen,
    };
  });
}

/**
 * Exports current report table to Excel-compatible CSV file
 */
export function exportReportToExcelCsv(
  filename: string,
  rows: MachineReportRow[],
  periodLabel: string
) {
  const headers = [
    "No.",
    "Machine Name",
    `Overall (${periodLabel}) Operate %`,
    `Overall (${periodLabel}) Operate (hrs)`,
    `Overall (${periodLabel}) Idle (hrs)`,
    "Shift 1 Operate %",
    "Shift 1 Operate (hrs)",
    "Shift 1 Idle (hrs)",
    "Shift 2 Operate %",
    "Shift 2 Operate (hrs)",
    "Shift 2 Idle (hrs)",
    "Shift 3 Operate %",
    "Shift 3 Operate (hrs)",
    "Shift 3 Idle (hrs)",
    "General Shift Operate %",
    "General Shift Operate (hrs)",
    "General Shift Idle (hrs)",
  ];

  const csvLines = [
    headers.join(","),
    ...rows.map((r) =>
      [
        r.slNo,
        `"${r.machineName}"`,
        `${r.overall.operatePct}%`,
        r.overall.operateHrs,
        r.overall.idleHrs,
        `${r.shift1.operatePct}%`,
        r.shift1.operateHrs,
        r.shift1.idleHrs,
        `${r.shift2.operatePct}%`,
        r.shift2.operateHrs,
        r.shift2.idleHrs,
        `${r.shift3.operatePct}%`,
        r.shift3.operateHrs,
        r.shift3.idleHrs,
        `${r.general.operatePct}%`,
        r.general.operateHrs,
        r.general.idleHrs,
      ].join(",")
    ),
  ];

  const blob = new Blob([csvLines.join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}