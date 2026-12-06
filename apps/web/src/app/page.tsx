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
import { MarketRoomPreviewCard } from "../components/rooms/MarketRoomPreviewCard";
import { OptionChainMatrix } from "../components/trade/OptionChainMatrix";
import { OptionsTicket } from "../components/trade/OptionsTicket";
import { PayoffChart, type PayoffPreviewModel } from "../components/trade/PayoffChart";
import { ProtectedBetTicket } from "../components/trade/ProtectedBetTicket";
import { UnifiedStrategyStrip } from "../components/trade/UnifiedStrategyStrip";
import { AnimatedNumber } from "../components/ui/AnimatedNumber";
import { Badge, ProbabilityMeter } from "../components/ui/Primitives";
import { useApp } from "../features/capabilities/AppContext";
import { solscanAccountUrl } from "../lib/constants";
import { formatCountdown, formatProbPct, formatRelativeTime } from "../lib/format";

const RIBBON_CATEGORIES = ["All", "Crypto", "Macro", "Tech", "Sports"] as const;

export default function TradePage() {
  const {
    network,
    setNetwork,
    programExecutable,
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
    refreshAll,
    openMarketSelector,
    setPositionsOpen,
  } = useApp();

  const [ribbonCategory, setRibbonCategory] = useState<(typeof RIBBON_CATEGORIES)[number]>("All");
  const [resolutionExpanded, setResolutionExpanded] = useState(false);
  const [mode, setMode] = useState<"protected-bet" | "options">("protected-bet");
  const [activeOptionSide, setActiveOptionSide] = useState<"call" | "put">("call");
  const [activeSeriesPda, setActiveSeriesPda] = useState<string | null>(null);
  const [payoffPreview, setPayoffPreview] = useState<PayoffPreviewModel | null>(null);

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
      return;
    }
    setMode("options");
    setActiveOptionSide(side);
  };

  if (loadingMarkets && !selectedMarket) {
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

  if (!selectedMarket) {
    const mainnetLive = network === "mainnet" && programExecutable;
    return (
      <div className="editorial-card mx-auto max-w-xl space-y-4 rounded-2xl p-6 text-center">
        <Badge tone={mainnetLive ? "call" : network === "mainnet" ? "brand" : "warning"}>
          {mainnetLive ? "MAINNET LIVE" : network === "mainnet" ? "MAINNET" : "TESTNET"}
        </Badge>
        <h1 className="font-serif text-[30px] leading-tight tracking-[-0.01em] text-ink">
          {mainnetLive
            ? "Launch the First Mainnet Market"
            : network === "mainnet"
              ? "Mainnet Markets Coming Soon"
              : "No Active Markets Loaded"}
        </h1>
        <p className="text-[14px] leading-6 text-ink-secondary">
          {mainnetLive
            ? "ProbOption contracts are live on Solana Mainnet with a $25 per-trade limit. Create a prediction market with Call & Put options directly from your wallet."
            : network === "mainnet"
              ? "Mainnet markets are opening soon. Switch to Testnet to try protected bets, options, and perpetuals with free play funds."
              : "Unable to load live markets right now. Check your connection and try refreshing."}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          {mainnetLive ? (
            <>
              <button
                id="mainnet-launch-first-market-btn"
                type="button"
                onClick={() => openMarketSelector("list")}
                className="btn-electric inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl px-5 text-[14px] font-semibold"
              >
                <Plus className="h-4 w-4" />
                Create Mainnet Market
              </button>
              <button
                type="button"
                onClick={() => openMarketSelector("browse")}
                className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-4 text-[14px] font-semibold text-ink hover:border-border-strong"
              >
                <Globe className="h-4 w-4 text-accent-text" />
                Kalshi Feed ({kalshiMarkets.length})
              </button>
            </>
          ) : network === "mainnet" ? (
            <>
              <button
                type="button"
                onClick={() => setNetwork("devnet")}
                className="btn-electric inline-flex min-h-[48px] items-center justify-center rounded-xl px-5 text-[14px] font-semibold"
              >
                Switch to Testnet
              </button>
              {kalshiMarkets.length > 0 ? (
                <button
                  type="button"
                  onClick={() => openMarketSelector("browse")}
                  className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-4 text-[14px] font-semibold text-ink hover:border-border-strong"
                >
                  <Globe className="h-4 w-4 text-accent-text" />
                  Kalshi Feed ({kalshiMarkets.length})
                </button>
              ) : null}
            </>
          ) : (
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="btn-electric inline-flex min-h-[48px] items-center justify-center rounded-xl px-5 text-[14px] font-semibold"
            >
              Refresh Live Markets
            </button>
          )}
        </div>
      </div>
    );
  }

  const nextOptionExpiry = selectedMarket.series.reduce(
    (min, s) => (min === 0 ? s.optionExpiryTs : Math.min(min, s.optionExpiryTs)),
    0,
  );
  const totalOpenAsks = selectedMarket.series.reduce((sum, s) => sum + s.asks.length, 0);
  const sourceLabel =
    selectedMarket.source === "predict-pm-amm" ? "Predict" : "Kalshi";

  return (
    <div className="space-y-5">
      {/* 1. LIVE MULTI-CATEGORY MARKET DISCOVERY STRIP */}
      <section aria-label="Live market discovery" className="space-y-3">
        <div className="flex items-center gap-2">
          {/* Category Pills */}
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

          {/* Compact Utility Actions */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              id="trade-mobile-positions-btn"
              type="button"
              onClick={() => setPositionsOpen(true)}
              aria-label={`Open positions (${positions.length + perpPositions.length})`}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-surface/90 px-2.5 text-[12px] font-semibold text-ink transition-colors hover:border-border-strong md:hidden"
            >
              <Briefcase className="h-3.5 w-3.5 text-ink-secondary" />
              <span className="font-mono text-[11px] tabular-nums">
                {positions.length + perpPositions.length}
              </span>
            </button>

            {kalshiMarkets.length > 0 ? (
              <button
                type="button"
                onClick={() => openMarketSelector("browse")}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-surface/90 px-2.5 text-[11px] font-semibold text-ink-secondary transition-colors hover:border-border-strong hover:text-ink md:gap-1.5 md:px-3"
                title="View live CFTC-regulated Kalshi odds"
              >
                <Globe className="h-3.5 w-3.5 text-accent-text" />
                <span className="hidden sm:inline">Kalshi</span>
                <span className="font-mono text-[10.5px] tabular-nums">
                  ({kalshiMarkets.length})
                </span>
              </button>
            ) : null}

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
              id="trade-list-market-btn"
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

        {/* Horizontal Market Switcher Cards with Inline YES/NO Bars */}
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
                    ? "!border-accent !bg-accent-soft"
                    : "hover:border-border-strong"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="muted">{m.category}</Badge>
                  <span
                    className={`font-mono text-[10px] font-semibold tabular-nums ${
                      hasSeries ? "text-accent-text" : "text-ink-muted"
                    }`}
                  >
                    {hasSeries
                      ? `${m.series.length} OPTIONS`
                      : m.lastTradeTs
                        ? `TRADED ${formatRelativeTime(m.lastTradeTs).toUpperCase()}`
                        : "ADD OPTIONS"}
                  </span>
                </div>

                <p className="mt-2 line-clamp-2 text-[13px] font-bold leading-[18px] text-ink">
                  {m.question}
                </p>

                <div className="mt-2.5 space-y-1.5 border-t border-border pt-2">
                  <div className="flex items-center justify-between font-mono text-[11.5px] tabular-nums">
                    <span className="font-bold text-call">
                      YES {m.spotYes != null ? formatProbPct(m.spotYes, 1) : "--%"}
                    </span>
                    <span className="text-[11px] font-semibold text-put">
                      NO {m.spotNo != null ? formatProbPct(m.spotNo, 1) : "--%"}
                    </span>
                  </div>
                  <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                    <div
                      className="h-full bg-call transition-all duration-300"
                      style={{ width: `${yesPct}%` }}
                    />
                    <div className="w-[1.5px] shrink-0 bg-surface" />
                    <div className="h-full flex-1 bg-put/80" />
                  </div>
                </div>
              </button>
            );
          })}

          {/* "+ Add Any Market" Discovery Card */}
          <button
            type="button"
            onClick={() => openMarketSelector("list")}
            className="flex min-w-[220px] shrink-0 flex-col items-start justify-between rounded-2xl border border-dashed border-accent-border bg-accent-soft/60 p-3.5 text-left transition-colors hover:border-accent hover:bg-accent-soft"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-white">
              <Plus className="h-4 w-4" />
            </span>
            <div className="mt-2">
              <p className="text-[13px] font-bold text-ink">+ Add Any Market</p>
              <p className="mt-0.5 text-[11px] leading-4 text-ink-secondary">
                Import a live prediction market or create a new one in one click
              </p>
            </div>
          </button>
        </div>
      </section>

      {/* 2. ASYMMETRIC 12-COL WORKSPACE (7 LEFT / 5 STICKY TICKET RIGHT) */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:gap-6">
        {/* LEFT COLUMN (7 cols on Desktop) */}
        <div className="space-y-5 lg:col-span-7">
          {/* A. Event Hero, Rolling Probability & 3-Instrument Decision Strip */}
          <section className="editorial-card space-y-4 rounded-2xl p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="brand">{sourceLabel}</Badge>
                <Badge tone="muted">{selectedMarket.category}</Badge>
                {selectedMarket.resolved ? (
                  <Badge tone="warning">RESOLVED</Badge>
                ) : selectedMarket.series.length > 0 ? (
                  <Badge tone="call">LIVE</Badge>
                ) : (
                  <Badge tone="call">LIVE POOL</Badge>
                )}
                {selectedMarket.spotReference ? (
                  <Badge tone="muted" className="font-mono tabular-nums">
                    {selectedMarket.spotReference.asset} $
                    {selectedMarket.spotReference.spotUsd.toLocaleString("en-US", {
                      maximumFractionDigits: selectedMarket.spotReference.spotUsd >= 1000 ? 0 : 2,
                    })}
                  </Badge>
                ) : null}
              </div>

              <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                {selectedMarket.lastTradeTs
                  ? `Traded ${formatRelativeTime(selectedMarket.lastTradeTs)}`
                  : `Synced ${Math.floor(quoteAgeMs / 1000)}s ago`}
              </span>
            </div>

            <button
              type="button"
              onClick={() => openMarketSelector("browse")}
              className="group flex w-full items-start justify-between gap-3 text-left"
            >
              <h1 className="text-[22px] font-bold leading-7 tracking-[-0.025em] text-ink transition-colors group-hover:text-accent-text md:text-[26px] md:leading-[33px]">
                {selectedMarket.question}
              </h1>
              <span className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-xl border border-border bg-surface-muted px-2.5 py-1.5 text-[11px] font-semibold text-ink-secondary transition-colors group-hover:border-accent group-hover:text-accent-text">
                Switch <ChevronDown className="h-3.5 w-3.5" />
              </span>
            </button>

            {/* Dual-Format Probability Bar (% chance + ¢ contract price) */}
            <div className="space-y-3 rounded-xl border border-border bg-surface-muted/75 p-3.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <AnimatedNumber
                    value={selectedMarket.spotYes != null ? selectedMarket.spotYes * 100 : null}
                    format={(n) => `${n.toFixed(1)}%`}
                    className="text-[25px] font-bold tracking-[-0.02em] text-call"
                  />
                  <span className="text-[13px] font-semibold text-ink-secondary">
                    chance YES
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono text-[12px] tabular-nums text-ink-secondary">
                  <span>
                    YES{" "}
                    <AnimatedNumber
                      value={selectedMarket.spotYes != null ? selectedMarket.spotYes * 100 : null}
                      format={(n) => `${n.toFixed(1)}¢`}
                      className="font-bold text-call"
                    />
                  </span>
                  <span className="text-border-strong">·</span>
                  <span>
                    NO{" "}
                    <AnimatedNumber
                      value={selectedMarket.spotNo != null ? selectedMarket.spotNo * 100 : null}
                      format={(n) => `${n.toFixed(1)}¢`}
                      className="font-bold text-put"
                    />
                  </span>
                </div>
              </div>
              <ProbabilityMeter spotYes={selectedMarket.spotYes} hideLabels />
            </div>

            {/* Unified 3-Instrument Decision Strip */}
            <UnifiedStrategyStrip
              active={mode}
              market={selectedMarket}
              perpMarket={matchingPerpMarket}
              onSelectTradeMode={setMode}
            />

            {/* 4-Metric Summary Row */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-border bg-surface-elevated/60 p-2.5">
                <p className="text-[11px] font-medium text-ink-muted">YES Price</p>
                <p className="mt-0.5 text-[16px] font-bold text-call">
                  <AnimatedNumber
                    value={selectedMarket.spotYes != null ? selectedMarket.spotYes * 100 : null}
                    format={(n) => `${n.toFixed(1)}¢`}
                  />
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface-elevated/60 p-2.5">
                <p className="text-[11px] font-medium text-ink-muted">NO Price</p>
                <p className="mt-0.5 text-[16px] font-bold text-put">
                  <AnimatedNumber
                    value={selectedMarket.spotNo != null ? selectedMarket.spotNo * 100 : null}
                    format={(n) => `${n.toFixed(1)}¢`}
                  />
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface-elevated/60 p-2.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted">
                  <Layers className="h-3 w-3" /> Active Options
                </p>
                <p className="mt-0.5 font-mono text-[16px] font-bold tabular-nums text-ink-sand">
                  {totalOpenAsks > 0 ? `${totalOpenAsks} live` : `${selectedMarket.series.length} listed`}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface-elevated/60 p-2.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted">
                  <Clock className="h-3 w-3" /> Expires In
                </p>
                <p className="mt-0.5 font-mono text-[16px] font-bold tabular-nums text-ink-sand">
                  {nextOptionExpiry > 0
                    ? formatCountdown(nextOptionExpiry)
                    : selectedMarket.secondsLeft > 0
                      ? formatCountdown(Math.floor(Date.now() / 1000) + selectedMarket.secondsLeft)
                      : "—"}
                </p>
              </div>
            </div>

            {/* Expandable Odds & Resolution Details */}
            <div className="rounded-xl border border-border bg-surface-muted/60">
              <button
                type="button"
                onClick={() => setResolutionExpanded((v) => !v)}
                className="flex min-h-[42px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12px]"
              >
                <span className="inline-flex min-w-0 items-center gap-1.5 text-ink-secondary">
                  <Info className="h-3.5 w-3.5 shrink-0 text-accent-text" />
                  <span className="truncate font-semibold text-ink">
                    Odds &amp; Resolution Rules
                  </span>
                  <span className="hidden text-ink-muted sm:inline">
                    · {selectedMarket.resolutionSource}
                  </span>
                </span>
                {resolutionExpanded ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-ink-secondary" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-ink-secondary" />
                )}
              </button>

              {resolutionExpanded ? (
                <div className="space-y-2 border-t border-border px-3 py-2.5 text-[12px] leading-5 text-ink-secondary">
                  <p>{selectedMarket.resolutionDisclosure}</p>
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px]">
                    <span>Source: {selectedMarket.resolutionSource}</span>
                    <span>Resolver: {selectedMarket.resolutionAuthorityLabel}</span>
                    {selectedMarket.spotReference ? (
                      <span className="font-mono tabular-nums text-ink">
                        Live {selectedMarket.spotReference.asset}: $
                        {selectedMarket.spotReference.spotUsd.toLocaleString("en-US", {
                          maximumFractionDigits:
                            selectedMarket.spotReference.spotUsd >= 1000 ? 0 : 2,
                        })}{" "}
                        (implied ~{(selectedMarket.spotReference.referenceProb * 100).toFixed(0)}%)
                      </span>
                    ) : null}
                    <a
                      href={solscanAccountUrl(selectedMarket.marketPda, network)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-accent-text underline"
                    >
                      Verify on Solscan <ExternalLink className="h-3 w-3" />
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

          {/* Live Community Conviction Room Panel */}
          <MarketRoomPreviewCard
            cluster={network === "mainnet" ? "mainnet-beta" : "devnet"}
            marketPda={selectedMarket.marketPda}
            category={selectedMarket.category}
          />

          {/* Desktop Inline Open Positions */}
          <InlinePositionsPanel />
        </div>

        {/* RIGHT COLUMN (5 cols on Desktop): Sticky Mode Switcher + Active Order Ticket */}
        <aside className="space-y-4 lg:sticky lg:top-[84px] lg:col-span-5">
          <div className="editorial-card space-y-4 rounded-2xl p-4 md:p-5">
            {/* B. Mode Switcher (Protected Bet default | 10x Options) */}
            <div
              className="editorial-well grid grid-cols-2 gap-1 rounded-xl border border-border p-1"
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
                    ? "bg-surface-elevated text-ink shadow-2xs"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <span className="inline-flex items-center gap-1 text-[13px] font-bold">
                  <ShieldCheck className="h-3.5 w-3.5 text-accent-text" />
                  Protected Bet
                </span>
                <span className="text-[11px] font-semibold text-accent-text">Guaranteed Floor</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mode === "options"}
                onClick={() => setMode("options")}
                className={`flex min-h-[50px] flex-col items-center justify-center rounded-lg px-2 py-1.5 transition-all ${
                  mode === "options"
                    ? "bg-surface-elevated text-ink shadow-2xs"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <span className="inline-flex items-center gap-1 text-[13px] font-bold">
                  <TrendingUp className="h-3.5 w-3.5 text-accent-text" />
                  10x Options
                </span>
                <span className="text-[11px] font-medium text-ink-muted">Calls &amp; Puts</span>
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
