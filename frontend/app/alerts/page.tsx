"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  ShieldAlert,
  AlertOctagon,
  CheckCircle2,
  RefreshCw,
  Search,
  AlertTriangle,
  Play,
  Pause,
  Wrench,
} from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";
import {
  deriveStatusFromRunStatus,
  getStatusStyle,
} from "@/utils/statusStyles";

export interface LiveAlarmRow {
  sl_no: number;
  tagNo: string;
  machineName: string;
  displayName: string;
  deviceName: string;
  alarmNumber: string;
  message: string;
  runStatus: string;
  machineCondition: string;
  timestamp: string;
  rawUtcTimestamp?: string;
  extractedAt: string | null;
}

const POLL_INTERVAL_MS = 15000;

function formatToIST(ts: string): string {
  if (!ts) return "-";
  if (ts.includes("IST")) return ts;

  const parsed = new Date(ts);
  if (Number.isNaN(parsed.getTime())) return ts;

  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(parsed);

  return `${formatted.replace(/\//g, "-")} IST`;
}

export default function ActiveAlarmsPage() {
  const { fonts, colors, mode } = useTheme();
  const { accessToken } = useAuth();

  const [alarmRows, setAlarmRows] = useState<LiveAlarmRow[]>([]);
  const [totalConfiguredMachines, setTotalConfiguredMachines] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isFirstLoad = useRef(true);

  const fetchLiveAlarms = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const token =
        accessToken ||
        (typeof window !== "undefined"
          ? localStorage.getItem("access_token")
          : null);

      const res = await fetch(`${BASE_URL}/api/live/alarms`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: "include",
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to fetch live alarms.");
      }

      setAlarmRows(data.alarms || []);
      setTotalConfiguredMachines(data.totalConfiguredMachines ?? 0);
      setLastSynced(
        new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })
      );
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error loading live alarms."
      );
    } finally {
      setIsRefreshing(false);
      if (isFirstLoad.current) {
        setIsLoading(false);
        isFirstLoad.current = false;
      }
    }
  }, [accessToken]);

  useEffect(() => {
    fetchLiveAlarms();

    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchLiveAlarms();
      }
    }, POLL_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [fetchLiveAlarms]);

  const filteredAlarmRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return alarmRows;
    return alarmRows.filter(
      (row) =>
        row.tagNo.toLowerCase().includes(q) ||
        (row.displayName || "").toLowerCase().includes(q) ||
        (row.machineName || "").toLowerCase().includes(q) ||
        row.alarmNumber.toLowerCase().includes(q) ||
        row.message.toLowerCase().includes(q) ||
        row.runStatus.toLowerCase().includes(q) ||
        formatToIST(row.timestamp).toLowerCase().includes(q) ||
        String(row.sl_no).includes(q)
    );
  }, [alarmRows, searchQuery]);

  return (
    <div className="w-full space-y-2">
      {/* Header + Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          
          <h1
            style={{ fontSize: fonts["3xl"], color: colors.textPrimary }}
            className="font-bold tracking-tight mt-1 flex items-center gap-2.5"
          >
            <ShieldAlert className="h-7 w-7 text-rose-500" />
            Active Alarms Diagnostics
          </h1>
          
        </div>

        {/* Search & Refresh */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative w-full sm:w-64">
            <Search
              style={{ color: colors.textMuted }}
              className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter machine, alarm #, message..."
              style={{
                backgroundColor: colors.bgCard,
                borderColor: colors.border,
                color: colors.textPrimary,
                fontSize: fonts.xs,
              }}
              className="w-full pl-9 pr-3 py-2 rounded-xl border outline-none focus:ring-2 focus:ring-rose-500/40"
            />
          </div>

          <button
            onClick={fetchLiveAlarms}
            disabled={isRefreshing}
            style={{
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
              color: colors.textPrimary,
              fontSize: fonts.xs,
            }}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border font-bold hover:opacity-80 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {errorMsg && (
        <div className="p-3.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span style={{ fontSize: fonts.xs }} className="font-semibold">
              {errorMsg}
            </span>
          </div>
          <button
            onClick={fetchLiveAlarms}
            style={{ fontSize: fonts.xs }}
            className="px-3 py-1 rounded-lg bg-rose-500/20 font-bold hover:bg-rose-500/30 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Active Alarms Table */}
      <div
        style={{
          backgroundColor: colors.bgCard,
          borderColor: colors.border,
        }}
        className="border rounded-2xl overflow-x-auto w-full"
      >
        <table className="w-full text-left border-collapse">
          <thead>
            <tr
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
              }}
              className="border-b"
            >
              {[
                "Machine",
                "Alarm Number",
                "Alarm Message",
                "RunStatus",
                "Timestamp",
              ].map((h) => (
                <th
                  key={h}
                  style={{ fontSize: fonts.xs, color: colors.textMuted }}
                  className="p-2 uppercase tracking-wider font-bold"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td
                  colSpan={5}
                  style={{ fontSize: fonts.base, color: colors.textMuted }}
                  className="p-4 text-center font-semibold"
                >
                  Loading active alarms from configured machines...
                </td>
              </tr>
            ) : filteredAlarmRows.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  style={{ fontSize: fonts.base }}
                  className="p-8 text-center text-emerald-500 font-semibold"
                >
                  <CheckCircle2 className="h-6 w-6 inline mr-2" />
                  {searchQuery.trim()
                    ? "No matching alarms found"
                    : "Zero Active Alarms Across Fleet"}
                </td>
              </tr>
            ) : (
              filteredAlarmRows.map((row, index) => {
                const masterMachineName =
                  row.displayName || row.machineName || row.deviceName || row.tagNo;
                const mappedStatus = deriveStatusFromRunStatus(row.runStatus);
                const runStyle = getStatusStyle(mappedStatus, mode);
                const runIcon =
                  mappedStatus === "Running" ? (
                    <Play className="h-3 w-3 fill-current shrink-0" />
                  ) : mappedStatus === "Idle" ? (
                    <Pause className="h-3 w-3 fill-current shrink-0" />
                  ) : mappedStatus === "Stopped" ? (
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                  ) : (
                    <Wrench className="h-3 w-3 shrink-0" />
                  );

                return (
                  <tr
                    key={`${row.sl_no}-${row.alarmNumber}-${index}`}
                    style={{ borderColor: colors.border }}
                    className="border-b last:border-none"
                  >
                    <td
                      style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                      className="p-2 font-extrabold whitespace-nowrap"
                    >
                      <div>
                        {row.tagNo} – {masterMachineName} 
                      </div>
                      <div
                        style={{ fontSize: fonts.xs, color: colors.textMuted }}
                        className="font-mono font-normal"
                      >
                        {/* SL #{row.sl_no}
                        {row.machineName &&
                        row.displayName &&
                        row.machineName !== row.displayName
                          ? ` (${row.machineName})`
                          : ""} */}
                      </div>
                    </td>
                    <td style={{ fontSize: fonts.xs }} className="p-2">
                      <span className="px-2.5 py-1 rounded bg-rose-500/15 text-rose-500 font-mono font-bold">
                        {row.alarmNumber}
                      </span>
                    </td>
                    <td
                      style={{ fontSize: fonts.sm }}
                      className="p-2 text-rose-500 font-bold"
                    >
                      <div className="flex items-center gap-2">
                        <AlertOctagon className="h-4 w-4 shrink-0" />
                        <span>{row.message}</span>
                      </div>
                    </td>
                    <td style={{ fontSize: fonts.xs }} className="p-2">
                      <span
                        style={{
                          backgroundColor: runStyle.bannerBg,
                          color: runStyle.bannerText,
                          boxShadow: runStyle.bannerShadow,
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-extrabold whitespace-nowrap"
                      >
                        {runIcon}
                        <span>{row.runStatus}</span>
                      </span>
                    </td>
                    <td
                      style={{ fontSize: fonts.xs, color: colors.textMuted }}
                      className="p-2 font-mono whitespace-nowrap"
                    >
                      {formatToIST(row.timestamp)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}