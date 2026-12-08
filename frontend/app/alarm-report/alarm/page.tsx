"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  History,
  Calendar,
  Search,
  RotateCcw,
  AlertOctagon,
  CheckCircle2,
  Filter,
  Download,
  RefreshCw,
  AlertTriangle,
} from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";

interface AlarmHistoryRecord {
  id: string;
  sl_no: number;
  tagNo: string;
  machineName: string;
  subMachineName?: string;
  alarmNumber: string;
  message: string;
  severity: "CRITICAL" | "WARNING" | "INFO";
  status: "Cleared" | "Active";
  triggeredAtIST: string;
  clearedAtIST: string;
  duration: string;
  isoDate: string;
}

interface MachineOption {
  sl_no: number;
  tagNo: string;
  machineName: string;
  tableName: string;
}

function getTodayIST(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function getSevenDaysAgoIST(): string {
  const d = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000);
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export default function AlarmHistoryPage() {
  const { fonts, colors } = useTheme();
  const { accessToken } = useAuth();

  const [startDate, setStartDate] = useState<string>(getSevenDaysAgoIST);
  const [endDate, setEndDate] = useState<string>(getTodayIST);
  const [selectedMachine, setSelectedMachine] = useState<string>("ALL");
  const [selectedStatus, setSelectedStatus] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [records, setRecords] = useState<AlarmHistoryRecord[]>([]);
  const [machines, setMachines] = useState<MachineOption[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchHistory = useCallback(async () => {
    setIsLoading(true);
    try {
      const token =
        accessToken ||
        (typeof window !== "undefined"
          ? localStorage.getItem("access_token")
          : null);

      const params = new URLSearchParams();
      if (startDate) params.set("start_date", startDate);
      if (endDate) params.set("end_date", endDate);
      params.set("tag_no", selectedMachine);
      params.set("status", selectedStatus);

      const res = await fetch(
        `${BASE_URL}/api/history/alarms/records?${params.toString()}`,
        {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          credentials: "include",
        }
      );

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to load alarm history.");
      }

      setRecords(data.records || []);
      setMachines(data.machines || []);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error fetching alarm history."
      );
    } finally {
      setIsLoading(false);
    }
  }, [accessToken, startDate, endDate, selectedMachine, selectedStatus]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return records;

    return records.filter(
      (row) =>
        row.machineName.toLowerCase().includes(q) ||
        row.tagNo.toLowerCase().includes(q) ||
        row.alarmNumber.toLowerCase().includes(q) ||
        row.message.toLowerCase().includes(q) ||
        String(row.sl_no).includes(q)
    );
  }, [records, searchQuery]);

  const handleResetFilters = () => {
    setStartDate(getSevenDaysAgoIST());
    setEndDate(getTodayIST());
    setSelectedMachine("ALL");
    setSelectedStatus("ALL");
    setSearchQuery("");
  };

  const handleExportCSV = () => {
    const headers = [
      "Tag No",
      "Machine Name",
      "SL No",
      "Alarm #",
      "Alarm Message",
      "Severity",
      "Status",
      "Triggered At (IST)",
      "Cleared At (IST)",
      "Duration",
    ];
    const csvRows = [
      headers.join(","),
      ...filteredRecords.map((r) =>
        [
          `"${r.tagNo}"`,
          `"${r.machineName}"`,
          r.sl_no,
          `"${r.alarmNumber}"`,
          `"${r.message}"`,
          r.severity,
          r.status,
          `"${r.triggeredAtIST}"`,
          `"${r.clearedAtIST}"`,
          `"${r.duration}"`,
        ].join(",")
      ),
    ];

    const blob = new Blob([csvRows.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `alarm-history_${startDate || "all"}_to_${endDate || "all"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full space-y-3">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          
          <h1
            style={{ fontSize: fonts["3xl"], color: colors.textPrimary }}
            className="font-bold tracking-tight mt-1 flex items-center gap-2.5"
          >
            <History className="h-7 w-7 text-amber-500" />
            Machine Alarm History
          </h1>
          
        </div>

        <div className="flex items-center gap-2.5 self-start lg:self-auto">
          <button
            onClick={fetchHistory}
            disabled={isLoading}
            style={{
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
              color: colors.textPrimary,
              fontSize: fonts.xs,
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border font-bold hover:opacity-80 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>

          <button
            onClick={handleExportCSV}
            style={{
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
              color: colors.textPrimary,
              fontSize: fonts.xs,
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border font-bold hover:opacity-80 cursor-pointer"
          >
            <Download className="h-4 w-4 text-emerald-500" />
            <span>Export CSV</span>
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
            onClick={fetchHistory}
            style={{ fontSize: fonts.xs }}
            className="px-3 py-1 rounded-lg bg-rose-500/20 font-bold hover:bg-rose-500/30 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div
        style={{
          backgroundColor: colors.bgCard,
          borderColor: colors.border,
        }}
        className="border rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end"
      >
        <div className="lg:col-span-2 space-y-1">
          <label
            style={{ fontSize: fonts.xs, color: colors.textMuted }}
            className="font-bold flex items-center gap-1.5"
          >
            <Calendar className="h-3.5 w-3.5 text-cyan-500" />
            <span>Start Date</span>
          </label>
          <input
            type="date"
            value={startDate}
            max={endDate || undefined}
            onChange={(e) => setStartDate(e.target.value)}
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
              color: colors.textPrimary,
              fontSize: fonts.xs,
            }}
            className="w-full px-3 py-2 rounded-xl border font-mono outline-none focus:ring-2 focus:ring-cyan-500/40"
          />
        </div>

        <div className="lg:col-span-2 space-y-1">
          <label
            style={{ fontSize: fonts.xs, color: colors.textMuted }}
            className="font-bold flex items-center gap-1.5"
          >
            <Calendar className="h-3.5 w-3.5 text-cyan-500" />
            <span>End Date</span>
          </label>
          <input
            type="date"
            value={endDate}
            min={startDate || undefined}
            onChange={(e) => setEndDate(e.target.value)}
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
              color: colors.textPrimary,
              fontSize: fonts.xs,
            }}
            className="w-full px-3 py-2 rounded-xl border font-mono outline-none focus:ring-2 focus:ring-cyan-500/40"
          />
        </div>

        <div className="lg:col-span-3 space-y-1">
          <label
            style={{ fontSize: fonts.xs, color: colors.textMuted }}
            className="font-bold flex items-center gap-1.5"
          >
            <Filter className="h-3.5 w-3.5 text-amber-500" />
            <span>Machine</span>
          </label>
          <select
            value={selectedMachine}
            onChange={(e) => setSelectedMachine(e.target.value)}
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
              color: colors.textPrimary,
              fontSize: fonts.xs,
            }}
            className="w-full px-3 py-2 rounded-xl border font-bold outline-none cursor-pointer focus:ring-2 focus:ring-cyan-500/40"
          >
            <option value="ALL">All Configured Machines</option>
            {machines.map((m) => (
              <option key={m.sl_no} value={m.tagNo}>
                {m.tagNo} – {m.machineName}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2 space-y-1">
          <label
            style={{ fontSize: fonts.xs, color: colors.textMuted }}
            className="font-bold"
          >
            Status
          </label>
          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
              color: colors.textPrimary,
              fontSize: fonts.xs,
            }}
            className="w-full px-3 py-2 rounded-xl border font-bold outline-none cursor-pointer focus:ring-2 focus:ring-cyan-500/40"
          >
            <option value="ALL">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Cleared">Cleared</option>
          </select>
        </div>

        <div className="lg:col-span-3 flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              style={{ color: colors.textMuted }}
              className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search alarm #, message..."
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
                color: colors.textPrimary,
                fontSize: fonts.xs,
              }}
              className="w-full pl-9 pr-3 py-2 rounded-xl border outline-none focus:ring-2 focus:ring-cyan-500/40"
            />
          </div>

          <button
            onClick={handleResetFilters}
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
              color: colors.textPrimary,
              fontSize: fonts.xs,
            }}
            className="px-3 py-2 rounded-xl border font-bold hover:opacity-80 cursor-pointer shrink-0 inline-flex items-center gap-1"
            title="Reset Filters"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Alarm History Table */}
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
                "Severity",
                "Status",
                "Triggered At (IST)",
                "Cleared At (IST)",
                "Duration",
              ].map((col) => (
                <th
                  key={col}
                  style={{ fontSize: fonts.xs, color: colors.textMuted }}
                  className="p-4 uppercase tracking-wider font-bold whitespace-nowrap"
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td
                  colSpan={8}
                  style={{ fontSize: fonts.base, color: colors.textMuted }}
                  className="p-10 text-center font-semibold"
                >
                  Loading alarm history from SQL Server...
                </td>
              </tr>
            ) : filteredRecords.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  style={{ fontSize: fonts.base, color: colors.textMuted }}
                  className="p-10 text-center font-semibold"
                >
                  <CheckCircle2 className="h-6 w-6 inline mr-2 text-emerald-500" />
                  No alarm history records found for the selected filters.
                </td>
              </tr>
            ) : (
              filteredRecords.map((row) => (
                <tr
                  key={row.id}
                  style={{ borderColor: colors.border }}
                  className="border-b last:border-none"
                >
                  <td
                    style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                    className="p-4 font-extrabold whitespace-nowrap"
                  >
                    <div>
                      {row.tagNo} – {row.machineName}
                    </div>
                    <div
                      style={{ fontSize: fonts.xs, color: colors.textMuted }}
                      className="font-mono font-normal"
                    >
                      SL #{row.sl_no}
                    </div>
                  </td>

                  <td style={{ fontSize: fonts.xs }} className="p-4">
                    <span className="px-2.5 py-1 rounded bg-rose-500/15 text-rose-500 font-mono font-bold">
                      {row.alarmNumber || "—"}
                    </span>
                  </td>

                  <td
                    style={{ fontSize: fonts.sm }}
                    className="p-4 text-rose-500 font-bold"
                  >
                    <div className="flex items-center gap-2">
                      <AlertOctagon className="h-4 w-4 shrink-0" />
                      <span>{row.message}</span>
                    </div>
                  </td>

                  <td style={{ fontSize: fonts.xs }} className="p-4 font-bold">
                    <span
                      className={`px-2.5 py-0.5 rounded-full ${
                        row.severity === "CRITICAL"
                          ? "bg-rose-500/15 text-rose-500"
                          : row.severity === "WARNING"
                          ? "bg-amber-500/15 text-amber-500"
                          : "bg-sky-500/15 text-sky-400"
                      }`}
                    >
                      {row.severity}
                    </span>
                  </td>

                  <td style={{ fontSize: fonts.xs }} className="p-4">
                    <span
                      className={`px-3 py-0.5 rounded-full font-bold text-white ${
                        row.status === "Active"
                          ? "bg-rose-600"
                          : "bg-emerald-600"
                      }`}
                    >
                      {row.status}
                    </span>
                  </td>

                  <td
                    style={{ fontSize: fonts.xs, color: colors.textPrimary }}
                    className="p-4 font-mono whitespace-nowrap"
                  >
                    {row.triggeredAtIST}
                  </td>

                  <td
                    style={{ fontSize: fonts.xs, color: colors.textMuted }}
                    className="p-4 font-mono whitespace-nowrap"
                  >
                    {row.clearedAtIST}
                  </td>

                  <td
                    style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                    className="p-4 font-mono font-bold whitespace-nowrap"
                  >
                    {row.duration}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}