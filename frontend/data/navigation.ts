import {
  LayoutDashboard,
  Cpu,
  Activity,
  ShieldAlert,
  Gauge,
  Clock,
  Layers,
  GanttChart,
  FileBarChart2,
  CalendarDays,
  CalendarRange,
  BellRing,
  BarChart3,
  History,
  Settings,
  Database,
  LucideIcon,
} from "lucide-react";

export interface SubNavItem {
  id: string;
  label: string;
  href: string;
  icon?: LucideIcon;
  badge?: string;
}

export interface NavItem {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
  children?: SubNavItem[];
}

export const SIDEBAR_NAVIGATION: NavItem[] = [
  {
    id: "status-wallboard",
    label: "Run Status & Alarms",
    href: "/",
    icon: LayoutDashboard,
    badge: "",
  },
  // {
  //   id: "all-telemetry",
  //   label: "All Machines Overview",
  //   href: "/machines",
  //   icon: Cpu,
  //   badge: "",
  // },
  {
    id: "Utilization",
    label: "All Machines Utilization",
    href: "/utilization",
    icon: Gauge,
    badge: "",
  },
  // {
  //   id: "timeline",
  //   label: "Machine Timeline",
  //   href: "/timeline",
  //   icon: GanttChart,
  //   badge: "",
  // },
  // {
  //   id: "active-alarms",
  //   label: "Active Alarms",
  //   href: "/alerts",
  //   icon: BellRing,
  //   badge: "",
  // },
  // {
  //   id: "telemetry-detail",
  //   label: "Cycle & Axis Inspector",
  //   href: "/telemetry",
  //   icon: Activity,
  //   children: [
  //     {
  //       id: "cycle-timers",
  //       label: "Cycle Timers",
  //       href: "/telemetry",
  //       icon: Clock,
  //     },
  //   ],
  // },
  // {
  //   id: "reports",
  //   label: "Reports",
  //   href: "/reports/daily",
  //   icon: FileBarChart2,
  //   children: [
  //     {
  //       id: "daily",
  //       label: "Daily",
  //       href: "/reports/daily",
  //       icon: CalendarDays,
  //     },
  //     {
  //       id: "Monthly",
  //       label: "Monthly",
  //       href: "/reports/monthly",
  //       icon: CalendarRange,
  //     },
  //   ],
  // },
  // {
  //   id: "AlarmsReports",
  //   label: "Alarms Reports",
  //   href: "/alarm-report/alarm",
  //   icon: ShieldAlert,
  //   children: [
  //     {
  //       id: "Trends",
  //       label: "Alarm Dashboard",
  //       href: "/alarm-report/alarmDetailsGraph",
  //       icon: BarChart3,
  //     },
  //     {
  //       id: "History",
  //       label: "Alarm History",
  //       href: "/alarm-report/alarm",
  //       icon: History,
  //     },
  //   ],
  // },
  {
    id: "Configurations",
    label: "Configurations",
    href: "/configurations/machinemaster",
    icon: Settings,
    children: [
      {
        id: "MasterEntry",
        label: "Master Entry",
        href: "/configurations/machinemaster",
        icon: Database,
      },
      {
        id: "Shift Entry",
        label: "Shift Entry",
        href: "/configurations/shiftentry",
        icon: Database,
      },
    ],
  },
];