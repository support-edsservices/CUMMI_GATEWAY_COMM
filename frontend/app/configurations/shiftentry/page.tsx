"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  Clock,
  Plus,
  Save,
  Pencil,
  Trash2,
  Search,
  RefreshCw,
  X,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";

export interface ShiftDetailRecord {
  ID: number;
  Shiftname: string;
  IsTodayNextDay: "Today" | "NextDay";
  shiftStartTimeHours: number;
  shiftStartTimeMinutes: number;
  shiftEndTimeHours: number;
  shiftEndTimeMinutes: number;
}

type FormState = {
  Shiftname: string;
  IsTodayNextDay: "Today" | "NextDay";
  shiftStartTimeHours: string;
  shiftStartTimeMinutes: string;
  shiftEndTimeHours: string;
  shiftEndTimeMinutes: string;
};

const ALL_SHIFT_OPTIONS = [
  "Shift 1",
  "Shift 2",
  "Shift 3",
  "General Shift",
  "Day Overall",
];

const EMPTY_FORM: FormState = {
  Shiftname: "",
  IsTodayNextDay: "Today",
  shiftStartTimeHours: "0",
  shiftStartTimeMinutes: "0",
  shiftEndTimeHours: "0",
  shiftEndTimeMinutes: "0",
};

const API_URL = `${BASE_URL}/api/configurations/shift-details`;

const pad2 = (n: number) => String(n).padStart(2, "0");
const formatTime = (h: number, m: number) => `${pad2(h)}:${pad2(m)}`;

