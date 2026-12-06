"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Flame, LayoutGrid, MessagesSquare, TrendingUp } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";

export function MobileBottomNav() {
  const pathname = usePathname();
  const { openMarketSelector, marketSelectorOpen } = useApp();

  const tabBase =
    "relative flex h-full min-w-0 flex-col items-center justify-center gap-1 rounded-full px-1 text-[10px] font-medium leading-none tracking-[-0.01em] transition-all duration-150 active:scale-[0.96] min-[380px]:text-[11px]";

  const tabActive = "bg-accent-soft font-semibold text-accent-text";
  const tabInactive = "text-ink-secondary hover:bg-surface-muted/60 hover:text-ink";

  const renderLink = (
    href: string,
    label: string,
    Icon: typeof TrendingUp,
    extraClassName = "",
  ) => {
    const isRouteMatch =
      href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
    const active = isRouteMatch && !marketSelectorOpen;
    return (
      <Link
        key={href}
        id={`mobile-nav-${label.toLowerCase()}`}
        href={href}
        aria-current={active ? "page" : undefined}
        className={`${tabBase} ${active ? tabActive : tabInactive} ${extraClassName}`}
      >
        <Icon className="h-[19px] w-[19px] shrink-0" strokeWidth={active ? 2.25 : 1.85} />
        <span className="max-w-full truncate whitespace-nowrap">{label}</span>
      </Link>
    );
  };

  return (
    <nav
      aria-label="Mobile navigation"
      className="pointer-events-none fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 md:hidden"
    >
      <div className="mx-auto flex max-w-[440px] items-center gap-2 min-[380px]:gap-2.5">
        <div
          role="group"
          aria-label="Primary navigation"
          className="floating-nav-pill pointer-events-auto grid h-[60px] flex-1 grid-cols-4 items-center gap-0.5 rounded-full p-1.5"
        >
          {renderLink("/", "Trade", TrendingUp)}
          {renderLink("/perps", "Perps", Flame)}

          <button
            id="mobile-nav-markets"
            type="button"
            aria-expanded={marketSelectorOpen}
            onClick={() => openMarketSelector("browse")}
            className={`${tabBase} ${marketSelectorOpen ? tabActive : tabInactive}`}
          >
            <LayoutGrid
              className="h-[19px] w-[19px] shrink-0"
              strokeWidth={marketSelectorOpen ? 2.25 : 1.85}
            />
            <span className="max-w-full truncate whitespace-nowrap">Markets</span>
          </button>

          {renderLink("/earn", "Earn", Activity)}
        </div>

        <div className="floating-nav-pill pointer-events-auto flex h-[60px] w-[74px] shrink-0 items-center justify-center rounded-full p-1.5 min-[380px]:w-[82px]">
          {renderLink("/rooms", "Rooms", MessagesSquare, "w-full")}
        </div>
      </div>
    </nav>
  );
}
