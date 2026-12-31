"use client";

import React from "react";
import type { StatusWarnings } from "@/hooks/useStatusWarnings";

/** Blinking red count of the machines that are not updating. Shows nothing when all machines are fine. */
export default function WarningBadge({
  warnings,
  className = "",
}: {
  warnings: StatusWarnings;
  className?: string;
}) {
  if (!warnings) return null;

  const text =
    warnings === "failed"
      ? "Could not check the machine status"
      : `${warnings} ${warnings === 1 ? "machine" : "machines"} not updating`;

  return (
    <span
      title={text}
      className={`warning-blink inline-flex items-center justify-center h-5 min-w-5 px-1 rounded-full bg-rose-600 text-white text-[12px] font-bold leading-none shrink-0 ${className}`}
    >
      <span aria-hidden="true">{warnings === "failed" ? "!" : warnings}</span>
      <span className="sr-only">{text}</span>
    </span>
  );
}
