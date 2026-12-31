"use client";

import React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Sun,
  Moon,
  LogOut,
  LogIn,
  Type,
  Menu,
} from "lucide-react";
import { useTheme, FontScale } from "@/context/ThemeContext";
import { useAuth } from "@/context/AuthContext";
import type { StatusWarnings } from "@/hooks/useStatusWarnings";
import WarningBadge from "./WarningBadge";

interface TopbarProps {
  onToggleSidebar: () => void;
  statusWarnings: StatusWarnings;
}

export default function Topbar({ onToggleSidebar, statusWarnings }: TopbarProps) {
  const router = useRouter();
  const { mode, toggleMode, fontScale, setFontScale, fonts, colors } = useTheme();
  const { user, isAuthenticated, logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
  };

  return (
    <header
      style={{
        backgroundColor: colors.bgShell,
        borderColor: colors.shellBorder,
      }}
      className="h-16 w-full sticky top-0 z-20 border-b px-3 sm:px-4 xl:px-8 flex items-center justify-between gap-4 transition-colors duration-200"
    >
      {/* Left: Sidebar Toggle + CUMI logo */}
      <div className="flex items-center gap-3.5">
        <button
          onClick={onToggleSidebar}
          style={{
            backgroundColor: colors.bgPrimary,
            borderColor: colors.border,
            color: colors.textSecondary,
          }}
          className="relative p-2 rounded-lg border hover:opacity-80 transition"
          aria-label="Toggle Sidebar"
        >
          <Menu className="h-4 w-4" />
          {/* Phone / tablet: the sidebar is hidden, so its warning count is shown here */}
          <WarningBadge warnings={statusWarnings} className="lg:hidden absolute -top-2 -right-2.5" />
        </button>

        <Image
          src="/cumi-logo.png"
          alt="CUMI"
          width={256}
          height={256}
          loading="eager"
          className="h-9 sm:h-12 w-auto shrink-0"
        />
      </div>

      {/* Right: Font Scale + Dark/Light Mode + User Auth + Murugappa logo.
          Small laptops and tablets show the buttons without text, to leave room for the logos */}
      <div className="flex items-center gap-2 sm:gap-3">
        {/* Font Scale Switcher (Compact / Default / Large for TV) */}
        <div
          style={{
            backgroundColor: colors.bgPrimary,
            borderColor: colors.border,
          }}
          className="hidden md:flex items-center gap-1 p-1 rounded-lg border"
        >
          <Type style={{ color: colors.textMuted }} className="h-3.5 w-3.5 ml-1.5 mr-1" />
          {(["compact", "default", "large"] as FontScale[]).map((scale) => (
            <button
              key={scale}
              onClick={() => setFontScale(scale)}
              style={{
                fontSize: fonts.xs,
                backgroundColor: fontScale === scale ? colors.accentBg : "transparent",
                color: fontScale === scale ? colors.accent : colors.textMuted,
              }}
              className="px-2.5 py-0.5 rounded capitalize font-medium transition"
            >
              {scale === "large" ? "Large (TV)" : scale}
            </button>
          ))}
        </div>

        {/* Light / Dark Mode Switch */}
        <button
          onClick={toggleMode}
          style={{
            backgroundColor: colors.bgPrimary,
            borderColor: colors.border,
            color: colors.textPrimary,
            fontSize: fonts.xs,
          }}
          className="flex items-center gap-2 px-3 py-2 rounded-lg border font-medium hover:opacity-85 transition"
          title="Toggle Dark / Light Mode"
        >
          {mode === "dark" ? (
            <>
              <Sun className="h-4 w-4 text-amber-400" />
              <span className="hidden sm:inline md:hidden xl:inline">Light Mode</span>
            </>
          ) : (
            <>
              <Moon className="h-4 w-4 text-sky-600" />
              <span className="hidden sm:inline md:hidden xl:inline">Dark Mode</span>
            </>
          )}
        </button>

        {/* Auth User Info & Login/Logout */}
        {isAuthenticated && user ? (
          <div className="flex items-center gap-2 sm:gap-3 sm:pl-1">
            <div className="hidden lg:block text-right">
              <p
                style={{ fontSize: fonts.sm, color: colors.shellTextPrimary }}
                className="font-semibold leading-none"
              >
                {user.name}
              </p>
              <p
                style={{ fontSize: fonts.xs, color: colors.shellTextMuted }}
                className="mt-1 uppercase"
              >
                {user.role}
              </p>
            </div>

            <div
              style={{
                backgroundColor: colors.accentBg,
                borderColor: colors.accent,
                color: colors.accent,
                fontSize: fonts.sm,
              }}
              className="h-9 w-9 rounded-full border flex items-center justify-center font-bold shrink-0"
            >
              {user.initials}
            </div>

            <button
              onClick={handleLogout}
              title="Logout"
              aria-label="Logout"
              style={{
                backgroundColor: colors.bgPrimary,
                borderColor: colors.border,
                color: colors.textSecondary,
                fontSize: fonts.xs,
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border font-medium hover:text-rose-500 transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline md:hidden xl:inline">Logout</span>
            </button>
          </div>
        ) : (
          <button
            onClick={() => router.push("/login")}
            style={{
              backgroundColor: colors.accentBg,
              borderColor: colors.accent,
              color: colors.accent,
              fontSize: fonts.sm,
            }}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border font-semibold"
          >
            <LogIn className="h-4 w-4" />
            <span>Operator Login</span>
          </button>
        )}

        {/* White plate: the red logo is hard to read on the dark bar */}
        <span className="h-9 sm:h-12 px-1.5 py-0.5 rounded-lg bg-white flex items-center shrink-0">
          <Image
            src="/murugappa-logo.png"
            alt="Murugappa"
            width={355}
            height={256}
            loading="eager"
            className="h-full w-auto"
          />
        </span>
      </div>
    </header>
  );
}