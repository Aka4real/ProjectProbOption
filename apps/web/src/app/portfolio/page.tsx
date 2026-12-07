"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ChevronRight,
  Flame,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { PerpPositionsPanel } from "../../components/perps/PerpPositionsPanel";
import { HonestExerciseDrawer } from "../../components/positions/HonestExerciseDrawer";
import {
  ActivityList,
  PositionCard,
  useTakeProfitAction,
} from "../../components/positions/PositionsDrawer";
import {
  GaussianContourArt,
  MarketAssetIcon,
  getShortMarketTicker,
} from "../../components/ui/MarketVisuals";
import { Badge } from "../../components/ui/Primitives";
import { useApp } from "../../features/capabilities/AppContext";
import type { PositionView } from "../../features/capabilities/types";
import {
  formatCompactUsdc,
  formatMultiplier,
  formatProbPct,
  formatUsdc,
  truncatePubkey,
} from "../../lib/format";

export default function PortfolioPage() {
  const router = useRouter();
  const {
    network,
    setNetwork,
    capabilities,
    activePubkey,
    activeWalletKind,
    balances,
    burnerStatus,
    activateBurnerWallet,
    fundActiveWallet,
    setWalletModalOpen,
    markets,
    positions,
    perpPositions,
    activity,
    setSelectedMarketId,
  } = useApp();

  const [tab, setTab] = useState<"positions" | "activity" | "reserves">("positions");
  const [exerciseTarget, setExerciseTarget] = useState<PositionView | null>(null);
  const { busySeriesPda, lifecycle, executeTakeProfit } = useTakeProfitAction();

  const marketTitleByPda = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of markets) map.set(m.marketPda, m.question);
    return map;
  }, [markets]);

  const previewMarkets = useMemo(() => {
    return [...markets]
      .sort((a, b) => (b.lEff ?? 0) - (a.lEff ?? 0))
      .slice(0, 6);
  }, [markets]);

  const totalOptionValue = useMemo(
    () => positions.reduce((sum, p) => sum + Number(p.bvnValueUsdcRaw) / 1_000_000, 0),
    [positions],
  );
  const totalPerpEquity = useMemo(
    () => perpPositions.reduce((sum, p) => sum + Number(p.netEquityUsdcRaw) / 1_000_000, 0),
    [perpPositions],
  );
  const totalAccountEquity = (balances?.usdc ?? 0) + totalOptionValue + totalPerpEquity;
  const totalOpenCount = positions.length + perpPositions.length;

  const oneBalanceFeatures = [
    {
      href: "/trade?mode=protected-bet",
      title: "Protected Bets",
      subtitle: "Bet YES with a mathematically guaranteed floor",
      icon: ShieldCheck,
      tone: "text-accent-text bg-accent-soft",
    },
    {
      href: "/trade?mode=options",
      title: "10x Prediction Options",
      subtitle: "Defined-risk Calls & Puts with zero liquidation",
      icon: TrendingUp,
      tone: "text-call bg-call-soft",
    },
    {
      href: "/perps",
      title: "Event Perpetuals",
      subtitle: "Isolated leverage on live prediction probabilities",
      icon: Flame,
      tone: "text-put bg-put-soft",
    },
    {
      href: "/earn",
      title: "Earn Premiums & LP Fees",
      subtitle: "Sell 100%-backed options or supply USDC liquidity",
      icon: Activity,
      tone: "text-ink-sand bg-surface-elevated",
    },
    {
      href: "/proof",
      title: "100% On-Chain Reserves",
      subtitle: "Verify live backing vaults directly on Solscan",
      icon: Wallet,
      tone: "text-accent-text bg-accent-soft",
    },
  ];

  // DISCONNECTED EXPERIENCE (Clean Welcome + Live Tradeable Previews + One Balance Capabilities)
  if (!activePubkey) {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        {/* Welcome Hero Card */}
        <section className="hero-surface relative overflow-hidden rounded-[28px] px-6 py-8 text-center sm:py-10">
          <GaussianContourArt className="absolute -top-4 -right-6 h-[220px] w-[300px] opacity-90" />

          <div className="relative z-10 flex flex-col items-center space-y-3">
            <p className="text-[13px] font-medium text-ink-secondary">Welcome to</p>
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent text-white shadow-[var(--shadow-accent)]">
                <svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 18h6l5-12h5" />
                  <circle cx="15" cy="6" r="1.7" fill="#D8CBB3" stroke="none" />
                </svg>
              </span>
              <h1 className="text-[32px] font-bold tracking-[-0.03em] text-ink sm:text-[36px]">
                ProbOption
              </h1>
            </div>
            <p className="max-w-md text-[14px] leading-6 text-ink-secondary">
              Protected bets, options, and event perpetuals from one non-custodial USDC balance on
              Solana.
            </p>
          </div>
        </section>

        {/* Primary Connect CTA + Instant Testnet Demo */}
        <div className="space-y-2.5">
          <button
            type="button"
            id="portfolio-connect-wallet-btn"
            onClick={() => setWalletModalOpen(true)}
            className="btn-electric flex h-[54px] w-full items-center justify-center rounded-full px-6 text-[15px] font-semibold"
          >
            Connect wallet
          </button>

          {capabilities.isDevnetSandbox ? (
            <button
              type="button"
              id="portfolio-demo-wallet-btn"
              disabled={burnerStatus === "funding"}
              onClick={() => void activateBurnerWallet()}
              className="flex h-[46px] w-full items-center justify-center gap-2 rounded-full border border-border bg-surface px-5 text-[13.5px] font-semibold text-ink transition-colors hover:border-border-strong hover:bg-surface-elevated disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4 text-accent-text" />
              {burnerStatus === "funding"
                ? "Preparing Testnet Demo…"
                : "Try Testnet Demo ($1,000 Play USDC)"}
            </button>
          ) : null}
        </div>

        {/* What You Can Trade Horizontal Cards */}
        {previewMarkets.length > 0 ? (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[17px] font-bold tracking-[-0.02em] text-ink">
                What you can trade
              </h2>
              <Link
                href="/markets"
                className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-ink-secondary hover:text-accent-text"
              >
                See all
                <ChevronRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
              {previewMarkets.map((m) => {
                const yes = m.spotYes ?? 0.5;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedMarketId(m.id);
                      router.push("/trade");
                    }}
                    className="editorial-card editorial-card-interactive flex w-[186px] shrink-0 flex-col justify-between gap-3 rounded-[22px] p-4 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <MarketAssetIcon question={m.question} category={m.category} size="sm" />
                      <span className="truncate text-[13px] font-bold text-ink">
                        {getShortMarketTicker(m.question, m.category)}
                      </span>
                    </div>

                    <div>
                      <p className="font-mono text-[24px] font-bold leading-none tabular-nums text-ink">
                        {formatProbPct(yes, 0)}
                      </p>
                      <p className="mt-1 font-mono text-[11.5px] font-semibold tabular-nums text-call">
                        ▲ {formatMultiplier(yes)} YES
                      </p>
                    </div>

                    <p className="line-clamp-2 text-[11.5px] leading-4 text-ink-muted">
                      {m.question}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* One Balance For List */}
        <section className="space-y-3">
          <h2 className="text-[17px] font-bold tracking-[-0.02em] text-ink">One balance for</h2>
          <div className="editorial-card divide-y divide-border overflow-hidden rounded-[24px]">
            {oneBalanceFeatures.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.title}
                  href={item.href}
                  className="flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-surface-elevated/75"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${item.tone}`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[14px] font-bold text-ink">{item.title}</p>
                      <p className="truncate text-[12px] text-ink-secondary">{item.subtitle}</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" />
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  // CONNECTED PORTFOLIO HUB
  return (
    <div className="space-y-6">
      {/* 1. CONNECTED EQUITY & WALLET HERO CARD */}
      <section className="hero-surface relative overflow-hidden rounded-[28px] p-5 sm:p-6">
        <GaussianContourArt className="absolute -top-4 -right-6 h-[220px] w-[300px] opacity-85" />

        <div className="relative z-10 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="brand">
                {activeWalletKind === "burner"
                  ? "Testnet Demo"
                  : truncatePubkey(activePubkey.toBase58(), 4)}
              </Badge>
              <button
                type="button"
                onClick={() => setNetwork(network === "devnet" ? "mainnet" : "devnet")}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/85 px-2.5 py-0.5 text-[11px] font-semibold text-ink-secondary hover:border-border-strong hover:text-ink"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    network === "mainnet" ? "bg-call" : "bg-accent"
                  }`}
                />
                {network === "mainnet" ? "Solana Mainnet" : "Solana Testnet"}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setWalletModalOpen(true)}
              className="rounded-full border border-border bg-surface/85 px-3 py-1 text-[12px] font-semibold text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
            >
              Manage wallet
            </button>
          </div>

          <div>
            <p className="text-[12.5px] font-medium text-ink-secondary">Estimated total equity</p>
            <h1 className="mt-1 font-mono text-[36px] font-bold leading-none tracking-[-0.03em] tabular-nums text-ink sm:text-[42px]">
              {formatUsdc(totalAccountEquity)}
            </h1>
          </div>

          <div className="grid grid-cols-3 gap-2.5 rounded-2xl border border-border bg-surface/80 p-3 text-[12px]">
            <div>
              <p className="text-ink-muted">Available USDC</p>
              <p className="mt-0.5 font-mono text-[14px] font-bold tabular-nums text-ink">
                {balances ? formatUsdc(balances.usdc) : "--"}
              </p>
            </div>
            <div>
              <p className="text-ink-muted">SOL Gas</p>
              <p className="mt-0.5 font-mono text-[14px] font-bold tabular-nums text-ink">
                {balances ? `${balances.sol.toFixed(3)} SOL` : "--"}
              </p>
            </div>
            <div className="text-right">
              <p className="text-ink-muted">Open Positions</p>
              <p className="mt-0.5 font-mono text-[14px] font-bold tabular-nums text-accent-text">
                {totalOpenCount} ({formatCompactUsdc(totalOptionValue + totalPerpEquity)})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/trade"
              className="btn-electric inline-flex min-h-[42px] items-center justify-center rounded-full px-5 text-[13.5px] font-semibold"
            >
              Trade Now
            </Link>
            {capabilities.isDevnetSandbox ? (
              <button
                type="button"
                onClick={() => void fundActiveWallet()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-border bg-surface/85 px-4 text-[13px] font-semibold text-ink transition-colors hover:border-border-strong"
              >
                <RefreshCw className="h-3.5 w-3.5 text-accent-text" />
                Top Up Play Funds
              </button>
            ) : null}
            <Link
              href="/proof"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-border bg-surface/85 px-4 text-[13px] font-semibold text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-call" />
              Reserves
            </Link>
          </div>
        </div>
      </section>

      {/* 2. TABS: POSITIONS | ACTIVITY | RESERVES */}
      <div
        className="grid max-w-md grid-cols-3 gap-1 rounded-full border border-border bg-surface p-1"
        role="tablist"
        aria-label="Portfolio sections"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "positions"}
          onClick={() => setTab("positions")}
          className={`min-h-[38px] rounded-full text-[12.5px] font-semibold transition-all ${
            tab === "positions"
              ? "bg-contrast text-contrast-ink shadow-2xs"
              : "text-ink-secondary hover:text-ink"
          }`}
        >
          Positions ({totalOpenCount})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "activity"}
          onClick={() => setTab("activity")}
          className={`min-h-[38px] rounded-full text-[12.5px] font-semibold transition-all ${
            tab === "activity"
              ? "bg-contrast text-contrast-ink shadow-2xs"
              : "text-ink-secondary hover:text-ink"
          }`}
        >
          Activity ({activity.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "reserves"}
          onClick={() => setTab("reserves")}
          className={`min-h-[38px] rounded-full text-[12.5px] font-semibold transition-all ${
            tab === "reserves"
              ? "bg-contrast text-contrast-ink shadow-2xs"
              : "text-ink-secondary hover:text-ink"
          }`}
        >
          Reserves
        </button>
      </div>

      {/* 3. ACTIVE TAB CONTENT */}
      {tab === "positions" ? (
        <div className="space-y-6">
          {positions.length === 0 && perpPositions.length === 0 ? (
            <div className="editorial-card space-y-3 rounded-[24px] p-8 text-center">
              <p className="text-[15px] font-bold text-ink">No open positions yet</p>
              <p className="mx-auto max-w-sm text-[13px] text-ink-secondary">
                Open a Protected Bet, Call/Put option, or Event Perpetual on any live pool to track
                and exit it here anytime.
              </p>
              <div className="pt-1">
                <Link
                  href="/markets"
                  className="btn-electric inline-flex min-h-[42px] items-center justify-center rounded-full px-5 text-[13.5px] font-semibold"
                >
                  Browse Live Markets
                </Link>
              </div>
            </div>
          ) : (
            <>
              {positions.length > 0 ? (
                <section className="space-y-3">
                  <h2 className="text-[16px] font-bold text-ink">
                    Option Positions ({positions.length})
                  </h2>
                  <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                    {positions.map((pos) => (
                      <PositionCard
                        key={pos.seriesPda}
                        position={pos}
                        marketQuestion={
                          marketTitleByPda.get(pos.marketPda) ?? "On-chain prediction market"
                        }
                        onOpenExercise={setExerciseTarget}
                        onInstantTakeProfit={executeTakeProfit}
                        tpBusy={busySeriesPda === pos.seriesPda}
                        tpLabel={busySeriesPda === pos.seriesPda ? lifecycle.label : undefined}
                      />
                    ))}
                  </div>
                </section>
              ) : null}

              {perpPositions.length > 0 ? (
                <section className="space-y-3">
                  <h2 className="text-[16px] font-bold text-ink">
                    Perpetual Positions ({perpPositions.length})
                  </h2>
                  <PerpPositionsPanel />
                </section>
              ) : null}
            </>
          )}
        </div>
      ) : tab === "activity" ? (
        <ActivityList items={activity} />
      ) : (
        <div className="editorial-card flex flex-wrap items-center justify-between gap-4 rounded-[24px] p-5">
          <div className="space-y-1">
            <h2 className="text-[16px] font-bold text-ink">100% On-Chain Reserve Verification</h2>
            <p className="max-w-lg text-[13px] text-ink-secondary">
              Every Call is backed 1:1 by YES tokens and every Put floor is backed 1:1 by USDC in
              auditable Solana PDA vaults. Exits and exercises remain open at all times.
            </p>
          </div>
          <Link
            href="/proof"
            className="btn-electric inline-flex min-h-[42px] items-center gap-1.5 rounded-full px-5 text-[13.5px] font-semibold"
          >
            <ShieldCheck className="h-4 w-4" />
            Open Live Solvency Proof
          </Link>
        </div>
      )}

      <HonestExerciseDrawer
        position={exerciseTarget}
        marketQuestion={
          exerciseTarget
            ? (marketTitleByPda.get(exerciseTarget.marketPda) ?? "On-chain prediction market")
            : ""
        }
        onClose={() => setExerciseTarget(null)}
        onSwitchToTakeProfit={(pos) => {
          setExerciseTarget(null);
          void executeTakeProfit(pos);
        }}
      />
    </div>
  );
}
