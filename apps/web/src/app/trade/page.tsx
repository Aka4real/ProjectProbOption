"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Globe,
  Info,
  Plus,
} from "lucide-react";
import { InlinePositionsPanel } from "../../components/positions/PositionsDrawer";
import { MarketRoomPreviewCard } from "../../components/rooms/MarketRoomPreviewCard";
import { OptionChainMatrix } from "../../components/trade/OptionChainMatrix";
import { OptionsTicket } from "../../components/trade/OptionsTicket";
import { PayoffChart, type PayoffPreviewModel } from "../../components/trade/PayoffChart";
import { ProtectedBetTicket } from "../../components/trade/ProtectedBetTicket";
import { UnifiedStrategyStrip } from "../../components/trade/UnifiedStrategyStrip";
import { AnimatedNumber } from "../../components/ui/AnimatedNumber";
import { MarketAssetIcon } from "../../components/ui/MarketVisuals";
import { Badge } from "../../components/ui/Primitives";
import { useApp } from "../../features/capabilities/AppContext";
import { solscanAccountUrl } from "../../lib/constants";
import {
  formatCountdown,
  formatCountdownVerbose,
  formatMultiplier,
  formatPayoutOn100,
  formatRawCompactUsdc,
  formatRelativeTime,
} from "../../lib/format";

