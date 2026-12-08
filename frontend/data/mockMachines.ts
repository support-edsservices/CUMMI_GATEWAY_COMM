import { MTConnectMachineData } from "@/types/mtconnect";

export type MachineRunState = "Running" | "Idle" | "Stopped" | "Maintenance";

export interface MachineAlarmDetail {
  alarmNumber: string;
  title: string;
  description: string;
  timestamp: string;
  timeShort: string;
  severity: "CRITICAL" | "WARNING" | "INFO";
}

export interface FleetMachine {
  id: string; // M01 .. M10
  deviceName: string; // e.g., VF-2SS
  model: string;
  bay: string;
  status: MachineRunState;
  controllerMode: string;
  program: string; // ncprog
  spindleSpeed: number; // RPM
  maxSpindleSpeed: number; // Max RPM
  feedrateOverride: number; // %
  rapidOverride: number; // %
  xAxisLoad: number; // %
  yAxisLoad: number; // %
  zAxisLoad: number; // %
  xPosition: number; // mm
  yPosition: number; // mm
  zPosition: number; // mm
  machineRunTimeHrs: number; // Total Hours Running Today
  accumulatedTimeHrs: number; // Total Hours Running (Lifetime)
  machineRunTimeSec: number;
  lastCycleSec: number;
  thisCycleSec: number;
  cycleRemainingSec: number;
  todayTotalAlarms: number;
  sparkline: number[];
  alarms: MachineAlarmDetail[];
}

export function formatDuration(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = Math.floor(totalSeconds % 60);
  return [hrs, mins, secs].map((v) => String(v).padStart(2, "0")).join(":");
}

