"use client";

import React from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useTheme } from "@/context/ThemeContext";

/** Class for the selections of a page: hidden on phones and tablets until the menu is open. */
export const filterMenuClass = (isOpen: boolean) => (isOpen ? "" : "max-lg:hidden");

/**
 * Phones and tablets only: the bar that opens / closes the selections of a page, so the chart is
 * seen first. It shows what is selected now. Laptops (1024px and wider) always show the selections.
 */
export default function FilterMenuButton({
  isOpen,
  onToggle,
  summary,
}: {
  isOpen: boolean;
  onToggle: () => void;
  summary: string;
}) {
  const { fonts, colors } = useTheme();
  return (
    <button
      type="button"
      aria-expanded={isOpen}
      onClick={onToggle}
      style={{
        backgroundColor: colors.bgPrimary,
        borderColor: isOpen ? colors.accent : colors.border,
        color: colors.textPrimary,
        fontSize: fonts.xs,
      }}
      className="lg:hidden w-full flex items-center gap-2 px-3 py-2 rounded-xl border font-bold cursor-pointer"
    >
      <SlidersHorizontal style={{ color: colors.accent }} className="h-4 w-4 shrink-0" />
      Filters
      <span style={{ color: colors.textMuted }} className="flex-1 min-w-0 truncate text-right font-semibold">
        {summary}
      </span>
      <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} />
    </button>
  );
}
