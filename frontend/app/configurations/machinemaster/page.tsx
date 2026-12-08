"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  Cpu,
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

export interface MachineMasterRecord {
  Machine_ID: number;
  Tag_No: number | null;
  Machine_name: string;
  prefix: string;
  input: number | null;
  ip: string;
  port: number | null;
  device_id: number | null;
}

type FormState = {
  Machine_ID: string;
  Tag_No: string;
  Machine_name: string;
  prefix: string;
  input: string;
  ip: string;
  port: string;
  device_id: string;
};

const EMPTY_FORM: FormState = {
  Machine_ID: "",
  Tag_No: "",
  Machine_name: "",
  prefix: "",
  input: "",
  ip: "",
  port: "",
  device_id: "",
};

const API_URL = `${BASE_URL}/api/configurations/machine-master`;

const TABLE_COLUMNS: { key: keyof MachineMasterRecord; label: string }[] = [
  { key: "Machine_ID", label: "MACHINE_ID" },
  { key: "Tag_No", label: "TAG_NO" },
  { key: "Machine_name", label: "MACHINE_NAME" },
  { key: "prefix", label: "PREFIX" },
  { key: "input", label: "INPUT" },
  { key: "ip", label: "IP" },
  { key: "port", label: "PORT" },
  { key: "device_id", label: "DEVICE_ID" },
];

// Form fields rendered in the modal, in display order.
const FORM_FIELDS: {
  key: keyof FormState;
  label: string;
  type: "number" | "text" | "select";
  required: boolean;
  placeholder: string;
  options?: string[];
  maxLength?: number;
  min?: number;
  max?: number;
  full?: boolean;
}[] = [
  { key: "Machine_ID", label: "Machine ID", type: "number", required: true, placeholder: "e.g. 1", min: 1 },
  { key: "Tag_No", label: "Tag No", type: "number", required: true, placeholder: "e.g. 101", min: 0 },
  { key: "Machine_name", label: "Machine Name", type: "text", required: true, placeholder: "e.g. HAAS CNC01", maxLength: 100, full: true },
  { key: "prefix", label: "Prefix", type: "text", required: false, placeholder: "e.g. M01", maxLength: 10 },
  { key: "input", label: "Input", type: "select", required: true, placeholder: "Select input", options: ["1", "2"] },
  { key: "ip", label: "IP Address", type: "text", required: true, placeholder: "e.g. 192.168.1.5", maxLength: 20 },
  { key: "port", label: "Port", type: "number", required: true, placeholder: "e.g. 502", min: 1, max: 65535 },
  { key: "device_id", label: "Device ID", type: "number", required: false, placeholder: "e.g. 1", min: 0 },
];

const toNullableNumber = (v: string): number | null =>
  v.trim() === "" ? null : Number(v);

