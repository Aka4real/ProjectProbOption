"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Briefcase, ShieldCheck, TrendingUp, Wallet } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { formatUsdc, truncatePubkey } from "../../lib/format";
import { Badge } from "../ui/Primitives";

const NAV_ITEMS = [
  { href: "/", label: "Trade", icon: TrendingUp },
  { href: "/earn", label: "Earn", icon: Activity },
  { href: "/proof", label: "Proof", icon: ShieldCheck },
];

export function TopHeader() {
  const pathname = usePathname();
  const {
    network,
    setNetwork,
    capabilities,
    activePubkey,
    activeWalletKind,
    balances,
    positions,
    mainnetScorecard,
    setPositionsOpen,
    setWalletModalOpen,
  } = useApp();

  const organicSwaps = mainnetScorecard.segments.external_organic.realPmAmmSwaps;

  return (
    <header className="sticky top-0 z-30 h-[56px] border-b border-[#E7E5E0] bg-white/95 backdrop-blur md:h-[64px]">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-2 px-4 md:px-6 lg:px-8">
        {/* Left: Wordmark + Desktop Inline Nav */}
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="flex items-center gap-2 text-[17px] font-bold tracking-[-0.02em] text-[#141413]"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0F766E] font-mono text-[13px] font-bold text-white">
              P
            </span>
            <span>ProbOption</span>
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-xl px-3.5 py-2 text-[14px] font-medium transition-colors ${
                    active
                      ? "bg-[#F3F2EE] text-[#141413] font-semibold"
                      : "text-[#57534E] hover:bg-[#FAF9F6] hover:text-[#141413]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Right: Mainnet Scorecard Pill, Network Toggle, Positions Trigger, Wallet */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Link
            href="/proof"
            className="hidden items-center gap-1.5 rounded-full border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-1.5 text-[12px] font-medium text-[#57534E] transition-colors hover:border-[#0F766E] hover:text-[#141413] lg:inline-flex"
            title="Live Mainnet $PREDICT pm-AMM Scorecard (Devnet excluded)"
          >
            <span className="h-2 w-2 rounded-full bg-[#0F766E]" aria-hidden="true" />
            <span>Mainnet $PREDICT</span>
            <span className="font-mono font-semibold tabular-nums text-[#141413]">
              {organicSwaps} swaps
            </span>
          </Link>

          {/* Network Switcher: Devnet Sandbox vs Mainnet Beta */}
          <div
            className="inline-flex shrink-0 rounded-full border border-[#E7E5E0] bg-[#F3F2EE] p-0.5"
            role="group"
            aria-label="Network selector"
          >
            <button
              type="button"
              onClick={() => setNetwork("devnet")}
              className={`min-h-[32px] whitespace-nowrap rounded-full px-2 text-[11px] font-semibold transition-colors sm:min-h-[34px] sm:px-2.5 sm:text-[12px] ${
                network === "devnet"
                  ? "bg-white text-[#B45309] shadow-2xs"
                  : "text-[#57534E] hover:text-[#141413]"
              }`}
            >
              Devnet
            </button>
            <button
              type="button"
              onClick={() => setNetwork("mainnet")}
              className={`min-h-[32px] whitespace-nowrap rounded-full px-2 text-[11px] font-semibold transition-colors sm:min-h-[34px] sm:px-2.5 sm:text-[12px] ${
                network === "mainnet"
                  ? "bg-white text-[#0F766E] shadow-2xs"
                  : "text-[#57534E] hover:text-[#141413]"
              }`}
            >
              Mainnet<span className="hidden sm:inline"> · $25</span>
            </button>
          </div>

          {/* Desktop Positions Trigger */}
          <button
            type="button"
            onClick={() => setPositionsOpen(true)}
            className="hidden min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E7E5E0] bg-white px-3 text-[13px] font-medium text-[#141413] transition-colors hover:border-[#0F766E] md:inline-flex"
          >
            <Briefcase className="h-4 w-4 text-[#57534E]" />
            <span>Positions</span>
            <Badge tone={positions.length > 0 ? "brand" : "muted"} className="font-mono tabular-nums">
              {positions.length}
            </Badge>
          </button>

          {/* Wallet Button */}
          <button
            type="button"
            onClick={() => setWalletModalOpen(true)}
            className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-[12px] font-semibold transition-colors sm:min-h-[40px] sm:gap-2 sm:px-3.5 sm:text-[13px] ${
              activePubkey
                ? "border border-[#E7E5E0] bg-white text-[#141413] hover:border-[#0F766E]"
                : "bg-[#0F766E] text-white hover:bg-[#0D5E58]"
            }`}
          >
            <Wallet className="h-4 w-4 shrink-0" />
            {activePubkey ? (
              <span className="flex items-center gap-1.5 font-mono text-[12px] tabular-nums">
                <span className="hidden sm:inline">
                  {balances ? formatUsdc(balances.usdc) : "--"}
                </span>
                <span className="text-[#8A8680] hidden sm:inline">·</span>
                <span>
                  {activeWalletKind === "burner"
                    ? "Burner"
                    : truncatePubkey(activePubkey.toBase58(), 3)}
                </span>
              </span>
            ) : (
              <span>{capabilities.isDevnetSandbox ? "Connect" : "Connect"}</span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
