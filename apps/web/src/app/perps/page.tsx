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
    // Carry the active $PREDICT market seamlessly between Options (/) and Perps (/perps)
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
        <div className="h-28 animate-pulse rounded-2xl border border-[#E7E5E0] bg-white" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="h-52 animate-pulse rounded-2xl border border-[#E7E5E0] bg-white" />
            <div className="h-64 animate-pulse rounded-2xl border border-[#E7E5E0] bg-white" />
          </div>
          <div className="h-[480px] animate-pulse rounded-2xl border border-[#E7E5E0] bg-white lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (!selectedPerpMarket) {
    return (
      <div className="editorial-card mx-auto max-w-xl rounded-2xl p-6 text-center space-y-4">
        <Badge tone={network === "mainnet" ? "brand" : "warning"}>
          {network === "mainnet" ? "MAINNET BETA · $25 CAP" : "DEVNET SANDBOX"}
        </Badge>
        <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#141413]">
          No Active Event Perp Markets Loaded
        </h1>
        <p className="text-[14px] leading-6 text-[#57534E]">
          Switch to Devnet Sandbox or connect to Solana RPC to trade Resolution-Aware Event Perps
          across live Spark $PREDICT prediction markets.
        </p>
        {network === "mainnet" ? (
          <button
            type="button"
            onClick={() => setNetwork("devnet")}
            className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#0F766E] px-5 text-[14px] font-semibold text-white hover:bg-[#0D5E58]"
          >
            Switch to Live Devnet Sandbox
          </button>
        ) : null}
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
      {/* 1. LIVE MULTI-CATEGORY EVENT PERP DISCOVERY STRIP */}
      <section aria-label="Event Perp market discovery" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {RIBBON_CATEGORIES.map((cat) => {
              const active = ribbonCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setRibbonCategory(cat)}
                  className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold transition-all ${
                    active
                      ? "bg-[#141413] text-white shadow-2xs"
                      : "border border-[#E7E5E0] bg-white text-[#57534E] hover:border-[#141413]/40 hover:text-[#141413]"
                  }`}
                >
                  <span>{cat}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? "text-white/75" : "text-[#8A8680]"
                    }`}
                  >
                    {categoryCounts[cat] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {/* Compact Mobile Positions Drawer Trigger */}
            <button
              id="perps-mobile-positions-btn"
              type="button"
              onClick={() => setPositionsOpen(true)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#E7E5E0] bg-white px-3 text-[12px] font-semibold text-[#141413] md:hidden"
            >
              <Briefcase className="h-3.5 w-3.5 text-[#0F766E]" />
              <span className="font-mono tabular-nums">{totalOpenPositions}</span>
            </button>

            <button
              type="button"
              onClick={() => openMarketSelector("browse")}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#E7E5E0] bg-white px-3 text-[12px] font-semibold text-[#57534E] transition-colors hover:border-[#0F766E] hover:text-[#141413]"
            >
              <Search className="h-3.5 w-3.5" />
              <span>All Markets</span>
            </button>

            <button
              type="button"
              id="perps-list-market-btn"
              onClick={() => openMarketSelector("list")}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-[#0F766E] px-3.5 text-[12px] font-semibold text-white transition-colors hover:bg-[#0D5E58]"
            >
              <Plus className="h-3.5 w-3.5" />
              List Market
            </button>
          </div>
        </div>

        {/* Horizontal Event Perp Switcher Cards with Inline Probability Bar */}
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
                  active ? "!border-[#0F766E] !bg-[#F0FDFA]/65" : "hover:border-[#0F766E]/50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="muted">{m.category}</Badge>
                  <span className="font-mono text-[10px] font-semibold tabular-nums text-[#0F766E]">
                    UP TO {m.maxLeverage.toFixed(1)}x
                  </span>
                </div>

                <p className="mt-2 line-clamp-2 text-[13px] font-bold leading-[18px] text-[#141413]">
                  {m.question}
                </p>

                <div className="mt-2.5 space-y-1.5 border-t border-[#E7E5E0]/80 pt-2">
                  <div className="flex items-center justify-between font-mono text-[11.5px] tabular-nums">
                    <span className="font-bold text-[#0F766E]">
                      MARK {formatProbPct(m.markPrice, 1)}
                    </span>
                    <span className="text-[#57534E]">
                      {m.hourlyFundingBps >= 0 ? "+" : ""}
                      {m.hourlyFundingBps.toFixed(1)}bp/h
                    </span>
                  </div>
                  <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[#EAF0FA]">
                    <div
                      className="h-full bg-[#0F766E] transition-all duration-300"
                      style={{ width: `${markPct}%` }}
                    />
                    <div className="w-[1.5px] shrink-0 bg-white" />
                    <div className="h-full flex-1 bg-[#425F9B]/70" />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. ASYMMETRIC 12-COL INSTITUTIONAL PERP WORKSPACE */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:gap-6">
        {/* LEFT COLUMN (7 cols): Event Hero, Telemetry, Dual Chart, Open Perp Positions */}
        <div className="space-y-5 lg:col-span-7">
          <section className="editorial-card rounded-2xl p-4 md:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="brand">EVENT PERP · z-SCORE FUNDING</Badge>
                <Badge tone="info">PREDICT · pm-AMM</Badge>
                <Badge tone="muted">{selectedPerpMarket.category}</Badge>
                {selectedPerpMarket.deployedOnChain ? (
                  <Badge tone="brand">ZERO-ADL VAULT LIVE</Badge>
                ) : (
                  <Badge tone="warning">ORACLE INDEX LIVE</Badge>
                )}
              </div>
              <span className="font-mono text-[11px] tabular-nums text-[#8A8680]">
                Updated {Math.floor(quoteAgeMs / 1000)}s ago
              </span>
            </div>

            <button
              type="button"
              onClick={() => openMarketSelector("browse")}
              className="group flex w-full items-start justify-between gap-3 text-left"
            >
              <h1 className="text-[21px] font-bold leading-7 tracking-[-0.02em] text-[#141413] transition-colors group-hover:text-[#0F766E] md:text-[25px] md:leading-[32px]">
                {selectedPerpMarket.question}
              </h1>
              <span className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-2.5 py-1.5 text-[11px] font-semibold text-[#57534E] transition-colors group-hover:border-[#0F766E] group-hover:text-[#0F766E]">
                Switch <ChevronDown className="h-3.5 w-3.5" />
              </span>
            </button>

            {/* Dual-Format Rolling Probability Bar */}
            <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3.5 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <AnimatedNumber
                    value={selectedPerpMarket.markPrice * 100}
                    format={(n) => `${n.toFixed(1)}%`}
                    className="text-[24px] font-bold tracking-[-0.02em] text-[#0F766E]"
                  />
                  <span className="text-[13px] font-semibold text-[#57534E]">
                    perp mark YES
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono text-[12px] tabular-nums text-[#57534E]">
                  <span>
                    Index{" "}
                    <AnimatedNumber
                      value={selectedPerpMarket.indexPrice * 100}
                      format={(n) => `${n.toFixed(1)}¢`}
                      className="font-bold text-[#141413]"
                    />
                  </span>
                  <span className="text-[#D6D3CD]">·</span>
                  <span>
                    Max{" "}
                    <AnimatedNumber
                      value={selectedPerpMarket.maxLeverage}
                      format={(n) => `${n.toFixed(2)}x`}
                      className="font-bold text-[#0F766E]"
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

            {/* 4-Metric Institutional Perp Telemetry */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-[#E7E5E0]/80 bg-white p-2.5">
                <p className="text-[11px] font-medium text-[#8A8680]">Index → Perp Mark</p>
                <p className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-[#0F766E]">
                  {formatProbPct(selectedPerpMarket.indexPrice, 1)} →{" "}
                  {formatProbPct(selectedPerpMarket.markPrice, 1)}
                </p>
              </div>
              <div className="rounded-xl border border-[#E7E5E0]/80 bg-white p-2.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A8680]">
                  <Activity className="h-3 w-3" /> z-Score Funding / hr
                </p>
                <p className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-[#141413]">
                  {selectedPerpMarket.hourlyFundingBps >= 0 ? "+" : ""}
                  {selectedPerpMarket.hourlyFundingBps.toFixed(2)} bps
                </p>
              </div>
              <div className="rounded-xl border border-[#E7E5E0]/80 bg-white p-2.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A8680]">
                  <Layers className="h-3 w-3" /> pLP Pool Equity
                </p>
                <p className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-[#425F9B]">
                  {formatRawUsdc(selectedPerpMarket.lpEquityUsdcRaw)}
                </p>
              </div>
              <div className="rounded-xl border border-[#E7E5E0]/80 bg-white p-2.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A8680]">
                  <Clock className="h-3 w-3" /> 2h Cutoff In
                </p>
                <p className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-[#141413]">
                  {selectedPerpMarket.inCutoffWindow
                    ? "CUTOFF"
                    : formatCountdown(selectedPerpMarket.resolutionCutoffTs)}
                </p>
              </div>
            </div>

            {/* Long vs Short OI Skew Bar */}
            <div className="space-y-1.5 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6]/70 px-3.5 py-2.5">
              <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                <span className="font-semibold text-[#0F766E]">
                  Long OI: {longOi.toFixed(1)} ({longSharePct}%)
                </span>
                <span className="font-sans text-[11px] text-[#8A8680]">
                  Gaussian Score z = {selectedPerpMarket.indexZ.toFixed(2)}σ
                </span>
                <span className="font-semibold text-[#B91C1C]">
                  Short OI: {shortOi.toFixed(1)} ({100 - longSharePct}%)
                </span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#E7E5E0]">
                <div
                  className="bg-[#0F766E] transition-all duration-300"
                  style={{ width: `${longSharePct}%` }}
                />
                <div
                  className="bg-[#B91C1C] transition-all duration-300"
                  style={{ width: `${100 - longSharePct}%` }}
                />
              </div>
            </div>
          </section>

          {/* Desktop Dual Analytics Chart */}
          <div className="hidden lg:block">
            <PerpPayoffAndEnvelopeChart model={payoffPreview} idPrefix="perp-chart" />
          </div>

          {/* Open Event Perp Positions */}
          <PerpPositionsPanel />
        </div>

        {/* RIGHT COLUMN (5 cols): Sticky Event Perp Order Ticket */}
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
