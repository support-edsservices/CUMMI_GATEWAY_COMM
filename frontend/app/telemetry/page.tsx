"use client";

import React, { useState } from "react";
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
import { FLEET_MTCONNECT_DATA, formatDuration } from "@/data/mockMachines";

export default function TelemetryInspectorPage() {
  const { fonts, colors } = useTheme();
  const [selectedId, setSelectedId] = useState(FLEET_MTCONNECT_DATA[0].id);

  const machine =
    FLEET_MTCONNECT_DATA.find((m) => m.id === selectedId) ||
    FLEET_MTCONNECT_DATA[0];

  const axisChartData = FLEET_MTCONNECT_DATA.map((m) => ({
    name: m.deviceName,
    X_Axis_Load: m.X_Axis_Load,
    Y_Axis_Load: m.Y_Axis_Load,
    Z_Axis_Load: m.Z_Axis_Load,
  }));

  const overrideChartData = FLEET_MTCONNECT_DATA.map((m) => ({
    name: m.deviceName,
    RapidOverride: m.RapidOverride,
    FeedrateOverride: m.FeedrateOverride,
  }));

  return (
    <div className="w-full space-y-2">
      {/* Header + Machine Selector Pills */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
        <div>
          <p
            style={{ fontSize: fonts.xs, color: colors.accent }}
            className="font-bold uppercase tracking-wider"
          >
            Servo Loads, Overrides & Cycle Accumulators
          </p>
          <h1
            style={{ fontSize: fonts["3xl"], color: colors.textPrimary }}
            className="font-bold tracking-tight mt-1"
          >
            Cycle & Axis Telemetry Inspector
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          {FLEET_MTCONNECT_DATA.map((m) => (
            <button
              key={m.id}
              onClick={() => setSelectedId(m.id)}
              style={{
                fontSize: fonts.xs,
                backgroundColor:
                  selectedId === m.id ? colors.accentBg : colors.bgSecondary,
                borderColor:
                  selectedId === m.id ? colors.accent : colors.border,
                color:
                  selectedId === m.id ? colors.accent : colors.textSecondary,
              }}
              className="px-4 py-2 rounded-xl border font-bold transition"
            >
              {m.deviceName}
            </button>
          ))}
        </div>
      </div>

      {/* Selected Machine Cycle Timers Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2 w-full">
        {[
          {
            title: "MachineRunTime",
            seconds: machine.MachineRunTime,
            desc: "Total Power-On Run Accumulator",
          },
          {
            title: "ThisCycle",
            seconds: machine.ThisCycle,
            desc: `Active Program: ${machine.Program}`,
          },
          {
            title: "LastCycle",
            seconds: machine.LastCycle,
            desc: "Previous Completed Part Time",
          },
          {
            title: "CycleRemainingTime",
            seconds: machine.CycleRemainingTime,
            desc: "Estimated Time to M30",
          },
        ].map((item) => (
          <div
            key={item.title}
            style={{
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
            }}
            className="border rounded-2xl p-6"
          >
            <p
              style={{ fontSize: fonts.xs, color: colors.accent }}
              className="font-bold uppercase tracking-wider"
            >
              {item.title}
            </p>
            <p
              style={{ fontSize: fonts["2xl"], color: colors.textPrimary }}
              className="font-mono font-extrabold mt-2"
            >
              {formatDuration(item.seconds)}
            </p>
            <p
              style={{ fontSize: fonts.xs, color: colors.textMuted }}
              className="mt-1"
            >
              {item.seconds.toLocaleString()} sec • {item.desc}
            </p>
          </div>
        ))}
      </div>

      {/* Dual Charts: Fleet X/Y/Z Axis Load & Rapid/Feedrate Overrides */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-2 w-full">
        <div
          style={{
            backgroundColor: colors.bgCard,
            borderColor: colors.border,
          }}
          className="border rounded-2xl p-6"
        >
          <h2
            style={{ fontSize: fonts.lg, color: colors.textPrimary }}
            className="font-bold mb-1"
          >
            X / Y / Z Servo Axis Load (%) Across Fleet
          </h2>
          <p
            style={{ fontSize: fonts.xs, color: colors.textMuted }}
            className="mb-6"
          >
            Real-time servo motor load comparison
          </p>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={axisChartData}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={colors.chartGrid}
                />
                <XAxis
                  dataKey="name"
                  stroke={colors.textMuted}
                  style={{ fontSize: fonts.xs }}
                />
                <YAxis
                  stroke={colors.textMuted}
                  style={{ fontSize: fonts.xs }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: colors.bgSecondary,
                    borderColor: colors.border,
                    borderRadius: "12px",
                    color: colors.textPrimary,
                    fontSize: fonts.xs,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: fonts.xs }} />
                <Bar
                  dataKey="X_Axis_Load"
                  fill="#06b6d4"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="Y_Axis_Load"
                  fill="#10b981"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="Z_Axis_Load"
                  fill="#f59e0b"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div
          style={{
            backgroundColor: colors.bgCard,
            borderColor: colors.border,
          }}
          className="border rounded-2xl p-6"
        >
          <h2
            style={{ fontSize: fonts.lg, color: colors.textPrimary }}
            className="font-bold mb-1"
          >
            RapidOverride vs. FeedrateOverride (%)
          </h2>
          <p
            style={{ fontSize: fonts.xs, color: colors.textMuted }}
            className="mb-6"
          >
            Operator panel override percentages per CNC controller
          </p>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overrideChartData}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={colors.chartGrid}
                />
                <XAxis
                  dataKey="name"
                  stroke={colors.textMuted}
                  style={{ fontSize: fonts.xs }}
                />
                <YAxis
                  stroke={colors.textMuted}
                  style={{ fontSize: fonts.xs }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: colors.bgSecondary,
                    borderColor: colors.border,
                    borderRadius: "12px",
                    color: colors.textPrimary,
                    fontSize: fonts.xs,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: fonts.xs }} />
                <Bar
                  dataKey="RapidOverride"
                  fill="#8b5cf6"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="FeedrateOverride"
                  fill="#3b82f6"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}