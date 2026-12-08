import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/context/AuthContext";
import { ThemeProvider } from "@/context/ThemeContext";
import DashboardShell from "@/components/DashboardShell";

export const metadata: Metadata = {
  title: "AXIUM OS | Industrial Fleet Command",
  description: "Smart Factory CNC Telemetry & Machine Status Dashboard",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <ThemeProvider>
            <DashboardShell>{children}</DashboardShell>
          </ThemeProvider>
        </AuthProvider>
      </body>
    </html>
  );
}