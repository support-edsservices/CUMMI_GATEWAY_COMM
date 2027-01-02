"use client";

// Day-wise and Month-wise Machine Efficiency pages (both use this one component).
//   daywise   -> select YEAR + MONTH : one value for every date of that month
//   monthwise -> select YEAR         : one value for every month (Jan..Dec) of that year
// The layout, text sizes and buttons follow the Reports page.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CalendarRange,
  Download,
  RefreshCw,
  Table as TableIcon,
} from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";
import { useAuthedGet } from "@/hooks/useAuthedGet";
import EfficiencyTrendView from "@/components/EfficiencyTrendView";
import FilterMenuButton, { filterMenuClass } from "@/components/FilterMenuButton";
import { DEFAULT_SHIFTS, MONTHS, TrendResponse, exportTrendCsv } from "@/utils/efficiencyUi";

const API = `${BASE_URL}/api/machine-efficiency`;

export default function EfficiencyReport({ kind }: { kind: "daywise" | "monthwise" }) {
  const { fonts, colors } = useTheme();
  const { accessToken } = useAuth();
  const getJson = useAuthedGet();
  const isDaywise = kind === "daywise";

  const now = useMemo(() => new Date(), []);
  const [year, setYear] = useState<number>(now.getFullYear());
  const [month, setMonth] = useState<number>(now.getMonth() + 1);
  const [shift, setShift] = useState<number>(1);
  const [view, setView] = useState<"chart" | "table">("chart");
  const [isMenuOpen, setIsMenuOpen] = useState(false); // phones and tablets: are the selections shown?

  const [data, setData] = useState<TrendResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const monthParam = isDaywise ? `&month=${month}` : "";
      const res: TrendResponse = await getJson(
        `${API}/${kind}?year=${year}${monthParam}&shift_type=${shift}`
      );
      setData(res);
    } catch (err) {
      setData(null);
      setErrorMsg(err instanceof Error ? err.message : "Error loading efficiency.");
    } finally {
      setIsLoading(false);
    }
  }, [getJson, isDaywise, kind, year, month, shift]);

  // Load once when the login token is available; after that only Submit loads
  const hasLoaded = useRef(false);
  useEffect(() => {
    if (hasLoaded.current) return;
    const token = accessToken || localStorage.getItem("access_token");
    if (!token) return;
    hasLoaded.current = true;
    load();
  }, [accessToken, load]);

  const shiftList = data?.available_shifts?.length ? data.available_shifts : DEFAULT_SHIFTS;
  const TitleIcon = isDaywise ? CalendarDays : CalendarRange;

  const cardStyle = { backgroundColor: colors.bgCard, borderColor: colors.border };
  const boxStyle = { backgroundColor: colors.bgPrimary, borderColor: colors.border };
  const muted = { fontSize: fonts.xs, color: colors.textMuted };
  const inputStyle: React.CSSProperties = {
    ...boxStyle,
    color: colors.textPrimary,
    fontSize: fonts.xs,
  };
  const btn =
    "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold text-white cursor-pointer disabled:opacity-40";

  const tabButton = (
    key: React.Key,
    active: boolean,
    onClick: () => void,
    content: React.ReactNode,
    title?: string
  ) => (
    <button
      key={key}
      type="button"
      aria-pressed={active}
      onClick={onClick}
      title={title}
      style={{
        backgroundColor: active ? colors.accent : "transparent",
        color: active ? "#ffffff" : colors.textSecondary,
        fontSize: fonts.xs,
      }}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold cursor-pointer whitespace-nowrap"
    >
      {content}
    </button>
  );

  const field = (label: string, control: React.ReactNode) => (
    <label className="flex items-center gap-1.5">
      <span style={muted} className="font-bold">
        {label}:
      </span>
      {control}
    </label>
  );

  return (
    <div className="w-full space-y-3">
      {/* HEADER & CONTROLS */}
      <div style={cardStyle} className="border rounded-2xl p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <TitleIcon style={{ color: colors.accent }} className="h-5 w-5 shrink-0" />
            <h1 style={{ fontSize: fonts.xl, color: colors.textPrimary }} className="font-extrabold">
              {isDaywise ? "Day-wise" : "Month-wise"} Efficiency Report
            </h1>
          </div>

          <FilterMenuButton
            isOpen={isMenuOpen}
            onToggle={() => setIsMenuOpen((open) => !open)}
            summary={data ? `${data.shift_name} · ${data.period_label}` : ""}
          />

          <div className={`flex flex-wrap items-center gap-2 ${filterMenuClass(isMenuOpen)}`}>
            <div style={boxStyle} className="inline-flex flex-wrap p-1 rounded-xl border">
              {(
                [
                  ["chart", "Chart View", BarChart3],
                  ["table", "Table View", TableIcon],
                ] as const
              ).map(([id, label, Icon]) =>
                tabButton(
                  id,
                  view === id,
                  () => setView(id),
                  <>
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </>
                )
              )}
            </div>
            <button
              type="button"
              onClick={() => data && exportTrendCsv(data)}
              disabled={!data}
              style={{ fontSize: fonts.xs }}
              className={`${btn} bg-emerald-600`}
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
          </div>
        </div>

        <div
          style={{ borderColor: colors.border }}
          className={`pt-3 border-t flex flex-wrap items-center justify-between gap-3 ${filterMenuClass(isMenuOpen)}`}
        >
          <div style={boxStyle} className="inline-flex flex-wrap p-1 rounded-xl border gap-1">
            {shiftList.map((s) =>
              tabButton(
                s.shift_type,
                s.shift_type === shift,
                () => setShift(s.shift_type),
                s.name,
                `${Math.round((s.scheduled_min / 60) * 10) / 10} hours`
              )
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {field(
              "Year",
              <input
                type="number"
                min={2000}
                max={2100}
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                style={inputStyle}
                className="w-[88px] px-3 py-1.5 rounded-xl border font-semibold"
              />
            )}
            {isDaywise &&
              field(
                "Month",
                <select
                  value={month}
                  onChange={(e) => setMonth(Number(e.target.value))}
                  style={inputStyle}
                  className="px-3 py-1.5 rounded-xl border font-semibold"
                >
                  {MONTHS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              )}
            <button
              type="button"
              onClick={() => {
                setIsMenuOpen(false);
                load();
              }}
              disabled={isLoading}
              style={{ fontSize: fonts.xs, backgroundColor: colors.accent }}
              className={btn}
            >
              {isLoading && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
              Submit
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div
          style={{ fontSize: fonts.xs }}
          className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-center gap-2 font-semibold"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" /> {errorMsg}
        </div>
      )}

      {!data && !errorMsg && (
        <section style={cardStyle} className="border rounded-2xl p-4">
          <p style={muted} className="p-10 text-center border rounded-xl border-dashed">
            {isLoading ? "Loading..." : "Select filters and click Submit."}
          </p>
        </section>
      )}

      {data && <EfficiencyTrendView data={data} view={view} />}
    </div>
  );
}
