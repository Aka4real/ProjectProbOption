"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Briefcase,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Globe,
  Info,
  Layers,
  Plus,
  Search,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { InlinePositionsPanel } from "../components/positions/PositionsDrawer";
import { OptionChainMatrix } from "../components/trade/OptionChainMatrix";
import { OptionsTicket } from "../components/trade/OptionsTicket";
import { PayoffChart, type PayoffPreviewModel } from "../components/trade/PayoffChart";
import { ProtectedBetTicket } from "../components/trade/ProtectedBetTicket";
import { UnifiedStrategyStrip } from "../components/trade/UnifiedStrategyStrip";
import { AnimatedNumber } from "../components/ui/AnimatedNumber";
import { Badge, ProbabilityMeter } from "../components/ui/Primitives";
import { useApp } from "../features/capabilities/AppContext";
import { solscanAccountUrl } from "../lib/constants";
import { formatCountdown, formatProbPct, truncatePubkey } from "../lib/format";

const RIBBON_CATEGORIES = ["All", "Crypto", "Macro", "Tech", "Sports"] as const;

export default function TradePage() {
  const {
    network,
    setNetwork,
    markets,
    perpMarkets,
    kalshiMarkets,
    positions,
    perpPositions,
    selectedMarket,
    selectedMarketId,
    setSelectedMarketId,
    loadingMarkets,
    quoteAgeMs,
    openMarketSelector,
    setPositionsOpen,
  } = useApp();

  const [ribbonCategory, setRibbonCategory] = useState<(typeof RIBBON_CATEGORIES)[number]>("All");
  const [resolutionExpanded, setResolutionExpanded] = useState(false);
  const [mode, setMode] = useState<"protected-bet" | "options">("protected-bet");
  const [activeOptionSide, setActiveOptionSide] = useState<"call" | "put">("call");
  const [activeSeriesPda, setActiveSeriesPda] = useState<string | null>(null);
  const [payoffPreview, setPayoffPreview] = useState<PayoffPreviewModel | null>(null);

  // Support seamless /?mode=options deep-linking from UnifiedStrategyStrip on /perps
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "options") {
      setMode("options");
    }
  }, []);

  const matchingPerpMarket = useMemo(() => {
    if (!selectedMarket) return null;
    return perpMarkets.find((p) => p.pmAmmMarketPda === selectedMarket.marketPda) ?? null;
  }, [perpMarkets, selectedMarket]);

  const ribbonMarkets = useMemo(() => {
    if (ribbonCategory === "All") return markets;
    return markets.filter((m) => m.category === ribbonCategory);
  }, [markets, ribbonCategory]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      All: markets.length,
      Crypto: 0,
      Macro: 0,
      Tech: 0,
      Sports: 0,
    };
    for (const m of markets) {
      counts[m.category] = (counts[m.category] ?? 0) + 1;
    }
    return counts;
  }, [markets]);

  const handleChainLegClick = (side: "call" | "put", seriesPda: string) => {
    setActiveSeriesPda(seriesPda);
    if (mode === "protected-bet" && side === "put") {
      // Keep user in Protected Bet and select this Put floor!
      return;
    }
    setMode("options");
    setActiveOptionSide(side);
  };

  if (loadingMarkets && !selectedMarket) {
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

  if (!selectedMarket) {
    return (
      <div className="editorial-card mx-auto max-w-xl rounded-2xl p-6 text-center space-y-4">
        <Badge tone={network === "mainnet" ? "brand" : "warning"}>
          {network === "mainnet" ? "MAINNET BETA · $25 CAP" : "DEVNET SANDBOX"}
        </Badge>
        <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#141413]">
          {network === "mainnet"
            ? "Mainnet Beta Markets Pending Launch"
            : "No Active Markets Loaded"}
        </h1>
        <p className="text-[14px] leading-6 text-[#57534E]">
          {network === "mainnet"
            ? "ProbOption refuses to fabricate prices or mock markets. Switch to the live Devnet Sandbox to test 1-click Protected Bets, BVN-priced Calls & Puts, and permissionless market listing right now."
            : "Unable to fetch active Devnet markets from RPC. Check your network connection or refresh."}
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

  const nextOptionExpiry = selectedMarket.series.reduce(
    (min, s) => (min === 0 ? s.optionExpiryTs : Math.min(min, s.optionExpiryTs)),
    0,
  );
  const totalOpenAsks = selectedMarket.series.reduce((sum, s) => sum + s.asks.length, 0);
  const sourceLabel =
    selectedMarket.source === "predict-pm-amm" ? "PREDICT · pm-AMM" : "DFlow · Kalshi";

  return (
    <div className="space-y-5">
      {/* 1. LIVE MULTI-CATEGORY MARKET DISCOVERY STRIP */}
      <section aria-label="Live market discovery" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Category Pills */}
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

          {/* Multi-Venue Explorer + Permissionless "+ List Market" Actions */}
          <div className="flex items-center gap-2">
            {/* Compact Mobile Positions Drawer Trigger */}
            <button
              id="trade-mobile-positions-btn"
              type="button"
              onClick={() => setPositionsOpen(true)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#E7E5E0] bg-white px-3 text-[12px] font-semibold text-[#141413] md:hidden"
            >
              <Briefcase className="h-3.5 w-3.5 text-[#0F766E]" />
              <span className="font-mono tabular-nums">{positions.length + perpPositions.length}</span>
            </button>

            {kalshiMarkets.length > 0 ? (
              <button
                type="button"
                onClick={() => openMarketSelector("browse")}
                className="hidden min-h-[34px] items-center gap-1.5 rounded-full border border-[#425F9B]/25 bg-[#EAF0FA]/70 px-3 text-[11px] font-semibold text-[#425F9B] transition-colors hover:bg-[#EAF0FA] md:inline-flex"
              >
                <Globe className="h-3.5 w-3.5" />
                DFlow · Kalshi ({kalshiMarkets.length})
              </button>
            ) : null}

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
              id="trade-list-market-btn"
              onClick={() => openMarketSelector("list")}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-[#0F766E] px-3.5 text-[12px] font-semibold text-white transition-colors hover:bg-[#0D5E58]"
            >
              <Plus className="h-3.5 w-3.5" />
              List Market
            </button>
          </div>
        </div>

        {/* Horizontal Tactile Market Switcher Cards with Inline Probability Bars */}
        <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
          {ribbonMarkets.map((m) => {
            const active = m.id === selectedMarketId;
            const hasSeries = m.series.length > 0;
            const yesPct = m.spotYes != null ? Math.min(99, Math.max(1, m.spotYes * 100)) : 50;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedMarketId(m.id)}
                className={`editorial-card editorial-card-interactive flex min-w-[244px] max-w-[276px] shrink-0 flex-col justify-between rounded-2xl p-3.5 text-left transition-all ${
                  active
                    ? "!border-[#0F766E] !bg-[#F0FDFA]/65"
                    : "hover:border-[#0F766E]/50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="muted">{m.category}</Badge>
                  <span
                    className={`font-mono text-[10px] font-semibold tabular-nums ${
                      hasSeries ? "text-[#0F766E]" : "text-[#B45309]"
                    }`}
                  >
                    {hasSeries ? `${m.series.length} SERIES` : "UNLISTED"}
                  </span>
                </div>

                <p className="mt-2 line-clamp-2 text-[13px] font-bold leading-[18px] text-[#141413]">
                  {m.question}
                </p>

                {/* Polymarket-inspired Inline Visual Probability Split */}
                <div className="mt-2.5 space-y-1.5 border-t border-[#E7E5E0]/80 pt-2">
                  <div className="flex items-center justify-between font-mono text-[11.5px] tabular-nums">
                    <span className="font-bold text-[#0F766E]">
                      YES {m.spotYes != null ? formatProbPct(m.spotYes, 1) : "--%"}
                    </span>
                    <span className="text-[11px] text-[#425F9B]">
                      NO {m.spotNo != null ? formatProbPct(m.spotNo, 1) : "--%"}
                    </span>
                  </div>
                  <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[#EAF0FA]">
                    <div
                      className="h-full bg-[#0F766E] transition-all duration-300"
                      style={{ width: `${yesPct}%` }}
                    />
                    <div className="w-[1.5px] shrink-0 bg-white" />
                    <div className="h-full flex-1 bg-[#425F9B]/70" />
                  </div>
                </div>
              </button>
            );
          })}

          {/* "+ List Any of 756+ $PREDICT Markets" Discovery Card */}
          <button
            type="button"
            onClick={() => openMarketSelector("list")}
            className="flex min-w-[220px] shrink-0 flex-col items-start justify-between rounded-2xl border border-dashed border-[#0F766E]/40 bg-[#F0FDFA]/40 p-3.5 text-left transition-colors hover:border-[#0F766E] hover:bg-[#F0FDFA]"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#0F766E] text-white">
              <Plus className="h-4 w-4" />
            </span>
            <div className="mt-2">
              <p className="text-[13px] font-bold text-[#141413]">+ List Any $PREDICT Market</p>
              <p className="mt-0.5 text-[11px] leading-4 text-[#57534E]">
                Paste any of 756+ live PDAs or launch a new market in 1 click
              </p>
            </div>
          </button>
        </div>
      </section>

      {/* 2. ASYMMETRIC 12-COL INSTITUTIONAL WORKSPACE (7 LEFT / 5 STICKY TICKET RIGHT) */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:gap-6">
        {/* LEFT COLUMN (7 cols on Desktop): Event Hero, Interactive Payoff Chart, Option Chain Matrix, Positions */}
        <div className="space-y-5 lg:col-span-7">
          {/* A. Event Hero, Dual-Format Rolling Probability & Unified 3-Instrument Decision Strip */}
          <section className="editorial-card rounded-2xl p-4 md:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="info">{sourceLabel}</Badge>
                <Badge tone="muted">{selectedMarket.category}</Badge>
                {selectedMarket.resolved ? (
                  <Badge tone="warning">RESOLVED</Badge>
                ) : selectedMarket.series.length > 0 ? (
                  <Badge tone="brand">LIVE OPTIONS</Badge>
                ) : (
                  <Badge tone="warning">READY FOR SERIES</Badge>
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
                {selectedMarket.question}
              </h1>
              <span className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-2.5 py-1.5 text-[11px] font-semibold text-[#57534E] transition-colors group-hover:border-[#0F766E] group-hover:text-[#0F766E]">
                Switch <ChevronDown className="h-3.5 w-3.5" />
              </span>
            </button>

            {/* Robinhood-inspired Dual-Format Rolling Probability Bar (% chance + ¢ contract price) */}
            <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3.5 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <AnimatedNumber
                    value={selectedMarket.spotYes != null ? selectedMarket.spotYes * 100 : null}
                    format={(n) => `${n.toFixed(1)}%`}
                    className="text-[24px] font-bold tracking-[-0.02em] text-[#0F766E]"
                  />
                  <span className="text-[13px] font-semibold text-[#57534E]">
                    chance YES
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono text-[12px] tabular-nums text-[#57534E]">
                  <span>
                    YES{" "}
                    <AnimatedNumber
                      value={selectedMarket.spotYes != null ? selectedMarket.spotYes * 100 : null}
                      format={(n) => `${n.toFixed(1)}¢`}
                      className="font-bold text-[#0F766E]"
                    />
                  </span>
                  <span className="text-[#D6D3CD]">·</span>
                  <span>
                    NO{" "}
                    <AnimatedNumber
                      value={selectedMarket.spotNo != null ? selectedMarket.spotNo * 100 : null}
                      format={(n) => `${n.toFixed(1)}¢`}
                      className="font-bold text-[#425F9B]"
                    />
                  </span>
                </div>
              </div>
              <ProbabilityMeter spotYes={selectedMarket.spotYes} hideLabels />
            </div>

            {/* Unified 3-Instrument Decision Strip (Protected Bet · 10x Options · Event Perps) */}
            <UnifiedStrategyStrip
              active={mode}
              market={selectedMarket}
              perpMarket={matchingPerpMarket}
              onSelectTradeMode={setMode}
            />

            {/* 4-Metric Institutional Telemetry Row */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-[#E7E5E0]/80 bg-white p-2.5">
                <p className="text-[11px] font-medium text-[#8A8680]">Spot YES (P₀)</p>
                <p className="mt-0.5 text-[16px] font-bold text-[#0F766E]">
                  <AnimatedNumber
                    value={selectedMarket.spotYes != null ? selectedMarket.spotYes * 100 : null}
                    format={(n) => `${n.toFixed(1)}%`}
                  />
                </p>
              </div>
              <div className="rounded-xl border border-[#E7E5E0]/80 bg-white p-2.5">
                <p className="text-[11px] font-medium text-[#8A8680]">Spot NO (1 − P₀)</p>
                <p className="mt-0.5 text-[16px] font-bold text-[#425F9B]">
                  <AnimatedNumber
                    value={selectedMarket.spotNo != null ? selectedMarket.spotNo * 100 : null}
                    format={(n) => `${n.toFixed(1)}%`}
                  />
                </p>
              </div>
              <div className="rounded-xl border border-[#E7E5E0]/80 bg-white p-2.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A8680]">
                  <Layers className="h-3 w-3" /> Chain Depth
                </p>
                <p className="mt-0.5 font-mono text-[16px] font-bold tabular-nums text-[#141413]">
                  {selectedMarket.series.length} series · {totalOpenAsks} asks
                </p>
              </div>
              <div className="rounded-xl border border-[#E7E5E0]/80 bg-white p-2.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A8680]">
                  <Clock className="h-3 w-3" /> Option Expiry
                </p>
                <p className="mt-0.5 font-mono text-[16px] font-bold tabular-nums text-[#141413]">
                  {nextOptionExpiry > 0
                    ? formatCountdown(nextOptionExpiry)
                    : selectedMarket.secondsLeft > 0
                      ? formatCountdown(Math.floor(Date.now() / 1000) + selectedMarket.secondsLeft)
                      : "—"}
                </p>
              </div>
            </div>

            {/* Mandatory Expandable Resolution Authority Badge */}
            <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6]/70">
              <button
                type="button"
                onClick={() => setResolutionExpanded((v) => !v)}
                className="flex min-h-[42px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12px]"
              >
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[#57534E]">
                  <Info className="h-3.5 w-3.5 shrink-0 text-[#425F9B]" />
                  <span className="truncate font-semibold text-[#141413]">
                    {selectedMarket.resolutionAuthorityLabel}
                  </span>
                  <span className="hidden text-[#8A8680] sm:inline">
                    · {selectedMarket.resolutionSource}
                  </span>
                </span>
                {resolutionExpanded ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-[#57534E]" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-[#57534E]" />
                )}
              </button>

              {resolutionExpanded ? (
                <div className="space-y-2 border-t border-[#E7E5E0] px-3 py-2.5 text-[12px] leading-5 text-[#57534E]">
                  <p>{selectedMarket.resolutionDisclosure}</p>
                  <div className="flex flex-wrap items-center gap-3 pt-1 font-mono text-[11px]">
                    <span>Source: {selectedMarket.resolutionSource}</span>
                    <span>
                      Authority: {truncatePubkey(selectedMarket.resolutionAuthority, 5)}
                    </span>
                    <a
                      href={solscanAccountUrl(selectedMarket.marketPda, network)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#0F766E] underline"
                    >
                      Market PDA ({truncatePubkey(selectedMarket.marketPda, 4)}){" "}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              ) : null}
            </div>
          </section>

          {/* Desktop Interactive Payoff Chart */}
          <div className="hidden lg:block">
            <PayoffChart model={payoffPreview} />
          </div>

          {/* Institutional Option Chain Matrix */}
          <OptionChainMatrix
            market={selectedMarket}
            selectedSeriesPda={activeSeriesPda}
            onSelectLeg={handleChainLegClick}
          />

          {/* Desktop Inline Open Positions */}
          <InlinePositionsPanel />
        </div>

        {/* RIGHT COLUMN (5 cols on Desktop): Sticky Mode Switcher + Active Order Ticket */}
        <aside className="space-y-4 lg:sticky lg:top-[84px] lg:col-span-5">
          <div className="editorial-card rounded-2xl p-4 md:p-5 space-y-4">
            {/* B. Mode Switcher (Protected Bet default | 10x Options) */}
            <div
              className="editorial-well grid grid-cols-2 gap-1 rounded-xl p-1"
              role="tablist"
              aria-label="Trade strategy mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "protected-bet"}
                onClick={() => setMode("protected-bet")}
                className={`flex min-h-[50px] flex-col items-center justify-center rounded-lg px-2 py-1.5 transition-all ${
                  mode === "protected-bet"
                    ? "bg-white text-[#141413] shadow-2xs"
                    : "text-[#57534E] hover:text-[#141413]"
                }`}
              >
                <span className="inline-flex items-center gap-1 text-[13px] font-bold">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0F766E]" />
                  Protected Bet
                </span>
                <span className="text-[11px] font-semibold text-[#0F766E]">Guaranteed Floor</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mode === "options"}
                onClick={() => setMode("options")}
                className={`flex min-h-[50px] flex-col items-center justify-center rounded-lg px-2 py-1.5 transition-all ${
                  mode === "options"
                    ? "bg-white text-[#141413] shadow-2xs"
                    : "text-[#57534E] hover:text-[#141413]"
                }`}
              >
                <span className="inline-flex items-center gap-1 text-[13px] font-bold">
                  <TrendingUp className="h-3.5 w-3.5 text-[#425F9B]" />
                  10x Options
                </span>
                <span className="text-[11px] font-medium text-[#8A8680]">Calls &amp; Puts</span>
              </button>
            </div>

            {mode === "protected-bet" ? (
              <ProtectedBetTicket
                market={selectedMarket}
                selectedSeriesPda={activeSeriesPda}
                onSelectSeries={setActiveSeriesPda}
                onPreviewChange={setPayoffPreview}
              />
            ) : (
              <OptionsTicket
                market={selectedMarket}
                externalSide={activeOptionSide}
                selectedSeriesPda={activeSeriesPda}
                onSelectLeg={(s, pda) => {
                  setActiveOptionSide(s);
                  setActiveSeriesPda(pda);
                }}
                onPreviewChange={setPayoffPreview}
              />
            )}
          </div>

          {/* Mobile Payoff Chart directly beneath ticket */}
          <div className="lg:hidden">
            <PayoffChart model={payoffPreview} idPrefix="mobile-option" />
          </div>
        </aside>
      </div>
    </div>
  );
}
