"use client";

// Month-wise efficiency: select a YEAR -> every month (Jan..Dec) of that year,
// each machine's efficiency line + Total Plant line (Chart tab / Table tab).

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { CalendarRange, RefreshCw, AlertTriangle } from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";
import { useAuthedGet } from "@/hooks/useAuthedGet";
import EfficiencyTrendView from "@/components/EfficiencyTrendView";
import { CALIBRI_CSS, DEFAULT_SHIFTS, TrendResponse } from "@/utils/efficiencyUi";

const API = `${BASE_URL}/api/machine-efficiency`;

export default function MonthwiseEfficiencyPage() {
  const { fonts, colors } = useTheme();
  const { accessToken } = useAuth();
  const getJson = useAuthedGet();

  const now = useMemo(() => new Date(), []);
  const [year, setYear] = useState<number>(now.getFullYear());
  const [shift, setShift] = useState<string>("1");

  const [data, setData] = useState<TrendResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(
    async (y: number, s: string) => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res: TrendResponse = await getJson(`${API}/monthwise?year=${y}&shift_type=${s}`);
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

  // Load once when the login token is available
  const hasLoaded = useRef(false);
  useEffect(() => {
    if (hasLoaded.current) return;
    const token = accessToken || localStorage.getItem("access_token");
    if (!token) return;
    hasLoaded.current = true;
    load(year, shift);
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
    <div className="eff-page sm:p-4 space-y-3 sm:space-y-4">
      <style>{CALIBRI_CSS}</style>

      {/* Header */}
      <div className="flex items-center gap-2">
        <CalendarRange size={24} color="#38bdf8" />
        <h1 style={{ fontSize: 22, color: colors.textPrimary }} className="font-extrabold">
          Month-wise Machine Efficiency
        </h1>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border p-3 sm:p-4 flex flex-wrap items-end gap-3 sm:gap-4" style={cardStyle}>
        <div className="flex flex-col gap-1">
          <label style={labelStyle}>Year</label>
          <input
            type="number"
            min={2000}
            max={2100}
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="border rounded-xl px-3 py-2 w-24 sm:w-28"
            style={inputStyle}
          />
        </div>
        <div className="flex flex-col gap-1 flex-1 min-w-0 sm:flex-none">
          <label style={labelStyle}>Shift</label>
          <select
            value={shift}
            onChange={(e) => setShift(e.target.value)}
            className="border rounded-xl px-3 py-2"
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
          onClick={() => load(year, shift)}
          disabled={isLoading}
          className="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl font-bold cursor-pointer disabled:opacity-40 text-white"
          style={{ backgroundColor: "#0ea5e9", fontSize: fonts.sm }}
        >
          <RefreshCw size={16} className={isLoading ? "animate-spin" : ""} />
          Submit
        </button>
      </div>

      {errorMsg && (
        <div
          className="rounded-xl border p-3 flex items-center gap-2"
          style={{ borderColor: "#f43f5e", color: "#fb7185", fontSize: fonts.sm }}
        >
          <AlertTriangle size={16} /> {errorMsg}
        </div>
      )}

      {!data && !errorMsg && (
        <div style={labelStyle} className="p-6 text-center">
          {isLoading ? "Loading…" : "Select the year, then click Submit."}
        </div>
      )}

      {data && <EfficiencyTrendView data={data} />}
    </div>
  );
}