export const FLEET_MACHINES_10: FleetMachine[] = [
  {
    id: "M01",
    deviceName: "VF-2SS",
    model: "Haas VF-2SS Vertical Mill",
    bay: "Bay 01 • Milling",
    status: "Running",
    controllerMode: "AUTO",
    program: "O1234 (ncprog)",
    spindleSpeed: 3200,
    maxSpindleSpeed: 12000,
    feedrateOverride: 120,
    rapidOverride: 100,
    xAxisLoad: 68,
    yAxisLoad: 72,
    zAxisLoad: 55,
    xPosition: -245.182,
    yPosition: 118.45,
    zPosition: -84.015,
    machineRunTimeHrs: 8.2,
    accumulatedTimeHrs: 1428.4,
    machineRunTimeSec: 29520,
    lastCycleSec: 5307,
    thisCycleSec: 3420,
    cycleRemainingSec: 1887,
    todayTotalAlarms: 3,
    sparkline: [65, 72, 68, 80, 76, 85, 82, 88, 84, 90],
    alarms: [
      {
        alarmNumber: "214",
        title: "Coolant Flow Sensor Fluctuation",
        description:
          "Minor pressure dip detected on secondary flood coolant line; auto-compensated.",
        timestamp: "2026-11-30 10:12:04 AM",
        timeShort: "10:12 AM",
        severity: "WARNING",
      },
      {
        alarmNumber: "104",
        title: "Cycle Start Initiated",
        description:
          "Program O1234 verified and executing in AUTOMATIC mode.",
        timestamp: "2026-11-30 08:30:00 AM",
        timeShort: "08:30 AM",
        severity: "INFO",
      },
    ],
  },
  {
    id: "M02",
    deviceName: "VF-4SS",
    model: "Haas VF-4SS High-Speed Mill",
    bay: "Bay 01 • Milling",
    status: "Running",
    controllerMode: "AUTO",
    program: "O0412 (ncprog)",
    spindleSpeed: 8400,
    maxSpindleSpeed: 12000,
    feedrateOverride: 100,
    rapidOverride: 100,
    xAxisLoad: 54,
    yAxisLoad: 61,
    zAxisLoad: 49,
    xPosition: 412.64,
    yPosition: -190.225,
    zPosition: -112.5,
    machineRunTimeHrs: 8.8,
    accumulatedTimeHrs: 2110.8,
    machineRunTimeSec: 31680,
    lastCycleSec: 2100,
    thisCycleSec: 1450,
    cycleRemainingSec: 650,
    todayTotalAlarms: 1,
    sparkline: [70, 74, 71, 79, 82, 80, 84, 83, 86, 85],
    alarms: [],
  },
  {
    id: "M03",
    deviceName: "UMC-750",
    model: "Haas UMC-750 5-Axis",
    bay: "Bay 02 • Aerospace",
    status: "Idle",
    controllerMode: "MDI",
    program: "O0750 (ncprog)",
    spindleSpeed: 0,
    maxSpindleSpeed: 15000,
    feedrateOverride: 0,
    rapidOverride: 50,
    xAxisLoad: 12,
    yAxisLoad: 14,
    zAxisLoad: 18,
    xPosition: 0.0,
    yPosition: 0.0,
    zPosition: 0.0,
    machineRunTimeHrs: 10.4,
    accumulatedTimeHrs: 984.2,
    machineRunTimeSec: 37440,
    lastCycleSec: 4120,
    thisCycleSec: 0,
    cycleRemainingSec: 0,
    todayTotalAlarms: 2,
    sparkline: [60, 62, 55, 40, 20, 15, 18, 12, 10, 12],
    alarms: [
      {
        alarmNumber: "301",
        title: "Back to Idle",
        description:
          "M30 End of Program reached. Awaiting operator pallet swap.",
        timestamp: "2026-11-30 09:45:19 AM",
        timeShort: "09:45 AM",
        severity: "INFO",
      },
    ],
  },
  {
    id: "M04",
    deviceName: "VF-2SS-B",
    model: "Haas VF-2SS Vertical Mill",
    bay: "Bay 01 • Milling",
    status: "Stopped",
    controllerMode: "AUTOMATIC",
    program: "O00000.nc",
    spindleSpeed: 0,
    maxSpindleSpeed: 12000,
    feedrateOverride: 0,
    rapidOverride: 50,
    xAxisLoad: 0,
    yAxisLoad: 0,
    zAxisLoad: 0,
    xPosition: -128.41,
    yPosition: 64.902,
    zPosition: -42.11,
    machineRunTimeHrs: 8.1,
    accumulatedTimeHrs: 1895.4,
    machineRunTimeSec: 45277,
    lastCycleSec: 5307,
    thisCycleSec: 5307,
    cycleRemainingSec: 0,
    todayTotalAlarms: 6,
    sparkline: [50, 50, 50, 50, 50, 50, 50, 50, 50, 50],
    alarms: [
      {
        alarmNumber: "107",
        title: "107 EMERGENCY STOP",
        description:
          "Emergency Stop button pressed on operator pendant. All axis drives disabled.",
        timestamp: "2026-11-30 10:20:11 AM",
        timeShort: "10:20 AM",
        severity: "CRITICAL",
      },
      {
        alarmNumber: "102",
        title: "102 SERVOS TURNED OFF",
        description:
          "Servo amplifiers powered down due to E-Stop condition. Reset required.",
        timestamp: "2026-11-30 10:20:12 AM",
        timeShort: "10:20 AM",
        severity: "CRITICAL",
      },
      {
        alarmNumber: "120",
        title: "120 LOW AIR PRESSURE OR FLOW",
        description:
          "Main pneumatic manifold pressure dropped below 80 PSI threshold.",
        timestamp: "2026-11-30 10:20:40 AM",
        timeShort: "10:20 AM",
        severity: "WARNING",
      },
    ],
  },
  {
    id: "M05",
    deviceName: "ST-20Y",
    model: "Haas ST-20Y Turning Center",
    bay: "Bay 03 • Turning",
    status: "Running",
    controllerMode: "AUTO",
    program: "O2088 (ncprog)",
    spindleSpeed: 2800,
    maxSpindleSpeed: 4000,
    feedrateOverride: 110,
    rapidOverride: 100,
    xAxisLoad: 44,
    yAxisLoad: 38,
    zAxisLoad: 51,
    xPosition: -92.34,
    yPosition: 0.0,
    zPosition: -215.78,
    machineRunTimeHrs: 6.7,
    accumulatedTimeHrs: 1640.4,
    machineRunTimeSec: 24120,
    lastCycleSec: 960,
    thisCycleSec: 510,
    cycleRemainingSec: 450,
    todayTotalAlarms: 0,
    sparkline: [58, 63, 61, 69, 72, 70, 74, 71, 75, 73],
    alarms: [],
  },
  {
    id: "M06",
    deviceName: "EC-400",
    model: "Haas EC-400 Horizontal Mill",
    bay: "Bay 04 • Production",
    status: "Running",
    controllerMode: "AUTO",
    program: "O4001 (ncprog)",
    spindleSpeed: 7600,
    maxSpindleSpeed: 12000,
    feedrateOverride: 95,
    rapidOverride: 100,
    xAxisLoad: 61,
    yAxisLoad: 58,
    zAxisLoad: 63,
    xPosition: 310.125,
    yPosition: 145.88,
    zPosition: -198.4,
    machineRunTimeHrs: 8.2,
    accumulatedTimeHrs: 3120.3,
    machineRunTimeSec: 29520,
    lastCycleSec: 2650,
    thisCycleSec: 1800,
    cycleRemainingSec: 850,
    todayTotalAlarms: 1,
    sparkline: [62, 66, 64, 71, 75, 73, 78, 76, 79, 77],
    alarms: [],
  },
  {
    id: "M07",
    deviceName: "DT-2",
    model: "Haas DT-2 Drill/Tap Center",
    bay: "Bay 03 • Turning",
    status: "Idle",
    controllerMode: "EDIT",
    program: "O0912 (ncprog)",
    spindleSpeed: 0,
    maxSpindleSpeed: 15000,
    feedrateOverride: 0,
    rapidOverride: 25,
    xAxisLoad: 8,
    yAxisLoad: 9,
    zAxisLoad: 11,
    xPosition: 0.0,
    yPosition: 0.0,
    zPosition: 0.0,
    machineRunTimeHrs: 10.1,
    accumulatedTimeHrs: 1205.3,
    machineRunTimeSec: 36360,
    lastCycleSec: 740,
    thisCycleSec: 0,
    cycleRemainingSec: 0,
    todayTotalAlarms: 0,
    sparkline: [45, 48, 35, 22, 18, 20, 15, 14, 16, 15],
    alarms: [],
  },
  {
    id: "M08",
    deviceName: "VF-6SS",
    model: "Haas VF-6SS Large Vertical Mill",
    bay: "Bay 01 • Milling",
    status: "Running",
    controllerMode: "AUTO",
    program: "O6019 (ncprog)",
    spindleSpeed: 9500,
    maxSpindleSpeed: 12000,
    feedrateOverride: 105,
    rapidOverride: 100,
    xAxisLoad: 71,
    yAxisLoad: 69,
    zAxisLoad: 74,
    xPosition: -620.45,
    yPosition: 280.115,
    zPosition: -156.92,
    machineRunTimeHrs: 8.4,
    accumulatedTimeHrs: 2450.4,
    machineRunTimeSec: 30240,
    lastCycleSec: 3890,
    thisCycleSec: 2100,
    cycleRemainingSec: 1790,
    todayTotalAlarms: 2,
    sparkline: [72, 76, 75, 81, 84, 83, 87, 85, 89, 88],
    alarms: [],
  },
  {
    id: "M09",
    deviceName: "ST-30",
    model: "Haas ST-30 Big-Bore Lathe",
    bay: "Bay 03 • Turning",
    status: "Running",
    controllerMode: "AUTO",
    program: "O3044 (ncprog)",
    spindleSpeed: 2900,
    maxSpindleSpeed: 3400,
    feedrateOverride: 100,
    rapidOverride: 100,
    xAxisLoad: 49,
    yAxisLoad: 42,
    zAxisLoad: 53,
    xPosition: -145.6,
    yPosition: 0.0,
    zPosition: -310.25,
    machineRunTimeHrs: 8.9,
    accumulatedTimeHrs: 2790.3,
    machineRunTimeSec: 32040,
    lastCycleSec: 1520,
    thisCycleSec: 940,
    cycleRemainingSec: 580,
    todayTotalAlarms: 0,
    sparkline: [64, 67, 65, 70, 73, 71, 75, 74, 76, 75],
    alarms: [],
  },
  {
    id: "M10",
    deviceName: "UMC-1000",
    model: "Haas UMC-1000 5-Axis",
    bay: "Bay 02 • Aerospace",
    status: "Maintenance",
    controllerMode: "MANUAL",
    program: "O0000 (ncprog)",
    spindleSpeed: 0,
    maxSpindleSpeed: 12000,
    feedrateOverride: 0,
    rapidOverride: 25,
    xAxisLoad: 0,
    yAxisLoad: 0,
    zAxisLoad: 0,
    xPosition: 0.0,
    yPosition: 0.0,
    zPosition: 0.0,
    machineRunTimeHrs: 8.1,
    accumulatedTimeHrs: 1998.5,
    machineRunTimeSec: 29160,
    lastCycleSec: 4900,
    thisCycleSec: 0,
    cycleRemainingSec: 0,
    todayTotalAlarms: 4,
    sparkline: [30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    alarms: [
      {
        alarmNumber: "408",
        title: "Maintenance Due",
        description:
          "Scheduled 2,000-hour spindle drawbar & way-lube preventive inspection.",
        timestamp: "2026-11-30 09:50:00 AM",
        timeShort: "09:50 AM",
        severity: "WARNING",
      },
    ],
  },
];

export const FLEET_MTCONNECT_DATA: MTConnectMachineData[] =
  FLEET_MACHINES_10.map((m, idx) => ({
    id: m.id.toLowerCase(),
    deviceName: `${m.id} (${m.deviceName})`,
    uuid: String(idx).padStart(3, "0"),
    model: m.model,
    bay: m.bay,
    RunStatus:
      m.status === "Running"
        ? "ACTIVE"
        : m.status === "Stopped"
        ? "STOPPED"
        : "INTERRUPTED",
    ControllerMode:
      m.controllerMode === "AUTO" || m.controllerMode === "AUTOMATIC"
        ? "AUTOMATIC"
        : m.controllerMode === "MDI"
        ? "MDI"
        : m.controllerMode === "EDIT"
        ? "EDIT"
        : "MANUAL",
    Program: m.program,
    EmergencyStop: m.status === "Stopped" ? "TRIGGERED" : "ARMED",
    SpindleSpeed: m.spindleSpeed,
    MaxSpindleSpeed: m.maxSpindleSpeed,
    RapidOverride: m.rapidOverride,
    FeedrateOverride: m.feedrateOverride,
    X_Axis_Load: m.xAxisLoad,
    Y_Axis_Load: m.yAxisLoad,
    Z_Axis_Load: m.zAxisLoad,
    MachineRunTime: m.machineRunTimeSec,
    LastCycle: m.lastCycleSec,
    ThisCycle: m.thisCycleSec,
    CycleRemainingTime: m.cycleRemainingSec,
    ActiveAlarms: m.alarms
      .filter((a) => a.severity !== "INFO")
      .map((a) => ({
        alarmNumber: a.alarmNumber,
        message: a.title,
        timestamp: a.timestamp,
        severity: a.severity === "CRITICAL" ? "CRITICAL" : "WARNING",
      })),
    lastUpdated: "2026-11-30T10:30:00Z",
  }));