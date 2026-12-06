"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Briefcase,
  Flame,
  Plus,
  Search,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { formatUsdc, truncatePubkey } from "../../lib/format";
import { Badge } from "../ui/Primitives";

const NAV_ITEMS = [
  { href: "/", label: "Trade", icon: TrendingUp },
  { href: "/perps", label: "Perps", icon: Flame },
  { href: "/earn", label: "Earn", icon: Activity },
  { href: "/proof", label: "Reserves", icon: ShieldCheck },
];

export function TopHeader() {
  const pathname = usePathname();
  const {
    network,
    setNetwork,
    activePubkey,
    activeWalletKind,
    balances,
    markets,
    positions,
    perpPositions,
    setPositionsOpen,
    setWalletModalOpen,
    openMarketSelector,
  } = useApp();

  const totalOpenPositions = positions.length + perpPositions.length;

  return (
    <header className="sticky top-0 z-30 h-[58px] border-b border-[#E7E5E0] bg-white/92 backdrop-blur-md md:h-[66px]">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-1.5 px-3 sm:gap-2 sm:px-4 md:px-6 lg:px-8">
        {/* Left: Brand Mark + Primary Nav */}
        <div className="flex min-w-0 items-center gap-3 sm:gap-5">
          <Link
            href="/"
            className="group flex shrink-0 items-center gap-1.5 text-[14px] font-bold tracking-[-0.025em] text-[#141413] min-[380px]:gap-2 min-[380px]:text-[15px] sm:gap-2.5 sm:text-[17px]"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#0F766E] text-white shadow-2xs transition-transform group-hover:scale-[1.03] sm:h-8 sm:w-8">
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5 sm:h-4 sm:w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M4 18h6l5-12h5" />
                <circle cx="15" cy="6" r="1.5" fill="currentColor" stroke="none" />
              </svg>
            </span>
            <span>ProbOption</span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="editorial-well hidden items-center gap-0.5 rounded-xl border border-[#E7E5E0]/80 p-1 md:flex"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-all ${
                    active
                      ? "bg-white text-[#141413] shadow-2xs"
                      : "text-[#57534E] hover:text-[#141413]"
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${active ? "text-[#0F766E]" : "text-[#8A8680]"}`} />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Center/Right: Markets, Add Market, Network, Positions, Wallet */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={() => openMarketSelector("browse")}
            className="hidden min-h-[38px] items-center gap-2 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3 text-[12px] font-medium text-[#57534E] transition-colors hover:border-[#0F766E] hover:bg-white hover:text-[#141413] xl:inline-flex"
            title="Browse Markets (⌘K)"
          >
            <Search className="h-3.5 w-3.5 text-[#8A8680]" />
            <span>Markets ({markets.length})</span>
            <kbd className="rounded border border-[#E7E5E0] bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#8A8680]">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => openMarketSelector("list")}
            className="hidden min-h-[38px] items-center gap-1 rounded-xl border border-[#0F766E]/25 bg-[#F0FDFA] px-2.5 text-[12px] font-semibold text-[#0F766E] transition-colors hover:bg-[#0F766E] hover:text-white lg:inline-flex"
            title="Add or create a prediction market"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Market</span>
          </button>

          {/* Network Switcher */}
          <div
            className="editorial-well inline-flex shrink-0 rounded-full border border-[#E7E5E0] p-0.5"
            role="group"
            aria-label="Network selector"
          >
            <button
              type="button"
              onClick={() => setNetwork("devnet")}
              className={`min-h-[30px] whitespace-nowrap rounded-full px-1.5 text-[10.5px] font-semibold transition-all min-[380px]:px-2 min-[380px]:text-[11px] sm:min-h-[34px] sm:px-3 sm:text-[12px] ${
                network === "devnet"
                  ? "bg-white text-[#B45309] shadow-2xs"
                  : "text-[#57534E] hover:text-[#141413]"
              }`}
            >
              Testnet
            </button>
            <button
              type="button"
              onClick={() => setNetwork("mainnet")}
              className={`min-h-[30px] whitespace-nowrap rounded-full px-1.5 text-[10.5px] font-semibold transition-all min-[380px]:px-2 min-[380px]:text-[11px] sm:min-h-[34px] sm:px-3 sm:text-[12px] ${
                network === "mainnet"
                  ? "bg-white text-[#0F766E] shadow-2xs"
                  : "text-[#57534E] hover:text-[#141413]"
              }`}
            >
              Mainnet
            </button>
          </div>

          {/* Desktop Positions Trigger */}
          <button
            type="button"
            onClick={() => setPositionsOpen(true)}
            className="hidden min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E7E5E0] bg-white px-3 text-[13px] font-semibold text-[#141413] transition-colors hover:border-[#0F766E] md:inline-flex"
          >
            <Briefcase className="h-4 w-4 text-[#57534E]" />
            <span>Positions</span>
            <Badge tone={totalOpenPositions > 0 ? "brand" : "muted"} className="font-mono tabular-nums">
              {totalOpenPositions}
            </Badge>
          </button>

          {/* Wallet Button */}
          <button
            type="button"
            id="header-wallet-button"
            onClick={() => setWalletModalOpen(true)}
            className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-[12px] font-semibold transition-all sm:min-h-[40px] sm:gap-2 sm:px-3.5 sm:text-[13px] ${
              activePubkey
                ? "border border-[#E7E5E0] bg-white text-[#141413] hover:border-[#0F766E]"
                : "bg-[#0F766E] text-white hover:bg-[#0D5E58]"
            }`}
          >
            <Wallet className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
            {activePubkey ? (
              <span className="flex items-center gap-1.5 font-mono text-[12px] tabular-nums">
                <span className="hidden font-semibold text-[#0F766E] sm:inline">
                  {balances ? formatUsdc(balances.usdc) : "--"}
                </span>
                <span className="hidden text-[#8A8680] sm:inline">·</span>
                <span>
                  {activeWalletKind === "burner"
                    ? "Demo"
                    : truncatePubkey(activePubkey.toBase58(), 3)}
                </span>
              </span>
            ) : (
              <span>Connect</span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
