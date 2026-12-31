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
  TimerOff,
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
  {
    id: "all-telemetry",
    label: "All Machines Overview",
    href: "/machines",
    icon: Cpu,
    badge: "",
  },
  {
    id: "reports",
    label: "Reports",
    href: "/reports",
    icon: FileBarChart2, // Changed from Gauge (fits general reports better)
    badge: "",
  },
  {
    id: "timeline",
    label: "Machine Timeline",
    href: "/timeline",
    icon: GanttChart,
    badge: "",
  },
  // {
  //   id: "downtime",
  //   label: "Downtime Analysis",
  //   href: "/downtime",
  //   icon: TimerOff,
  //   badge: "",
  // },
  {
    id: "Machine Efficiency",
    label: "Machine Efficiency",
    href: "/machine-efficiency/daywise",
    icon: Gauge, // Changed from duplicate GanttChart (fits efficiency metrics)
    children: [
      {
        id: "daywise",
        label: "Daywise Report",
        href: "/machine-efficiency/daywise",
        icon: CalendarDays, // Changed from Database
      },
      {
        id: "monthwise",
        label: "Monthwise Report",
        href: "/machine-efficiency/monthwise",
        icon: CalendarRange, // Changed from Database
      },
    ],
  },
   {
    id: "machine-status",
    label: "Machine Status Checker",
    href: "/machine-status",
    icon: Activity,
    badge: "",
  },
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
        icon: Clock, // Changed from Database (fits shifts/schedules)
      },
    ],
  },
];