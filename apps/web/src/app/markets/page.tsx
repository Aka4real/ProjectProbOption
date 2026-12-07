"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Globe, Layers, Plus, Search, Sparkles } from "lucide-react";
import { AnimatedNumber } from "../../components/ui/AnimatedNumber";
import {
  GaussianContourArt,
  LiveProbabilityCurve,
  MarketAssetIcon,
  OutcomeSplitBar,
} from "../../components/ui/MarketVisuals";
import { Badge } from "../../components/ui/Primitives";
import { useApp } from "../../features/capabilities/AppContext";
import {
  formatCents,
  formatCompactUsdc,
  formatMultiplier,
  formatPayoutOn100,
  formatProbPct,
  formatRawCompactUsdc,
  formatRelativeTime,
  formatShortEndDate,
} from "../../lib/format";

const CATEGORIES = ["All", "Crypto", "Macro", "Tech", "Sports"] as const;
type CategoryFilter = (typeof CATEGORIES)[number];
type SortMode = "ending" | "depth" | "odds" | "recent";
type VenueTab = "onchain" | "kalshi";

export default function MarketsPage() {
  const router = useRouter();
  const {
    network,
    setNetwork,
    markets,
    kalshiMarkets,
    loadingMarkets,
    loadingKalshi,
    setSelectedMarketId,
    openMarketSelector,
  } = useApp();

  const [venue, setVenue] = useState<VenueTab>("onchain");
  const [category, setCategory] = useState<CategoryFilter>("All");
  const [sortMode, setSortMode] = useState<SortMode>("ending");
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("venue") === "kalshi") setVenue("kalshi");
    const cat = params.get("category");
    if (cat && (CATEGORIES as readonly string[]).includes(cat)) {
      setCategory(cat as CategoryFilter);
    }
  }, []);

  const totalDepth = useMemo(
    () => markets.reduce((sum, m) => sum + (m.lEff && m.lEff > 0 ? m.lEff / 1_000_000 : 0), 0),
    [markets],
  );

  const featuredMarkets = useMemo(() => {
    return [...markets]
      .filter((m) => !m.resolved && m.secondsLeft > 0)
      .sort((a, b) => (b.lEff ?? 0) - (a.lEff ?? 0))
      .slice(0, 4);
  }, [markets]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { All: 0, Crypto: 0, Macro: 0, Tech: 0, Sports: 0 };
    const list = venue === "onchain" ? markets : kalshiMarkets;
    counts.All = list.length;
    for (const item of list) {
      counts[item.category] = (counts[item.category] ?? 0) + 1;
    }
    return counts;
  }, [kalshiMarkets, markets, venue]);

  const filteredOnChain = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = markets.filter((m) => {
      if (category !== "All" && m.category !== category) return false;
      if (
        q &&
        !m.question.toLowerCase().includes(q) &&
        !m.category.toLowerCase().includes(q) &&
        !m.marketPda.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === "ending") return a.secondsLeft - b.secondsLeft;
      if (sortMode === "depth") return (b.lEff ?? 0) - (a.lEff ?? 0);
      if (sortMode === "odds") return (b.spotYes ?? 0) - (a.spotYes ?? 0);
      return (b.lastTradeTs ?? 0) - (a.lastTradeTs ?? 0);
    });
  }, [category, markets, query, sortMode]);

  const filteredKalshi = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = kalshiMarkets.filter((k) => {
      if (category !== "All" && k.category !== category) return false;
      if (
        q &&
        !k.question.toLowerCase().includes(q) &&
        !k.subtitle.toLowerCase().includes(q) &&
        !k.ticker.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === "ending") return a.secondsLeft - b.secondsLeft;
      if (sortMode === "odds") return b.spotYes - a.spotYes;
      return b.volume24h - a.volume24h;
    });
  }, [category, kalshiMarkets, query, sortMode]);

  const tradeOutcome = (
    marketId: string,
    mode: "protected-bet" | "options",
    side?: "call" | "put",
  ) => {
    setSelectedMarketId(marketId);
    const qs = new URLSearchParams({ mode });
    if (side) qs.set("side", side);
    router.push(`/trade?${qs.toString()}`);
  };

  return (
    <div className="space-y-6">
      {/* 1. MARKETS PULSE HERO + FEATURED SPOTLIGHT */}
      <section className="hero-surface relative overflow-hidden rounded-[26px] p-5 md:p-6">
        <GaussianContourArt className="absolute -top-4 -right-6 h-[220px] w-[300px] opacity-90" />

        <div className="relative z-10 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12.5px] font-medium text-ink-secondary">
                  Live prediction pools
                </span>
                <button
                  type="button"
                  onClick={() => setNetwork(network === "devnet" ? "mainnet" : "devnet")}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/85 px-2.5 py-0.5 text-[11px] font-semibold text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      network === "mainnet" ? "bg-call" : "bg-accent"
                    }`}
                  />
                  {network === "mainnet" ? "Solana Mainnet" : "Solana Testnet"}
                </button>
              </div>
              <h1 className="mt-1 font-mono text-[32px] font-bold leading-none tracking-[-0.03em] tabular-nums text-ink sm:text-[38px]">
                {formatCompactUsdc(totalDepth)}
              </h1>
              <p className="mt-1.5 text-[12.5px] text-ink-secondary">
                <span className="font-mono font-semibold tabular-nums text-ink">
                  {markets.length}
                </span>{" "}
                verified on-chain pools ·{" "}
                <span className="font-mono font-semibold tabular-nums text-ink">
                  {kalshiMarkets.length}
                </span>{" "}
                regulated Kalshi contracts
              </p>
            </div>

            <button
              type="button"
              id="markets-add-pool-btn"
              onClick={() => openMarketSelector("list")}
              className="btn-electric inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold"
            >
              <Plus className="h-4 w-4" />
              Add Market
            </button>
          </div>

          {/* Featured Spotlight Horizontal Strip */}
          {featuredMarkets.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-[12.5px] font-bold tracking-[-0.01em] text-ink-sand">
                  Featured live pools
                </p>
                <span className="text-[11px] font-medium text-ink-muted">
                  Tap YES or NO to trade
                </span>
              </div>

              <div className="no-scrollbar -mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
                {featuredMarkets.map((m) => {
                  const yes = m.spotYes ?? 0.5;
                  const no = m.spotNo ?? 1 - yes;
                  return (
                    <div
                      key={m.id}
                      className="flex w-[276px] shrink-0 flex-col justify-between gap-3 rounded-[22px] border border-border bg-surface/95 p-4 shadow-[var(--shadow-card)] sm:w-[296px]"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <MarketAssetIcon question={m.question} category={m.category} size="sm" />
                            <div className="min-w-0">
                              <p className="truncate text-[11px] font-semibold text-ink-muted">
                                {m.category} · $PREDICT
                              </p>
                              <p className="font-mono text-[10.5px] tabular-nums text-ink-muted">
                                {formatShortEndDate(m.secondsLeft)}
                              </p>
                            </div>
                          </div>
                          {m.series.length > 0 ? (
                            <Badge tone="brand" className="font-mono text-[10px]">
                              {m.series.length} opts
                            </Badge>
                          ) : null}
                        </div>

                        <button
                          type="button"
                          onClick={() => tradeOutcome(m.id, "protected-bet")}
                          className="line-clamp-2 min-h-[38px] text-left text-[14px] font-bold leading-[19px] text-ink transition-colors hover:text-accent-text"
                        >
                          {m.question}
                        </button>

                        <LiveProbabilityCurve spotYes={yes} className="h-[46px]" />
                      </div>

                      <div className="space-y-2.5">
                        <div className="flex items-baseline justify-between font-mono tabular-nums">
                          <span className="flex items-baseline gap-1.5">
                            <span className="text-[20px] font-bold text-ink">
                              {Math.round(yes * 100)}%
                            </span>
                            <span className="font-sans text-[12px] text-ink-muted">chance</span>
                          </span>
                          <span className="text-[11px] font-semibold text-ink-muted">
                            {m.lEff ? `${formatRawCompactUsdc(m.lEff)} depth` : "Live"}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => tradeOutcome(m.id, "protected-bet")}
                            className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-call-border bg-call-soft px-2.5 font-mono text-[12px] font-bold tabular-nums text-call transition-colors hover:bg-call hover:text-white"
                          >
                            Yes {formatCents(yes, 1)}
                          </button>
                          <button
                            type="button"
                            onClick={() => tradeOutcome(m.id, "options", "put")}
                            className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-put-border bg-put-soft px-2.5 font-mono text-[12px] font-bold tabular-nums text-put transition-colors hover:bg-put hover:text-white"
                          >
                            No {formatCents(no, 1)}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* 2. VENUE SWITCHER + CATEGORY PILLS + SEARCH + SORT */}
      <div className="space-y-3">
        {/* Venue Toggle + Category Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            className="inline-flex rounded-full border border-border bg-surface p-1"
            role="tablist"
            aria-label="Market venue"
          >
            <button
              type="button"
              role="tab"
              aria-selected={venue === "onchain"}
              onClick={() => setVenue("onchain")}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold transition-all ${
                venue === "onchain"
                  ? "bg-contrast text-contrast-ink shadow-2xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>On-Chain ({markets.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={venue === "kalshi"}
              onClick={() => setVenue("kalshi")}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold transition-all ${
                venue === "kalshi"
                  ? "bg-contrast text-contrast-ink shadow-2xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Kalshi Live ({kalshiMarkets.length})</span>
            </button>
          </div>

          <div className="no-scrollbar flex min-w-0 items-center gap-1.5 overflow-x-auto">
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold transition-colors ${
                    active
                      ? "bg-accent text-white"
                      : "bg-surface text-ink-secondary hover:bg-surface-elevated hover:text-ink"
                  }`}
                >
                  <span>{cat}</span>
                  <span
                    className={`font-mono text-[10.5px] tabular-nums ${
                      active ? "opacity-85" : "text-ink-muted"
                    }`}
                  >
                    {categoryCounts[cat] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Search + 4-Way Sort Segmented Pill */}
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <div className="relative md:col-span-7">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              id="markets-search-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                venue === "onchain"
                  ? "Search BTC, SOL, Fed, or question…"
                  : "Search Kalshi ticker, crypto, sports, CPI…"
              }
              className="h-[44px] w-full rounded-full border border-border bg-surface pl-10 pr-4 text-[13.5px] text-ink placeholder:text-ink-muted transition-colors focus:border-accent"
            />
          </div>

          <div
            className="grid grid-cols-4 gap-1 rounded-full border border-border bg-surface p-1 md:col-span-5"
            role="group"
            aria-label="Sort markets"
          >
            {(
              [
                { id: "ending", label: "Ending" },
                { id: "depth", label: venue === "onchain" ? "Depth" : "Volume" },
                { id: "odds", label: "Odds" },
                { id: "recent", label: "Active" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSortMode(item.id)}
                className={`h-[34px] rounded-full text-[12px] font-semibold transition-all ${
                  sortMode === item.id
                    ? "bg-surface-elevated text-ink shadow-2xs"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 3. PREDICTION MARKET CARDS GRID */}
      {venue === "onchain" ? (
        loadingMarkets && markets.length === 0 ? (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-[224px] animate-pulse rounded-[24px] border border-border bg-surface"
              />
            ))}
          </div>
        ) : filteredOnChain.length === 0 ? (
          <div className="editorial-card space-y-3 rounded-[24px] p-8 text-center">
            <p className="text-[15px] font-bold text-ink">No matching live pools</p>
            <p className="text-[13px] text-ink-secondary">
              Try clearing your filter, switching network, or importing any Solana $PREDICT market.
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setCategory("All");
                }}
                className="rounded-full border border-border bg-surface-elevated px-4 py-2 text-[12.5px] font-semibold text-ink"
              >
                Reset Filters
              </button>
              <button
                type="button"
                onClick={() => openMarketSelector("list")}
                className="btn-electric inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Market
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {filteredOnChain.map((m) => {
              const yes = m.spotYes ?? 0.5;
              const no = m.spotNo ?? 1 - yes;
              return (
                <article
                  key={m.id}
                  className="editorial-card editorial-card-interactive flex flex-col justify-between gap-4 rounded-[24px] p-4 sm:p-5"
                >
                  <div className="space-y-3">
                    {/* Top Header: Icon + Source + Live Spot Badge */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <MarketAssetIcon question={m.question} category={m.category} size="md" />
                        <div className="min-w-0">
                          <p className="truncate text-[12.5px] font-bold text-ink">
                            {m.category}
                          </p>
                          <p className="truncate text-[11px] text-ink-muted">
                            On-chain pool · {m.series.length > 0 ? `${m.series.length} options` : "1-click options"}
                          </p>
                        </div>
                      </div>

                      {m.spotReference ? (
                        <span className="shrink-0 rounded-full border border-border bg-surface-elevated px-2.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-ink-sand">
                          {m.spotReference.asset} $
                          {m.spotReference.spotUsd.toLocaleString("en-US", {
                            maximumFractionDigits: m.spotReference.spotUsd >= 1000 ? 0 : 2,
                          })}
                        </span>
                      ) : null}
                    </div>

                    {/* Question */}
                    <button
                      type="button"
                      onClick={() => tradeOutcome(m.id, "protected-bet")}
                      className="line-clamp-2 min-h-[42px] text-left text-[15px] font-bold leading-[21px] tracking-[-0.01em] text-ink transition-colors hover:text-accent-text"
                    >
                      {m.question}
                    </button>

                    {/* Big Chance + Multiplier + Split Bar */}
                    <div className="space-y-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-1.5">
                          <AnimatedNumber
                            value={yes * 100}
                            format={(n) => `${Math.round(n)}%`}
                            className="text-[26px] font-bold leading-none tracking-[-0.02em] text-ink"
                          />
                          <span className="text-[12.5px] font-medium text-ink-muted">chance</span>
                        </div>

                        <span className="font-mono text-[11.5px] font-semibold tabular-nums text-call">
                          $100 → {formatPayoutOn100(yes)} ({formatMultiplier(yes)})
                        </span>
                      </div>

                      <OutcomeSplitBar spotYes={yes} height="md" />
                    </div>
                  </div>

                  {/* Metadata + Dual YES / NO Instant Action Buttons */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-ink-muted">
                      <span>
                        {m.lEff && m.lEff > 0 ? `${formatRawCompactUsdc(m.lEff)} depth` : "Live pool"}
                        {m.lastTradeTs ? ` · ${formatRelativeTime(m.lastTradeTs)}` : ""}
                      </span>
                      <span>Ends {formatShortEndDate(m.secondsLeft)}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => tradeOutcome(m.id, "protected-bet")}
                        className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-call-border bg-call-soft px-3 font-mono text-[13px] font-bold tabular-nums text-call transition-colors hover:bg-call hover:text-white"
                      >
                        Yes {formatCents(yes, 1)}
                      </button>
                      <button
                        type="button"
                        onClick={() => tradeOutcome(m.id, "options", "put")}
                        className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-put-border bg-put-soft px-3 font-mono text-[13px] font-bold tabular-nums text-put transition-colors hover:bg-put hover:text-white"
                      >
                        No {formatCents(no, 1)}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : loadingKalshi && kalshiMarkets.length === 0 ? (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-[224px] animate-pulse rounded-[24px] border border-border bg-surface"
            />
          ))}
        </div>
      ) : filteredKalshi.length === 0 ? (
        <div className="editorial-card rounded-[24px] p-8 text-center text-[13.5px] text-ink-secondary">
          No matching live Kalshi contracts for this filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {filteredKalshi.map((k) => {
            const atmQuote = k.indicativeChain[1] ?? k.indicativeChain[0] ?? null;
            return (
              <article
                key={k.id}
                className="editorial-card flex flex-col justify-between gap-4 rounded-[24px] p-4 sm:p-5"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <MarketAssetIcon question={k.question} category={k.category} size="md" />
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-bold text-ink">{k.category}</p>
                        <p className="truncate font-mono text-[11px] text-ink-muted">
                          Kalshi · {k.ticker}
                        </p>
                      </div>
                    </div>
                    <Badge tone="brand">CFTC LIVE</Badge>
                  </div>

                  <div>
                    <h2 className="line-clamp-2 text-[15px] font-bold leading-[21px] text-ink">
                      {k.question}
                    </h2>
                    {k.subtitle ? (
                      <p className="mt-0.5 truncate text-[12px] text-ink-secondary">{k.subtitle}</p>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="flex items-baseline gap-1.5">
                        <span className="font-mono text-[26px] font-bold leading-none tabular-nums text-ink">
                          {Math.round(k.spotYes * 100)}%
                        </span>
                        <span className="text-[12.5px] text-ink-muted">chance</span>
                      </span>
                      <span className="font-mono text-[11.5px] font-semibold tabular-nums text-call">
                        {formatMultiplier(k.spotYes)} YES
                      </span>
                    </div>
                    <OutcomeSplitBar spotYes={k.spotYes} height="md" />
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-ink-muted">
                    <span>24h Vol {k.volume24h.toLocaleString("en-US")}</span>
                    <span>
                      {k.yesBid != null && k.yesAsk != null
                        ? `Bid ${(k.yesBid * 100).toFixed(0)}¢ · Ask ${(k.yesAsk * 100).toFixed(0)}¢`
                        : formatShortEndDate(k.secondsLeft)}
                    </span>
                  </div>

                  {atmQuote ? (
                    <div className="flex items-center justify-between rounded-xl border border-border bg-surface-muted/70 px-3 py-2 font-mono text-[11px] tabular-nums text-ink-secondary">
                      <span>Est. {Math.round(atmQuote.strike * 100)}¢ Call</span>
                      <span className="font-bold text-call">
                        {formatCents(atmQuote.bvnCallUsdc, 1)}
                      </span>
                      <span className="text-border-strong">|</span>
                      <span>Put</span>
                      <span className="font-bold text-put">
                        {formatCents(atmQuote.bvnPutUsdc, 1)}
                      </span>
                    </div>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => openMarketSelector("list")}
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-accent-border bg-accent-soft px-3 text-[12.5px] font-semibold text-accent-text transition-colors hover:bg-accent hover:text-white"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Mirror on Solana Options
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
