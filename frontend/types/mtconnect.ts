export type RunStatusType = "ACTIVE" | "STOPPED" | "INTERRUPTED" | "FEED_HOLD";
export type ControllerModeType = "AUTOMATIC" | "MANUAL" | "MDI" | "EDIT";

export interface MachineAlarm {
  alarmNumber: string;
  message: string;
  timestamp: string;
  severity: "CRITICAL" | "WARNING";
}

export interface MTConnectMachineData {
  id: string;
  deviceName: string; // e.g., "VF-2SS"
  uuid: string;
  model: string;
  bay: string;
  // Core Execution & Program
  RunStatus: RunStatusType;
  ControllerMode: ControllerModeType;
  Program: string; // ncprog e.g., "O00000.nc"
  EmergencyStop: "TRIGGERED" | "ARMED";
  // Spindle & Overrides
  SpindleSpeed: number; // RPM (ACTUAL)
  MaxSpindleSpeed: number; // e.g., 12000
  RapidOverride: number; // %
  FeedrateOverride: number; // %
  // Axis Loads (%)
  X_Axis_Load: number;
  Y_Axis_Load: number;
  Z_Axis_Load: number;
  // Cycle & Runtime Counters (in seconds)
  MachineRunTime: number; // e.g., 45277
  LastCycle: number; // e.g., 5307
  ThisCycle: number; // e.g., 5307
  CycleRemainingTime: number; // e.g., 0
  // Alarms
  ActiveAlarms: MachineAlarm[];
  lastUpdated: string;
}