export default function ShiftDetailsEntryPage() {
  const { fonts, colors } = useTheme();
  const { accessToken } = useAuth();

  const [shifts, setShifts] = useState<ShiftDetailRecord[]>([]);
  const [availableShifts, setAvailableShifts] = useState<string[]>(ALL_SHIFT_OPTIONS);
  const [searchQuery, setSearchQuery] = useState("");

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingOriginalName, setEditingOriginalName] = useState<string>("");
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [modalErrorMsg, setModalErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const authHeaders = useCallback((): HeadersInit => {
    const token =
      accessToken ||
      (typeof window !== "undefined"
        ? localStorage.getItem("access_token")
        : null);
    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, [accessToken]);

  const fetchShifts = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(API_URL, {
        method: "GET",
        headers: authHeaders(),
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to load Shift Details list.");
      }
      const list: ShiftDetailRecord[] = data.shifts || [];
      setShifts(list);

      if (Array.isArray(data.available_shifts)) {
        setAvailableShifts(data.available_shifts);
      } else {
        const used = new Set(list.map((s) => s.Shiftname.trim().toLowerCase()));
        setAvailableShifts(
          ALL_SHIFT_OPTIONS.filter((opt) => !used.has(opt.toLowerCase()))
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error loading Shift Details."
      );
    } finally {
      setIsLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    fetchShifts();
  }, [fetchShifts]);

  // Options shown in the modal dropdown:
  // - When adding: only unconfigured shifts from backend
  // - When editing: the row's current shift + any unconfigured shifts
  const dropdownOptions = useMemo(() => {
    if (editingId === null) return availableShifts;
    const merged = [editingOriginalName, ...availableShifts].filter(Boolean);
    return ALL_SHIFT_OPTIONS.filter((opt) =>
      merged.some((m) => m.toLowerCase() === opt.toLowerCase())
    );
  }, [editingId, editingOriginalName, availableShifts]);

  const filteredShifts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return shifts;
    return shifts.filter((s) => {
      const startStr = formatTime(s.shiftStartTimeHours, s.shiftStartTimeMinutes);
      const endStr = formatTime(s.shiftEndTimeHours, s.shiftEndTimeMinutes);
      return (
        String(s.ID).includes(q) ||
        s.Shiftname.toLowerCase().includes(q) ||
        s.IsTodayNextDay.toLowerCase().includes(q) ||
        startStr.includes(q) ||
        endStr.includes(q)
      );
    });
  }, [shifts, searchQuery]);

  const openAddModal = () => {
    if (availableShifts.length === 0) {
      setErrorMsg("All shifts (Shift 1, Shift 2, Shift 3, General Shift, Day Overall) are already configured.");
      return;
    }
    setErrorMsg(null);
    setModalErrorMsg(null);
    setSuccessMsg(null);
    setEditingId(null);
    setEditingOriginalName("");
    setForm({
      ...EMPTY_FORM,
      Shiftname: availableShifts[0] || "",
    });
    setIsModalOpen(true);
  };

  const openEditModal = (row: ShiftDetailRecord) => {
    setModalErrorMsg(null);
    setSuccessMsg(null);
    setEditingId(row.ID);
    setEditingOriginalName(row.Shiftname);
    setForm({
      Shiftname: row.Shiftname,
      IsTodayNextDay: row.IsTodayNextDay === "NextDay" ? "NextDay" : "Today",
      shiftStartTimeHours: String(row.shiftStartTimeHours),
      shiftStartTimeMinutes: String(row.shiftStartTimeMinutes),
      shiftEndTimeHours: String(row.shiftEndTimeHours),
      shiftEndTimeMinutes: String(row.shiftEndTimeMinutes),
    });
    setIsModalOpen(true);
  };

  const closeModal = () => {
    if (isSaving) return;
    setIsModalOpen(false);
    setModalErrorMsg(null);
    setEditingId(null);
    setEditingOriginalName("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalErrorMsg(null);
    setSuccessMsg(null);
    setIsSaving(true);

    const payload = {
      Shiftname: form.Shiftname.trim(),
      IsTodayNextDay: form.IsTodayNextDay,
      shiftStartTimeHours: Number(form.shiftStartTimeHours),
      shiftStartTimeMinutes: Number(form.shiftStartTimeMinutes),
      shiftEndTimeHours: Number(form.shiftEndTimeHours),
      shiftEndTimeMinutes: Number(form.shiftEndTimeMinutes),
    };

    try {
      const res = await fetch(
        editingId !== null ? `${API_URL}/${editingId}` : API_URL,
        {
          method: editingId !== null ? "PUT" : "POST",
          headers: authHeaders(),
          credentials: "include",
          body: JSON.stringify(payload),
        }
      );

      const data = await res.json();
      if (!res.ok) {
        const detail = Array.isArray(data.detail)
          ? data.detail.map((d: { msg: string }) => d.msg).join(", ")
          : data.detail;
        throw new Error(detail || "Failed to save Shift Details entry.");
      }

      setSuccessMsg(
        data.message ||
          (editingId !== null
            ? "Shift updated successfully."
            : "Shift added successfully.")
      );
      setIsModalOpen(false);
      setEditingId(null);
      setEditingOriginalName("");
      await fetchShifts();
    } catch (err) {
      setModalErrorMsg(
        err instanceof Error ? err.message : "Failed to save shift record."
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (row: ShiftDetailRecord) => {
    const confirmed = window.confirm(
      `Delete shift "${row.Shiftname}" (ID: ${row.ID})?`
    );
    if (!confirmed) return;

    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`${API_URL}/${row.ID}`, {
        method: "DELETE",
        headers: authHeaders(),
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to delete shift.");
      }
      setSuccessMsg(data.message || "Shift deleted successfully.");
      await fetchShifts();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error deleting shift."
      );
    }
  };

  return (
    <div className="w-full space-y-4">
      {/* HEADER BAR */}
      <div
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
        className="border rounded-2xl px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-center gap-3.5">
          <div
            style={{
              backgroundColor: colors.accentBg,
              borderColor: colors.accent,
            }}
            className="h-11 w-11 rounded-xl border flex items-center justify-center shrink-0"
          >
            <Clock style={{ color: colors.accent }} className="h-5 w-5" />
          </div>
          <div>
            <h1
              style={{ fontSize: fonts.xl, color: colors.textPrimary }}
              className="font-extrabold tracking-tight"
            >
              Shift Details Configuration
            </h1>
            <p style={{ fontSize: fonts.xs, color: colors.textMuted }}>
              {availableShifts.length > 0
                ? `${availableShifts.length} shift${availableShifts.length > 1 ? "s" : ""} remaining to configure`
                : "All shifts configured"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={openAddModal}
            disabled={availableShifts.length === 0 && !isLoading}
            style={{
              backgroundColor: colors.accent,
              color: "#ffffff",
              fontSize: fonts.sm,
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold shadow-sm hover:opacity-90 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            <span>Add Shift</span>
          </button>

          <button
            type="button"
            onClick={fetchShifts}
            disabled={isLoading}
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
              color: colors.textPrimary,
              fontSize: fonts.sm,
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border font-bold hover:opacity-85 transition cursor-pointer"
          >
            <RefreshCw
              className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`}
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Page-level alerts */}
      {errorMsg && (
        <div className="p-3.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-center gap-2.5">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span style={{ fontSize: fonts.xs }} className="font-semibold">
            {errorMsg}
          </span>
        </div>
      )}
      {successMsg && (
        <div className="p-3.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-400 flex items-center gap-2.5">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span style={{ fontSize: fonts.xs }} className="font-semibold">
            {successMsg}
          </span>
        </div>
      )}

      {/* TABLE */}
      <div
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
        className="border rounded-2xl p-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <h2
            style={{ fontSize: fonts.base, color: colors.textPrimary }}
            className="font-extrabold"
          >
            Shift Details Records ({filteredShifts.length})
          </h2>

          <div className="relative w-full sm:w-80">
            <Search
              style={{ color: colors.textMuted }}
              className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ID, shift name, day type, time..."
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
                color: colors.textPrimary,
                fontSize: fonts.xs,
              }}
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border outline-none focus:ring-2 focus:ring-cyan-500/40"
            />
          </div>
        </div>

        <div
          style={{
            backgroundColor: colors.bgPrimary,
            borderColor: colors.border,
          }}
          className="border rounded-xl overflow-x-auto"
        >
          <table className="w-full text-left border-collapse">
            <thead>
              <tr style={{ borderColor: colors.border }} className="border-b">
                {[
                  "ID",
                  "SHIFT NAME",
                  "DAY TYPE",
                  "START TIME (HH:MM)",
                  "END TIME (HH:MM)",
                  "ACTIONS",
                ].map((label) => (
                  <th
                    key={label}
                    style={{ fontSize: fonts.xs, color: colors.textMuted }}
                    className="px-4 py-3.5 uppercase font-bold whitespace-nowrap"
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td
                    colSpan={6}
                    style={{ fontSize: fonts.sm, color: colors.textMuted }}
                    className="p-10 text-center"
                  >
                    Loading shifts from SQL Server...
                  </td>
                </tr>
              ) : filteredShifts.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    style={{ fontSize: fonts.sm, color: colors.textMuted }}
                    className="p-10 text-center"
                  >
                    No shift records found. Click{" "}
                    <strong style={{ color: colors.accent }}>
                      + Add Shift
                    </strong>{" "}
                    to create one.
                  </td>
                </tr>
              ) : (
                filteredShifts.map((row) => (
                  <tr
                    key={row.ID}
                    style={{ borderColor: colors.border }}
                    className="border-b last:border-none hover:bg-white/[0.02] transition"
                  >
                    <td
                      style={{ fontSize: fonts.xs, color: colors.accent }}
                      className="px-4 py-3.5 font-mono font-semibold whitespace-nowrap"
                    >
                      {row.ID}
                    </td>
                    <td
                      style={{ fontSize: fonts.xs, color: colors.textPrimary }}
                      className="px-4 py-3.5 font-mono font-semibold whitespace-nowrap"
                    >
                      {row.Shiftname}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span
                        style={{ fontSize: fonts.xs }}
                        className={`px-2.5 py-1 rounded-lg font-bold ${
                          row.IsTodayNextDay === "NextDay"
                            ? "bg-amber-500/15 text-amber-400"
                            : "bg-emerald-500/15 text-emerald-400"
                        }`}
                      >
                        {row.IsTodayNextDay === "NextDay" ? "Next Day" : "Today"}
                      </span>
                    </td>
                    <td
                      style={{ fontSize: fonts.xs, color: colors.textPrimary }}
                      className="px-4 py-3.5 font-mono font-semibold whitespace-nowrap"
                    >
                      {formatTime(
                        row.shiftStartTimeHours,
                        row.shiftStartTimeMinutes
                      )}
                    </td>
                    <td
                      style={{ fontSize: fonts.xs, color: colors.textPrimary }}
                      className="px-4 py-3.5 font-mono font-semibold whitespace-nowrap"
                    >
                      {formatTime(
                        row.shiftEndTimeHours,
                        row.shiftEndTimeMinutes
                      )}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(row)}
                          title="Edit Shift"
                          style={{
                            backgroundColor: colors.bgCard,
                            borderColor: colors.border,
                            color: colors.accent,
                          }}
                          className="p-2 rounded-lg border hover:opacity-80 transition cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(row)}
                          title="Delete Shift"
                          style={{
                            backgroundColor: colors.bgCard,
                            borderColor: colors.border,
                          }}
                          className="p-2 rounded-lg border text-rose-500 hover:opacity-80 transition cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD / EDIT MODAL */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={closeModal}
        >
          <div
            style={{
              backgroundColor: colors.bgCard,
              borderColor: colors.border,
            }}
            className="w-full max-w-2xl border rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{ borderColor: colors.border }}
              className="px-6 py-4 border-b flex items-center justify-between"
            >
              <div className="flex items-center gap-3">
                <div
                  style={{
                    backgroundColor: colors.accentBg,
                    borderColor: colors.accent,
                  }}
                  className="h-9 w-9 rounded-xl border flex items-center justify-center"
                >
                  {editingId !== null ? (
                    <Pencil
                      style={{ color: colors.accent }}
                      className="h-4 w-4"
                    />
                  ) : (
                    <Plus
                      style={{ color: colors.accent }}
                      className="h-5 w-5"
                    />
                  )}
                </div>
                <div>
                  <h2
                    style={{ fontSize: fonts.lg, color: colors.textPrimary }}
                    className="font-extrabold"
                  >
                    {editingId !== null
                      ? `Edit Shift (ID: ${editingId})`
                      : "Add New Shift"}
                  </h2>
                  <p style={{ fontSize: fonts.xs, color: colors.textMuted }}>
                    Configure shift timing in 24-hour format (00:00 – 23:59)
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={closeModal}
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textSecondary,
                }}
                className="p-2 rounded-xl border hover:opacity-80 transition cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-5">
              {modalErrorMsg && (
                <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span style={{ fontSize: fonts.xs }} className="font-semibold">
                    {modalErrorMsg}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Shift Name Select (Only unconfigured shifts shown) */}
                <div className="space-y-1.5">
                  <label
                    style={{ fontSize: fonts.xs, color: colors.textPrimary }}
                    className="font-bold block"
                  >
                    Shift Name <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={form.Shiftname}
                    onChange={(e) =>
                      setForm({ ...form, Shiftname: e.target.value })
                    }
                    style={{
                      backgroundColor: colors.bgPrimary,
                      borderColor: colors.border,
                      color: colors.textPrimary,
                      fontSize: fonts.sm,
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border font-mono outline-none focus:ring-2 focus:ring-cyan-500/40 cursor-pointer"
                  >
                    <option value="" disabled>
                      Select Shift
                    </option>
                    {dropdownOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                {/* IsTodayNextDay */}
                <div className="space-y-1.5">
                  <label
                    style={{ fontSize: fonts.xs, color: colors.textPrimary }}
                    className="font-bold block"
                  >
                    Day Span (Today / Next Day){" "}
                    <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={form.IsTodayNextDay}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        IsTodayNextDay: e.target.value as "Today" | "NextDay",
                      })
                    }
                    style={{
                      backgroundColor: colors.bgPrimary,
                      borderColor: colors.border,
                      color: colors.textPrimary,
                      fontSize: fonts.sm,
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border font-mono outline-none focus:ring-2 focus:ring-cyan-500/40 cursor-pointer"
                  >
                    <option value="Today">Today (Same Day)</option>
                    <option value="NextDay">NextDay (Crosses Midnight)</option>
                  </select>
                </div>

                {/* Start Time Hours */}
                <div className="space-y-1.5">
                  <label
                    style={{ fontSize: fonts.xs, color: colors.textPrimary }}
                    className="font-bold block"
                  >
                    Start Time — Hours (0–23){" "}
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={23}
                    value={form.shiftStartTimeHours}
                    onChange={(e) =>
                      setForm({ ...form, shiftStartTimeHours: e.target.value })
                    }
                    placeholder="e.g. 6"
                    style={{
                      backgroundColor: colors.bgPrimary,
                      borderColor: colors.border,
                      color: colors.textPrimary,
                      fontSize: fonts.sm,
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border font-mono outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </div>

                {/* Start Time Minutes */}
                <div className="space-y-1.5">
                  <label
                    style={{ fontSize: fonts.xs, color: colors.textPrimary }}
                    className="font-bold block"
                  >
                    Start Time — Minutes (0–59){" "}
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={59}
                    value={form.shiftStartTimeMinutes}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        shiftStartTimeMinutes: e.target.value,
                      })
                    }
                    placeholder="e.g. 0"
                    style={{
                      backgroundColor: colors.bgPrimary,
                      borderColor: colors.border,
                      color: colors.textPrimary,
                      fontSize: fonts.sm,
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border font-mono outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </div>

                {/* End Time Hours */}
                <div className="space-y-1.5">
                  <label
                    style={{ fontSize: fonts.xs, color: colors.textPrimary }}
                    className="font-bold block"
                  >
                    End Time — Hours (0–23){" "}
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={23}
                    value={form.shiftEndTimeHours}
                    onChange={(e) =>
                      setForm({ ...form, shiftEndTimeHours: e.target.value })
                    }
                    placeholder="e.g. 14"
                    style={{
                      backgroundColor: colors.bgPrimary,
                      borderColor: colors.border,
                      color: colors.textPrimary,
                      fontSize: fonts.sm,
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border font-mono outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </div>

                {/* End Time Minutes */}
                <div className="space-y-1.5">
                  <label
                    style={{ fontSize: fonts.xs, color: colors.textPrimary }}
                    className="font-bold block"
                  >
                    End Time — Minutes (0–59){" "}
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={59}
                    value={form.shiftEndTimeMinutes}
                    onChange={(e) =>
                      setForm({ ...form, shiftEndTimeMinutes: e.target.value })
                    }
                    placeholder="e.g. 30"
                    style={{
                      backgroundColor: colors.bgPrimary,
                      borderColor: colors.border,
                      color: colors.textPrimary,
                      fontSize: fonts.sm,
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border font-mono outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </div>
              </div>

              {/* Live Shift Preview */}
              <div
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                }}
                className="px-4 py-3 rounded-xl border flex items-center justify-between"
              >
                <span
                  style={{ fontSize: fonts.xs, color: colors.textMuted }}
                  className="font-bold uppercase"
                >
                  Configured Window Preview
                </span>
                <span
                  style={{ fontSize: fonts.sm, color: colors.accent }}
                  className="font-mono font-extrabold"
                >
                  {formatTime(
                    Number(form.shiftStartTimeHours || 0),
                    Number(form.shiftStartTimeMinutes || 0)
                  )}{" "}
                  →{" "}
                  {formatTime(
                    Number(form.shiftEndTimeHours || 0),
                    Number(form.shiftEndTimeMinutes || 0)
                  )}{" "}
                  ({form.IsTodayNextDay === "NextDay" ? "Next Day" : "Today"})
                </span>
              </div>

              <div
                style={{ borderColor: colors.border }}
                className="pt-4 border-t flex items-center justify-end gap-3"
              >
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={isSaving}
                  style={{
                    backgroundColor: colors.bgPrimary,
                    borderColor: colors.border,
                    color: colors.textSecondary,
                    fontSize: fonts.sm,
                  }}
                  className="px-5 py-2.5 rounded-xl border font-bold hover:opacity-85 transition cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={isSaving || !form.Shiftname}
                  style={{
                    backgroundColor: colors.accent,
                    color: "#ffffff",
                    fontSize: fonts.sm,
                  }}
                  className="px-5 py-2.5 rounded-xl font-bold inline-flex items-center gap-2 hover:opacity-90 transition disabled:opacity-50 cursor-pointer"
                >
                  <Save className="h-4 w-4" />
                  <span>
                    {isSaving
                      ? "Saving..."
                      : editingId !== null
                      ? "Update Shift"
                      : "Save Shift"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}