"use client";

// Machine Status Checker: shows a machine's signals only while "last_update" in its JSON file is
// less than 5 minutes old, and always shows when the last update was. Data: /api/machine-status

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Activity, AlertTriangle, Clock, Cpu, RefreshCw, Wifi, WifiOff } from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { BASE_URL } from "@/ENUM";
import { useAuthedGet } from "@/hooks/useAuthedGet";
import { formatAge, getStateStyle, LiveState } from "@/utils/machineFormat";

type Check = "updating" | "no_signals" | "not_updating" | "no_file";

interface MachineCheck {
  machine_id: number;
  name: string;
  prefix: string;
  file_name: string | null;
  check: Check;
  last_update: string | null; // "2026-12-31T11:20:05"
  age_seconds: number | null;
  gateway_status: string | null;
  gateway_error: string | null;
  signals: { name: string; active: boolean | null }[];
}

interface StatusResponse {
  generated_at: string;
  fresh_seconds: number;
  machines: MachineCheck[];
}

const API_URL = `${BASE_URL}/api/machine-status`;
const POLL_INTERVAL_MS = 10000;

// Same colours as the other pages: green = live, yellow = attention, grey = disconnected
const CHECK_VIEW: Record<Check, { label: string; style: LiveState; Icon: typeof Wifi }> = {
  updating: { label: "Updating", style: "Running", Icon: Wifi },
  no_signals: { label: "No Signals", style: "Idle", Icon: AlertTriangle },
  not_updating: { label: "Not Updating", style: "Offline", Icon: WifiOff },
  no_file: { label: "No File", style: "Offline", Icon: WifiOff },
};

const SIGNAL_LABELS: Record<string, string> = { ON: "Power", RUN: "Run" };

/** "2026-12-10T15:58:50" -> "10 Dec 2026, 15:58:50" */
const formatStamp = (value: string) =>
  new Date(value).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

