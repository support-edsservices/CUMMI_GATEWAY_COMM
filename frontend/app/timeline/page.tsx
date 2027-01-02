"use client";

import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import {
  Layers,
  Search,
  RefreshCw,
  Download,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  AlertTriangle,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";
import FilterMenuButton, { filterMenuClass } from "@/components/FilterMenuButton";
import { formatDuration } from "@/utils/machineFormat";

type MachineState = "Running" | "Idle" | "Stopped" | "Disconnected";

interface MachineOption {
  machine_id: number;
  tag_no: number | null;
  name: string;
  prefix: string;
}

interface ShiftWindow {
  shift_type: number;
  name: string;
  start_dt: string; // YYYY-MM-DDTHH:MM
  end_dt: string;   // YYYY-MM-DDTHH:MM
}

interface TimelineSegment {
  state: MachineState;
  start: string;
  end: string;
  duration_s: number;
}

interface MachineTimeline {
  machine_id: number;
  name: string;
  prefix: string;
  error?: string;
  segments: TimelineSegment[];
  summary_s: Record<MachineState, number>;
}

/** A segment with its start / end already converted to milliseconds (parsed once, not on every mouse move). */
interface ParsedSegment {
  seg: TimelineSegment;
  startMs: number;
  endMs: number;
}

interface ParsedTimeline {
  machine: MachineTimeline;
  segs: ParsedSegment[];
}

const STATE_CONFIG: Record<
  MachineState,
  { label: string; color: string; bgBadge: string; textBadge: string }
> = {
  Running: {
    label: "Running",
    color: "#10b981",
    bgBadge: "rgba(16, 185, 129, 0.15)",
    textBadge: "#34d399",
  },
  Idle: {
    label: "Idle",
    color: "#f59e0b",
    bgBadge: "rgba(245, 158, 11, 0.15)",
    textBadge: "#fbbf24",
  },
  Stopped: {
    label: "Stopped",
    color: "#ef4444",
    bgBadge: "rgba(239, 68, 68, 0.15)",
    textBadge: "#f87171",
  },
  Disconnected: {
    label: "Disconnected",
    color: "#475569",
    bgBadge: "rgba(71, 85, 105, 0.25)",
    textBadge: "#94a3b8",
  },
};

const ALL_STATES: MachineState[] = ["Running", "Idle", "Stopped", "Disconnected"];

// The user can have at most this many machines selected (and plotted) at a time
const MAX_MACHINES = 5;

const API = `${BASE_URL}/api/machine-timeline`;
const pad2 = (n: number) => String(n).padStart(2, "0");

const toLocalInputStr = (d: Date) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}`;

const parseTs = (str: string) => new Date(str.replace(" ", "T")).getTime();

const formatAxisTick = (ms: number) => {
  const d = new Date(ms);
  return {
    time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
    date: `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`,
  };
};

/** 31 Dec, 06:00 */
const formatStamp = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

const formatFullStamp = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
};

export default function MachineTimelinePage() {
  const { fonts, colors } = useTheme();
  const { accessToken } = useAuth();

  // Machines & selection
  const [machines, setMachines] = useState<MachineOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [multiSelect, setMultiSelect] = useState<boolean>(true);
  const [machineSearch, setMachineSearch] = useState<string>("");
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);

  // Shifts & Date/Time range
  const [shiftWindows, setShiftWindows] = useState<ShiftWindow[]>([]);
  const [activeShiftType, setActiveShiftType] = useState<number | null>(1);
  const [fromDt, setFromDt] = useState<string>(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return toLocalInputStr(d);
  });
  const [toDt, setToDt] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(0, 0, 0, 0);
    return toLocalInputStr(d);
  });

  // Refs to hold the latest filter values so changing dates/machines never triggers auto-fetches
  const latestFiltersRef = useRef({ selectedIds, fromDt, toDt });
  latestFiltersRef.current = { selectedIds, fromDt, toDt };

  // Timeline API data
  const [timelines, setTimelines] = useState<MachineTimeline[]>([]);
  const [fullStartMs, setFullStartMs] = useState<number>(() => parseTs(fromDt));
  const [fullEndMs, setFullEndMs] = useState<number>(() => parseTs(toDt));
  const [isMenuOpen, setIsMenuOpen] = useState(false); // phones and tablets: are the selections shown?
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Zoom & Pan state [viewStartMs, viewEndMs]
  const [viewRange, setViewRange] = useState<[number, number]>([
    parseTs(fromDt),
    parseTs(toDt),
  ]);
  const isDraggingRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartRangeRef = useRef<[number, number]>([0, 0]);
  const trackContainerRef = useRef<HTMLDivElement | null>(null);

  // Tooltip: React state holds only WHAT is shown (changes only when the hovered segment changes).
  // WHERE it is shown is moved directly on the element, so a still / slowly moving mouse
  // never triggers a re-render loop.
  const [hoverInfo, setHoverInfo] = useState<{
    machineName: string;
    segment: TimelineSegment;
  } | null>(null);
  const hoverKeyRef = useRef<string | null>(null);
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const authHeaders = useCallback((): HeadersInit => {
    const token =
      accessToken ||
      (typeof window !== "undefined" ? localStorage.getItem("access_token") : null);
    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, [accessToken]);

  // Fetch timeline segments from /api/machine-timeline/segments
  const fetchTimeline = useCallback(
    async (idsToFetch?: number[], customStart?: string, customEnd?: string) => {
      const {
        selectedIds: currentIds,
        fromDt: currentFrom,
        toDt: currentTo,
      } = latestFiltersRef.current;

      // never request more than MAX_MACHINES machines at once
      const targetIds = (idsToFetch ?? currentIds).slice(0, MAX_MACHINES);
      const startStr = customStart ?? currentFrom;
      const endStr = customEnd ?? currentTo;

      if (targetIds.length === 0) {
        setTimelines([]);
        return;
      }

      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(`${API}/segments`, {
          method: "POST",
          headers: authHeaders(),
          credentials: "include",
          body: JSON.stringify({
            machine_ids: targetIds,
            start_dt: startStr,
            end_dt: endStr,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.detail || "Failed to fetch timeline data.");
        }
        const sMs = parseTs(data.start_dt);
        const eMs = parseTs(data.end_dt);
        setFullStartMs(sMs);
        setFullEndMs(eMs);
        setViewRange([sMs, eMs]);
        setTimelines(data.machines || []);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Error loading timeline.");
      } finally {
        setIsLoading(false);
      }
    },
    [authHeaders]
  );

  // Initial load ONLY: Machines + Shift windows for today + first timeline fetch
  const didInitialFetch = useRef(false);
  useEffect(() => {
    if (didInitialFetch.current) return;
    didInitialFetch.current = true;

    const init = async () => {
      try {
        const today = new Date().toLocaleDateString("en-CA");
        const [mRes, sRes] = await Promise.all([
          fetch(`${API}/machines`, { headers: authHeaders(), credentials: "include" }),
          fetch(`${API}/shift-windows?date=${today}`, {
            headers: authHeaders(),
            credentials: "include",
          }),
        ]);
        const mData = await mRes.json();
        const list: MachineOption[] = mData.machines || [];
        const defaultIds = list.slice(0, MAX_MACHINES).map((m) => m.machine_id);
        setMachines(list);
        setSelectedIds(defaultIds);

        let initialStart = latestFiltersRef.current.fromDt;
        let initialEnd = latestFiltersRef.current.toDt;

        if (sRes.ok) {
          const sData = await sRes.json();
          const shifts: ShiftWindow[] = sData.shifts || [];
          setShiftWindows(shifts);
          const dayOverall = shifts.find((s) => s.shift_type === 1) || shifts[0];
          if (dayOverall) {
            setActiveShiftType(dayOverall.shift_type);
            setFromDt(dayOverall.start_dt);
            setToDt(dayOverall.end_dt);
            initialStart = dayOverall.start_dt;
            initialEnd = dayOverall.end_dt;
          }
        }

        // Perform the automatic fetch ONLY on the very first load
        if (defaultIds.length > 0) {
          await fetchTimeline(defaultIds, initialStart, initialEnd);
        }
      } catch (e) {
        setErrorMsg(e instanceof Error ? e.message : "Failed to initialize timeline.");
      }
    };
    init();
  }, [authHeaders, fetchTimeline]);

  // Shift tab click handler (updates From/To inputs; user clicks Submit to fetch)
  const handleSelectShift = async (shift: ShiftWindow) => {
    setActiveShiftType(shift.shift_type);
    const baseDate = fromDt ? fromDt.slice(0, 10) : new Date().toLocaleDateString("en-CA");
    try {
      const res = await fetch(`${API}/shift-windows?date=${baseDate}`, {
        headers: authHeaders(),
        credentials: "include",
      });
      if (res.ok) {
        const data = await res.json();
        const found = (data.shifts || []).find(
          (s: ShiftWindow) => s.shift_type === shift.shift_type
        );
        if (found) {
          setFromDt(found.start_dt);
          setToDt(found.end_dt);
          return;
        }
      }
    } catch {
      // fallback to cached shift times
    }
    setFromDt(shift.start_dt);
    setToDt(shift.end_dt);
  };

  // Machine selection helpers
  const toggleMachine = (id: number) => {
    if (!multiSelect) {
      setSelectedIds([id]);
      fetchTimeline([id]);
      return;
    }
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= MAX_MACHINES) return prev; // limit reached - ignore the extra machine
      return [...prev, id];
    });
  };

  const filteredMachines = useMemo(() => {
    const q = machineSearch.trim().toLowerCase();
    if (!q) return machines;
    return machines.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.prefix.toLowerCase().includes(q) ||
        String(m.machine_id).includes(q)
    );
  }, [machines, machineSearch]);

  // Segment times converted to milliseconds ONCE per data load
  const parsedTimelines = useMemo<ParsedTimeline[]>(
    () =>
      timelines.map((machine) => ({
        machine,
        segs: machine.segments.map((seg) => ({
          seg,
          startMs: parseTs(seg.start),
          endMs: parseTs(seg.end),
        })),
      })),
    [timelines]
  );

  // Zoom & Pan math
  const fullSpanMs = Math.max(fullEndMs - fullStartMs, 60_000);
  const [viewStartMs, viewEndMs] = viewRange;
  const viewSpanMs = Math.max(viewEndMs - viewStartMs, 60_000);
  const zoomPercent = Math.round((fullSpanMs / viewSpanMs) * 100);

  const clampRange = useCallback(
    (start: number, end: number): [number, number] => {
      const minSpan = 60_000; // 1 minute minimum zoom
      const span = Math.min(Math.max(end - start, minSpan), fullSpanMs);
      let s = start;
      let e = s + span;
      if (s < fullStartMs) {
        s = fullStartMs;
        e = s + span;
      }
      if (e > fullEndMs) {
        e = fullEndMs;
        s = Math.max(fullStartMs, e - span);
      }
      return [s, e];
    },
    [fullStartMs, fullEndMs, fullSpanMs]
  );

  const clearHover = useCallback(() => {
    hoverKeyRef.current = null;
    setHoverInfo(null);
  }, []);

  const applyZoomFactor = (factor: number, centerRatio = 0.5) => {
    const centerMs = viewStartMs + viewSpanMs * centerRatio;
    const newSpan = viewSpanMs * factor;
    const newStart = centerMs - newSpan * centerRatio;
    setViewRange(clampRange(newStart, newStart + newSpan));
  };

  const resetZoom = () => setViewRange([fullStartMs, fullEndMs]);

  // Mouse wheel zoom. It is attached as a NON-passive native listener: React's onWheel is passive,
  // so preventDefault() was ignored and the page scrolled up/down while zooming (that looks like shaking).
  const zoomRef = useRef(applyZoomFactor);
  zoomRef.current = applyZoomFactor;
  const hasTracks = timelines.length > 0;

  useEffect(() => {
    const el = trackContainerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const ratio = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
      clearHover();
      zoomRef.current(e.deltaY < 0 ? 0.75 : 1.33, ratio);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [hasTracks, clearHover]);

  // A drag must always end, even when the button is released outside the track area
  useEffect(() => {
    const onUp = () => {
      isDraggingRef.current = false;
    };
    window.addEventListener("mouseup", onUp);
    return () => window.removeEventListener("mouseup", onUp);
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    isDraggingRef.current = true;
    dragStartXRef.current = e.clientX;
    dragStartRangeRef.current = [viewStartMs, viewEndMs];
    clearHover();
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || !trackContainerRef.current) return;
    const width = trackContainerRef.current.getBoundingClientRect().width || 1;
    const dx = e.clientX - dragStartXRef.current;
    const shiftMs = -(dx / width) * viewSpanMs;
    const [origS, origE] = dragStartRangeRef.current;
    setViewRange(clampRange(origS + shiftMs, origE + shiftMs));
  };

  const stopDragging = () => {
    isDraggingRef.current = false;
  };

  // ---- Tooltip positioning (no React state involved) ----
  const positionTooltip = useCallback(() => {
    rafRef.current = null;
    const el = tooltipRef.current;
    if (!el) return;
    const { x, y } = pointerRef.current;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // right of the pointer, flips to the left near the right edge
    let left = x + 16;
    if (left + w > vw - 8) left = x - 16 - w;
    // above the pointer, flips below near the top edge
    let top = y - h - 12;
    if (top < 8) top = y + 20;

    left = Math.max(8, left);
    top = Math.min(Math.max(8, top), vh - h - 8);
    el.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  }, []);

  const schedulePositionTooltip = useCallback(() => {
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(positionTooltip);
    }
  }, [positionTooltip]);

  // When the tooltip content changes (new segment) re-position it before the browser paints
  useLayoutEffect(() => {
    if (hoverInfo) positionTooltip();
  }, [hoverInfo, positionTooltip]);

  // Hover is decided from the pointer's TIME position inside a lane (not from tiny bar elements),
  // so there are no enter/leave flickers on bar edges, sub-pixel segments or the gap under a bar.
  const handleLaneMove = (e: React.MouseEvent<HTMLDivElement>, parsed: ParsedTimeline) => {
    pointerRef.current = { x: e.clientX, y: e.clientY };
    if (isDraggingRef.current) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / (rect.width || 1);
    const t = viewStartMs + ratio * viewSpanMs;

    const hit = parsed.segs.find((p) => p.startMs <= t && t < p.endMs) || null;
    const key = hit ? `${parsed.machine.machine_id}|${hit.seg.start}|${hit.seg.end}` : null;

    if (key !== hoverKeyRef.current) {
      hoverKeyRef.current = key;
      setHoverInfo(hit ? { machineName: parsed.machine.name, segment: hit.seg } : null);
    }
    schedulePositionTooltip();
  };

  // X-Axis ticks (9 evenly spaced timestamps)
  const axisTicks = useMemo(() => {
    const count = 9;
    const ticks: { posPct: number; time: string; date: string }[] = [];
    for (let i = 0; i <= count; i++) {
      const ratio = i / count;
      const ms = viewStartMs + viewSpanMs * ratio;
      const formatted = formatAxisTick(ms);
      ticks.push({ posPct: ratio * 100, ...formatted });
    }
    return ticks;
  }, [viewStartMs, viewSpanMs]);

  // Export CSV
  const handleExport = () => {
    if (timelines.length === 0) return;
    const headers = [
      "Machine ID",
      "Machine Name",
      "Status",
      "Start Time",
      "End Time",
      "Duration (s)",
    ];
    const rows: string[] = [];
    for (const m of timelines) {
      for (const seg of m.segments) {
        rows.push(
          [
            m.machine_id,
            `"${m.name.replace(/"/g, '""')}"`,
            seg.state,
            seg.start,
            seg.end,
            seg.duration_s,
          ].join(",")
        );
      }
    }
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `machine-status-timeline_${fromDt.replace(/[:T]/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const inputStyle: React.CSSProperties = {
    backgroundColor: colors.bgPrimary,
    borderColor: colors.border,
    color: colors.textPrimary,
    fontSize: fonts.xs,
  };

  const activeShiftList: ShiftWindow[] =
    shiftWindows.length > 0
      ? shiftWindows
      : [
          { shift_type: 1, name: "Day Overall", start_dt: fromDt, end_dt: toDt },
          { shift_type: 2, name: "General Shift", start_dt: fromDt, end_dt: toDt },
          { shift_type: 3, name: "Shift 1", start_dt: fromDt, end_dt: toDt },
          { shift_type: 4, name: "Shift 2", start_dt: fromDt, end_dt: toDt },
          { shift_type: 5, name: "Shift 3", start_dt: fromDt, end_dt: toDt },
        ];

  // True once MAX_MACHINES are ticked - every other checkbox is then disabled
  const atLimit = selectedIds.length >= MAX_MACHINES;

  return (
    <div className="w-full space-y-3">
      {/* TOP FILTER & SHIFT HEADER BAR */}
      <div
        style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
        className="border rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        {/* Title */}
        <div className="flex items-center gap-2.5">
          <div
            style={{ backgroundColor: `${colors.accent}20`, color: colors.accent }}
            className="p-2 rounded-xl"
          >
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <h1
              style={{ fontSize: fonts.lg, color: colors.textPrimary }}
              className="font-extrabold leading-tight"
            >
              Machine Status Timeline
            </h1>
          </div>
        </div>

        <FilterMenuButton
          isOpen={isMenuOpen}
          onToggle={() => setIsMenuOpen((open) => !open)}
          summary={`${formatStamp(fullStartMs)} – ${formatStamp(fullEndMs)}`}
        />

        {/* Shifts Tabs */}
        <div
          style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border }}
          className={`inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border ${filterMenuClass(isMenuOpen)}`}
        >
          <span
            style={{ fontSize: fonts.xs, color: colors.textMuted }}
            className="px-2 font-bold"
          >
            Shifts:
          </span>
          {activeShiftList.map((s) => {
            const active = activeShiftType === s.shift_type;
            return (
              <button
                key={s.shift_type}
                onClick={() => handleSelectShift(s)}
                style={{
                  backgroundColor: active ? colors.accent : "transparent",
                  color: active ? "#ffffff" : colors.textSecondary,
                  fontSize: fonts.xs,
                }}
                className="px-2.5 py-1.5 rounded-lg font-bold transition cursor-pointer"
              >
                {s.name}
              </button>
            );
          })}
        </div>

        {/* From / To Datetime + Submit + Export */}
        <div className={`flex flex-wrap items-center gap-2 ${filterMenuClass(isMenuOpen)}`}>
          <div className="flex items-center gap-1.5">
            <span style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-bold">
              From:
            </span>
            <input
              type="datetime-local"
              value={fromDt}
              onChange={(e) => {
                setActiveShiftType(null);
                setFromDt(e.target.value);
              }}
              style={inputStyle}
              className="px-2.5 py-1.5 rounded-xl border outline-none font-semibold"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <span style={{ fontSize: fonts.xs, color: colors.textMuted }} className="font-bold">
              To:
            </span>
            <input
              type="datetime-local"
              value={toDt}
              onChange={(e) => {
                setActiveShiftType(null);
                setToDt(e.target.value);
              }}
              style={inputStyle}
              className="px-2.5 py-1.5 rounded-xl border outline-none font-semibold"
            />
          </div>

          <button
            onClick={() => {
              setIsMenuOpen(false);
              fetchTimeline();
            }}
            disabled={isLoading}
            style={{
              backgroundColor: colors.accent,
              color: "#ffffff",
              fontSize: fonts.xs,
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold hover:opacity-90 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span>Submit</span>
          </button>

          <button
            onClick={handleExport}
            disabled={timelines.length === 0}
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
              color: colors.textPrimary,
              fontSize: fonts.xs,
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border font-bold hover:opacity-80 cursor-pointer disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span style={{ fontSize: fonts.xs }} className="font-semibold">
            {errorMsg}
          </span>
        </div>
      )}

      {/* MAIN SPLIT WORKSPACE: LEFT MACHINE SIDEBAR + RIGHT TIMELINE CANVAS */}
      <div className="flex flex-col lg:flex-row gap-2.5 items-stretch w-full">
        {/* LEFT SIDEBAR: MACHINE CHECKBOX LIST */}
        {sidebarOpen && (
          <aside
            style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
            className={`w-full lg:w-[225px] shrink-0 border rounded-2xl p-2.5 flex flex-col gap-2.5 max-h-[760px] ${filterMenuClass(isMenuOpen)}`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span
                  style={{ fontSize: fonts.xs, color: colors.textPrimary }}
                  className="font-extrabold uppercase tracking-wider"
                >
                  MACHINES
                </span>
                <span
                  style={{
                    backgroundColor: `${colors.accent}20`,
                    color: colors.accent,
                    fontSize: "10px",
                  }}
                  className="px-1.5 py-0.5 rounded-full font-extrabold"
                  title={`At most ${MAX_MACHINES} machines can be selected`}
                >
                  {selectedIds.length}/{MAX_MACHINES}
                </span>
              </div>
              <button
                onClick={() => setSidebarOpen(false)}
                style={{ color: colors.textMuted }}
                className="p-1 rounded-lg hover:opacity-80 cursor-pointer"
                title="Collapse sidebar"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search
                style={{ color: colors.textMuted }}
                className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2"
              />
              <input
                type="text"
                value={machineSearch}
                onChange={(e) => setMachineSearch(e.target.value)}
                placeholder="Search machines..."
                style={inputStyle}
                className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border outline-none"
              />
            </div>

            {/* Multi-select mode + First 5 | Reset */}
            <div className="flex items-center justify-between px-0.5">
              <label
                style={{ fontSize: "11px", color: colors.textSecondary }}
                className="inline-flex items-center gap-1.5 font-semibold cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={multiSelect}
                  onChange={(e) => setMultiSelect(e.target.checked)}
                  className="rounded accent-blue-500 cursor-pointer"
                />
                <span>Multi-select</span>
              </label>

              <div className="flex items-center gap-1.5" style={{ fontSize: "11px" }}>
                <button
                  onClick={() =>
                    setSelectedIds(machines.slice(0, MAX_MACHINES).map((m) => m.machine_id))
                  }
                  style={{ color: colors.accent }}
                  className="font-bold hover:underline cursor-pointer"
                >
                  First {MAX_MACHINES}
                </button>
                <span style={{ color: colors.textMuted }}>|</span>
                <button
                  onClick={() => setSelectedIds([])}
                  style={{ color: colors.textMuted }}
                  className="font-bold hover:underline cursor-pointer"
                >
                  Reset
                </button>
              </div>
            </div>

            {/* Limit reached notice */}
            {multiSelect && atLimit && (
              <p
                style={{ fontSize: "11px" }}
                className="px-2 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400 font-semibold"
              >
                Maximum {MAX_MACHINES} machines at a time. Untick one to pick another.
              </p>
            )}

            {/* Scrollable Machine List */}
            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
              {filteredMachines.map((m) => {
                const checked = selectedIds.includes(m.machine_id);
                const blocked = !checked && multiSelect && atLimit;
                return (
                  <label
                    key={m.machine_id}
                    title={blocked ? `Maximum ${MAX_MACHINES} machines at a time` : undefined}
                    style={{
                      backgroundColor: checked ? `${colors.accent}18` : colors.bgPrimary,
                      borderColor: checked ? colors.accent : colors.border,
                    }}
                    className={`flex items-center justify-between px-2.5 py-2 rounded-xl border transition-colors ${
                      blocked ? "cursor-not-allowed opacity-40" : "cursor-pointer"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={blocked}
                        onChange={() => toggleMachine(m.machine_id)}
                        className="rounded accent-blue-500 cursor-pointer shrink-0"
                      />
                      <span
                        style={{
                          fontSize: fonts.xs,
                          color: checked ? colors.accent : colors.textPrimary,
                        }}
                        className="font-extrabold truncate"
                      >
                        {m.name || `Machine ${m.machine_id}`}
                      </span>
                    </div>
                    <span
                      style={{ fontSize: "10px", color: colors.textMuted }}
                      className="font-semibold ml-1 shrink-0"
                    >
                      {m.prefix}
                    </span>
                  </label>
                );
              })}
            </div>
          </aside>
        )}

        {/* RIGHT TIMELINE GRAPH PANEL */}
        <section
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="flex-1 min-w-0 w-full border rounded-2xl p-3.5 flex flex-col justify-between gap-3"
        >
          {/* Graph Header: Title + Status Legend + Zoom Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              {!sidebarOpen && (
                <button
                  onClick={() => setSidebarOpen(true)}
                  style={{
                    backgroundColor: colors.bgPrimary,
                    borderColor: colors.border,
                    color: colors.textPrimary,
                  }}
                  className="p-1.5 rounded-xl border cursor-pointer"
                  title="Show machine list"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </button>
              )}
              <span
                style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                className="font-extrabold uppercase tracking-wide"
              >
                MACHINE STATUS TIMELINE
              </span>
              <span
                style={{
                  backgroundColor: `${colors.accent}20`,
                  color: colors.accent,
                  fontSize: "11px",
                }}
                className="px-2.5 py-0.5 rounded-full font-extrabold"
              >
                {timelines.length} Machines Active
              </span>
            </div>

            {/* 4 Status Color Pills */}
            <div className="flex flex-wrap items-center gap-2">
              {ALL_STATES.map((st) => (
                <span
                  key={st}
                  style={{
                    backgroundColor: STATE_CONFIG[st].bgBadge,
                    color: STATE_CONFIG[st].textBadge,
                    fontSize: "11px",
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-extrabold"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{ backgroundColor: STATE_CONFIG[st].color }}
                  />
                  {STATE_CONFIG[st].label}
                </span>
              ))}
            </div>

            {/* Zoom Buttons */}
            <div className="flex items-center gap-1.5">
              <span style={{ fontSize: "11px", color: colors.textMuted }} className="ml-1 font-bold">
                Zoom:
              </span>
              <button
                onClick={() => applyZoomFactor(1.33)}
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                }}
                className="p-1.5 rounded-lg border hover:opacity-80 cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span
                style={{ fontSize: "11px", color: colors.accent }}
                className="font-extrabold min-w-[42px] text-center"
              >
                {zoomPercent}%
              </span>
              <button
                onClick={() => applyZoomFactor(0.75)}
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                }}
                className="p-1.5 rounded-lg border hover:opacity-80 cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={resetZoom}
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                }}
                className="p-1.5 rounded-lg border hover:opacity-80 cursor-pointer"
                title="Reset Zoom"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* TIMELINE CANVAS */}
          <div
            style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border }}
            className="w-full border rounded-xl px-3 py-4 overflow-hidden relative"
          >
            {/* Axis Top Labels */}
            <div className="flex items-center justify-between mb-3">
              <span
                style={{ fontSize: "11px", color: colors.textMuted }}
                className="font-extrabold uppercase tracking-wider"
              >
                MACHINE NAME (Y)
              </span>
              <span
                style={{ fontSize: "11px", color: colors.textMuted }}
                className="font-extrabold uppercase tracking-wider"
              >
                TIME (X)
              </span>
            </div>

            {isLoading && timelines.length === 0 ? (
              <div
                style={{ fontSize: fonts.sm, color: colors.textMuted }}
                className="py-20 text-center"
              >
                Loading machine timeline history...
              </div>
            ) : timelines.length === 0 ? (
              <div
                style={{ fontSize: fonts.sm, color: colors.textMuted }}
                className="py-20 text-center border border-dashed rounded-xl"
              >
                Select up to {MAX_MACHINES} machines from the left panel and click Submit.
              </div>
            ) : (
              <div className="flex w-full">
                {/* Y-Axis Machine Name Column */}
                <div className="w-[115px] sm:w-[130px] shrink-0 pr-2.5 flex flex-col justify-between">
                  <div className="space-y-4 py-2">
                    {timelines.map((m) => (
                      <div
                        key={m.machine_id}
                        className="h-14 flex flex-col justify-center"
                        title={m.name}
                      >
                        <span
                          style={{ fontSize: fonts.xs, color: colors.textPrimary }}
                          className="font-extrabold truncate"
                        >
                          {m.name || `Machine ${m.machine_id}`}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="h-9" />
                </div>

                {/* Interactive Zoom/Pan Timeline Tracks Area (wheel zoom is attached natively, see effect above) */}
                <div
                  ref={trackContainerRef}
                  onMouseDown={handleMouseDown}
                  onMouseMove={handleMouseMove}
                  onMouseUp={stopDragging}
                  onMouseLeave={() => {
                    stopDragging();
                    clearHover();
                  }}
                  onDoubleClick={() => applyZoomFactor(0.5, 0.5)}
                  className="flex-1 min-w-0 w-full relative cursor-grab active:cursor-grabbing select-none"
                >
                  {/* Vertical Grid Lines */}
                  <div className="absolute inset-0 bottom-9 pointer-events-none">
                    {axisTicks.map((t, idx) => (
                      <div
                        key={idx}
                        style={{
                          left: `${t.posPct}%`,
                          borderColor: colors.border,
                        }}
                        className="absolute top-0 bottom-0 border-l border-dashed opacity-60"
                      />
                    ))}
                  </div>

                  {/* Machine Horizontal Swimlanes */}
                  <div className="space-y-4 py-2 relative z-10 w-full">
                    {parsedTimelines.map((parsed) => (
                      <div
                        key={parsed.machine.machine_id}
                        onMouseMove={(e) => handleLaneMove(e, parsed)}
                        onMouseLeave={clearHover}
                        className="h-14 w-full relative flex items-center"
                      >
                        {/* Baseline dashed track */}
                        <div
                          style={{ borderColor: colors.border }}
                          className="w-full border-b border-dashed absolute inset-x-0 pointer-events-none"
                        />

                        {/* Timeline Status Bars (plain visuals: hover is handled by the lane above) */}
                        <div className="w-full h-11 relative rounded-md overflow-hidden bg-slate-800/30 pointer-events-none">
                          {parsed.segs.map((p, i) => {
                            if (p.endMs <= viewStartMs || p.startMs >= viewEndMs) return null;

                            const clampedStart = Math.max(p.startMs, viewStartMs);
                            const clampedEnd = Math.min(p.endMs, viewEndMs);
                            const leftPct = ((clampedStart - viewStartMs) / viewSpanMs) * 100;
                            const widthPct = Math.max(
                              ((clampedEnd - clampedStart) / viewSpanMs) * 100,
                              0.15
                            );

                            return (
                              <div
                                key={i}
                                style={{
                                  left: `${leftPct}%`,
                                  width: `${widthPct}%`,
                                  backgroundColor: STATE_CONFIG[p.seg.state].color,
                                }}
                                className="absolute top-0 bottom-0"
                              />
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* X-Axis Timestamp Labels */}
                  <div
                    style={{ borderColor: colors.border }}
                    className="h-9 border-t relative mt-1 w-full"
                  >
                    {axisTicks.map((t, idx) => (
                      <div
                        key={idx}
                        style={{ left: `${t.posPct}%` }}
                        className="absolute top-1.5 -translate-x-1/2 text-center leading-tight pointer-events-none"
                      >
                        <div
                          style={{ fontSize: "10px", color: colors.textPrimary }}
                          className="font-bold"
                        >
                          {t.time}
                        </div>
                        <div style={{ fontSize: "9px", color: colors.textMuted }}>
                          {t.date}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* BOTTOM RANGE SCRUBBER BAR */}
          <div className="space-y-1">
            <div
              style={{ fontSize: "11px", color: colors.textMuted }}
              className="flex flex-wrap items-center justify-between gap-2 font-semibold"
            >
              <span>Full: {formatFullStamp(fullStartMs)}</span>
              <span style={{ color: colors.accent }} className="font-extrabold">
                Zoom Range: {formatFullStamp(viewStartMs)} &rarr; {formatFullStamp(viewEndMs)}
              </span>
              <span>{formatFullStamp(fullEndMs)}</span>
            </div>

            <div
              style={{ backgroundColor: colors.bgPrimary, borderColor: colors.border }}
              className="h-5 rounded-lg border relative overflow-hidden"
            >
              <div
                style={{
                  left: `${((viewStartMs - fullStartMs) / fullSpanMs) * 100}%`,
                  width: `${(viewSpanMs / fullSpanMs) * 100}%`,
                  backgroundColor: `${colors.accent}35`,
                  borderColor: colors.accent,
                }}
                className="absolute top-0 bottom-0 border-x-2"
              />
            </div>
          </div>
        </section>
      </div>

      {/* FLOATING SEGMENT HOVER TOOLTIP (moved with transform, never intercepts the mouse) */}
      {hoverInfo && (
        <div
          ref={tooltipRef}
          style={{
            position: "fixed",
            left: 0,
            top: 0,
            margin: 0,
            willChange: "transform",
            backgroundColor: colors.bgSecondary,
            borderColor: colors.border,
            color: colors.textPrimary,
          }}
          className="z-50 pointer-events-none border rounded-xl px-3.5 py-2.5 shadow-xl space-y-1 min-w-[230px]"
        >
          <div className="flex items-center justify-between gap-2">
            <span style={{ fontSize: fonts.xs }} className="font-extrabold">
              {hoverInfo.machineName}
            </span>
            <span
              style={{
                backgroundColor: STATE_CONFIG[hoverInfo.segment.state].bgBadge,
                color: STATE_CONFIG[hoverInfo.segment.state].textBadge,
                fontSize: "11px",
              }}
              className="px-2 py-0.5 rounded font-extrabold"
            >
              {hoverInfo.segment.state}
            </span>
          </div>
          <div style={{ fontSize: "11px", color: colors.textSecondary }}>
            <div>Start: {hoverInfo.segment.start}</div>
            <div>End: {hoverInfo.segment.end}</div>
            <div className="font-bold mt-0.5" style={{ color: colors.textPrimary }}>
              Duration: {formatDuration(Math.round(hoverInfo.segment.duration_s))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
