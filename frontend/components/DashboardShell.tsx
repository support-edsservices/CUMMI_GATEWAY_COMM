"use client";

import React, { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { Cpu } from "lucide-react";

export default function DashboardShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();
  const { fonts, colors } = useTheme();

  const isLoginRoute = pathname === "/login";

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated && !isLoginRoute) {
      router.replace("/login");
    } else if (isAuthenticated && isLoginRoute) {
      router.replace("/");
    }
  }, [isLoading, isAuthenticated, isLoginRoute, router]);

  if (isLoading) {
    return (
      <div
        style={{ backgroundColor: colors.bgPrimary }}
        className="min-h-screen w-full flex flex-col items-center justify-center gap-3"
      >
        <div
          style={{
            backgroundColor: colors.accentBg,
            borderColor: colors.accent,
            color: colors.accent,
          }}
          className="h-12 w-12 rounded-xl border flex items-center justify-center animate-pulse"
        >
          <Cpu className="h-6 w-6" />
        </div>
        <p
          style={{ fontSize: fonts.sm, color: colors.textSecondary }}
          className="font-semibold"
        >
          Verifying session...
        </p>
      </div>
    );
  }

  // Render full-screen Login page without Sidebar/Topbar
  if (isLoginRoute) {
    if (isAuthenticated) return null;
    return <>{children}</>;
  }

  // Never render protected pages until authenticated (pushing to /login)
  if (!isAuthenticated) {
    return null;
  }

  return (
    <div className="flex min-h-screen w-full">
      <Sidebar
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed((prev) => !prev)}
      />

      <div className="flex-1 flex flex-col min-w-0 w-full">
        <Topbar
          onToggleSidebar={() => setIsSidebarCollapsed((prev) => !prev)}
        />

        {/* Full-bleed responsive container (No max-w-7xl cap for TV screens) */}
        <main className="flex-1 w-full p-2 md:p-3 xl:p-4">{children}</main>
      </div>
    </div>
  );
}
