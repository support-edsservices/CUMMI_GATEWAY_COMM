"use client";

import React, { useState, useMemo, useEffect, useCallback, useRef } from "react";
import {
  Search,
  Activity,
  Sliders,
  Clock,
  CalendarClock,
  ShieldAlert,
  BellRing,
  Gauge,
  Box,
  Bell,
  ArrowRight,
  X,
  Crosshair,
  RefreshCw,
  AlertTriangle,
  Timer,
  BarChart3,
  Play,
  Pause,
  Wrench,
} from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import { BASE_URL } from "@/ENUM";
import {
  MachineRunState,
  STATUS_COLORS,
  getStatusStyle,
} from "@/utils/statusStyles";

export type { MachineRunState };

export interface MachineAlarm {
  alarmNumber: string;
  severity: "CRITICAL" | "WARNING" | "INFO";
  title: string;
  description: string;
  timestamp: string;
  timeShort: string;
}

/**
 * Optional: if your API returns today's status history for the machine,
 * send it as `statusTimeline` (ISO timestamps). `end: null` = still ongoing.
 * If it is not sent, the page builds the timeline from the live samples it
 * receives while the page is open.
 */
export interface StatusTimelineSegment {
  status: MachineRunState;
  start: string;
  end: string | null;
}

export interface InspectorMachine {
  sl_no: number;
  id: string;
  order_no: number;
  machineName: string;
  displayName: string;
  deviceName: string;
  ip_address: string;
  port_no: number;
  jsonFound: boolean;
  extractedAt: string | null;
  status: MachineRunState;
  runStatus: string;
  availability: string;
  controllerMode: string;
  program: string;
  spindleSpeed: number;
  maxSpindleSpeed: number;
  spindleLoad: number;
  rapidOverride: number;
  feedrateOverride: number;
  xAxisLoad: number;
  yAxisLoad: number;
  zAxisLoad: number;
  xPosition: number;
  yPosition: number;
  zPosition: number;
  machineRunTimeHrs: number;
  accumulatedTimeHrs: number;
  thisCycleSec: number;
  lastCycleSec: number;
  cycleRemainingSec: number;
  m30Counter: number;
  emergencyStop: string;
  machineCondition: string;
  todayTotalAlarms: number;
  alarms: MachineAlarm[];
  statusTimeline?: StatusTimelineSegment[];
}

type Lane = "Running" | "Idle" | "Stopped";

interface TimelineSeg {
  lane: Lane;
  start: number; // epoch ms
  end: number; // epoch ms
}

interface StatusSample {
  t: number;
  status: MachineRunState;
}

const POLL_INTERVAL_MS = 15000;
const DAY_MS = 24 * 60 * 60 * 1000;

const STATUS_DOT: Record<string, string> = STATUS_COLORS;

const LANES: Lane[] = ["Running", "Idle", "Stopped"];
const AXIS_TICKS = [0, 4, 8, 12, 16, 20, 24];

/* ------------------------------ helpers ------------------------------ */

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

// Maintenance is shown in the Stopped lane of the graph
const toLane = (s: MachineRunState): Lane =>
  s === "Running" ? "Running" : s === "Idle" ? "Idle" : "Stopped";

