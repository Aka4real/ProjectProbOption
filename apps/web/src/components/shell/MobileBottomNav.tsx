"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Briefcase, ShieldCheck, TrendingUp } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";

/**
 * Fixed Mobile Bottom Tab Bar (< 768px) with safe-area padding and >= 44x44px touch targets.
 */
export function MobileBottomNav() {
  const pathname = usePathname();
  const { positions, setPositionsOpen } = useApp();

  const links = [
    { href: "/", label: "Trade", icon: TrendingUp },
    { href: "/earn", label: "Earn", icon: Activity },
    { href: "/proof", label: "Proof", icon: ShieldCheck },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E7E5E0] bg-white/95 backdrop-blur pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <div className="grid h-[64px] grid-cols-4">
        {links.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                active ? "text-[#0F766E] font-semibold" : "text-[#57534E]"
              }`}
            >
              <Icon className="h-[22px] w-[22px]" />
              <span>{item.label}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setPositionsOpen(true)}
          className="relative flex min-h-[44px] flex-col items-center justify-center gap-1 text-[11px] font-medium text-[#57534E] transition-colors hover:text-[#141413]"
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
