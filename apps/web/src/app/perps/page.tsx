"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  Briefcase,
  ChevronDown,
  Clock,
  Layers,
  Plus,
  Search,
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
import { Badge, ProbabilityMeter } from "../../components/ui/Primitives";
import { useApp } from "../../features/capabilities/AppContext";
import { formatCountdown, formatProbPct, formatRawUsdc } from "../../lib/format";

const RIBBON_CATEGORIES = ["All", "Crypto", "Macro", "Tech", "Sports"] as const;

export default function PerpsPage() {
  const {
    network,
    setNetwork,
    perpProgramExecutable,
    markets,
    perpMarkets,
    perpPositions,
    positions,
    selectedMarketId,
    setSelectedMarketId,
    loadingMarkets,
    quoteAgeMs,
    openMarketSelector,
    setPositionsOpen,
  } = useApp();

  const [ribbonCategory, setRibbonCategory] = useState<(typeof RIBBON_CATEGORIES)[number]>("All");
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

  const ribbonMarkets = useMemo(() => {
    if (ribbonCategory === "All") return perpMarkets;
    return perpMarkets.filter((m) => m.category === ribbonCategory);
  }, [perpMarkets, ribbonCategory]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      All: perpMarkets.length,
      Crypto: 0,
      Macro: 0,
      Tech: 0,
      Sports: 0,
    };
    for (const m of perpMarkets) counts[m.category] = (counts[m.category] ?? 0) + 1;
    return counts;
  }, [perpMarkets]);

  const handleSelectPerpCard = (pmAmmMarketPda: string) => {
    const match = markets.find((m) => m.marketPda === pmAmmMarketPda);
    if (match) setSelectedMarketId(match.id);
  };

  if (loadingMarkets && !selectedPerpMarket) {
    return (
      <div className="space-y-5">
        <div className="h-28 animate-pulse rounded-2xl border border-border bg-surface" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="h-52 animate-pulse rounded-2xl border border-border bg-surface" />
            <div className="h-64 animate-pulse rounded-2xl border border-border bg-surface" />
          </div>
          <div className="h-[480px] animate-pulse rounded-2xl border border-border bg-surface lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (!selectedPerpMarket) {
    const mainnetPerpsLive = network === "mainnet" && perpProgramExecutable;
    return (
      <div className="editorial-card mx-auto max-w-xl space-y-4 rounded-2xl p-6 text-center">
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
              className="btn-electric inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl px-5 text-[14px] font-semibold"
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
                  ? "inline-flex min-h-[48px] items-center justify-center rounded-xl border border-border bg-surface-elevated px-5 text-[14px] font-semibold text-ink hover:border-border-strong"
                  : "btn-electric inline-flex min-h-[48px] items-center justify-center rounded-xl px-5 text-[14px] font-semibold"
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
  const totalOpenPositions = positions.length + perpPositions.length;

  return (
    <div className="space-y-5">
      {/* 1. LIVE MULTI-CATEGORY PERPETUAL DISCOVERY STRIP */}
      <section aria-label="Perpetual market discovery" className="space-y-3">
        <div className="flex items-center gap-2">
          <div className="no-scrollbar scroll-fade-right flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pr-3">
            {RIBBON_CATEGORIES.map((cat) => {
              const active = ribbonCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setRibbonCategory(cat)}
                  className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-[12px] font-semibold transition-colors ${
                    active
                      ? "bg-contrast text-contrast-ink"
                      : "bg-surface-muted/75 text-ink-secondary hover:bg-surface-muted hover:text-ink"
                  }`}
                >
                  <span>{cat}</span>
                  <span
                    className={`font-mono text-[10.5px] tabular-nums ${
                      active ? "opacity-75" : "text-ink-muted"
                    }`}
                  >
                    {categoryCounts[cat] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              id="perps-mobile-positions-btn"
              type="button"
              onClick={() => setPositionsOpen(true)}
              aria-label={`Open positions (${totalOpenPositions})`}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-surface/90 px-2.5 text-[12px] font-semibold text-ink transition-colors hover:border-border-strong md:hidden"
            >
              <Briefcase className="h-3.5 w-3.5 text-ink-secondary" />
              <span className="font-mono text-[11px] tabular-nums">{totalOpenPositions}</span>
            </button>

            <button
              type="button"
              onClick={() => openMarketSelector("browse")}
              className="hidden h-8 items-center gap-1.5 rounded-full border border-border bg-surface/90 px-3 text-[12px] font-semibold text-ink-secondary transition-colors hover:border-border-strong hover:text-ink md:inline-flex"
            >
              <Search className="h-3.5 w-3.5" />
              <span>All Markets</span>
            </button>

            <button
              type="button"
              id="perps-list-market-btn"
              onClick={() => openMarketSelector("list")}
              aria-label="Add Market"
              title="Add Market"
              className="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-surface/90 px-2.5 text-[12px] font-semibold text-ink-secondary transition-colors hover:border-border-strong hover:text-ink sm:px-3"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Add Market</span>
            </button>
          </div>
        </div>

        {/* Horizontal Perpetual Switcher Cards */}
        <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
          {ribbonMarkets.map((m) => {
            const active = m.pmAmmMarketPda === selectedPerpMarket.pmAmmMarketPda;
            const markPct = Math.min(99, Math.max(1, m.markPrice * 100));
            return (
              <button
                key={m.perpMarketPda}
                type="button"
                onClick={() => handleSelectPerpCard(m.pmAmmMarketPda)}
                className={`editorial-card editorial-card-interactive flex min-w-[244px] max-w-[276px] shrink-0 flex-col justify-between rounded-2xl p-3.5 text-left transition-all ${
                  active ? "!border-accent !bg-accent-soft" : "hover:border-border-strong"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="muted">{m.category}</Badge>
                  <span className="font-mono text-[10px] font-semibold tabular-nums text-accent-text">
                    UP TO {m.maxLeverage.toFixed(1)}x
                  </span>
                </div>

                <p className="mt-2 line-clamp-2 text-[13px] font-bold leading-[18px] text-ink">
                  {m.question}
                </p>

                <div className="mt-2.5 space-y-1.5 border-t border-border pt-2">
                  <div className="flex items-center justify-between font-mono text-[11.5px] tabular-nums">
                    <span className="font-bold text-call">
                      YES {formatProbPct(m.markPrice, 1)}
                    </span>
                    <span className="text-ink-secondary">
                      {m.hourlyFundingBps >= 0 ? "+" : ""}
                      {(m.hourlyFundingBps / 100).toFixed(2)}%/h
                    </span>
                  </div>
                  <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                    <div
                      className="h-full bg-call transition-all duration-300"
                      style={{ width: `${markPct}%` }}
                    />
                    <div className="w-[1.5px] shrink-0 bg-surface" />
                    <div className="h-full flex-1 bg-put/80" />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. ASYMMETRIC 12-COL PERPETUAL WORKSPACE */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:gap-6">
        {/* LEFT COLUMN (7 cols) */}
        <div className="space-y-5 lg:col-span-7">
          <section className="editorial-card space-y-4 rounded-2xl p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="brand">PERPETUAL</Badge>
                <Badge tone="muted">{selectedPerpMarket.category}</Badge>
                {selectedPerpMarket.deployedOnChain ? (
                  <Badge tone="call">LIVE</Badge>
                ) : (
                  <Badge tone="brand">LIVE ODDS</Badge>
                )}
              </div>
              <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                Updated {Math.floor(quoteAgeMs / 1000)}s ago
              </span>
            </div>

            <button
              type="button"
              onClick={() => openMarketSelector("browse")}
              className="group flex w-full items-start justify-between gap-3 text-left"
            >
              <h1 className="text-[22px] font-bold leading-7 tracking-[-0.025em] text-ink transition-colors group-hover:text-accent-text md:text-[26px] md:leading-[33px]">
                {selectedPerpMarket.question}
              </h1>
              <span className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-xl border border-border bg-surface-muted px-2.5 py-1.5 text-[11px] font-semibold text-ink-secondary transition-colors group-hover:border-accent group-hover:text-accent-text">
                Switch <ChevronDown className="h-3.5 w-3.5" />
              </span>
            </button>

            {/* Dual-Format Probability Bar */}
            <div className="space-y-3 rounded-xl border border-border bg-surface-muted/75 p-3.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <AnimatedNumber
                    value={selectedPerpMarket.markPrice * 100}
                    format={(n) => `${n.toFixed(1)}%`}
                    className="text-[25px] font-bold tracking-[-0.02em] text-call"
                  />
                  <span className="text-[13px] font-semibold text-ink-secondary">
                    perp price YES
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono text-[12px] tabular-nums text-ink-secondary">
                  <span>
                    Market{" "}
                    <AnimatedNumber
                      value={selectedPerpMarket.indexPrice * 100}
                      format={(n) => `${n.toFixed(1)}¢`}
                      className="font-bold text-ink"
                    />
                  </span>
                  <span className="text-border-strong">·</span>
                  <span>
                    Max{" "}
                    <AnimatedNumber
                      value={selectedPerpMarket.maxLeverage}
                      format={(n) => `${n.toFixed(2)}x`}
                      className="font-bold text-accent-text"
                    />
                  </span>
                </div>
              </div>
              <ProbabilityMeter spotYes={selectedPerpMarket.markPrice} hideLabels />
            </div>

            {/* Unified 3-Instrument Decision Strip */}
            <UnifiedStrategyStrip
              active="perps"
              market={matchingOptionMarket}
              perpMarket={selectedPerpMarket}
            />

            {/* 4-Metric Summary Row */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-border bg-surface-elevated/60 p-2.5">
                <p className="text-[11px] font-medium text-ink-muted">Market → Perp</p>
                <p className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-accent-text">
                  {formatProbPct(selectedPerpMarket.indexPrice, 1)} →{" "}
                  {formatProbPct(selectedPerpMarket.markPrice, 1)}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface-elevated/60 p-2.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted">
                  <Activity className="h-3 w-3" /> Hourly Funding
                </p>
                <p className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-ink-sand">
                  {selectedPerpMarket.hourlyFundingBps >= 0 ? "+" : ""}
                  {(selectedPerpMarket.hourlyFundingBps / 100).toFixed(3)}%
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface-elevated/60 p-2.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted">
                  <Layers className="h-3 w-3" /> Pool Liquidity
                </p>
                <p className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-ink">
                  {selectedPerpMarket.deployedOnChain
                    ? formatRawUsdc(selectedPerpMarket.lpEquityUsdcRaw)
                    : "—"}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface-elevated/60 p-2.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted">
                  <Clock className="h-3 w-3" /> Closes In
                </p>
                <p className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-ink-sand">
                  {selectedPerpMarket.inCutoffWindow
                    ? "CLOSING"
                    : formatCountdown(selectedPerpMarket.resolutionCutoffTs)}
                </p>
              </div>
            </div>

            {/* Long vs Short Open Interest Bar */}
            <div className="space-y-1.5 rounded-xl border border-border bg-surface-muted/60 px-3.5 py-2.5">
              <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                <span className="font-semibold text-call">
                  Long: {longOi.toFixed(1)} ({longSharePct}%)
                </span>
                <span className="font-sans text-[11px] text-ink-muted">Open Interest</span>
                <span className="font-semibold text-put">
                  Short: {shortOi.toFixed(1)} ({100 - longSharePct}%)
                </span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                <div
                  className="bg-call transition-all duration-300"
                  style={{ width: `${longSharePct}%` }}
                />
                <div
                  className="bg-put transition-all duration-300"
                  style={{ width: `${100 - longSharePct}%` }}
                />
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
        <aside className="space-y-4 lg:sticky lg:top-[84px] lg:col-span-5">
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
