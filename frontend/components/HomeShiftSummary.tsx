"use client";

// First page: Shift 1 / 2 / 3 of today for all machines together. Data: /api/home/shifts
// Efficiency = run time of all machines / (shift time x number of machines), as "Total Plant".

import React from "react";
import { Clock } from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { BASE_URL } from "@/ENUM";
import { usePolledJson } from "@/hooks/usePolledJson";
import { fmtMin } from "@/utils/efficiencyUi";

interface ShiftItem {
  shift_type: number;
  name: string;
  start: string; // "06:00"
  end: string;
  status: "upcoming" | "running" | "done";
  efficiency_pct: number;
  average_run_min: number; // per machine
}

interface ShiftsResponse {
  date_label: string;
  machine_count: number;
  shifts: ShiftItem[];
}

const BAR_COLORS = ["#10b981", "#3b82f6", "#a855f7"];

export default function HomeShiftSummary({ refreshKey }: { refreshKey: number }) {
  const { fonts, colors } = useTheme();
  const { data, error } = usePolledJson<ShiftsResponse>(`${BASE_URL}/api/home/shifts`, refreshKey);
  const muted = { fontSize: fonts.xs, color: colors.textMuted };

  return (
    <section
      style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
      className="lg:col-span-2 border rounded-2xl p-4 flex flex-col gap-2 min-w-0"
    >
      <div className="flex items-center justify-between gap-2 lg:min-h-8">
        <h2
          style={{ fontSize: fonts.base, color: colors.textPrimary }}
          className="font-extrabold flex items-center gap-2 whitespace-nowrap"
        >
          <Clock style={{ color: colors.accent }} className="h-4 w-4 shrink-0" />
          Shift Summary
        </h2>
        {data && (
          <span style={muted} className="font-semibold text-right">
            {data.date_label} · all {data.machine_count} machines
          </span>
        )}
      </div>

      {!data?.shifts.length ? (
        <p style={muted} className="flex-1 flex items-center justify-center text-center font-semibold py-6">
          {error ?? (data ? "No shift timings in Shift Entry." : "Loading...")}
        </p>
      ) : (
        <div className="flex-1 grid grid-cols-3 min-h-[190px]">
          {data.shifts.map((s, i) => {
            const upcoming = s.status === "upcoming";
            return (
              <div
                key={s.shift_type}
                style={{ borderColor: colors.border }}
                className={`flex flex-col items-center justify-evenly gap-1 px-2 sm:px-4 text-center min-w-0 ${
                  i > 0 ? "border-l" : ""
                }`}
              >
                <div>
                  <p
                    style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                    className="font-extrabold leading-tight flex items-center justify-center gap-1.5"
                  >
                    {s.name}
                    {s.status === "running" && (
                      <span className="px-1.5 py-0.5 rounded-md bg-emerald-600 text-white text-[11px] leading-none font-bold">
                        Now
                      </span>
                    )}
                  </p>
                  <p style={muted} className="font-semibold whitespace-nowrap">
                    {s.start} – {s.end}
                  </p>
                </div>
                <p
                  style={{ fontSize: fonts["3xl"], color: upcoming ? colors.textMuted : colors.textPrimary }}
                  className="font-extrabold leading-none"
                >
                  {s.efficiency_pct}%
                </p>
                <div
                  style={{ backgroundColor: colors.chartBarBg }}
                  className="h-2 w-full max-w-[150px] rounded-full overflow-hidden"
                >
                  <div
                    style={{
                      width: `${Math.min(100, s.efficiency_pct)}%`,
                      backgroundColor: BAR_COLORS[i % BAR_COLORS.length],
                    }}
                    className="h-full rounded-full"
                  />
                </div>
                <p
                  style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                  className="font-bold leading-tight"
                  title="Average run time of one machine in this shift"
                >
                  {upcoming ? "Not started" : `Avg run: ${fmtMin(s.average_run_min)}`}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
