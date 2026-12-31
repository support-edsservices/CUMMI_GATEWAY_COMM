"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { SIDEBAR_NAVIGATION, NavItem } from "@/data/navigation";
import { useTheme } from "@/context/ThemeContext";
import type { StatusWarnings } from "@/hooks/useStatusWarnings";
import WarningBadge from "./WarningBadge";

// ---- Company branding (edit these two lines) ----
const COMPANY_LOGO = "/EDS_Logo.png"; // file inside /public
const COMPANY_NAME = "Expert Digital Support";
// Seconds for one full marquee loop (higher = slower)
const MARQUEE_SECONDS = 3;

interface SidebarProps {
  isCollapsed: boolean;
  /** Phone / tablet only: the sidebar is a slide-in menu, hidden until this is true */
  isMobileOpen: boolean;
  onMobileClose: () => void;
  /** Shown as a red count on the Machine Status Checker link */
  statusWarnings: StatusWarnings;
}

/** True when the open page is this link, or a page below it */
const isLinkOpen = (pathname: string, href: string) =>
  pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));

export default function Sidebar({
  isCollapsed,
  isMobileOpen,
  onMobileClose,
  statusWarnings,
}: SidebarProps) {
  const pathname = usePathname();
  const { fonts, colors } = useTheme();
  const [openMenus, setOpenMenus] = useState<Record<string, boolean>>({
    machines: true,
  });

  // Auto-open parent group if user navigates directly to a child route
  useEffect(() => {
    SIDEBAR_NAVIGATION.forEach((item) => {
      if (item.children?.some((child) => isLinkOpen(pathname, child.href))) {
        setOpenMenus((prev) => ({ ...prev, [item.id]: true }));
      }
    });
  }, [pathname]);

  const toggleSubMenu = (id: string) => {
    setOpenMenus((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // A parent is active when its own page or any of its child pages is open
  const isItemActive = (item: NavItem) =>
    [item.href, ...(item.children ?? []).map((child) => child.href)].some((href) =>
      isLinkOpen(pathname, href)
    );

  return (
    <aside
      onClick={(e) => {
        // Close the slide-in menu once a page link is tapped
        if ((e.target as HTMLElement).closest("a")) onMobileClose();
      }}
      style={{
        width: isCollapsed ? "78px" : "270px",
        backgroundColor: colors.bgShell,
        borderColor: colors.shellBorder,
      }}
      className={`h-dvh lg:h-screen fixed lg:sticky top-0 left-0 z-50 lg:z-30 ${
        isMobileOpen
          ? "translate-x-0"
          : "-translate-x-full invisible lg:translate-x-0 lg:visible"
      } border-r flex flex-col justify-between transition-all duration-300 ease-in-out shrink-0 select-none overflow-hidden`}
    >
      {/* Marquee animation (moves left -> right, seamless loop) */}
      <style>{`
        @keyframes sidebar-marquee-ltr {
          from { transform: translateX(-50%); }
          to   { transform: translateX(0); }
        }
        .sidebar-marquee-track {
          display: flex;
          width: max-content;
          animation: sidebar-marquee-ltr ${MARQUEE_SECONDS}s linear infinite;
        }
        .sidebar-marquee:hover .sidebar-marquee-track {
          animation-play-state: paused;
        }
        @media (prefers-reduced-motion: reduce) {
          .sidebar-marquee-track { animation: none; }
        }
      `}</style>

      {/* Top Brand Logo Section */}
      <div className="flex flex-col flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
        <div
          style={{ borderColor: colors.shellBorder }}
          className={`h-16 border-b flex items-center shrink-0 overflow-hidden ${
            isCollapsed ? "justify-center px-2" : "justify-start px-4"
          }`}
        >
          <Link
            href="/"
            className="flex items-center min-w-0 max-w-full overflow-hidden"
          >
            {isCollapsed ? (
              /* Shrunk sidebar: small icon logo */
              <Image
                src="/logo-PMMS.png"
                alt="PMMS logo"
                width={40}
                height={40}
                priority
                className="h-auto w-auto object-contain shrink-0"
              />
            ) : (
              /* Expanded sidebar: full logo image, no text */
              <Image
                src="/logo-png.png"
                alt="PMMS"
                width={280}
                height={40}
                priority
                className="h-auto w-auto max-w-full object-contain"
              />
            )}
          </Link>
        </div>

        {/* Navigation List from data/navigation.ts */}
        <nav className="p-3 space-y-1.5 mt-2">
          {SIDEBAR_NAVIGATION.map((item) => {
            const Icon = item.icon;
            const active = isItemActive(item);
            const hasChildren = Boolean(item.children && item.children.length > 0);
            const isSubOpen = Boolean(openMenus[item.id]);
            const warnings = item.href === "/machine-status" ? statusWarnings : null;

            return (
              <div key={item.id}>
                <div
                  style={{
                    backgroundColor: active ? colors.shellAccentBg : "transparent",
                    borderColor: active ? colors.shellAccent : "transparent",
                  }}
                  className={`flex items-center rounded-xl border transition-all ${
                    isCollapsed ? "justify-center" : "justify-between pr-2"
                  }`}
                >
                  {/* Primary Navigation Link */}
                  <Link
                    href={item.href}
                    title={isCollapsed ? item.label : undefined}
                    style={{
                      color: active ? colors.shellAccent : colors.shellTextSecondary,
                    }}
                    className={`relative flex-1 flex items-center gap-3 ${
                      isCollapsed ? "justify-center py-3" : warnings ? "pl-3.5 py-2.5" : "px-3.5 py-2.5"
                    } hover:opacity-90`}
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    {!isCollapsed && (
                      <span
                        style={{ fontSize: fonts.sm }}
                        // With a count next to it, a long name may use two lines (Large font)
                        className={`font-medium ${warnings ? "leading-tight" : "whitespace-nowrap"}`}
                      >
                        {item.label}
                      </span>
                    )}
                    <WarningBadge
                      warnings={warnings}
                      className={isCollapsed ? "absolute top-1 right-1" : "ml-auto"}
                    />
                  </Link>

                  {/* Badge & Nested Expand Arrow (Hidden when shrunk) */}
                  {!isCollapsed && (
                    <div className="flex items-center gap-1.5">
                      {item.badge && (
                        <span
                          style={{
                            fontSize: fonts.xs,
                            backgroundColor: colors.bgPrimary,
                            color: colors.accent,
                            borderColor: colors.border,
                          }}
                          className="px-2 py-0.5 rounded-full border font-semibold"
                        >
                          {item.badge}
                        </span>
                      )}

                      {hasChildren && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            toggleSubMenu(item.id);
                          }}
                          style={{ color: colors.shellTextMuted }}
                          className="p-1 rounded-lg hover:opacity-80"
                          aria-label={`Expand ${item.label}`}
                        >
                          <ChevronDown
                            className={`h-4 w-4 transition-transform duration-200 ${
                              isSubOpen ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Nested Sub-Menu (Only visible when sidebar is expanded & sub-menu is open) */}
                {!isCollapsed && hasChildren && isSubOpen && (
                  <div
                    style={{ borderColor: colors.shellBorder }}
                    className="ml-6 mt-1.5 pl-3 border-l space-y-1"
                  >
                    {item.children!.map((subItem) => {
                      const SubIcon = subItem.icon;
                      const subActive = pathname === subItem.href;
                      return (
                        <Link
                          key={subItem.id}
                          href={subItem.href}
                          style={{
                            fontSize: fonts.xs,
                            color: subActive
                              ? colors.shellAccent
                              : colors.shellTextSecondary,
                            backgroundColor: subActive
                              ? colors.shellAccentBg
                              : "transparent",
                          }}
                          className="flex items-center justify-between px-3 py-2 rounded-lg font-medium hover:opacity-90 transition"
                        >
                          <div className="flex items-center gap-2.5">
                            {SubIcon && <SubIcon className="h-3.5 w-3.5 shrink-0" />}
                            <span>{subItem.label}</span>
                          </div>
                          {subItem.badge && (
                            <span
                              style={{ fontSize: fonts.xs }}
                              className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 font-semibold"
                            >
                              {subItem.badge}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      {/* Bottom: Company Logo + Company Name (marquee, left -> right) */}
      <div
        style={{ borderColor: colors.shellBorder }}
        className="border-t shrink-0 flex flex-col items-center gap-2 px-3 py-3 overflow-hidden "
      >
        <div className='rounded-full p-1 flex items-center justify-center'>
          <Image
            src={COMPANY_LOGO}
            alt={COMPANY_NAME}
            width={isCollapsed ? 40 : 56}
            height={isCollapsed ? 40 : 56}
            className={`object-contain shrink-0 transition-all duration-300 ${
              isCollapsed ? "h-10 w-10" : "h-14 w-12"
            }`}
          />
        </div>
        

        {!isCollapsed && (
          <div
            title={COMPANY_NAME}
            className="sidebar-marquee relative w-full overflow-hidden"
          >
            <div className="sidebar-marquee-track">
              {/* Two identical copies make the loop seamless */}
              {[0, 1].map((copy) => (
                <span
                  key={copy}
                  aria-hidden={copy === 1}
                  style={{
                    fontSize: fonts.xs,
                    color: colors.shellTextSecondary,
                  }}
                  className="whitespace-nowrap font-semibold tracking-wide pr-10"
                >
                  {COMPANY_NAME}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}