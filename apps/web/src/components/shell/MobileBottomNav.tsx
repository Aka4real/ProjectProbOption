"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  BarChart3,
  Home,
  LayoutGrid,
  Vault,
} from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";

export function MobileBottomNav({
  navDrawerOpen,
  onOpenNavDrawer,
}: {
  navDrawerOpen: boolean;
  onOpenNavDrawer: () => void;
}) {
  const pathname = usePathname();
  const { positions, perpPositions } = useApp();
  const totalOpenPositions = positions.length + perpPositions.length;

  const isHome = pathname === "/home";
  const isMarkets = pathname === "/markets";
  const isTrade = pathname === "/trade" || pathname === "/perps";
  const isVault = pathname === "/vault" || pathname === "/portfolio";
  const isToolsRoute =
    pathname === "/rooms" ||
    pathname.startsWith("/rooms/") ||
    pathname === "/earn" ||
    pathname === "/proof";

  const tabClass = (active: boolean) =>
    `relative flex h-full min-w-0 flex-col items-center justify-center gap-1 rounded-full px-1 text-[10.5px] font-semibold leading-none tracking-[-0.01em] transition-all duration-150 active:scale-[0.95] ${
      active
        ? "bg-contrast text-contrast-ink shadow-2xs"
        : "text-ink-secondary hover:text-ink"
    }`;

  return (
    <nav
      aria-label="Mobile navigation"
      className="pointer-events-none fixed inset-x-3 bottom-[calc(0.65rem+env(safe-area-inset-bottom))] z-30 md:hidden"
    >
      <div className="mx-auto flex max-w-[440px] items-center gap-2.5">
        {/* Left Grouped Pill: 4 Core Destinations */}
        <div
          role="group"
          aria-label="Primary tabs"
          className="floating-nav-pill pointer-events-auto grid h-[62px] flex-1 grid-cols-4 items-center gap-1 rounded-full p-1.5"
        >
          <Link
            id="mobile-nav-home"
            href="/home"
            aria-current={isHome && !navDrawerOpen ? "page" : undefined}
            className={tabClass(isHome && !navDrawerOpen)}
          >
            <Home className="h-[18px] w-[18px] shrink-0" strokeWidth={isHome ? 2.25 : 1.85} />
            <span className="truncate">Home</span>
          </Link>

          <Link
            id="mobile-nav-markets"
            href="/markets"
            aria-current={isMarkets && !navDrawerOpen ? "page" : undefined}
            className={tabClass(isMarkets && !navDrawerOpen)}
          >
            <BarChart3
              className="h-[18px] w-[18px] shrink-0"
              strokeWidth={isMarkets ? 2.25 : 1.85}
            />
            <span className="truncate">Markets</span>
          </Link>

          <Link
            id="mobile-nav-trade"
            href="/trade"
            aria-current={isTrade && !navDrawerOpen ? "page" : undefined}
            className={tabClass(isTrade && !navDrawerOpen)}
          >
            <ArrowLeftRight
              className="h-[18px] w-[18px] shrink-0"
              strokeWidth={isTrade ? 2.25 : 1.85}
            />
            <span className="truncate">Trade</span>
          </Link>

          <Link
            id="mobile-nav-vault"
            href="/vault"
            aria-current={isVault && !navDrawerOpen ? "page" : undefined}
            className={tabClass(isVault && !navDrawerOpen)}
          >
            <span className="relative">
              <Vault className="h-[18px] w-[18px] shrink-0" strokeWidth={isVault ? 2.25 : 1.85} />
              {totalOpenPositions > 0 ? (
                <span
                  className="absolute -top-1 -right-2 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-accent px-1 font-mono text-[9px] font-bold text-white"
                  aria-label={`${totalOpenPositions} open positions`}
                >
                  {totalOpenPositions}
                </span>
              ) : null}
            </span>
            <span className="truncate">Vault</span>
          </Link>
        </div>

        {/* Separated 5th Floating Pill: Opens Side Navigation & Tools Drawer */}
        <div className="floating-nav-pill pointer-events-auto flex h-[62px] w-[70px] shrink-0 items-center justify-center rounded-full p-1.5">
          <button
            id="mobile-nav-tools"
            type="button"
            aria-expanded={navDrawerOpen}
            aria-label="Open tools, strategies, and appearance drawer"
            onClick={onOpenNavDrawer}
            className={`${tabClass(navDrawerOpen || isToolsRoute)} w-full`}
          >
            <LayoutGrid
              className="h-[18px] w-[18px] shrink-0"
              strokeWidth={navDrawerOpen || isToolsRoute ? 2.25 : 1.85}
            />
            <span className="truncate">Tools</span>
          </button>
        </div>
      </div>
    </nav>
  );
}
