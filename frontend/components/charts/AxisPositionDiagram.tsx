"use client";

import React from "react";
import { Crosshair } from "lucide-react";
import { useTheme } from "@/context/ThemeContext";

interface Axis {
  pos: number;
  min: number;
  max: number;
}

interface Props {
  x: Axis;
  y: Axis;
  z: Axis;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ratio = (a: Axis) => clamp01((a.pos - a.min) / Math.max(1, a.max - a.min));
const fmt = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(3)}`;

/**
 * Machine-coordinate position diagram:
 *  - Plan view (X horizontal, Y vertical) with the spindle crosshair inside the travel envelope
 *  - Z column (side view) with the spindle head sliding along the Z travel
 *  - Readouts with % of travel for each axis
 */
export default function AxisPositionDiagram({ x, y, z }: Props) {
  const { fonts, colors, mode } = useTheme();

  // Plan view geometry
  const px = 14, py = 14, pw = 200, ph = 130;
  const cx = px + ratio(x) * pw;
  const cy = py + (1 - ratio(y)) * ph; // +Y toward the top (back of machine)

  // Z column geometry
  const zx = 262, zy = 14, zw = 26, zh = 130;
  const zPos = zy + (1 - ratio(z)) * zh;

  const envelope = mode === "dark" ? "#1b2535" : "#eef2f7";
  const grid = mode === "dark" ? "#2a3648" : "#d5dde8";
  const axisColor = { x: "#06b6d4", y: "#10b981", z: "#f59e0b" };

  const rows = [
    { k: "X", a: x, c: axisColor.x },
    { k: "Y", a: y, c: axisColor.y },
    { k: "Z", a: z, c: axisColor.z },
  ];

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-1 mb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Crosshair style={{ color: colors.accent }} className="h-4 w-4 shrink-0" />
          <h2 style={{ fontSize: fonts.base, color: colors.textPrimary }} className="font-bold truncate">
            Axis Position
          </h2>
        </div>
        <span
          style={{
            fontSize: "10px",
            backgroundColor: colors.bgPrimary,
            borderColor: colors.border,
            color: colors.accent,
          }}
          className="px-1.5 py-0.5 rounded border font-bold font-mono shrink-0"
        >
          MCS
        </span>
      </div>

      <svg viewBox="0 0 310 168" className="w-full" role="img" aria-label="Axis position diagram">
        {/* ---- Plan view: X / Y ---- */}
        <rect x={px} y={py} width={pw} height={ph} rx="8" fill={envelope} stroke={grid} strokeWidth="1.5" />
        {[0.25, 0.5, 0.75].map((t) => (
          <g key={t}>
            <line x1={px + t * pw} y1={py} x2={px + t * pw} y2={py + ph} stroke={grid} strokeDasharray="3 4" />
            <line x1={px} y1={py + t * ph} x2={px + pw} y2={py + t * ph} stroke={grid} strokeDasharray="3 4" />
          </g>
        ))}

        {/* Guide lines from marker to the axes */}
        <line x1={cx} y1={cy} x2={cx} y2={py + ph} stroke={axisColor.x} strokeWidth="1.5" strokeDasharray="4 3" opacity="0.8" />
        <line x1={cx} y1={cy} x2={px} y2={cy} stroke={axisColor.y} strokeWidth="1.5" strokeDasharray="4 3" opacity="0.8" />

        {/* Spindle crosshair */}
        <g style={{ transition: "transform 0.4s ease" }} transform={`translate(${cx}, ${cy})`}>
          <circle r="11" fill="none" stroke={colors.textPrimary} strokeWidth="1.5" />
          <circle r="3.5" fill={colors.textPrimary} />
          <line x1="-16" y1="0" x2="-7" y2="0" stroke={colors.textPrimary} strokeWidth="1.5" />
          <line x1="7" y1="0" x2="16" y2="0" stroke={colors.textPrimary} strokeWidth="1.5" />
          <line x1="0" y1="-16" x2="0" y2="-7" stroke={colors.textPrimary} strokeWidth="1.5" />
          <line x1="0" y1="7" x2="0" y2="16" stroke={colors.textPrimary} strokeWidth="1.5" />
        </g>

        <text x={px + pw / 2} y={py + ph + 12} textAnchor="middle" fontSize="9" fontWeight="700" fill={axisColor.x}>
          X  {x.min} … {x.max}
        </text>
        <text x={px - 4} y={py + 8} textAnchor="end" fontSize="9" fontWeight="700" fill={axisColor.y} transform={`rotate(-90 ${px - 4} ${py + 8})`}>
          Y
        </text>

        {/* ---- Z column ---- */}
        <rect x={zx} y={zy} width={zw} height={zh} rx="6" fill={envelope} stroke={grid} strokeWidth="1.5" />
        {[0.25, 0.5, 0.75].map((t) => (
          <line key={t} x1={zx} y1={zy + t * zh} x2={zx + zw} y2={zy + t * zh} stroke={grid} strokeDasharray="3 4" />
        ))}
        <rect
          x={zx - 5}
          y={zPos - 5}
          width={zw + 10}
          height="10"
          rx="3"
          fill={axisColor.z}
          style={{ transition: "y 0.4s ease" }}
        />
        <line x1={zx + zw / 2} y1={zPos + 5} x2={zx + zw / 2} y2={zy + zh} stroke={axisColor.z} strokeWidth="2" strokeDasharray="3 3" opacity="0.7" />
        <text x={zx + zw / 2} y={zy + zh + 12} textAnchor="middle" fontSize="9" fontWeight="700" fill={axisColor.z}>
          Z
        </text>
        <text x={zx + zw + 6} y={zy + 8} fontSize="8" fill={colors.textMuted}>{z.max}</text>
        <text x={zx + zw + 6} y={zy + zh} fontSize="8" fill={colors.textMuted}>{z.min}</text>
      </svg>

      <div className="grid grid-cols-3 gap-2 mt-2">
        {rows.map(({ k, a, c }) => (
          <div
            key={k}
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
              borderTopColor: c,
              borderTopWidth: "3px",
            }}
            className="rounded-xl border px-2.5 py-1.5"
          >
            <div className="flex items-baseline justify-between">
              <span style={{ fontSize: fonts.xs, color: c }} className="font-extrabold font-mono">
                {k}
              </span>
              <span style={{ fontSize: "10px", color: colors.textMuted }} className="font-mono">
                {Math.round(ratio(a) * 100)}% travel
              </span>
            </div>
            <p style={{ fontSize: fonts.sm, color: colors.textPrimary }} className="font-mono font-extrabold">
              {fmt(a.pos)} <span style={{ fontSize: "10px", color: colors.textMuted }} className="font-normal">mm</span>
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}