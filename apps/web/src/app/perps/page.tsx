"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  ChevronDown,
  Clock,
  Layers,
  Plus,
} from "lucide-react";
import { PerpOrderTicket } from "../../components/perps/PerpOrderTicket";
import {
  PerpPayoffAndEnvelopeChart,
  type PerpPayoffPreviewModel,
} from "../../components/perps/PerpPayoffAndEnvelopeChart";
import { PerpPositionsPanel } from "../../components/perps/PerpPositionsPanel";
import { MarketRoomPreviewCard } from "../../components/rooms/MarketRoomPreviewCard";
import { UnifiedStrategyStrip } from "../../components/trade/UnifiedStrategyStrip";
import { AnimatedNumber } from "../../components/ui/AnimatedNumber";
import { MarketAssetIcon, OutcomeSplitBar } from "../../components/ui/MarketVisuals";
import { Badge } from "../../components/ui/Primitives";
import { useApp } from "../../features/capabilities/AppContext";
import { formatCountdown, formatProbPct, formatRawUsdc } from "../../lib/format";

export default function PerpsPage() {
  const {
    network,
    setNetwork,
    perpProgramExecutable,
    markets,
    perpMarkets,
    selectedMarketId,
    loadingMarkets,
    quoteAgeMs,
    openMarketSelector,
  } = useApp();

  const [payoffPreview, setPayoffPreview] = useState<PerpPayoffPreviewModel | null>(null);

  const selectedPerpMarket = useMemo(() => {
    if (perpMarkets.length === 0) return null;
    const activeOpt = markets.find((m) => m.id === selectedMarketId);
    if (activeOpt) {
      const match = perpMarkets.find((p) => p.pmAmmMarketPda === activeOpt.marketPda);
      if (match) return match;
    }
    return perpMarkets[0]!;
  }, [markets, perpMarkets, selectedMarketId]);

  const matchingOptionMarket = useMemo(() => {
    if (!selectedPerpMarket) return null;
    return markets.find((m) => m.marketPda === selectedPerpMarket.pmAmmMarketPda) ?? null;
  }, [markets, selectedPerpMarket]);

  if (loadingMarkets && !selectedPerpMarket) {
    return (
      <div className="space-y-5">
        <div className="h-12 animate-pulse rounded-full border border-border bg-surface" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="h-56 animate-pulse rounded-[26px] border border-border bg-surface" />
            <div className="h-64 animate-pulse rounded-[24px] border border-border bg-surface" />
          </div>
          <div className="h-[480px] animate-pulse rounded-[26px] border border-border bg-surface lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (!selectedPerpMarket) {
    const mainnetPerpsLive = network === "mainnet" && perpProgramExecutable;
    return (
      <div className="editorial-card mx-auto max-w-xl space-y-4 rounded-[26px] p-6 text-center">
        <Badge tone={mainnetPerpsLive ? "call" : network === "mainnet" ? "brand" : "warning"}>
          {mainnetPerpsLive ? "MAINNET LIVE" : network === "mainnet" ? "MAINNET" : "TESTNET"}
        </Badge>
        <h1 className="font-serif text-[30px] leading-tight tracking-[-0.01em] text-ink">
          {mainnetPerpsLive ? "Launch Mainnet Perpetuals" : "No Perpetual Markets Loaded"}
        </h1>
        <p className="text-[14px] leading-6 text-ink-secondary">
          {mainnetPerpsLive
            ? "Perpetual contracts are live on Solana Mainnet ($25 max per trade). Create a Mainnet prediction market first, then activate perpetual pool liquidity here in one click."
            : "Switch to Testnet or refresh to trade leveraged perpetuals across live prediction markets."}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          {mainnetPerpsLive ? (
            <button
              type="button"
              onClick={() => openMarketSelector("list")}
              className="btn-electric inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full px-5 text-[14px] font-semibold"
            >
              <Plus className="h-4 w-4" />
              Create Mainnet Market
            </button>
          ) : null}
          {network === "mainnet" ? (
            <button
              type="button"
              onClick={() => setNetwork("devnet")}
              className={
                mainnetPerpsLive
                  ? "inline-flex min-h-[46px] items-center justify-center rounded-full border border-border bg-surface-elevated px-5 text-[14px] font-semibold text-ink hover:border-border-strong"
                  : "btn-electric inline-flex min-h-[46px] items-center justify-center rounded-full px-5 text-[14px] font-semibold"
              }
            >
              Switch to Testnet
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  const longOi = Number(selectedPerpMarket.longOiRaw) / 1_000_000;
  const shortOi = Number(selectedPerpMarket.shortOiRaw) / 1_000_000;
  const totalOi = longOi + shortOi;
  const longSharePct = totalOi > 0 ? Math.round((longOi / totalOi) * 100) : 50;

  return (
    <div className="space-y-5">
      {/* 1. UNIFIED 3-WAY INSTRUMENT BAR (MATCHES /trade) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <UnifiedStrategyStrip
          active="perps"
          market={matchingOptionMarket}
          perpMarket={selectedPerpMarket}
        />

        <div className="hidden items-center gap-2 sm:flex">
          <button
            type="button"
            onClick={() => openMarketSelector("browse")}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[12.5px] font-semibold text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
          >
            <span>Switch Market ({perpMarkets.length})</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            id="perps-list-market-btn"
            onClick={() => openMarketSelector("list")}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[12.5px] font-semibold text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Market</span>
          </button>
        </div>
      </div>

      {/* 2. FOCUSED 12-COL PERPETUAL EXECUTION WORKSPACE */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:gap-6">
        {/* LEFT COLUMN (7 cols) */}
        <div className="space-y-5 lg:col-span-7">
          <section className="editorial-card space-y-4 rounded-[26px] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <MarketAssetIcon
                  question={selectedPerpMarket.question}
                  category={selectedPerpMarket.category}
                  size="md"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[12.5px] font-bold text-ink">
                      {selectedPerpMarket.category}
                    </span>
                    <span className="text-ink-muted">·</span>
                    <Badge tone={selectedPerpMarket.deployedOnChain ? "call" : "brand"}>
                      {selectedPerpMarket.deployedOnChain ? "LIVE PERP" : "LIVE ODDS"}
                    </Badge>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
                    Up to {selectedPerpMarket.maxLeverage.toFixed(1)}x isolated · Synced{" "}
                    {Math.floor(quoteAgeMs / 1000)}s ago
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => openMarketSelector("browse")}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-surface-elevated px-3 py-1.5 text-[11.5px] font-semibold text-ink-secondary transition-colors hover:border-accent hover:text-accent-text"
              >
                Switch
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>

            <h1 className="text-[22px] font-bold leading-[29px] tracking-[-0.025em] text-ink sm:text-[26px] sm:leading-[33px]">
              {selectedPerpMarket.question}
            </h1>

            {/* Perp Mark Price + Split Bar */}
            <div className="space-y-2.5 rounded-2xl border border-border bg-surface-muted/70 p-3.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <AnimatedNumber
                    value={selectedPerpMarket.markPrice * 100}
                    format={(n) => `${n.toFixed(1)}%`}
                    className="text-[26px] font-bold leading-none tracking-[-0.02em] text-call"
                  />
                  <span className="text-[12.5px] font-semibold text-ink-secondary">
                    mark YES
                  </span>
                </div>
                <div className="flex items-center gap-2.5 font-mono text-[12px] tabular-nums text-ink-secondary">
                  <span>Index {formatProbPct(selectedPerpMarket.indexPrice, 1)}</span>
                  <span className="text-border-strong">·</span>
                  <span className="font-bold text-accent-text">
                    Max {selectedPerpMarket.maxLeverage.toFixed(2)}x
                  </span>
                </div>
              </div>
              <OutcomeSplitBar spotYes={selectedPerpMarket.markPrice} height="md" />
            </div>

            {/* Clean Scannable Perp Specs Table */}
            <div className="divide-y divide-border rounded-2xl border border-border bg-surface-muted/50 px-3.5 text-[12.5px]">
              <div className="flex items-center justify-between py-2.5">
                <span className="inline-flex items-center gap-1.5 text-ink-muted">
                  <Activity className="h-3.5 w-3.5" /> Hourly funding
                </span>
                <span className="font-mono font-bold tabular-nums text-ink-sand">
                  {selectedPerpMarket.hourlyFundingBps >= 0 ? "+" : ""}
                  {(selectedPerpMarket.hourlyFundingBps / 100).toFixed(3)}%
                </span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="inline-flex items-center gap-1.5 text-ink-muted">
                  <Layers className="h-3.5 w-3.5" /> Pool liquidity
                </span>
                <span className="font-mono font-bold tabular-nums text-ink">
                  {selectedPerpMarket.deployedOnChain
                    ? formatRawUsdc(selectedPerpMarket.lpEquityUsdcRaw)
                    : "Ready to deploy"}
                </span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="inline-flex items-center gap-1.5 text-ink-muted">
                  <Clock className="h-3.5 w-3.5" /> Settlement cutoff
                </span>
                <span className="font-mono font-bold tabular-nums text-ink">
                  {selectedPerpMarket.inCutoffWindow
                    ? "CLOSING"
                    : formatCountdown(selectedPerpMarket.resolutionCutoffTs)}
                </span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-ink-muted">Open interest split</span>
                <span className="font-mono text-[12px] font-semibold tabular-nums">
                  <span className="text-call">Long {longSharePct}%</span>
                  <span className="mx-1.5 text-border-strong">/</span>
                  <span className="text-put">Short {100 - longSharePct}%</span>
                </span>
              </div>
            </div>
          </section>

          {/* Desktop Dual Analytics Chart */}
          <div className="hidden lg:block">
            <PerpPayoffAndEnvelopeChart model={payoffPreview} idPrefix="perp-chart" />
          </div>

          {/* Open Perpetual Positions */}
          <PerpPositionsPanel />

          {/* Live Community Conviction Room Panel */}
          <MarketRoomPreviewCard
            cluster={network === "mainnet" ? "mainnet-beta" : "devnet"}
            marketPda={selectedPerpMarket.pmAmmMarketPda}
            category={selectedPerpMarket.category}
          />
        </div>

        {/* RIGHT COLUMN (5 cols): Sticky Perpetual Order Ticket */}
        <aside className="space-y-4 lg:sticky lg:top-[80px] lg:col-span-5">
          <PerpOrderTicket market={selectedPerpMarket} onPreviewChange={setPayoffPreview} />

          {/* Mobile Dual Analytics Chart directly beneath ticket */}
          <div className="lg:hidden">
            <PerpPayoffAndEnvelopeChart model={payoffPreview} idPrefix="mobile-perp-chart" />
          </div>
        </aside>
      </div>
    </div>
  );
}
