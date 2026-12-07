"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeftRight, BarChart3, Home, MessagesSquare, Wallet } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";

export function MobileBottomNav() {
  const pathname = usePathname();
  const { positions, perpPositions } = useApp();
  const totalOpenPositions = positions.length + perpPositions.length;

  const isHome = pathname === "/";
  const isMarkets = pathname === "/markets";
  const isTrade = pathname === "/trade" || pathname === "/perps";
  const isRooms = pathname === "/rooms" || pathname.startsWith("/rooms/");
  const isAssets = pathname === "/portfolio" || pathname === "/proof" || pathname === "/earn";

  const tabClass = (active: boolean) =>
    `relative flex h-full min-w-0 flex-col items-center justify-center gap-1 rounded-[22px] px-1 text-[10.5px] font-semibold leading-none tracking-[-0.01em] transition-all duration-150 active:scale-[0.95] ${
      active
        ? "bg-surface-elevated text-ink shadow-2xs"
        : "text-ink-secondary hover:text-ink"
    }`;

  return (
    <nav
      aria-label="Mobile navigation"
      className="pointer-events-none fixed inset-x-3 bottom-[calc(0.65rem+env(safe-area-inset-bottom))] z-30 md:hidden"
    >
      <div
        role="group"
        aria-label="Primary mobile tabs"
        className="floating-nav-pill pointer-events-auto mx-auto grid h-[64px] max-w-[440px] grid-cols-5 items-center gap-1 rounded-[32px] p-1.5"
      >
        <Link
          id="mobile-nav-home"
          href="/"
          aria-current={isHome ? "page" : undefined}
          className={tabClass(isHome)}
        >
          <Home
            className={`h-[19px] w-[19px] shrink-0 ${isHome ? "text-accent-text" : ""}`}
            strokeWidth={isHome ? 2.25 : 1.85}
          />
          <span className="truncate">Home</span>
        </Link>

        <Link
          id="mobile-nav-markets"
          href="/markets"
          aria-current={isMarkets ? "page" : undefined}
          className={tabClass(isMarkets)}
        >
          <BarChart3
            className={`h-[19px] w-[19px] shrink-0 ${isMarkets ? "text-accent-text" : ""}`}
            strokeWidth={isMarkets ? 2.25 : 1.85}
          />
          <span className="truncate">Markets</span>
        </Link>

        {/* Elevated Center Trade Pill */}
        <Link
          id="mobile-nav-trade"
          href="/trade"
          aria-current={isTrade ? "page" : undefined}
          className="relative flex h-full min-w-0 flex-col items-center justify-center gap-1 text-[10.5px] font-semibold leading-none tracking-[-0.01em] transition-transform duration-150 active:scale-[0.94]"
        >
          <span
            className={`flex h-[32px] w-[50px] items-center justify-center rounded-full transition-all ${
              isTrade
                ? "btn-electric ring-2 ring-accent/35"
                : "btn-electric opacity-95"
            }`}
          >
            <ArrowLeftRight className="h-[17px] w-[17px] text-white" strokeWidth={2.3} />
          </span>
          <span className={isTrade ? "text-ink" : "text-ink-secondary"}>Trade</span>
        </Link>

        <Link
          id="mobile-nav-rooms"
          href="/rooms"
          aria-current={isRooms ? "page" : undefined}
          className={tabClass(isRooms)}
        >
          <MessagesSquare
            className={`h-[19px] w-[19px] shrink-0 ${isRooms ? "text-accent-text" : ""}`}
            strokeWidth={isRooms ? 2.25 : 1.85}
          />
          <span className="truncate">Rooms</span>
        </Link>

        <Link
          id="mobile-nav-assets"
          href="/portfolio"
          aria-current={isAssets ? "page" : undefined}
          className={tabClass(isAssets)}
        >
          <span className="relative">
            <Wallet
              className={`h-[19px] w-[19px] shrink-0 ${isAssets ? "text-accent-text" : ""}`}
              strokeWidth={isAssets ? 2.25 : 1.85}
            />
            {totalOpenPositions > 0 ? (
              <span
                className="absolute -top-1 -right-1.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-accent px-1 font-mono text-[9px] font-bold text-white"
                aria-label={`${totalOpenPositions} open positions`}
              >
                {totalOpenPositions}
              </span>
            ) : null}
          </span>
          <span className="truncate">Assets</span>
        </Link>
      </div>
    </nav>
  );
}