const fmtDuration = (ms: number) => {
  const totalMin = Math.round(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}h ${m.toString().padStart(2, "0")}m`;
};

const fmtClock = (ts: number) =>
  new Date(ts).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

function buildTimeline(
  machine: InspectorMachine,
  samples: StatusSample[],
  dayStart: number,
  now: number
): { segments: TimelineSeg[]; source: "server" | "session" } {
  const clip = (lane: Lane, start: number, end: number): TimelineSeg | null => {
    const s = Math.max(start, dayStart);
    const e = Math.min(end, now);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e - s < 1000) return null;
    return { lane, start: s, end: e };
  };

  // 1) Preferred: history supplied by the backend
  if (machine.statusTimeline && machine.statusTimeline.length > 0) {
    const segments = machine.statusTimeline
      .map((seg) =>
        clip(
          toLane(seg.status),
          Date.parse(seg.start),
          seg.end ? Date.parse(seg.end) : now
        )
      )
      .filter((s): s is TimelineSeg => s !== null)
      .sort((a, b) => a.start - b.start);
    return { segments, source: "server" };
  }

  // 2) Fallback: samples collected while this page has been open
  const raw: TimelineSeg[] = [];
  samples.forEach((smp, i) => {
    const next = samples[i + 1];
    // Do not stretch a sample across long gaps (tab hidden / offline)
    const maxEnd = smp.t + POLL_INTERVAL_MS * 2;
    const end = next ? Math.min(next.t, maxEnd) : Math.min(now, maxEnd);
    const seg = clip(toLane(smp.status), smp.t, end);
    if (seg) raw.push(seg);
  });

  const merged: TimelineSeg[] = [];
  raw.forEach((seg) => {
    const prev = merged[merged.length - 1];
    if (prev && prev.lane === seg.lane && seg.start - prev.end <= 1000) {
      prev.end = seg.end;
    } else {
      merged.push({ ...seg });
    }
  });
  return { segments: merged, source: "session" };
}

/* ------------------------------ component ------------------------------ */

export default function MachineWiseInspectorPage() {
  const { fonts, colors, mode } = useTheme();
  const { accessToken } = useAuth();

  const [machines, setMachines] = useState<InspectorMachine[]>([]);
  const [selectedSlNo, setSelectedSlNo] = useState<number | null>(null);
  const [activeMachineData, setActiveMachineData] =
    useState<InspectorMachine | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const [isAlarmsModalOpen, setIsAlarmsModalOpen] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isFirstLoad = useRef(true);
  // Per-machine log of status samples for today (used when the API sends no timeline)
  const sampleLogRef = useRef<Record<number, StatusSample[]>>({});

  // Close the search dropdown when clicking outside it
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (
        searchWrapRef.current &&
        !searchWrapRef.current.contains(e.target as Node)
      ) {
        setIsSearchOpen(false);
        setSearchQuery("");
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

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

  // 1. Load machine list configured in dbo.MachineMaster
  const fetchMachineList = useCallback(async () => {
    try {
      const res = await fetch(`${BASE_URL}/api/live/machine-inspector/machines`, {
        method: "GET",
        headers: authHeaders(),
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to fetch machine list.");
      }

      const list: InspectorMachine[] = data.machines || [];
      setMachines(list);
      setErrorMsg(null);

      setSelectedSlNo((prev) => {
        if (prev !== null && list.some((m) => m.sl_no === prev)) return prev;
        if (typeof window !== "undefined") {
          const qp = new URLSearchParams(window.location.search).get("sl_no");
          const parsedQp = qp ? Number(qp) : NaN;
          if (!Number.isNaN(parsedQp) && list.some((m) => m.sl_no === parsedQp)) {
            return parsedQp;
          }
        }
        return list.length > 0 ? list[0].sl_no : null;
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error loading machines."
      );
    } finally {
      if (isFirstLoad.current) {
        setIsLoading(false);
        isFirstLoad.current = false;
      }
    }
  }, [authHeaders]);

  // 2. Load individual selected machine telemetry by SL_NO
  const fetchSingleMachine = useCallback(
    async (slNo: number) => {
      setIsRefreshing(true);
      try {
        const res = await fetch(`${BASE_URL}/api/live/machine-inspector/${slNo}`, {
          method: "GET",
          headers: authHeaders(),
          credentials: "include",
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            data.detail || `Failed to fetch telemetry for SL_NO ${slNo}.`
          );
        }

        if (data.machine) {
          // Record this status sample (today only) for the run-status timeline
          const dayStart = startOfToday();
          const log = (sampleLogRef.current[slNo] ?? []).filter(
            (s) => s.t >= dayStart
          );
          log.push({ t: Date.now(), status: data.machine.status });
          sampleLogRef.current[slNo] = log.slice(-6000);

          setActiveMachineData(data.machine);
          setMachines((prev) =>
            prev.map((m) => (m.sl_no === slNo ? data.machine : m))
          );
          setLastSynced(new Date().toLocaleTimeString());
          setErrorMsg(null);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Error refreshing machine telemetry."
        );
      } finally {
        setIsRefreshing(false);
      }
    },
    [authHeaders]
  );

  useEffect(() => {
    fetchMachineList();
  }, [fetchMachineList]);

  useEffect(() => {
    if (selectedSlNo === null) return;
    fetchSingleMachine(selectedSlNo);

    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchSingleMachine(selectedSlNo);
      }
    }, POLL_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [selectedSlNo, fetchSingleMachine]);

  // Filter dropdown options strictly by Master Table columns (TAG_NO, DisplayName, MachineName, SL_NO)
  const filteredMachines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return machines;
    return machines.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        (m.displayName || "").toLowerCase().includes(q) ||
        (m.machineName || "").toLowerCase().includes(q) ||
        String(m.sl_no).includes(q)
    );
  }, [searchQuery, machines]);

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setIsSearchOpen(true);
  };

  const handleSelectFromSearch = (slNo: number) => {
    setSelectedSlNo(slNo);
    setSearchQuery("");
    setIsSearchOpen(false);
  };

  const activeMachine: InspectorMachine | null = useMemo(() => {
    if (
      activeMachineData &&
      (selectedSlNo === null || activeMachineData.sl_no === selectedSlNo)
    ) {
      return activeMachineData;
    }
    return (
      machines.find((m) => m.sl_no === selectedSlNo) ||
      filteredMachines[0] ||
      machines[0] ||
      null
    );
  }, [activeMachineData, selectedSlNo, machines, filteredMachines]);

  const alarmTableRows = useMemo(() => {
    if (!activeMachine) return [];
    const deviceName =
      activeMachine.displayName ||
      activeMachine.machineName ||
      activeMachine.id;

    return activeMachine.alarms.map((a) => ({
      time: a.timeShort,
      machine: activeMachine.id,
      sl_no: activeMachine.sl_no,
      deviceName,
      alarm: a.title,
      status: a.severity === "INFO" ? ("Cleared" as const) : ("Active" as const),
      fullTimestamp: a.timestamp,
      alarmNumber: a.alarmNumber,
      description: a.description,
    }));
  }, [activeMachine]);

  // Today's run-status timeline (Running / Idle / Stopped)
  const timeline = useMemo(() => {
    if (!activeMachine) return null;

    const now = Date.now();
    const dayStart = startOfToday();
    const samples = sampleLogRef.current[activeMachine.sl_no] ?? [];
    const { segments, source } = buildTimeline(
      activeMachine,
      samples,
      dayStart,
      now
    );

    const totals: Record<Lane, number> = { Running: 0, Idle: 0, Stopped: 0 };
    segments.forEach((s) => {
      totals[s.lane] += s.end - s.start;
    });
    const trackedMs = totals.Running + totals.Idle + totals.Stopped;
    const nowPct = Math.min(100, Math.max(0, ((now - dayStart) / DAY_MS) * 100));

    return { segments, source, totals, trackedMs, nowPct, dayStart };
    // lastSynced changes on every successful poll, which refreshes "now"
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMachine, lastSynced]);

  if (isLoading && !activeMachine) {
    return (
      <div
        style={{ color: colors.textMuted, fontSize: fonts.base }}
        className="w-full p-12 text-center font-semibold"
      >
        Loading live machine telemetry...
      </div>
    );
  }

  if (!activeMachine || !timeline) {
    return (
      <div
        style={{ color: colors.textMuted, fontSize: fonts.base }}
        className="w-full p-12 text-center font-semibold"
      >
        No machines configured in Machine Master.
      </div>
    );
  }

  const masterDisplayLabel =
    activeMachine.displayName ||
    activeMachine.machineName ||
    activeMachine.deviceName ||
    activeMachine.id;

  const mtRunStatus = activeMachine.runStatus || "STOPPED";

  const statusStyle = getStatusStyle(activeMachine.status, mode);
  const statusIcon =
    activeMachine.status === "Running" ? (
      <Play className="h-3.5 w-3.5 fill-current shrink-0" />
    ) : activeMachine.status === "Idle" ? (
      <Pause className="h-3.5 w-3.5 fill-current shrink-0" />
    ) : activeMachine.status === "Stopped" ? (
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
    ) : (
      <Wrench className="h-3.5 w-3.5 shrink-0" />
    );

  // Spindle Gauge Arc Math (Semi-circle)
  const maxSpindle = activeMachine.maxSpindleSpeed || 12000;
  const spindleRatio = Math.min(
    1,
    Math.max(0, activeMachine.spindleSpeed / maxSpindle)
  );
  const spindlePct = Math.round(spindleRatio * 100);
  const radius = 84;
  const circumference = Math.PI * radius;
  const strokeDashoffset = circumference * (1 - spindleRatio);
  const needleAngle = -90 + spindleRatio * 180;

  // Cycle Time Details (Minutes)
  const thisCycleMin = Number((activeMachine.thisCycleSec / 60).toFixed(1));
  const lastCycleMin = Number((activeMachine.lastCycleSec / 60).toFixed(1));
  const remCycleMin = Number((activeMachine.cycleRemainingSec / 60).toFixed(1));
  const accCycleMin = Number(
    ((activeMachine.lastCycleSec + activeMachine.thisCycleSec) / 120).toFixed(1)
  );

  const cycleRows = [
    { label: "This Cycle", val: `${thisCycleMin} min`, color: "#06b6d4" },
    { label: "Last Cycle", val: `${lastCycleMin} min`, color: "#8b5cf6" },
    { label: "Remaining", val: `${remCycleMin} min`, color: "#f59e0b" },
    // { label: "Accumulated", val: `${accCycleMin} min`, color: "#10b981" },
  ];

  // Servo Axis Load & Override Bars
  const loadAndOverrideBars = [
    {
      label: "X_Axis_Load",
      value: activeMachine.xAxisLoad,
      max: 100,
      color: "#06b6d4",
    },
    {
      label: "Y_Axis_Load",
      value: activeMachine.yAxisLoad,
      max: 100,
      color: "#10b981",
    },
    {
      label: "Z_Axis_Load",
      value: activeMachine.zAxisLoad,
      max: 100,
      color: "#f59e0b",
    },
    {
      label: "RapidOverride",
      value: activeMachine.rapidOverride,
      max: 100,
      color: "#8b5cf6",
    },
    {
      label: "FeedrateOverride",
      value: activeMachine.feedrateOverride,
      max: 150,
      color: "#3b82f6",
    },
  ];

  // XYZ Live Position Coordinates
  const axisPositions = [
    {
      axis: "X_Axis_Position",
      short: "X",
      value: activeMachine.xPosition.toFixed(3),
      color: "#06b6d4",
    },
    {
      axis: "Y_Axis_Position",
      short: "Y",
      value: activeMachine.yPosition.toFixed(3),
      color: "#10b981",
    },
    {
      axis: "Z_Axis_Position",
      short: "Z",
      value: activeMachine.zPosition.toFixed(3),
      color: "#f59e0b",
    },
  ];

  const laneColor = (lane: Lane) => STATUS_DOT[lane];
  const currentLane = toLane(activeMachine.status);

  return (
    <div className="w-full space-y-2">
      {errorMsg && (
        <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span style={{ fontSize: fonts.xs }} className="font-semibold">
              {errorMsg}
            </span>
          </div>
          <button
            onClick={() => fetchSingleMachine(activeMachine.sl_no)}
            style={{ fontSize: fonts.xs }}
            className="px-3 py-1 rounded-lg bg-rose-500/20 font-bold hover:bg-rose-500/30 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {!activeMachine.jsonFound && (
        <div
          style={{ fontSize: fonts.xs }}
          className="px-4 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 font-semibold"
        >
          Live telemetry file not available for SL #{activeMachine.sl_no}.
          Showing offline defaults.
        </div>
      )}

      {/* =====================================================================
          ROW 1: COMPACT HEADER WITH SEARCH DROPDOWN ON RIGHT CORNER
      ===================================================================== */}
      <div
        style={{
          backgroundColor: colors.bgCard,
          borderColor: colors.border,
        }}
        className="border rounded-2xl px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5">
            <h1
              style={{ fontSize: fonts.xl, color: colors.textPrimary }}
              className="font-extrabold tracking-tight"
            >
              {activeMachine.id} – {masterDisplayLabel}
            </h1>
            <span
              style={{
                fontSize: fonts.xs,
                backgroundColor: statusStyle.bannerBg,
                color: statusStyle.bannerText,
                boxShadow: statusStyle.bannerShadow,
              }}
              className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full font-extrabold"
            >
              {statusIcon}
              <span>{activeMachine.status}</span>
            </span>
          </div>
        </div>

        {/* Right Corner: Search box with machine dropdown + Sync */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div ref={searchWrapRef} className="relative w-full sm:w-80">
            <Search
              style={{ color: colors.textMuted }}
              className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              onFocus={() => setIsSearchOpen(true)}
              onClick={() => setIsSearchOpen(true)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setIsSearchOpen(false);
                  setSearchQuery("");
                }
                if (e.key === "Enter" && filteredMachines[0]) {
                  handleSelectFromSearch(filteredMachines[0].sl_no);
                }
              }}
              placeholder={`${activeMachine.id} – ${masterDisplayLabel}`}
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
                color: colors.textPrimary,
                fontSize: fonts.xs,
              }}
              className="w-full pl-9 pr-3 py-2 rounded-xl border font-bold outline-none focus:ring-2 focus:ring-cyan-500/40 placeholder:text-current"
            />

            {isSearchOpen && (
              <ul
                style={{
                  backgroundColor: colors.bgCard,
                  borderColor: colors.border,
                }}
                className="absolute left-0 right-0 top-full z-40 mt-1.5 max-h-64 overflow-y-auto rounded-xl border shadow-xl py-1"
              >
                {filteredMachines.length === 0 ? (
                  <li
                    style={{ fontSize: fonts.xs, color: colors.textMuted }}
                    className="px-3.5 py-3 text-center"
                  >
                    No matching machine
                  </li>
                ) : (
                  filteredMachines.map((m) => {
                    const title =
                      m.displayName &&
                      m.machineName &&
                      m.displayName !== m.machineName
                        ? `${m.displayName} (${m.machineName})`
                        : m.displayName || m.machineName || `SL #${m.sl_no}`;
                    return (
                      <li
                        key={m.sl_no}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectFromSearch(m.sl_no);
                        }}
                        style={{
                          fontSize: fonts.xs,
                          color: colors.textPrimary,
                          backgroundColor:
                            m.sl_no === activeMachine.sl_no
                              ? colors.bgPrimary
                              : "transparent",
                        }}
                        className="px-3.5 py-2 flex items-center justify-between gap-3 cursor-pointer hover:opacity-80"
                      >
                        <span className="truncate font-semibold">
                          {m.id} – {title}
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          <span
                            style={{
                              backgroundColor: STATUS_DOT[m.status] || "#94a3b8",
                            }}
                            className="h-2 w-2 rounded-full"
                          />
                          <span style={{ color: colors.textMuted }}>
                            {m.status}
                          </span>
                        </span>
                      </li>
                    );
                  })
                )}
              </ul>
            )}
          </div>

          <button
            onClick={() => fetchSingleMachine(activeMachine.sl_no)}
            disabled={isRefreshing}
            style={{
              backgroundColor: colors.bgPrimary,
              borderColor: colors.border,
              color: colors.textPrimary,
              fontSize: fonts.xs,
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border font-bold hover:opacity-80 cursor-pointer disabled:opacity-50"
            title="Refresh Machine Data"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
            />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {/* =====================================================================
          ROW 2: 6 TOP STATS
      ===================================================================== */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-1 w-full">
        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="border rounded-2xl p-3"
        >
          <div className="flex items-center justify-between">
            <span
              style={{ fontSize: fonts.xs, color: colors.textMuted }}
              className="font-semibold"
            >
              Machine Status
            </span>
            <Activity style={{ color: statusStyle.kpiText }} className="h-4 w-4" />
          </div>
          <p
            style={{ fontSize: fonts.xl, color: statusStyle.kpiText }}
            className="font-extrabold mt-1.5"
          >
            {activeMachine.status}
          </p>
          
        </div>

        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="border rounded-2xl p-3"
        >
          <div className="flex items-center justify-between">
            <span
              style={{ fontSize: fonts.xs, color: colors.textMuted }}
              className="font-semibold"
            >
              Controller Mode
            </span>
            <Sliders style={{ color: colors.accent }} className="h-4 w-4" />
          </div>
          <p
            style={{ fontSize: fonts.xl, color: colors.textPrimary }}
            className="font-extrabold mt-1.5 font-mono"
          >
            {activeMachine.controllerMode}
          </p>
          
        </div>

        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="border rounded-2xl p-3"
        >
          <div className="flex items-center justify-between">
            <span
              style={{ fontSize: fonts.xs, color: colors.textMuted }}
              className="font-semibold"
            >
              Total Hours Running
            </span>
            <Clock className="h-4 w-4 text-blue-400" />
          </div>
          <p
            style={{ fontSize: fonts.xl, color: colors.textPrimary }}
            className="font-extrabold mt-1.5 font-mono"
          >
            {activeMachine.accumulatedTimeHrs.toFixed(1)} hrs
          </p>
          
        </div>

        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="border rounded-2xl p-3"
        >
          <div className="flex items-center justify-between">
            <span
              style={{ fontSize: fonts.xs, color: colors.textMuted }}
              className="font-semibold"
            >
              Running Today
            </span>
            <CalendarClock className="h-4 w-4 text-emerald-400" />
          </div>
          <p
            style={{ fontSize: fonts.xl, color: "#10b981" }}
            className="font-extrabold mt-1.5 font-mono"
          >
            {activeMachine.machineRunTimeHrs.toFixed(1)} hrs
          </p>
         
        </div>

        <div
          style={{
            backgroundColor: colors.bgCard,
            borderColor:
              activeMachine.alarms.length > 0 ? "#f43f5e" : colors.border,
          }}
          className="border rounded-2xl p-3"
        >
          <div className="flex items-center justify-between">
            <span
              style={{ fontSize: fonts.xs, color: colors.textMuted }}
              className="font-semibold"
            >
              Active Alarms
            </span>
            <ShieldAlert className="h-4 w-4 text-rose-500" />
          </div>
          <p
            style={{
              fontSize: fonts.xl,
              color:
                activeMachine.alarms.length > 0
                  ? "#f43f5e"
                  : colors.textPrimary,
            }}
            className="font-extrabold mt-1.5"
          >
            {activeMachine.alarms.length}
          </p>
          
        </div>

        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="border rounded-2xl p-3"
        >
          <div className="flex items-center justify-between">
            <span
              style={{ fontSize: fonts.xs, color: colors.textMuted }}
              className="font-semibold"
            >
              Today Total Alarms
            </span>
            <BellRing className="h-4 w-4 text-amber-400" />
          </div>
          <p
            style={{ fontSize: fonts.xl, color: "#f59e0b" }}
            className="font-extrabold mt-1.5"
          >
            {activeMachine.todayTotalAlarms}
          </p>
          
        </div>
      </div>

      {/* =====================================================================
          ROW 3: SPINDLE GAUGE + XYZ POSITION | SERVO AXIS BARS | RUN STATUS TIMELINE
      ===================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-2 w-full">
        {/* Column 1 (4 cols): Compact Spindle Gauge + XYZ Axis Position (horizontal) */}
        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="xl:col-span-4 border rounded-2xl p-4 flex flex-col gap-3"
        >
          <div className="flex items-center gap-2">
            <Gauge style={{ color: colors.accent }} className="h-5 w-5" />
            <h2
              style={{ fontSize: fonts.base, color: colors.textPrimary }}
              className="font-bold"
            >
              Spindle Live vs. Max Speed
            </h2>
          </div>

          {/* Shrunk gauge */}
          <div className="flex flex-col items-center justify-center">
            <div className="relative w-full max-w-[190px]">
              <svg viewBox="0 0 220 125" className="w-full overflow-visible">
                <defs>
                  <linearGradient
                    id="spindleArcGrad"
                    x1="0%"
                    y1="100%"
                    x2="100%"
                    y2="0%"
                  >
                    <stop offset="0%" stopColor="#10b981" />
                    <stop offset="60%" stopColor="#34d399" />
                    <stop offset="100%" stopColor="#06b6d4" />
                  </linearGradient>
                </defs>

                <path
                  d="M 26 108 A 84 84 0 0 1 194 108"
                  fill="none"
                  stroke={mode === "dark" ? "#263244" : "#e2e8f0"}
                  strokeWidth="18"
                  strokeLinecap="round"
                />

                <path
                  d="M 26 108 A 84 84 0 0 1 194 108"
                  fill="none"
                  stroke="url(#spindleArcGrad)"
                  strokeWidth="18"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  style={{ transition: "stroke-dashoffset 0.5s ease" }}
                />

                <g
                  transform={`translate(110, 108) rotate(${needleAngle})`}
                  style={{ transition: "transform 0.5s ease" }}
                >
                  <line
                    x1="0"
                    y1="-28"
                    x2="0"
                    y2="-64"
                    stroke={colors.textPrimary}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                </g>

                <text
                  x="12"
                  y="124"
                  fill={colors.textSecondary}
                  fontSize="10"
                  fontWeight="600"
                >
                  0 RPM
                </text>
                <text
                  x="156"
                  y="124"
                  fill={colors.textSecondary}
                  fontSize="10"
                  fontWeight="600"
                >
                  {maxSpindle.toLocaleString()} RPM
                </text>
              </svg>

              <div className="absolute inset-x-0 bottom-3 text-center">
                <p
                  style={{ fontSize: fonts.xl, color: colors.textPrimary }}
                  className="font-extrabold leading-none"
                >
                  {activeMachine.spindleSpeed.toLocaleString()}
                </p>
                <p
                  style={{ fontSize: fonts.xs, color: colors.textMuted }}
                  className="font-semibold mt-0.5"
                >
                  RPM
                </p>
              </div>
            </div>

            <div className="mt-2 px-4 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30">
              <span
                style={{ fontSize: fonts.xs }}
                className="text-emerald-400 font-bold"
              >
                {spindlePct}% Capacity
              </span>
            </div>
          </div>

          {/* XYZ Axis Position – horizontal row under the gauge */}
          <div
            style={{ borderColor: colors.border }}
            className="pt-3 border-t space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Crosshair
                  style={{ color: colors.accent }}
                  className="h-4 w-4"
                />
                <h3
                  style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                  className="font-bold"
                >
                  XYZ Axis Position
                </h3>
              </div>
              <span
                style={{ fontSize: fonts.xs, color: colors.textMuted }}
                className="font-mono"
              >
                mm
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {axisPositions.map((pos) => (
                <div
                  key={pos.axis}
                  style={{
                    backgroundColor: colors.bgPrimary,
                    borderTopWidth: "3px",
                    borderTopColor: pos.color,
                    borderRightColor: colors.border,
                    borderBottomColor: colors.border,
                    borderLeftColor: colors.border,
                  }}
                  className="px-2.5 py-2 rounded-xl border"
                >
                  <div className="flex items-center justify-between">
                    <span
                      style={{ fontSize: fonts.xs, color: colors.textMuted }}
                      className="font-mono font-bold"
                    >
                      {pos.short}-Axis
                    </span>
                    <span
                      style={{ backgroundColor: pos.color }}
                      className="h-2 w-2 rounded-full"
                    />
                  </div>
                  <p
                    style={{ fontSize: fonts.base, color: colors.textPrimary }}
                    className="font-mono font-extrabold mt-0.5"
                  >
                    {pos.value}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Column 2 (4 cols): Servo Axis Load & Override Diagram */}
        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="xl:col-span-4 border rounded-2xl p-4 flex flex-col justify-between"
        >
          <h2
            style={{ fontSize: fonts.sm, color: colors.textPrimary }}
            className="font-extrabold uppercase tracking-wider mb-3"
          >
            Servo Axis Load & Override Diagram
          </h2>

          <div className="space-y-3.5 my-auto">
            {loadAndOverrideBars.map((bar) => {
              const fillPct = Math.min(100, (bar.value / bar.max) * 100);
              return (
                <div key={bar.label} className="space-y-1.5">
                  <div
                    style={{ fontSize: fonts.xs }}
                    className="flex items-center justify-between font-semibold"
                  >
                    <span style={{ color: colors.textPrimary }}>
                      {bar.label}
                    </span>
                    <span
                      style={{ color: colors.textPrimary }}
                      className="font-bold"
                    >
                      {bar.value}%
                    </span>
                  </div>

                  <div
                    style={{ backgroundColor: colors.bgPrimary }}
                    className="h-2.5 w-full rounded-full overflow-hidden"
                  >
                    <div
                      style={{
                        width: `${fillPct}%`,
                        backgroundColor: bar.color,
                      }}
                      className="h-full rounded-full transition-all duration-300"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Column 3 (4 cols): Run Status Timeline – Today */}
        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="xl:col-span-4 border rounded-2xl p-4 flex flex-col gap-4"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 style={{ color: colors.accent }} className="h-5 w-5" />
              <h2
                style={{ fontSize: fonts.base, color: colors.textPrimary }}
                className="font-bold"
              >
                Run Status Timeline
              </h2>
            </div>
            <span
              style={{
                fontSize: fonts.xs,
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
                color: colors.textPrimary,
              }}
              className="px-2.5 py-0.5 rounded-lg border font-bold"
            >
              Today •{" "}
              {new Date(timeline.dayStart).toLocaleDateString([], {
                day: "2-digit",
                month: "short",
              })}
            </span>
          </div>

          {/* Summary chips: Running / Idle / Stopped */}
          <div className="grid grid-cols-3 gap-2">
            {LANES.map((lane) => {
              const ms = timeline.totals[lane];
              const pct =
                timeline.trackedMs > 0
                  ? Math.round((ms / timeline.trackedMs) * 100)
                  : 0;
              const isCurrent = lane === currentLane;
              return (
                <div
                  key={lane}
                  style={{
                    backgroundColor: colors.bgPrimary,
                    borderColor: isCurrent ? laneColor(lane) : colors.border,
                    borderTopWidth: "3px",
                    borderTopColor: laneColor(lane),
                  }}
                  className="rounded-xl border px-2.5 py-2"
                >
                  <div className="flex items-center justify-between">
                    <span
                      style={{ fontSize: fonts.xs, color: colors.textMuted }}
                      className="font-semibold"
                    >
                      {lane}
                    </span>
                    {isCurrent && (
                      <span
                        style={{ backgroundColor: laneColor(lane) }}
                        className="h-2 w-2 rounded-full animate-pulse"
                        title="Current status"
                      />
                    )}
                  </div>
                  <p
                    style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                    className="font-extrabold font-mono mt-0.5"
                  >
                    {fmtDuration(ms)}
                  </p>
                  {/* <p style={{ fontSize: fonts.xs, color: laneColor(lane) }}>
                    {pct}%
                  </p> */}
                </div>
              );
            })}
          </div>

          {/* Timeline graph */}
          {timeline.segments.length === 0 ? (
            <div
              style={{
                fontSize: fonts.xs,
                color: colors.textMuted,
                borderColor: colors.border,
              }}
              className="flex-1 min-h-[140px] flex items-center justify-center text-center border border-dashed rounded-xl px-4"
            >
              Collecting status data… the timeline fills in as live status
              updates arrive.
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-center">
              {/* Lanes */}
              <div className="flex gap-2">
                {/* Lane labels */}
                <div className="w-[66px] shrink-0 flex flex-col gap-2">
                  {LANES.map((lane) => (
                    <div
                      key={lane}
                      style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                      className="h-8 flex items-center gap-1.5 font-semibold"
                    >
                      <span
                        style={{ backgroundColor: laneColor(lane) }}
                        className="h-2 w-2 rounded-full shrink-0"
                      />
                      {lane}
                    </div>
                  ))}
                </div>

                {/* Track area */}
                <div className="relative flex-1">
                  {/* Vertical grid lines */}
                  {AXIS_TICKS.map((h) => (
                    <span
                      key={h}
                      style={{
                        left: `${(h / 24) * 100}%`,
                        backgroundColor: colors.border,
                      }}
                      className="absolute top-0 bottom-0 w-px opacity-60"
                    />
                  ))}

                  <div className="relative flex flex-col gap-2">
                    {LANES.map((lane) => (
                      <div
                        key={lane}
                        style={{ backgroundColor: colors.bgPrimary }}
                        className="relative h-8 w-full rounded-md overflow-hidden"
                      >
                        {timeline.segments
                          .filter((seg) => seg.lane === lane)
                          .map((seg, i) => {
                            const left =
                              ((seg.start - timeline.dayStart) / DAY_MS) * 100;
                            const width = Math.max(
                              0.4,
                              ((seg.end - seg.start) / DAY_MS) * 100
                            );
                            return (
                              <div
                                key={`${lane}-${i}`}
                                title={`${lane}: ${fmtClock(seg.start)} – ${fmtClock(
                                  seg.end
                                )} (${fmtDuration(seg.end - seg.start)})`}
                                style={{
                                  left: `${left}%`,
                                  width: `${width}%`,
                                  backgroundColor: laneColor(lane),
                                }}
                                className="absolute top-1 bottom-1 rounded-sm"
                              />
                            );
                          })}
                      </div>
                    ))}
                  </div>

                  {/* "Now" marker */}
                  <span
                    style={{ left: `${timeline.nowPct}%` }}
                    className="absolute -top-1 -bottom-1 w-0.5 bg-rose-500 rounded-full"
                    title="Now"
                  />
                </div>
              </div>

              {/* Time axis */}
              <div className="flex gap-2 mt-1.5">
                <div className="w-[66px] shrink-0" />
                <div className="relative flex-1 h-4">
                  {AXIS_TICKS.map((h) => (
                    <span
                      key={h}
                      style={{
                        left: `${(h / 24) * 100}%`,
                        fontSize: "10px",
                        color: colors.textMuted,
                        transform:
                          h === 0
                            ? "translateX(0)"
                            : h === 24
                            ? "translateX(-100%)"
                            : "translateX(-50%)",
                      }}
                      className="absolute top-0 font-mono"
                    >
                      {String(h).padStart(2, "0")}:00
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* =====================================================================
          ROW 4: MACHINE OVERVIEW (+ CYCLE TIME COLUMN) | ACTIVE ALARMS TABLE
      ===================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-2 w-full">
        {/* Left (6 cols): Machine Overview with Cycle Time Details on the right */}
        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="xl:col-span-6 border rounded-2xl p-4 flex flex-col gap-1"
        >
          <div className="flex items-center gap-2">
            <Box style={{ color: colors.accent }} className="h-5 w-5" />
            <h2
              style={{ fontSize: fonts.base, color: colors.textPrimary }}
              className="font-bold"
            >
              Machine Overview
            </h2>
          </div>

          {/* Title + status */}
          <div className="flex flex-wrap items-center gap-3">
            <h3
              style={{ fontSize: fonts.xl, color: colors.textPrimary }}
              className="font-extrabold tracking-tight leading-tight"
            >
              {activeMachine.id} – {masterDisplayLabel}
            </h3>
            <span
              style={{
                fontSize: fonts.xs,
                backgroundColor: statusStyle.bannerBg,
                color: statusStyle.bannerText,
                boxShadow: statusStyle.bannerShadow,
              }}
              className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full font-extrabold"
            >
              {statusIcon}
              <span>{activeMachine.status}</span>
            </span>
          </div>

          {/* Image in the centre with Cycle Time Details beside it */}
          <div className="flex flex-col md:flex-row items-center justify-center gap-6">
            <img
              src="/machine-status.png"
              alt={activeMachine.id}
              className="w-44 h-36 rounded-xl object-cover border border-slate-700/60 shrink-0"
            />

            <div
              style={{ borderColor: colors.border }}
              className="w-full md:w-80 shrink-0 md:border-l md:pl-6 space-y-2.5"
            >
              <div className="flex items-center gap-2">
                <Timer style={{ color: colors.accent }} className="h-4 w-4" />
                <h3
                  style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                  className="font-bold"
                >
                  Cycle Time Details
                </h3>
              </div>

              <div className="grid grid-cols-3 gap-1">
                {cycleRows.map((row) => (
                  <div
                    key={row.label}
                    style={{
                      backgroundColor: colors.bgPrimary,
                      borderColor: colors.border,
                      borderTopWidth: "3px",
                      borderTopColor: row.color,
                    }}
                    className="rounded-xl border px-2.5 py-2 leading-tight min-w-0"
                  >
                    <p
                      style={{ fontSize: fonts.xs, color: colors.textMuted }}
                      className="font-medium truncate"
                    >
                      {row.label}
                    </p>
                    <p
                      style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                      className="font-extrabold mt-0.5 whitespace-nowrap"
                    >
                      {row.val}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Machine details below – two per row, heading above value */}
          <div
            style={{ borderColor: colors.border }}
            className="grid grid-cols-5 gap-x-6 gap-y-3 pt-4 border-t"
          >
            {[
              { label: "Controller Mode", value: activeMachine.controllerMode },
              { label: "Program", value: activeMachine.program },
              {
                label: "Spindle Speed",
                value: `${activeMachine.spindleSpeed} RPM`,
              },
              {
                label: "Rapid Override",
                value: `${activeMachine.rapidOverride}%`,
              },
              {
                label: "Feedrate Override",
                value: `${activeMachine.feedrateOverride}%`,
              },
            ].map((row) => (
              <div key={row.label} className="min-w-0 leading-tight">
                <p
                  style={{ fontSize: fonts.xs, color: colors.textMuted }}
                  className="font-medium truncate"
                >
                  {row.label}
                </p>
                <p
                  title={String(row.value)}
                  style={{ fontSize: fonts.sm, color: colors.textPrimary }}
                  className="font-bold truncate mt-0.5"
                >
                  {row.value}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Right (6 cols): Active Alarms Table */}
        <div
          style={{ backgroundColor: colors.bgCard, borderColor: colors.border }}
          className="xl:col-span-6 border rounded-2xl p-5 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-rose-400 fill-rose-400" />
                <h2
                  style={{ fontSize: fonts.base, color: colors.textPrimary }}
                  className="font-bold"
                >
                  {activeMachine.id} Active Alarms
                </h2>
              </div>

              <button
                onClick={() => setIsAlarmsModalOpen(true)}
                style={{ fontSize: fonts.xs, color: colors.accent }}
                className="inline-flex items-center gap-1 font-bold hover:opacity-80 transition cursor-pointer"
              >
                <span>View All</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {alarmTableRows.length === 0 ? (
              <div
                style={{ fontSize: fonts.xs, color: colors.textMuted }}
                className="py-8 text-center"
              >
                No active alarms reported for {activeMachine.id}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr
                      style={{ borderColor: colors.border }}
                      className="border-b"
                    >
                      {["Time", "Machine", "Alarm", "Status"].map((col) => (
                        <th
                          key={col}
                          style={{
                            fontSize: fonts.xs,
                            color: colors.textMuted,
                          }}
                          className="pb-2.5 font-semibold"
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {alarmTableRows.slice(0, 4).map((row, idx) => (
                      <tr
                        key={`${row.machine}-${row.alarmNumber}-${idx}`}
                        style={{ borderColor: colors.border }}
                        className="border-b last:border-none"
                      >
                        <td
                          style={{
                            fontSize: fonts.xs,
                            color: colors.textPrimary,
                          }}
                          className="py-3 font-medium whitespace-nowrap"
                        >
                          {row.time}
                        </td>
                        <td
                          style={{
                            fontSize: fonts.xs,
                            color: colors.textPrimary,
                          }}
                          className="py-3 font-extrabold"
                        >
                          {row.machine}
                        </td>
                        <td
                          style={{
                            fontSize: fonts.xs,
                            color: colors.textPrimary,
                          }}
                          className="py-3 font-medium"
                        >
                          {row.alarm}
                        </td>
                        <td style={{ fontSize: fonts.xs }} className="py-3">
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
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* =====================================================================
          FULL-SIZE ALARMS DIALOG BOX ("View All →")
      ===================================================================== */}
      {isAlarmsModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 md:p-6">
          <div
            style={{
              backgroundColor: colors.bgSecondary,
              borderColor: colors.border,
            }}
            className="w-full h-full border rounded-2xl flex flex-col overflow-hidden shadow-2xl"
          >
            <div
              style={{ borderColor: colors.border }}
              className="px-6 py-4 border-b flex items-center justify-between shrink-0"
            >
              <div className="flex items-center gap-3">
                <ShieldAlert className="h-6 w-6 text-rose-500" />
                <div>
                  <h2
                    style={{ fontSize: fonts["2xl"], color: colors.textPrimary }}
                    className="font-bold"
                  >
                    {activeMachine.id} Alarms & Diagnostics
                  </h2>
                  <p style={{ fontSize: fonts.xs, color: colors.textMuted }}>
                    All active MTConnect alarms for {activeMachine.id} –{" "}
                    {masterDisplayLabel}
                  </p>
                </div>
              </div>

              <button
                onClick={() => setIsAlarmsModalOpen(false)}
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                  fontSize: fonts.sm,
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border font-bold hover:opacity-80 cursor-pointer"
              >
                <X className="h-4 w-4" />
                <span>Close Dialog</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {alarmTableRows.length === 0 ? (
                <div
                  style={{
                    backgroundColor: colors.bgPrimary,
                    borderColor: colors.border,
                    fontSize: fonts.sm,
                    color: colors.textMuted,
                  }}
                  className="border rounded-xl p-10 text-center font-semibold"
                >
                  No active alarms reported for {activeMachine.id}.
                </div>
              ) : (
                <div
                  style={{
                    backgroundColor: colors.bgPrimary,
                    borderColor: colors.border,
                  }}
                  className="border rounded-xl overflow-x-auto"
                >
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr
                        style={{ borderColor: colors.border }}
                        className="border-b"
                      >
                        {[
                          "Timestamp",
                          "Machine",
                          "SL_NO",
                          "Alarm #",
                          "Alarm Title",
                          "Diagnostic Details",
                          "Status",
                        ].map((h) => (
                          <th
                            key={h}
                            style={{
                              fontSize: fonts.xs,
                              color: colors.textMuted,
                            }}
                            className="p-4 uppercase font-bold"
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {alarmTableRows.map((item, i) => (
                        <tr
                          key={`${item.machine}-${item.alarmNumber}-${i}`}
                          style={{ borderColor: colors.border }}
                          className="border-b last:border-none"
                        >
                          <td
                            style={{
                              fontSize: fonts.xs,
                              color: colors.textMuted,
                            }}
                            className="p-4 font-mono whitespace-nowrap"
                          >
                            {item.fullTimestamp}
                          </td>
                          <td
                            style={{ fontSize: fonts.sm, color: colors.accent }}
                            className="p-4 font-extrabold whitespace-nowrap"
                          >
                            {item.machine} ({item.deviceName})
                          </td>
                          <td
                            style={{
                              fontSize: fonts.xs,
                              color: colors.textSecondary,
                            }}
                            className="p-4 font-mono"
                          >
                            {item.sl_no}
                          </td>
                          <td
                            style={{
                              fontSize: fonts.xs,
                              color: colors.textPrimary,
                            }}
                            className="p-4 font-mono font-bold"
                          >
                            #{item.alarmNumber}
                          </td>
                          <td
                            style={{
                              fontSize: fonts.sm,
                              color: colors.textPrimary,
                            }}
                            className="p-4 font-bold"
                          >
                            {item.alarm}
                          </td>
                          <td
                            style={{
                              fontSize: fonts.sm,
                              color: colors.textSecondary,
                            }}
                            className="p-4"
                          >
                            {item.description}
                          </td>
                          <td style={{ fontSize: fonts.xs }} className="p-4">
                            <span
                              className={`px-3 py-1 rounded-full font-bold text-white ${
                                item.status === "Active"
                                  ? "bg-rose-600"
                                  : "bg-emerald-600"
                              }`}
                            >
                              {item.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}