export default function TradePage() {
  const {
    network,
    setNetwork,
    programExecutable,
    markets,
    perpMarkets,
    kalshiMarkets,
    selectedMarket,
    loadingMarkets,
    quoteAgeMs,
    refreshAll,
    openMarketSelector,
  } = useApp();

  const [resolutionExpanded, setResolutionExpanded] = useState(false);
  const [mode, setMode] = useState<"protected-bet" | "options">("protected-bet");
  const [activeOptionSide, setActiveOptionSide] = useState<"call" | "put">("call");
  const [activeSeriesPda, setActiveSeriesPda] = useState<string | null>(null);
  const [payoffPreview, setPayoffPreview] = useState<PayoffPreviewModel | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const modeParam = params.get("mode");
    const sideParam = params.get("side");
    if (modeParam === "options") {
      setMode("options");
    } else if (modeParam === "protected-bet") {
      setMode("protected-bet");
    }
    if (sideParam === "call" || sideParam === "put") {
      setActiveOptionSide(sideParam);
    }
  }, []);

  const matchingPerpMarket = useMemo(() => {
    if (!selectedMarket) return null;
    return perpMarkets.find((p) => p.pmAmmMarketPda === selectedMarket.marketPda) ?? null;
  }, [perpMarkets, selectedMarket]);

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

  if (!selectedMarket) {
    const mainnetLive = network === "mainnet" && programExecutable;
    return (
      <div className="editorial-card mx-auto max-w-xl space-y-4 rounded-[26px] p-6 text-center">
        <Badge tone={mainnetLive ? "call" : network === "mainnet" ? "brand" : "warning"}>
          {mainnetLive ? "MAINNET LIVE" : network === "mainnet" ? "MAINNET" : "TESTNET"}
        </Badge>
        <h1 className="font-serif text-[30px] leading-tight tracking-[-0.01em] text-ink">
          {mainnetLive
            ? "Launch the First Mainnet Market"
            : network === "mainnet"
              ? "Mainnet Markets Opening Soon"
              : "No Active Markets Loaded"}
        </h1>
        <p className="text-[14px] leading-6 text-ink-secondary">
          {mainnetLive
            ? "ProbOption contracts are live on Solana Mainnet with a $25 per-trade limit. Create a prediction market with Call & Put options directly from your wallet."
            : network === "mainnet"
              ? "Switch to Testnet to trade live prediction options and protected bets with free play funds."
              : "Unable to load live markets right now. Check your connection and try refreshing."}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          {mainnetLive ? (
            <>
              <button
                id="mainnet-launch-first-market-btn"
                type="button"
                onClick={() => openMarketSelector("list")}
                className="btn-electric inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full px-5 text-[14px] font-semibold"
              >
                <Plus className="h-4 w-4" />
                Create Mainnet Market
              </button>
              <Link
                href="/markets?venue=kalshi"
                className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full border border-border bg-surface-elevated px-4 text-[14px] font-semibold text-ink hover:border-border-strong"
              >
                <Globe className="h-4 w-4 text-accent-text" />
                Kalshi Feed ({kalshiMarkets.length})
              </Link>
            </>
          ) : network === "mainnet" ? (
            <button
              type="button"
              onClick={() => setNetwork("devnet")}
              className="btn-electric inline-flex min-h-[46px] items-center justify-center rounded-full px-5 text-[14px] font-semibold"
            >
              Switch to Testnet
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="btn-electric inline-flex min-h-[46px] items-center justify-center rounded-full px-5 text-[14px] font-semibold"
            >
              Refresh Live Markets
            </button>
          )}
        </div>
      </div>
    );
  }

  const yesProb = selectedMarket.spotYes ?? 0.5;
  const noProb = selectedMarket.spotNo ?? 1 - yesProb;
  const yesWidthPct = Math.min(96, Math.max(4, yesProb * 100));
  const noWidthPct = Math.min(96, Math.max(4, noProb * 100));
  const nextOptionExpiry = selectedMarket.series.reduce(
    (min, s) => (min === 0 ? s.optionExpiryTs : Math.min(min, s.optionExpiryTs)),
    0,
  );

  return (
    <div className="space-y-5">
      {/* 1. SINGLE UNIFIED 3-WAY INSTRUMENT SWITCHER */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <UnifiedStrategyStrip
          active={mode}
          market={selectedMarket}
          perpMarket={matchingPerpMarket}
          onSelectTradeMode={setMode}
        />

        <div className="hidden items-center gap-2 sm:flex">
          <button
            type="button"
            onClick={() => openMarketSelector("browse")}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[12.5px] font-semibold text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
          >
            <span>Switch Market ({markets.length})</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            id="trade-list-market-btn"
            onClick={() => openMarketSelector("list")}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[12.5px] font-semibold text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Market</span>
          </button>
        </div>
      </div>

      {/* 2. FOCUSED 12-COL EXECUTION DESK (7 LEFT / 5 STICKY TICKET RIGHT) */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:gap-6">
        {/* LEFT COLUMN */}
        <div className="space-y-5 lg:col-span-7">
          {/* A. Focused Market Header & Interactive Outcome Multiplier Rows */}
          <section className="editorial-card space-y-4 rounded-[26px] p-4 sm:p-5">
            {/* Top Context Row */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <MarketAssetIcon
                  question={selectedMarket.question}
                  category={selectedMarket.category}
                  size="md"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[12.5px] font-bold text-ink">
                      {selectedMarket.category}
                    </span>
                    <span className="text-ink-muted">·</span>
                    <span className="font-mono text-[11px] font-semibold text-ink-muted">
                      {selectedMarket.source === "predict-pm-amm" ? "$PREDICT" : "Kalshi"}
                    </span>
                    {selectedMarket.spotReference ? (
                      <span className="rounded-full border border-border bg-surface-elevated px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-ink-sand">
                        {selectedMarket.spotReference.asset} $
                        {selectedMarket.spotReference.spotUsd.toLocaleString("en-US", {
                          maximumFractionDigits:
                            selectedMarket.spotReference.spotUsd >= 1000 ? 0 : 2,
                        })}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] tabular-nums text-ink-muted">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {nextOptionExpiry > 0
                        ? formatCountdown(nextOptionExpiry)
                        : formatCountdownVerbose(selectedMarket.secondsLeft)}
                    </span>
                    <span>·</span>
                    <span>
                      {selectedMarket.lastTradeTs
                        ? `Traded ${formatRelativeTime(selectedMarket.lastTradeTs)}`
                        : `Synced ${Math.floor(quoteAgeMs / 1000)}s ago`}
                    </span>
                  </div>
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

            {/* Event Question */}
            <h1 className="text-[22px] font-bold leading-[29px] tracking-[-0.025em] text-ink sm:text-[26px] sm:leading-[33px]">
              {selectedMarket.question}
            </h1>

            {/* Phantom-Inspired Interactive Outcome Rows with Multipliers */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-bold tracking-[-0.01em] text-ink">
                  Live Prediction Odds
                </span>
                <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                  {selectedMarket.lEff && selectedMarket.lEff > 0
                    ? `${formatRawCompactUsdc(selectedMarket.lEff)} pool depth`
                    : "On-chain pm-AMM"}
                </span>
              </div>

              {/* YES Outcome Row */}
              <button
                type="button"
                onClick={() => {
                  setMode("protected-bet");
                  setActiveOptionSide("call");
                }}
                className={`group flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-all ${
                  mode === "protected-bet" || (mode === "options" && activeOptionSide === "call")
                    ? "border-call-border bg-call-soft/60"
                    : "border-border bg-surface-muted/55 hover:border-border-strong"
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-call-soft text-call">
                    <ArrowUp className="h-4 w-4" strokeWidth={2.4} />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13.5px] font-bold text-ink">
                        YES{" "}
                        <span className="hidden font-medium text-ink-secondary sm:inline">
                          · Protected or Call
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-ink-muted">
                        $100 → {formatPayoutOn100(yesProb)}
                      </span>
                    </div>
                    <div className="h-[3px] w-full overflow-hidden rounded-full bg-surface-elevated">
                      <div
                        className="h-full rounded-full bg-call transition-all duration-300"
                        style={{ width: `${yesWidthPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2 font-mono tabular-nums">
                  <span className="text-[12.5px] font-semibold text-ink-secondary">
                    {formatMultiplier(yesProb)}
                  </span>
                  <span className="inline-flex min-w-[58px] items-center justify-center rounded-full bg-call-soft px-2.5 py-1 text-[12.5px] font-bold text-call">
                    <AnimatedNumber value={yesProb * 100} format={(n) => `${n.toFixed(1)}%`} />
                  </span>
                </div>
              </button>

              {/* NO Outcome Row */}
              <button
                type="button"
                onClick={() => {
                  setMode("options");
                  setActiveOptionSide("put");
                }}
                className={`group flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-all ${
                  mode === "options" && activeOptionSide === "put"
                    ? "border-put-border bg-put-soft/60"
                    : "border-border bg-surface-muted/55 hover:border-border-strong"
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-put-soft text-put">
                    <ArrowDown className="h-4 w-4" strokeWidth={2.4} />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13.5px] font-bold text-ink">
                        NO{" "}
                        <span className="hidden font-medium text-ink-secondary sm:inline">
                          · Buy Put
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-ink-muted">
                        $100 → {formatPayoutOn100(noProb)}
                      </span>
                    </div>
                    <div className="h-[3px] w-full overflow-hidden rounded-full bg-surface-elevated">
                      <div
                        className="h-full rounded-full bg-put transition-all duration-300"
                        style={{ width: `${noWidthPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2 font-mono tabular-nums">
                  <span className="text-[12.5px] font-semibold text-ink-secondary">
                    {formatMultiplier(noProb)}
                  </span>
                  <span className="inline-flex min-w-[58px] items-center justify-center rounded-full bg-put-soft px-2.5 py-1 text-[12.5px] font-bold text-put">
                    <AnimatedNumber value={noProb * 100} format={(n) => `${n.toFixed(1)}%`} />
                  </span>
                </div>
              </button>
            </div>
          </section>

          {/* B. Desktop Interactive Payoff Chart (shown when options are active) */}
          {payoffPreview ? (
            <div className="hidden lg:block">
              <PayoffChart model={payoffPreview} />
            </div>
          ) : null}

          {/* C. Institutional Option Chain Matrix */}
          <OptionChainMatrix
            market={selectedMarket}
            selectedSeriesPda={activeSeriesPda}
            onSelectLeg={handleChainLegClick}
          />

          {/* D. Live Community Conviction Room Panel */}
          <MarketRoomPreviewCard
            cluster={network === "mainnet" ? "mainnet-beta" : "devnet"}
            marketPda={selectedMarket.marketPda}
            category={selectedMarket.category}
          />

          {/* D. About this Market & Resolution Rules (Clean Phantom-Style Section) */}
          <section className="editorial-card rounded-[24px] p-4 sm:p-5">
            <button
              type="button"
              onClick={() => setResolutionExpanded((v) => !v)}
              className="flex w-full items-center justify-between gap-3 text-left"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Info className="h-4 w-4 shrink-0 text-accent-text" />
                <h2 className="text-[15px] font-bold tracking-[-0.015em] text-ink">
                  About this Market &amp; Odds Rules
                </h2>
              </div>
              {resolutionExpanded ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-ink-secondary" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-ink-secondary" />
              )}
            </button>

            <p className="mt-2 text-[13px] leading-5 text-ink-secondary">
              {selectedMarket.resolutionDisclosure}
            </p>

            {resolutionExpanded ? (
              <div className="mt-3.5 divide-y divide-border rounded-2xl border border-border bg-surface-muted/55 px-3.5 text-[12px]">
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-ink-muted">Resolution source</span>
                  <span className="font-semibold text-ink">{selectedMarket.resolutionSource}</span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-ink-muted">Resolver authority</span>
                  <span className="font-mono text-ink-secondary">
                    {selectedMarket.resolutionAuthorityLabel}
                  </span>
                </div>
                {selectedMarket.spotReference ? (
                  <div className="flex items-center justify-between py-2.5">
                    <span className="text-ink-muted">Live spot reference</span>
                    <span className="font-mono font-semibold tabular-nums text-ink">
                      {selectedMarket.spotReference.asset} $
                      {selectedMarket.spotReference.spotUsd.toLocaleString("en-US", {
                        maximumFractionDigits:
                          selectedMarket.spotReference.spotUsd >= 1000 ? 0 : 2,
                      })}{" "}
                      (implied ~{(selectedMarket.spotReference.referenceProb * 100).toFixed(0)}%)
                    </span>
                  </div>
                ) : null}
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-ink-muted">On-chain pool</span>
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
          </section>

          {/* E. Desktop Inline Open Positions */}
          <InlinePositionsPanel />
        </div>

        {/* RIGHT COLUMN (5 cols on Desktop): Clean Sticky Order Ticket */}
        <aside className="space-y-4 lg:sticky lg:top-[80px] lg:col-span-5">
          <div className="editorial-card rounded-[26px] p-4 sm:p-5">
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

          {/* Mobile Payoff Chart directly beneath ticket (when options are active) */}
          {payoffPreview ? (
            <div className="lg:hidden">
              <PayoffChart model={payoffPreview} idPrefix="mobile-option" />
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
