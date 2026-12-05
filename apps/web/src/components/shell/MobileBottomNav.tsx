"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Briefcase, LayoutGrid, ShieldCheck, TrendingUp } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";

/**
 * Fixed Mobile Bottom Tab Bar (< 768px) with safe-area padding and >= 44x44px touch targets.
 * Includes a dedicated Markets tab so the Market Explorer / + List Market studio is one tap away.
 */
export function MobileBottomNav() {
  const pathname = usePathname();
  const { positions, setPositionsOpen, openMarketSelector, marketSelectorOpen } = useApp();

  const links = [
    { href: "/", label: "Trade", icon: TrendingUp },
    { href: "/earn", label: "Earn", icon: Activity },
    { href: "/proof", label: "Proof", icon: ShieldCheck },
  ];

  const tabBase =
    "relative flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors";

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E7E5E0] bg-white/95 backdrop-blur pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <div className="grid h-[64px] grid-cols-5">
        {links.slice(0, 1).map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href && !marketSelectorOpen;
          return (
            <Link
              key={item.href}
              id={`mobile-nav-${item.label.toLowerCase()}`}
              href={item.href}
              className={`${tabBase} ${active ? "font-semibold text-[#0F766E]" : "text-[#57534E]"}`}
            >
              {active ? (
                <span className="absolute inset-x-5 top-0 h-[2px] rounded-full bg-[#0F766E]" />
              ) : null}
              <Icon className="h-[22px] w-[22px]" />
              <span>{item.label}</span>
            </Link>
          );
        })}

        <button
          id="mobile-nav-markets"
          type="button"
          onClick={() => openMarketSelector("browse")}
          className={`${tabBase} ${marketSelectorOpen ? "font-semibold text-[#0F766E]" : "text-[#57534E] hover:text-[#141413]"}`}
        >
          {marketSelectorOpen ? (
            <span className="absolute inset-x-5 top-0 h-[2px] rounded-full bg-[#0F766E]" />
          ) : null}
          <LayoutGrid className="h-[22px] w-[22px]" />
          <span>Markets</span>
        </button>

        {links.slice(1).map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href && !marketSelectorOpen;
          return (
            <Link
              key={item.href}
              id={`mobile-nav-${item.label.toLowerCase()}`}
              href={item.href}
              className={`${tabBase} ${active ? "font-semibold text-[#0F766E]" : "text-[#57534E]"}`}
            >
              {active ? (
                <span className="absolute inset-x-5 top-0 h-[2px] rounded-full bg-[#0F766E]" />
              ) : null}
              <Icon className="h-[22px] w-[22px]" />
              <span>{item.label}</span>
            </Link>
          );
        })}

        <button
          id="mobile-nav-positions"
          type="button"
          onClick={() => setPositionsOpen(true)}
          className={`${tabBase} text-[#57534E] hover:text-[#141413]`}
        >
          <div className="relative">
            <Briefcase className="h-[22px] w-[22px]" />
            {positions.length > 0 ? (
              <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#0F766E] px-1 font-mono text-[10px] font-semibold tabular-nums text-white">
                {positions.length}
              </span>
            ) : null}
          </div>
          <span>Positions</span>
        </button>
      </div>
    </nav>
  );
}
