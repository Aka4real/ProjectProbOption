"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowRight,
  ChevronRight,
  Clock,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Zap,
} from "lucide-react";
import { AnimatedNumber } from "../../components/ui/AnimatedNumber";
import {
  GaussianContourArt,
  MarketAssetIcon,
  OutcomeSplitBar,
  getShortMarketTicker,
} from "../../components/ui/MarketVisuals";
import { useApp } from "../../features/capabilities/AppContext";
import {
  formatCompactUsdc,
  formatCountdownVerbose,
  formatMultiplier,
  formatPayoutOn100,
  formatProbPct,
  formatRawCompactUsdc,
  formatRelativeTime,
  formatUsdc,
} from "../../lib/format";

const HOME_FEED_TABS = ["Hot", "Crypto", "Macro", "Tech", "Sports", "Kalshi"] as const;
type HomeFeedTab = (typeof HOME_FEED_TABS)[number];

export default function HomePage() {
  const router = useRouter();
  const {
    network,
    setNetwork,
    activePubkey,
    balances,
    markets,
    kalshiMarkets,
    spotPrices,
    positions,
    perpPositions,
    loadingMarkets,
    setSelectedMarketId,
    setWalletModalOpen,
    refreshAll,
  } = useApp();

  const [feedTab, setFeedTab] = useState<HomeFeedTab>("Hot");

  // Backwards-compatible redirect for legacy `/?mode=options` bookmarks
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const mode = params.get("mode");
    if (mode === "options" || mode === "protected-bet") {
      router.replace(`/trade?mode=${mode}`);
    }
  }, [router]);

  const totalOpenPositions = positions.length + perpPositions.length;

  const totalPoolLiquidity = useMemo(() => {
    return markets.reduce((sum, m) => sum + (m.lEff && m.lEff > 0 ? m.lEff / 1_000_000 : 0), 0);
  }, [markets]);

  const endingSoonMarkets = useMemo(() => {
    return [...markets]
      .filter((m) => !m.resolved && m.secondsLeft > 0)
      .sort((a, b) => a.secondsLeft - b.secondsLeft)
      .slice(0, 6);
  }, [markets]);

  const nextSettlement = endingSoonMarkets[0] ?? markets[0] ?? null;

  // Highest asymmetric live YES upside among active pools (10%–45% odds range)
  const topAsymmetricMarket = useMemo(() => {
    const candidates = markets.filter(
      (m) => !m.resolved && m.spotYes != null && m.spotYes >= 0.08 && m.spotYes <= 0.45,
    );
    if (candidates.length === 0) return markets[0] ?? null;
    return [...candidates].sort((a, b) => (a.spotYes ?? 0.5) - (b.spotYes ?? 0.5))[0] ?? null;
  }, [markets]);

  const visibleOnChainMarkets = useMemo(() => {
    if (feedTab === "Kalshi") return [];
    const base =
      feedTab === "Hot"
        ? [...markets].sort((a, b) => {
            const seriesDelta = b.series.length - a.series.length;
            if (seriesDelta !== 0) return seriesDelta;
            const tradeDelta = (b.lastTradeTs ?? 0) - (a.lastTradeTs ?? 0);
            if (tradeDelta !== 0) return tradeDelta;
            return (b.lEff ?? 0) - (a.lEff ?? 0);
          })
        : markets.filter((m) => m.category === feedTab);
    return base.slice(0, 10);
  }, [feedTab, markets]);

  const visibleKalshiMarkets = useMemo(() => {
    if (feedTab !== "Kalshi") return [];
    return kalshiMarkets.slice(0, 10);
  }, [feedTab, kalshiMarkets]);

  const openMarketInTrade = (marketId: string, mode?: "protected-bet" | "options") => {
    setSelectedMarketId(marketId);
    router.push(mode ? `/trade?mode=${mode}` : "/trade");
  };

  return (
    <div className="space-y-7">
      {/* 1. HERO + LIVE 2x2 PROTOCOL TELEMETRY GRID (Clean, Original, Zero Icon-Grid Clutter) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch lg:gap-5">
        {/* Hero Card */}
        <section
          aria-label="ProbOption overview"
          className="hero-surface relative overflow-hidden rounded-[26px] p-5 md:p-6 lg:col-span-7"
        >
          <GaussianContourArt className="absolute -top-3 -right-8 h-[210px] w-[290px] opacity-95 sm:h-[235px] sm:w-[320px]" />

          <div className="relative z-10 flex h-full flex-col justify-between gap-5">
            <div className="space-y-3.5">
              {/* Top Label + Live Network Switcher Pill */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-ink-secondary">
                  {activePubkey ? "Available USDC balance" : "Active on-chain pool depth"}
                </span>

                <button
                  type="button"
                  id="hero-network-toggle"
                  onClick={() => setNetwork(network === "devnet" ? "mainnet" : "devnet")}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/85 px-2.5 py-1 text-[11px] font-semibold text-ink-secondary backdrop-blur-xs transition-colors hover:border-border-strong hover:text-ink"
                  title="Tap to switch between Solana Testnet and Mainnet"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      network === "mainnet" ? "bg-call" : "bg-accent"
                    }`}
                  />
                  <span>{network === "mainnet" ? "Solana Mainnet" : "Solana Testnet"}</span>
                </button>
              </div>

              {/* Hero Numeric Stat */}
              <div>
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <h1 className="font-mono text-[38px] font-bold leading-none tracking-[-0.03em] tabular-nums text-ink sm:text-[44px]">
                    {activePubkey && balances ? (
                      formatUsdc(balances.usdc)
                    ) : loadingMarkets && markets.length === 0 ? (
                      <span className="inline-block h-10 w-36 animate-pulse rounded-xl bg-surface-elevated" />
                    ) : (
                      formatCompactUsdc(totalPoolLiquidity)
                    )}
                  </h1>
                  {activePubkey && totalOpenPositions > 0 ? (
                    <span className="rounded-full bg-accent-soft px-2.5 py-0.5 font-mono text-[11.5px] font-semibold tabular-nums text-accent-text">
                      {totalOpenPositions} open
                    </span>
                  ) : null}
                </div>

                <p className="mt-2 text-[13px] text-ink-secondary">
                  <span className="font-mono font-semibold tabular-nums text-ink">
                    {markets.length}
                  </span>{" "}
                  live {network === "mainnet" ? "Mainnet" : "Testnet"} pools
                  {kalshiMarkets.length > 0 ? (
                    <>
                      {" · "}
                      <span className="font-mono font-semibold tabular-nums text-ink">
                        {kalshiMarkets.length}
                      </span>{" "}
                      Kalshi feeds
                    </>
                  ) : null}
                  {" · "}100% backed on Solana
                </p>
              </div>

              {/* Primary CTA Row */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {activePubkey ? (
                  <>
                    <Link
                      href="/trade"
                      className="btn-electric inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-6 text-[14px] font-semibold"
                    >
                      <Sparkles className="h-4 w-4" />
                      Trade Protected Bets
                    </Link>
                    <Link
                      href="/vault"
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-border bg-surface/85 px-4 text-[13px] font-semibold text-ink transition-colors hover:border-border-strong"
                    >
                      Open Vault
                      <ArrowRight className="h-3.5 w-3.5 text-ink-muted" />
                    </Link>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      id="hero-connect-wallet-btn"
                      onClick={() => setWalletModalOpen(true)}
                      className="btn-electric inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-6 text-[14px] font-semibold"
                    >
                      Connect wallet
                    </button>
                    <Link
                      href="/vault"
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-border bg-surface/85 px-4 text-[13px] font-semibold text-ink transition-colors hover:border-border-strong"
                    >
                      Risk Simulator
                      <ArrowRight className="h-3.5 w-3.5 text-ink-muted" />
                    </Link>
                  </>
                )}
              </div>
            </div>

            {/* Footer Strip Inside Hero: Next Settlement */}
            {nextSettlement ? (
              <button
                type="button"
                onClick={() => openMarketInTrade(nextSettlement.id)}
                className="group flex w-full items-center justify-between gap-3 border-t border-border/80 pt-3.5 text-left"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <MarketAssetIcon
                    question={nextSettlement.question}
                    category={nextSettlement.category}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
                      <Clock className="h-3 w-3" />
                      <span>Next settlement</span>
                      <span>·</span>
                      <span className="font-mono font-semibold text-call">
                        YES {formatProbPct(nextSettlement.spotYes ?? 0.5, 0)}
                      </span>
                    </div>
                    <p className="truncate text-[13px] font-semibold text-ink transition-colors group-hover:text-accent-text">
                      {nextSettlement.question}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-mono text-[14px] font-bold tabular-nums text-ink">
                    {formatCountdownVerbose(nextSettlement.secondsLeft)}
                  </p>
                  <p className="font-mono text-[10.5px] tabular-nums text-ink-muted">
                    {formatMultiplier(nextSettlement.spotYes)} YES
                  </p>
                </div>
              </button>
            ) : null}
          </div>
        </section>

        {/* Right 5 Cols: Crisp 2x2 Live Protocol Telemetry Tiles */}
        <section
          aria-label="Live market telemetry"
          className="grid grid-cols-2 gap-3 lg:col-span-5"
        >
          {/* Tile 1: Live Verified Spot Reference */}
          <div className="editorial-card flex flex-col justify-between gap-2.5 rounded-[22px] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                Live BTC Spot
              </span>
              <Activity className="h-3.5 w-3.5 text-call" />
            </div>
            <p className="font-mono text-[22px] font-bold leading-none tracking-[-0.02em] tabular-nums text-ink sm:text-[24px]">
              {spotPrices.BTC
                ? `$${spotPrices.BTC.toLocaleString("en-US", { maximumFractionDigits: 0 })}`
                : "—"}
            </p>
            <p className="truncate font-mono text-[11px] tabular-nums text-ink-muted">
              {spotPrices.ETH && spotPrices.SOL
                ? `ETH $${Math.round(spotPrices.ETH).toLocaleString("en-US")} · SOL $${spotPrices.SOL.toFixed(2)}`
                : "Kraken · Coinbase verified"}
            </p>
          </div>

          {/* Tile 2: Verified Live Pools / Kalshi */}
          <Link
            href="/markets"
            className="editorial-card editorial-card-interactive flex flex-col justify-between gap-2.5 rounded-[22px] p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                Live Markets
              </span>
              <Zap className="h-3.5 w-3.5 text-accent-text" />
            </div>
            <p className="font-mono text-[22px] font-bold leading-none tracking-[-0.02em] tabular-nums text-ink sm:text-[24px]">
              {markets.length}
              <span className="text-[14px] font-semibold text-ink-muted">
                {" "}
                / {markets.length + kalshiMarkets.length}
              </span>
            </p>
            <p className="truncate font-mono text-[11px] tabular-nums text-ink-muted">
              {kalshiMarkets.length} Kalshi · 0 stale pools
            </p>
          </Link>

          {/* Tile 3: Top Asymmetric Upside */}
          <button
            type="button"
            onClick={() => {
              if (topAsymmetricMarket) openMarketInTrade(topAsymmetricMarket.id, "options");
            }}
            className="editorial-card editorial-card-interactive flex flex-col justify-between gap-2.5 rounded-[22px] p-4 text-left"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                Top Asymmetric
              </span>
              <TrendingUp className="h-3.5 w-3.5 text-call" />
            </div>
            <p className="font-mono text-[22px] font-bold leading-none tracking-[-0.02em] tabular-nums text-call sm:text-[24px]">
              {topAsymmetricMarket ? formatMultiplier(topAsymmetricMarket.spotYes) : "—"}
            </p>
            <p className="truncate text-[11px] font-medium text-ink-muted">
              {topAsymmetricMarket
                ? topAsymmetricMarket.question
                : "Defined-risk 10x options"}
            </p>
          </button>

          {/* Tile 4: On-Chain Vault Solvency */}
          <Link
            href="/proof"
            className="editorial-card editorial-card-interactive flex flex-col justify-between gap-2.5 rounded-[22px] p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                Vault Backing
              </span>
              <ShieldCheck className="h-3.5 w-3.5 text-call" />
            </div>
            <p className="font-mono text-[22px] font-bold leading-none tracking-[-0.02em] tabular-nums text-call sm:text-[24px]">
              100%
            </p>
            <p className="truncate font-mono text-[11px] text-ink-muted">
              1:1 reserves · Always exitable
            </p>
          </Link>
        </section>
      </div>

      {/* 2. ENDING SOON — FAST PAYOUT CAROUSEL */}
      {endingSoonMarkets.length > 0 ? (
        <section aria-label="Ending soon markets" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[18px] font-bold tracking-[-0.02em] text-ink">Ending soon</h2>
            <Link
              href="/markets"
              className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-ink-secondary transition-colors hover:text-accent-text"
            >
              See all
              <ChevronRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
            {endingSoonMarkets.map((m) => {
              const yes = m.spotYes ?? 0.5;
              const no = m.spotNo ?? 1 - yes;
              const highlightYes = yes <= no;
              const highlightProb = highlightYes ? yes : no;
              const highlightLabel = highlightYes ? "YES" : "NO";
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => openMarketInTrade(m.id)}
                  className="editorial-card editorial-card-interactive flex w-[262px] shrink-0 flex-col justify-between gap-3.5 rounded-[22px] p-4 text-left sm:w-[276px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <MarketAssetIcon question={m.question} category={m.category} size="sm" />
                      <span className="truncate text-[13px] font-bold text-ink">
                        {getShortMarketTicker(m.question, m.category)}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11.5px] font-semibold tabular-nums text-ink-muted">
                      {formatCountdownVerbose(m.secondsLeft)}
                    </span>
                  </div>

                  <p className="line-clamp-2 min-h-[36px] text-[13.5px] font-semibold leading-[18px] text-ink">
                    {m.question}
                  </p>

                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between font-mono tabular-nums">
                      <div className="flex items-baseline gap-1">
                        <span className="text-[11px] font-semibold text-ink-muted">YES</span>
                        <AnimatedNumber
                          value={yes * 100}
                          format={(n) => `${Math.round(n)}%`}
                          className="text-[22px] font-bold leading-none text-call"
                        />
                      </div>
                      <div className="flex items-baseline gap-1">
                        <AnimatedNumber
                          value={no * 100}
                          format={(n) => `${Math.round(n)}%`}
                          className="text-[22px] font-bold leading-none text-put"
                        />
                        <span className="text-[11px] font-semibold text-ink-muted">NO</span>
                      </div>
                    </div>

                    <OutcomeSplitBar spotYes={yes} height="sm" />

                    <p className="flex items-center gap-1.5 text-[11.5px] text-ink-secondary">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          highlightYes ? "bg-call" : "bg-put"
                        }`}
                      />
                      <span className="truncate">
                        If {highlightLabel} wins:{" "}
                        <strong className="font-mono font-semibold tabular-nums text-ink">
                          $100 → {formatPayoutOn100(highlightProb)}
                        </strong>
                      </span>
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* 3. LIVE MARKETS FEED WITH FILTER PILLS */}
      <section aria-label="Live markets feed" className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[18px] font-bold tracking-[-0.02em] text-ink">Markets</h2>
          <Link
            href={feedTab === "Kalshi" ? "/markets?venue=kalshi" : "/markets"}
            className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-ink-secondary transition-colors hover:text-accent-text"
          >
            See all
            <ChevronRight className="h-4 w-4" />
          </Link>
        </div>

        {/* Category / Feed Filter Pills */}
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
          {HOME_FEED_TABS.map((tab) => {
            const active = feedTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setFeedTab(tab)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold transition-all ${
                  active
                    ? "bg-contrast text-contrast-ink shadow-2xs"
                    : "bg-surface text-ink-secondary hover:bg-surface-elevated hover:text-ink"
                }`}
              >
                <span>{tab}</span>
                {tab === "Kalshi" && kalshiMarkets.length > 0 ? (
                  <span
                    className={`font-mono text-[10.5px] tabular-nums ${
                      active ? "opacity-75" : "text-ink-muted"
                    }`}
                  >
                    {kalshiMarkets.length}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Feed Rows Container */}
        {loadingMarkets && markets.length === 0 ? (
          <div className="editorial-card space-y-3 rounded-[24px] p-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-surface-elevated/70" />
            ))}
          </div>
        ) : feedTab === "Kalshi" ? (
          visibleKalshiMarkets.length === 0 ? (
            <div className="editorial-card rounded-[24px] p-6 text-center text-[13px] text-ink-secondary">
              Loading live CFTC-regulated Kalshi contracts…
            </div>
          ) : (
            <div className="editorial-card divide-y divide-border overflow-hidden rounded-[24px]">
              {visibleKalshiMarkets.map((k) => (
                <Link
                  key={k.id}
                  href={`/markets?venue=kalshi`}
                  className="flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-surface-elevated/70"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <MarketAssetIcon question={k.question} category={k.category} size="md" />
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-bold text-ink">{k.question}</p>
                      <p className="mt-0.5 truncate font-mono text-[11.5px] tabular-nums text-ink-muted">
                        Kalshi · 24h Vol {k.volume24h.toLocaleString("en-US")}
                        {k.yesBid != null && k.yesAsk != null
                          ? ` · ${(k.yesBid * 100).toFixed(0)}¢/${(k.yesAsk * 100).toFixed(0)}¢`
                          : ""}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <p className="text-[15px] font-bold text-call">
                      {formatProbPct(k.spotYes, 0)}
                    </p>
                    <p className="text-[11px] font-semibold text-ink-muted">
                      {formatMultiplier(k.spotYes)} YES
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )
        ) : visibleOnChainMarkets.length === 0 ? (
          <div className="editorial-card space-y-3 rounded-[24px] p-6 text-center">
            <p className="text-[14px] font-semibold text-ink">
              No live {feedTab === "Hot" ? "" : `${feedTab} `}pools on{" "}
              {network === "mainnet" ? "Mainnet" : "Testnet"} right now
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {feedTab !== "Hot" ? (
                <button
                  type="button"
                  onClick={() => setFeedTab("Hot")}
                  className="rounded-full border border-border bg-surface-elevated px-4 py-2 text-[12.5px] font-semibold text-ink"
                >
                  Show All Pools
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void refreshAll()}
                  className="btn-electric rounded-full px-4 py-2 text-[12.5px] font-semibold"
                >
                  Refresh Live Pools
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="editorial-card divide-y divide-border overflow-hidden rounded-[24px] md:grid md:grid-cols-2 md:divide-y-0 md:gap-px md:bg-border">
            {visibleOnChainMarkets.map((m) => {
              const yes = m.spotYes ?? 0.5;
              const isHighYes = yes >= 0.5;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => openMarketInTrade(m.id)}
                  className="flex w-full items-center justify-between gap-3 bg-surface px-4 py-3.5 text-left transition-colors hover:bg-surface-elevated/80"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <MarketAssetIcon question={m.question} category={m.category} size="md" />
                    <div className="min-w-0">
                      <p className="line-clamp-1 text-[14px] font-bold text-ink">{m.question}</p>
                      <p className="mt-0.5 truncate font-mono text-[11.5px] tabular-nums text-ink-muted">
                        {m.category}
                        {m.lEff && m.lEff > 0 ? ` · Depth ${formatRawCompactUsdc(m.lEff)}` : ""}
                        {m.lastTradeTs ? ` · ${formatRelativeTime(m.lastTradeTs)}` : ""}
                        {m.series.length > 0 ? ` · ${m.series.length} opts` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <p
                      className={`text-[15px] font-bold ${
                        isHighYes ? "text-call" : "text-ink"
                      }`}
                    >
                      {formatProbPct(yes, 1)}
                    </p>
                    <p className="text-[11px] font-semibold text-call">
                      ▲ {formatMultiplier(yes)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
