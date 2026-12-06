"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Flame, LayoutGrid, ShieldCheck, TrendingUp } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";

export function MobileBottomNav() {
  const pathname = usePathname();
  const { openMarketSelector, marketSelectorOpen } = useApp();

  const tabBase =
    "relative flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors";

  const renderLink = (href: string, label: string, Icon: typeof TrendingUp) => {
    const active = pathname === href && !marketSelectorOpen;
    return (
      <Link
        key={href}
        id={`mobile-nav-${label.toLowerCase()}`}
        href={href}
        className={`${tabBase} ${active ? "font-semibold text-accent-text" : "text-ink-secondary"}`}
      >
        {active ? (
          <span className="absolute inset-x-4 top-0 h-[2px] rounded-full bg-accent" />
        ) : null}
        <Icon className="h-[21px] w-[21px]" />
        <span>{label}</span>
      </Link>
    );
  };

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <div className="grid h-[64px] grid-cols-5">
        {renderLink("/", "Trade", TrendingUp)}
        {renderLink("/perps", "Perps", Flame)}

        <button
          id="mobile-nav-markets"
          type="button"
          onClick={() => openMarketSelector("browse")}
          className={`${tabBase} ${
            marketSelectorOpen ? "font-semibold text-accent-text" : "text-ink-secondary hover:text-ink"
          }`}
        >
          {marketSelectorOpen ? (
            <span className="absolute inset-x-4 top-0 h-[2px] rounded-full bg-accent" />
          ) : null}
          <LayoutGrid className="h-[21px] w-[21px]" />
          <span>Markets</span>
        </button>

        {renderLink("/earn", "Earn", Activity)}
        {renderLink("/proof", "Reserves", ShieldCheck)}
      </div>
    </nav>
  );
}
