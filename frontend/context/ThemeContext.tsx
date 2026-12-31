"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

export type ThemeMode = "dark" | "light";
export type FontScale = "compact" | "default" | "large";

export interface ThemeFontSizes {
  xs: string;
  sm: string;
  base: string;
  lg: string;
  xl: string;
  "2xl": string;
  "3xl": string;
}

export interface ThemeColors {
  bgPrimary: string;
  bgSecondary: string;
  bgShell: string;
  shellBorder: string;
  shellTextPrimary: string;
  shellTextSecondary: string;
  shellTextMuted: string;
  shellAccent: string;
  shellAccentBg: string;
  bgCard: string;
  bgHover: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentBg: string;
  chartGrid: string;
  chartBarBg: string;
}

interface ThemeContextType {
  mode: ThemeMode;
  fontScale: FontScale;
  fontFamily: string;
  fonts: ThemeFontSizes;
  colors: ThemeColors;
  toggleMode: () => void;
  setMode: (mode: ThemeMode) => void;
  setFontScale: (scale: FontScale) => void;
}

const FONT_SCALE_MAP: Record<FontScale, ThemeFontSizes> = {
  compact: {
    xs: "0.75rem",  // 11px
    sm: "0.875rem",    // 12px
    base: "0.95rem", // 14px
    lg: "1.125rem",       // 16px
    xl: "1.375rem",   // 18px
    "2xl": "1.65rem",// 22px
    "3xl": "1.75rem", // 28px
  },
  default: {
    xs: "0.85rem",    // 12px
    sm: "0.975rem",   // 14px
    base: "1rem",     // 16px
    lg: "1.225rem",   // 18px
    xl: "1.35rem",    // 20px
    "2xl": "1.8rem",  // 24px
    "3xl": "1.975rem",// 30px
  },
  large: {
    xs: "0.975rem",   // 14px
    sm: "1.1rem",       // 16px
    base: "1.225rem", // 18px
    lg: "1.35rem",    // 21.6px (Great for TV screens)
    xl: "1.6rem",     // 25.6px
    "2xl": "2rem",    // 32px
    "3xl": "2.4rem",  // 40px
  },
};

const COLOR_THEMES: Record<ThemeMode, ThemeColors> = {
  dark: {
    bgPrimary: "#020617",   // slate-950
    bgSecondary: "#0f172a", // slate-900
    bgShell: "#0f172a",
    shellBorder: "#1e293b",
    shellTextPrimary: "#f8fafc",
    shellTextSecondary: "#cbd5e1",
    shellTextMuted: "#64748b",
    shellAccent: "#22d3ee",
    shellAccentBg: "rgba(34, 211, 238, 0.12)",
    bgCard: "#0f172a",
    bgHover: "#1e293b",
    border: "#1e293b",
    textPrimary: "#f8fafc",
    textSecondary: "#cbd5e1",
    textMuted: "#64748b",
    accent: "#22d3ee",      // cyan-400
    accentBg: "rgba(34, 211, 238, 0.12)",
    chartGrid: "#1e293b",
    chartBarBg: "#334155",
  },
  light: {
    bgPrimary: "#f1f5f9",   // slate-100
    bgSecondary: "#ffffff", // white
    bgShell: "#1e293b",      // slate-800
    shellBorder: "#334155",
    shellTextPrimary: "#f8fafc",
    shellTextSecondary: "#cbd5e1",
    shellTextMuted: "#94a3b8",
    shellAccent: "#38bdf8",
    shellAccentBg: "rgba(56, 189, 248, 0.14)",
    bgCard: "#ffffff",
    bgHover: "#e2e8f0",
    border: "#cbd5e1",
    textPrimary: "#0f172a",
    textSecondary: "#334155",
    textMuted: "#64748b",
    accent: "#0284c7",      // sky-600
    accentBg: "rgba(2, 132, 199, 0.1)",
    chartGrid: "#e2e8f0",
    chartBarBg: "#cbd5e1",
  },
};

const STORAGE_MODE_KEY = "axium-theme-mode";
const STORAGE_SCALE_KEY = "axium-font-scale";

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>("dark");
  const [fontScale, setFontScaleState] = useState<FontScale>("default");

  // 1. Read saved preferences from localStorage on client mount
  useEffect(() => {
    const savedMode = localStorage.getItem(STORAGE_MODE_KEY) as ThemeMode | null;
    const savedScale = localStorage.getItem(STORAGE_SCALE_KEY) as FontScale | null;

    if (savedMode === "dark" || savedMode === "light") {
      setModeState(savedMode);
    }
    if (savedScale && FONT_SCALE_MAP[savedScale]) {
      setFontScaleState(savedScale);
    }
  }, []);

  // 2. Sync <html> dark class whenever mode changes (do NOT overwrite localStorage here)
  useEffect(() => {
    const root = document.documentElement;
    if (mode === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [mode]);

  // 3. Persist directly to localStorage when user changes theme
  const setMode = (newMode: ThemeMode) => {
    setModeState(newMode);
    localStorage.setItem(STORAGE_MODE_KEY, newMode);
  };

  const toggleMode = () => {
    setModeState((prev) => {
      const next: ThemeMode = prev === "dark" ? "light" : "dark";
      localStorage.setItem(STORAGE_MODE_KEY, next);
      return next;
    });
  };

  const setFontScale = (scale: FontScale) => {
    setFontScaleState(scale);
    localStorage.setItem(STORAGE_SCALE_KEY, scale);
  };

  const value: ThemeContextType = {
    mode,
    fontScale,
    // Same font as globals.css. It must be set here too, because plain <div>, <label> and chart
    // text take their font from the wrapper below.
    fontFamily: "Calibri, Carlito, 'Segoe UI', Arial, sans-serif",
    fonts: FONT_SCALE_MAP[fontScale],
    colors: COLOR_THEMES[mode],
    toggleMode,
    setMode,
    setFontScale,
  };

  return (
    <ThemeContext.Provider value={value}>
      <div
        style={{
          fontFamily: value.fontFamily,
          backgroundColor: value.colors.bgPrimary,
          color: value.colors.textPrimary,
          minHeight: "100vh",
          width: "100%",
        }}
        className="transition-colors duration-200"
      >
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}