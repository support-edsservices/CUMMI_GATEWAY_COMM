"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { CalendarDays, RefreshCw, AlertTriangle, BarChart3, Table as TableIcon } from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";
import { useAuthedGet } from "@/hooks/useAuthedGet";
import EfficiencyTrendView from "@/components/EfficiencyTrendView";
import { CALIBRI_CSS, DEFAULT_SHIFTS, MONTHS, TrendResponse } from "@/utils/efficiencyUi";

const API = `${BASE_URL}/api/machine-efficiency`;

export default function DaywiseEfficiencyPage() {
  const { fonts, colors } = useTheme();
  const { accessToken } = useAuth();
  const getJson = useAuthedGet();

  const now = useMemo(() => new Date(), []);
  const [year, setYear] = useState<number>(now.getFullYear());
  const [month, setMonth] = useState<number>(now.getMonth() + 1);
  const [shift, setShift] = useState<string>("1");
  const [view, setView] = useState<"chart" | "table">("chart");

  const [data, setData] = useState<TrendResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(
    async (y: number, m: number, s: string) => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res: TrendResponse = await getJson(
          `${API}/daywise?year=${y}&month=${m}&shift_type=${s}`
        );
        setData(res);
      } catch (err) {
        setData(null);
        setErrorMsg(err instanceof Error ? err.message : "Error loading efficiency.");
      } finally {
        setIsLoading(false);
      }
    },
    [getJson]
  );

  const hasLoaded = useRef(false);
  useEffect(() => {
    if (hasLoaded.current) return;
    const token = accessToken || localStorage.getItem("access_token");
    if (!token) return;
    hasLoaded.current = true;
    load(year, month, shift);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const shiftList = data?.available_shifts?.length ? data.available_shifts : DEFAULT_SHIFTS;

  const cardStyle = { backgroundColor: colors.bgCard, borderColor: colors.border };
  const inputStyle: React.CSSProperties = {
    backgroundColor: colors.bgPrimary,
    borderColor: colors.border,
    color: colors.textPrimary,
    fontSize: fonts.sm,
  };
  const labelStyle = { fontSize: fonts.sm, color: colors.textMuted };

  return (
    <div className="eff-page sm:p-2 space-y-2">
      <style>{CALIBRI_CSS}</style>

      {/* Compact Header + Filters + Chart/Table toggle in one bar */}
      <div
        className="rounded-xl border px-3 py-2 flex flex-wrap items-end gap-3"
        style={cardStyle}
      >
        <div className="flex items-center gap-1.5 mr-2 self-center w-full sm:w-auto">
          <CalendarDays size={20} color="#38bdf8" />
          <h1 style={{ fontSize: 18, color: colors.textPrimary }} className="font-extrabold whitespace-nowrap">
            Day-wise Efficiency
          </h1>
        </div>

        <div className="flex flex-col gap-0.5 flex-1 min-w-0 sm:flex-none">
          <label style={labelStyle}>Year</label>
          <input
            type="number"
            min={2000}
            max={2100}
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="border rounded-lg px-2.5 py-1.5 w-full sm:w-24"
            style={inputStyle}
          />
        </div>

        <div className="flex flex-col gap-0.5 flex-1 min-w-0 sm:flex-none">
          <label style={labelStyle}>Month</label>
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="border rounded-lg px-2.5 py-1.5"
            style={inputStyle}
          >
            {MONTHS.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-0.5 w-full sm:w-auto">
          <label style={labelStyle}>Shift</label>
          <select
            value={shift}
            onChange={(e) => setShift(e.target.value)}
            className="border rounded-lg px-2.5 py-1.5"
            style={inputStyle}
          >
            {shiftList.map((s) => (
              <option key={s.shift_type} value={s.shift_type}>
                {s.name} ({Math.round((s.scheduled_min / 60) * 10) / 10} h)
              </option>
            ))}
          </select>
        </div>

        <button
          onClick={() => load(year, month, shift)}
          disabled={isLoading}
          className="inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg font-bold cursor-pointer disabled:opacity-40 text-white"
          style={{ backgroundColor: "#0ea5e9", fontSize: fonts.sm }}
        >
          <RefreshCw size={15} className={isLoading ? "animate-spin" : ""} />
          Submit
        </button>

        {/* Chart / Table toggle right next to filters */}
        <div className="flex items-center gap-1.5 ml-auto">
          {([["chart", "Chart", BarChart3], ["table", "Table", TableIcon]] as const).map(
            ([key, label, Icon]) => (
              <button
                key={key}
                onClick={() => setView(key)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold cursor-pointer border"
                style={{
                  fontSize: fonts.sm,
                  backgroundColor: view === key ? "#0ea5e9" : "transparent",
                  color: view === key ? "#ffffff" : colors.textPrimary,
                  borderColor: view === key ? "#0ea5e9" : colors.border,
                }}
              >
                <Icon size={15} />
                {label}
              </button>
            )
          )}
        </div>
      </div>

      {errorMsg && (
        <div
          className="rounded-xl border p-2.5 flex items-center gap-2"
          style={{ borderColor: "#f43f5e", color: "#fb7185", fontSize: fonts.sm }}
        >
          <AlertTriangle size={16} /> {errorMsg}
        </div>
      )}

      {!data && !errorMsg && (
        <div style={labelStyle} className="p-4 text-center">
          {isLoading ? "Loading…" : "Select the year and month, then click Submit."}
        </div>
      )}

      {data && <EfficiencyTrendView data={data} view={view} />}
    </div>
  );
}