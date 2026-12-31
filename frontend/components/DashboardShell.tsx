"use client";

import React, { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { useStatusWarnings } from "@/hooks/useStatusWarnings";
import { Cpu } from "lucide-react";

// From this width (Tailwind "lg") the sidebar is part of the page; below it, it is a slide-in menu.
const DESKTOP_QUERY = "(min-width: 1024px)";

export default function DashboardShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();
  const { fonts, colors } = useTheme();
  const statusWarnings = useStatusWarnings(isAuthenticated);

  const isLoginRoute = pathname === "/login";

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated && !isLoginRoute) {
      router.replace("/login");
    } else if (isAuthenticated && isLoginRoute) {
      router.replace("/");
    }
  }, [isLoading, isAuthenticated, isLoginRoute, router]);

  // While the slide-in menu is open: close it on Escape or when the window becomes desktop size
  useEffect(() => {
    if (!isMobileNavOpen) return;
    const close = () => setIsMobileNavOpen(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const desktop = window.matchMedia(DESKTOP_QUERY);
    window.addEventListener("keydown", onKeyDown);
    desktop.addEventListener("change", close);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      desktop.removeEventListener("change", close);
    };
  }, [isMobileNavOpen]);

  // Desktop: shrink / expand the sidebar. Phone and tablet: open / close the slide-in menu.
  const handleToggleSidebar = () => {
    if (window.matchMedia(DESKTOP_QUERY).matches) {
      setIsSidebarCollapsed((prev) => !prev);
    } else {
      setIsMobileNavOpen((prev) => !prev);
    }
  };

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
        isCollapsed={isSidebarCollapsed && !isMobileNavOpen}
        isMobileOpen={isMobileNavOpen}
        onMobileClose={() => setIsMobileNavOpen(false)}
        statusWarnings={statusWarnings}
      />

      {/* Dark background behind the slide-in menu; tapping it closes the menu */}
      {isMobileNavOpen && (
        <div
          aria-hidden="true"
          onClick={() => setIsMobileNavOpen(false)}
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
        />
      )}

      <div className="flex-1 flex flex-col min-w-0 w-full">
        <Topbar onToggleSidebar={handleToggleSidebar} statusWarnings={statusWarnings} />

        {/* Full-bleed responsive container (No max-w-7xl cap for TV screens) */}
        <main className="flex-1 w-full p-1 md:p-2 xl:p-2">{children}</main>
      </div>
    </div>
  );
}