export default function MachineMasterEntryPage() {
  const { fonts, colors } = useTheme();
  const { accessToken } = useAuth();

  const [machines, setMachines] = useState<MachineMasterRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [nextMachineId, setNextMachineId] = useState<number>(1);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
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

  const fetchMachines = useCallback(async () => {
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
        throw new Error(data.detail || "Failed to load Machine Master list.");
      }
      setMachines(data.machines || []);
      if (typeof data.next_machine_id === "number") {
        setNextMachineId(data.next_machine_id);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error loading Machine Master."
      );
    } finally {
      setIsLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    fetchMachines();
  }, [fetchMachines]);

  const filteredMachines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return machines;
    return machines.filter((m) =>
      TABLE_COLUMNS.some(({ key }) =>
        String(m[key] ?? "").toLowerCase().includes(q)
      )
    );
  }, [machines, searchQuery]);

  const openAddModal = () => {
    setModalErrorMsg(null);
    setSuccessMsg(null);
    setEditingId(null);
    setForm({ ...EMPTY_FORM, Machine_ID: String(nextMachineId) });
    setIsModalOpen(true);
  };

  const openEditModal = (row: MachineMasterRecord) => {
    setModalErrorMsg(null);
    setSuccessMsg(null);
    setEditingId(row.Machine_ID);
    setForm({
      Machine_ID: String(row.Machine_ID),
      Tag_No: row.Tag_No === null ? "" : String(row.Tag_No),
      Machine_name: row.Machine_name,
      prefix: row.prefix,
      input: row.input === null ? "" : String(row.input),
      ip: row.ip,
      port: row.port === null ? "" : String(row.port),
      device_id: row.device_id === null ? "" : String(row.device_id),
    });
    setIsModalOpen(true);
  };

  const closeModal = () => {
    if (isSaving) return;
    setIsModalOpen(false);
    setModalErrorMsg(null);
    setEditingId(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalErrorMsg(null);
    setSuccessMsg(null);
    setIsSaving(true);

    const payload = {
      Machine_ID: Number(form.Machine_ID),
      Tag_No: Number(form.Tag_No),
      Machine_name: form.Machine_name.trim(),
      prefix: form.prefix.trim() || null,
      input: toNullableNumber(form.input),
      ip: form.ip.trim(),
      port: Number(form.port),
      device_id: toNullableNumber(form.device_id),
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
        throw new Error(detail || "Failed to save Machine Master entry.");
      }

      setSuccessMsg(
        data.message ||
          (editingId !== null
            ? "Machine updated successfully."
            : "Machine added successfully.")
      );
      setIsModalOpen(false);
      setEditingId(null);
      await fetchMachines();
    } catch (err) {
      setModalErrorMsg(
        err instanceof Error ? err.message : "Failed to save machine record."
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (row: MachineMasterRecord) => {
    const confirmed = window.confirm(
      `Delete machine "${row.Machine_name}" (Machine ID: ${row.Machine_ID})?`
    );
    if (!confirmed) return;

    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`${API_URL}/${row.Machine_ID}`, {
        method: "DELETE",
        headers: authHeaders(),
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to delete machine.");
      }
      setSuccessMsg(data.message || "Machine deleted successfully.");
      await fetchMachines();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error deleting machine."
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
            <Cpu style={{ color: colors.accent }} className="h-5 w-5" />
          </div>
          <h1
            style={{ fontSize: fonts.xl, color: colors.textPrimary }}
            className="font-extrabold tracking-tight"
          >
            Machine Master Configuration
          </h1>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={openAddModal}
            style={{
              backgroundColor: colors.accent,
              color: "#ffffff",
              fontSize: fonts.sm,
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold shadow-sm hover:opacity-90 transition cursor-pointer"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            <span>Add Machine</span>
          </button>

          <button
            type="button"
            onClick={fetchMachines}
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
            Machine Master Records ({filteredMachines.length})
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
              placeholder="Search ID, tag, name, IP, port..."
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
                {[...TABLE_COLUMNS.map((c) => c.label), "ACTIONS"].map(
                  (label) => (
                    <th
                      key={label}
                      style={{ fontSize: fonts.xs, color: colors.textMuted }}
                      className="px-4 py-3.5 uppercase font-bold whitespace-nowrap"
                    >
                      {label}
                    </th>
                  )
                )}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td
                    colSpan={TABLE_COLUMNS.length + 1}
                    style={{ fontSize: fonts.sm, color: colors.textMuted }}
                    className="p-10 text-center"
                  >
                    Loading machines from SQL Server...
                  </td>
                </tr>
              ) : filteredMachines.length === 0 ? (
                <tr>
                  <td
                    colSpan={TABLE_COLUMNS.length + 1}
                    style={{ fontSize: fonts.sm, color: colors.textMuted }}
                    className="p-10 text-center"
                  >
                    No machine records found. Click{" "}
                    <strong style={{ color: colors.accent }}>
                      + Add Machine
                    </strong>{" "}
                    to create one.
                  </td>
                </tr>
              ) : (
                filteredMachines.map((row) => (
                  <tr
                    key={row.Machine_ID}
                    style={{ borderColor: colors.border }}
                    className="border-b last:border-none hover:bg-white/[0.02] transition"
                  >
                    {TABLE_COLUMNS.map(({ key }) => (
                      <td
                        key={key}
                        style={{
                          fontSize: fonts.xs,
                          color:
                            key === "Machine_ID"
                              ? colors.accent
                              : key === "ip"
                              ? colors.textSecondary
                              : colors.textPrimary,
                        }}
                        className="px-4 py-3.5 font-mono font-semibold whitespace-nowrap"
                      >
                        {row[key] === null || row[key] === ""
                          ? "—"
                          : String(row[key])}
                      </td>
                    ))}
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(row)}
                          title="Edit Machine"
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
                          title="Delete Machine"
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
                      ? `Edit Machine (ID: ${editingId})`
                      : "Add New Machine"}
                  </h2>
                  <p style={{ fontSize: fonts.xs, color: colors.textMuted }}>
                    Fields marked * are required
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
                {FORM_FIELDS.map((f) => (
                  <div
                    key={f.key}
                    className={`space-y-1.5 ${f.full ? "sm:col-span-2" : ""}`}
                  >
                    <label
                      style={{ fontSize: fonts.xs, color: colors.textPrimary }}
                      className="font-bold block"
                    >
                      {f.label}{" "}
                      {f.required && <span className="text-rose-500">*</span>}
                    </label>
                    {f.type === "select" ? (
                      <select
                        required={f.required}
                        value={form[f.key]}
                        onChange={(e) =>
                          setForm({ ...form, [f.key]: e.target.value })
                        }
                        style={{
                          backgroundColor: colors.bgPrimary,
                          borderColor: colors.border,
                          color: colors.textPrimary,
                          fontSize: fonts.sm,
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl border font-mono outline-none focus:ring-2 focus:ring-cyan-500/40 cursor-pointer"
                      >
                        <option value="">{f.placeholder}</option>
                        {f.options?.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={f.type}
                        required={f.required}
                        maxLength={f.maxLength}
                        min={f.min}
                        max={f.max}
                        value={form[f.key]}
                        onChange={(e) =>
                          setForm({ ...form, [f.key]: e.target.value })
                        }
                        placeholder={f.placeholder}
                        style={{
                          backgroundColor: colors.bgPrimary,
                          borderColor: colors.border,
                          color: colors.textPrimary,
                          fontSize: fonts.sm,
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl border font-mono outline-none focus:ring-2 focus:ring-cyan-500/40"
                      />
                    )}
                  </div>
                ))}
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
                  disabled={isSaving}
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
                      ? "Update Machine"
                      : "Save Machine"}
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