export default function MachineStatusPage() {
  const { fonts, colors, mode } = useTheme();
  const getJson = useAuthedGet();

  const [data, setData] = useState<StatusResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const isFetchingRef = useRef(false);

  const load = useCallback(async () => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    try {
      const res: StatusResponse = await getJson(API_URL);
      setData(res);
      setErrorMsg(null);
    } catch (err) {
      // Clear the cards: an old result must not look like a live one
      setData(null);
      setErrorMsg(err instanceof Error ? err.message : "Error loading machine status.");
    } finally {
      isFetchingRef.current = false;
    }
  }, [getJson]);

  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    void load();
    const timer = setInterval(refreshIfVisible, POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [load]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await load();
    setIsRefreshing(false);
  };

  const machines = data?.machines ?? [];
  const freshMinutes = Math.round((data?.fresh_seconds ?? 300) / 60);
  const count = (...checks: Check[]) => machines.filter((m) => checks.includes(m.check)).length;

  const cardStyle = { backgroundColor: colors.bgCard, borderColor: colors.border };
  const muted = { fontSize: fonts.xs, color: colors.textMuted };

  const summary = [
    { label: "Total Machines", value: machines.length, color: colors.accent, Icon: Cpu },
    { label: "Updating", value: count("updating"), color: "#00c853", Icon: Wifi },
    { label: "No Signals", value: count("no_signals"), color: "#f59e0b", Icon: AlertTriangle },
    { label: "Not Updating", value: count("not_updating", "no_file"), color: "#64748b", Icon: WifiOff },
  ];

  /** Shown instead of the signals when there is nothing live to show */
  const reason = (m: MachineCheck) => {
    if (m.check === "no_file") {
      return m.file_name
        ? `File ${m.file_name} was not found or cannot be read.`
        : "Tag No is not set in Machine Master.";
    }
    if (m.check === "no_signals") {
      return `The file is updating, but it has no signals for ${m.prefix}.`;
    }
    return m.last_update
      ? `No update in the last ${freshMinutes} minutes, so signals are hidden.`
      : "The gateway has not read this machine yet.";
  };

  const renderMachine = (m: MachineCheck) => {
    const view = CHECK_VIEW[m.check];
    const st = getStateStyle(view.style, mode);
    const gatewayProblem =
      m.gateway_error || (m.gateway_status && m.gateway_status.toLowerCase() !== "online");

    return (
      <div
        key={m.machine_id}
        style={{ background: st.cardBg, borderColor: st.border }}
        className="border rounded-xl p-3.5 flex flex-col gap-3 min-w-0"
      >
        <div className="flex items-center justify-between gap-2">
          <p
            style={{ fontSize: fonts.base, color: colors.textPrimary }}
            className="font-extrabold truncate"
            title={m.name}
          >
            {m.name || `Machine ${m.machine_id}`}
          </p>
          <span
            style={{ backgroundColor: st.bannerBg, color: st.bannerText, fontSize: fonts.xs }}
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg font-extrabold whitespace-nowrap shrink-0"
          >
            <view.Icon className="h-3.5 w-3.5" />
            {view.label}
          </span>
        </div>

        <div>
          <p style={muted} className="font-semibold flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            Last update
          </p>
          <p
            style={{ fontSize: fonts.sm, color: colors.textPrimary }}
            className="font-extrabold mt-0.5"
          >
            {m.last_update ? formatStamp(m.last_update) : "—"}
          </p>
          {m.last_update && <p style={muted}>{formatAge(m.age_seconds)}</p>}
        </div>

        <div style={{ borderColor: colors.border }} className=" ">
          {m.check === "updating" ? (
            <div className="grid grid-cols-2 gap-1.5">
              {m.signals.map((s) => (
                <div
                  key={s.name}
                  style={{ ...cardStyle, fontSize: fonts.xs }}
                  className="border rounded-lg px-2 py-1.5 flex items-center justify-between gap-1.5 font-bold"
                >
                  <span className="flex items-center gap-1.5 min-w-0" style={{ color: colors.textSecondary }}>
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: s.active ? "#00e676" : "#94a3b8" }}
                    />
                    <span className="truncate" title={s.name}>
                      {SIGNAL_LABELS[s.name] ?? s.name}
                    </span>
                  </span>
                  <span style={{ color: s.active ? "#00a854" : colors.textMuted }}>
                    {s.active === null ? "—" : s.active ? "ON" : "OFF"}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <span></span>
          )}
          {gatewayProblem && (
            <p style={{ fontSize: fonts.xs }} className="mt-2 font-semibold text-amber-500 break-words">
              Gateway: {[m.gateway_status, m.gateway_error].filter(Boolean).join(" – ")}
            </p>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="w-full space-y-3">
      {/* HEADER */}
      <div
        style={cardStyle}
        className="border rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 min-w-0">
          <Activity style={{ color: colors.accent }} className="h-5 w-5 shrink-0" />
          <div className="min-w-0">
            <h1
              style={{ fontSize: fonts.xl, color: colors.textPrimary }}
              className="font-extrabold leading-tight"
            >
              Machine Status Checker
            </h1>
            
          </div>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={isRefreshing}
          style={{
            backgroundColor: colors.bgPrimary,
            borderColor: colors.border,
            color: colors.textPrimary,
            fontSize: fonts.xs,
          }}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border font-bold hover:opacity-85 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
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
        <p style={{ color: colors.textMuted, fontSize: fonts.base }} className="p-12 text-center font-semibold">
          Checking machines...
        </p>
      )}

      {data && (
        <>
          {/* COUNTS */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {summary.map(({ label, value, color, Icon }) => (
              <div key={label} style={cardStyle} className="border rounded-2xl px-4 py-3 flex items-center gap-3">
                <Icon style={{ color }} className="h-5 w-5 shrink-0" />
                <div className="min-w-0">
                  <p style={{ fontSize: fonts.xs, color: colors.textSecondary }} className="font-bold leading-tight">
                    {label}
                  </p>
                  <p style={{ fontSize: fonts["2xl"], color }} className="font-extrabold leading-none mt-1">
                    {value}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {/* MACHINES */}
          {machines.length === 0 ? (
            <p style={{ ...cardStyle, ...muted }} className="border rounded-2xl p-8 text-center">
              No machines configured in Machine Master yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
              {machines.map(renderMachine)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
