"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Search, ChevronDown } from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { STATUS_COLORS } from "@/utils/statusStyles";

export interface ComboMachine {
  sl_no: number;
  id: string;
  displayName?: string;
  machineName?: string;
  status: string;
}

interface Props {
  machines: ComboMachine[];
  selectedSlNo: number;
  onSelect: (slNo: number) => void;
}

const statusDot: Record<string, string> = STATUS_COLORS;

const labelOf = (m: ComboMachine) => {
  const title =
    m.displayName && m.machineName && m.displayName !== m.machineName
      ? `${m.displayName} (${m.machineName})`
      : m.displayName || m.machineName || `SL #${m.sl_no}`;
  return `${m.id} – ${title}`;
};

/** One searchable dropdown: click to open the full list, type to filter. */
export default function MachineCombobox({ machines, selectedSlNo, onSelect }: Props) {
  const { fonts, colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hi, setHi] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selected = machines.find((m) => m.sl_no === selectedSlNo);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return machines;
    return machines.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        (m.displayName || "").toLowerCase().includes(q) ||
        (m.machineName || "").toLowerCase().includes(q) ||
        String(m.sl_no).includes(q)
    );
  }, [query, machines]);

  // Close on outside click
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  useEffect(() => setHi(0), [query, open]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.children[hi] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [hi, open]);

  const choose = (m: ComboMachine) => {
    onSelect(m.sl_no);
    setOpen(false);
    setQuery("");
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setHi((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHi((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && open && filtered[hi]) {
      e.preventDefault();
      choose(filtered[hi]);
    } else if (e.key === "Escape") {
      setOpen(false);
      setQuery("");
    }
  };

  return (
    <div ref={wrapRef} className="relative w-full sm:w-80">
      <Search
        style={{ color: colors.textMuted }}
        className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
      />
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls="machine-combobox-list"
        value={open ? query : selected ? labelOf(selected) : ""}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        placeholder={selected ? labelOf(selected) : "Search Tag, Name, SL No..."}
        style={{
          backgroundColor: colors.bgPrimary,
          borderColor: colors.border,
          color: colors.textPrimary,
          fontSize: fonts.xs,
        }}
        className="w-full pl-9 pr-9 py-2 rounded-xl border font-bold outline-none cursor-pointer focus:ring-2 focus:ring-cyan-500/40"
      />
      <ChevronDown
        style={{ color: colors.textMuted }}
        className={`h-4 w-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none transition-transform ${
          open ? "rotate-180" : ""
        }`}
      />

      {open && (
        <ul
          id="machine-combobox-list"
          ref={listRef}
          role="listbox"
          style={{
            backgroundColor: colors.bgCard,
            borderColor: colors.border,
          }}
          className="absolute z-40 mt-1.5 w-full max-h-72 overflow-y-auto rounded-xl border shadow-xl py-1"
        >
          {filtered.length === 0 ? (
            <li
              style={{ fontSize: fonts.xs, color: colors.textMuted }}
              className="px-3.5 py-3 text-center"
            >
              No matching machine in Master Table
            </li>
          ) : (
            filtered.map((m, i) => (
              <li
                key={m.sl_no}
                role="option"
                aria-selected={m.sl_no === selectedSlNo}
                onMouseEnter={() => setHi(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(m);
                }}
                style={{
                  fontSize: fonts.xs,
                  color: colors.textPrimary,
                  backgroundColor:
                    i === hi ? colors.bgPrimary : "transparent",
                }}
                className="px-3.5 py-2 flex items-center justify-between gap-3 cursor-pointer"
              >
                <span
                  className={`truncate ${
                    m.sl_no === selectedSlNo ? "font-extrabold" : "font-semibold"
                  }`}
                >
                  {labelOf(m)}
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span
                    style={{ backgroundColor: statusDot[m.status] || "#94a3b8" }}
                    className="h-2 w-2 rounded-full"
                  />
                  <span style={{ color: colors.textMuted }}>{m.status}</span>
                </span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}