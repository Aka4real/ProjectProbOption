"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { computeAlpha, priceCall, pricePut } from "@prob-option/math";
import { decodeMarketQuestion, inferMarketCategory, marketState } from "@prob-option/sdk";
import { PublicKey } from "@solana/web3.js";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import type {
  DiscoveredPredictMarketItem,
  MarketView,
  TxLifecycleState,
} from "../../features/capabilities/types";
import {
  type MarketCategory,
  type MarketVenueSource,
  VENUE_ADAPTER_DESCRIPTORS,
} from "../../features/markets/venueAdapters";
import { solscanAccountUrl, solscanTxUrl } from "../../lib/constants";
import {
  formatCents,
  formatCountdown,
  formatProbPct,
  formatRelativeTime,
  formatStrikeCents,
  truncatePubkey,
} from "../../lib/format";
import { Badge, BottomSheet, NumericInput, ProbabilityMeter } from "../ui/Primitives";

const CATEGORIES = ["All", "Crypto", "Macro", "Tech", "Sports"] as const;
const MARKET_CATEGORIES: MarketCategory[] = ["Crypto", "Macro", "Tech", "Sports"];

function roundAtmStrikeBps(spotYes: number): number {
  const rounded = Math.round((spotYes * 10_000) / 500) * 500;
  return Math.min(7500, Math.max(2500, rounded));
}

export function MarketSelectorSheet({
  open: openProp,
  onClose: onCloseProp,
  markets: marketsProp,
  selectedMarketId: selectedIdProp,
  onSelect: onSelectProp,
  initialTab,
}: {
  open?: boolean;
  onClose?: () => void;
  markets?: MarketView[];
  selectedMarketId?: string | null;
  onSelect?: (marketId: string) => void;
  initialTab?: "browse" | "list";
} = {}) {
  const app = useApp();
  const router = useRouter();
  const pathname = usePathname();
  const isOpen = openProp ?? app.marketSelectorOpen;
  const handleClose = onCloseProp ?? (() => app.setMarketSelectorOpen(false));
  const markets = marketsProp ?? app.markets;
  const selectedMarketId = selectedIdProp ?? app.selectedMarketId;
  const handleSelect =
    onSelectProp ??
    ((marketId: string) => {
      app.setSelectedMarketId(marketId);
      if (pathname !== "/trade" && pathname !== "/perps") {
        router.push("/trade");
      }
    });

  const [tab, setTab] = useState<"browse" | "list">(initialTab ?? app.marketSelectorTab);
  const [venue, setVenue] = useState<MarketVenueSource>("predict-pm-amm");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All");

  const [listMode, setListMode] = useState<"import" | "create">("import");
  const [pdaInput, setPdaInput] = useState("");
  const [pdaInspectBusy, setPdaInspectBusy] = useState(false);
  const [pdaInspectError, setPdaInspectError] = useState<string | null>(null);
  const [inspectedMarket, setInspectedMarket] = useState<{
    marketPda: string;
    question: string;
    category: MarketCategory;
    spotYes: number;
    lEff: number;
    secondsLeft: number;
    endTs: number;
    authority: string;
    collateralValid: boolean;
    resolvedOrExpired: boolean;
    existingSeriesCount: number;
  } | null>(null);

  const [discoveredItems, setDiscoveredItems] = useState<DiscoveredPredictMarketItem[]>([]);
  const [totalActivePredict, setTotalActivePredict] = useState<number>(0);
  const [scanningPredict, setScanningPredict] = useState(false);
  const [scannerQuery, setScannerQuery] = useState("");
  const [scannerCat, setScannerCat] = useState<(typeof CATEGORIES)[number]>("All");

  const [newQuestion, setNewQuestion] = useState("");
  const [newCategory, setNewCategory] = useState<MarketCategory>("Tech");
  const [newInitialProbPct, setNewInitialProbPct] = useState(50);
  const [newDurationHours, setNewDurationHours] = useState(168);
  const [newDepositUsdc, setNewDepositUsdc] = useState("80");

  const [chainPreset, setChainPreset] = useState<"full" | "atm" | "custom">("full");
  const [customStrikeCents, setCustomStrikeCents] = useState("50");
  const [categoryOverride, setCategoryOverride] = useState<MarketCategory>("Crypto");
  const [seedInitialAsks, setSeedInitialAsks] = useState(true);
  const [deployLifecycle, setDeployLifecycle] = useState<TxLifecycleState>({
    phase: "idle",
    label: "",
  });

  useEffect(() => {
    if (isOpen) {
      const nextTab = initialTab ?? app.marketSelectorTab;
      setTab(nextTab);
      setDeployLifecycle({ phase: "idle", label: "" });
      if (nextTab === "list" && app.network === "mainnet") {
        if (markets.length === 0) setListMode("create");
        setNewDepositUsdc("35");
      } else if (nextTab === "list" && app.network === "devnet") {
        setNewDepositUsdc("80");
      }
    }
  }, [app.marketSelectorTab, app.network, initialTab, isOpen, markets.length]);

  useEffect(() => {
    if (!isOpen || tab !== "list") return;
    let mounted = true;
    setScanningPredict(true);
    app
      .scanPredictMarkets()
      .then((res) => {
        if (!mounted) return;
        setDiscoveredItems(res.items);
        setTotalActivePredict(res.totalActive);
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setScanningPredict(false);
      });
    return () => {
      mounted = false;
    };
  }, [app, isOpen, tab]);

  useEffect(() => {
    const trimmed = pdaInput.trim();
    if (!trimmed) {
      setInspectedMarket(null);
      setPdaInspectError(null);
      return;
    }
    let pubkey: PublicKey;
    try {
      pubkey = new PublicKey(trimmed);
    } catch {
      setInspectedMarket(null);
      setPdaInspectError("Enter a valid market address.");
      return;
    }

    let cancelled = false;
    setPdaInspectBusy(true);
    setPdaInspectError(null);

    Promise.all([
      app.sdk.pmAmm.fetchMarket(pubkey),
      app.sdk.fetchAllSeries().catch(() => []),
    ])
      .then(([mAcc, allSeries]) => {
        if (cancelled) return;
        if (!mAcc) {
          setInspectedMarket(null);
          setPdaInspectError(
            `No active market found at ${truncatePubkey(trimmed, 6)} on ${
              app.network === "mainnet" ? "Mainnet" : "Testnet"
            }.`,
          );
          return;
        }
        const nowSec = Math.floor(Date.now() / 1000);
        const st = marketState(mAcc, nowSec);
        const q = decodeMarketQuestion(mAcc.name) || `Market ${truncatePubkey(trimmed, 5)}`;
        const cat = inferMarketCategory(q);
        const existingCount = allSeries.filter((s) => s.pmAmmMarket.equals(pubkey)).length;
        const collateralValid = mAcc.collateralMint.equals(app.sdk.quoteMint);

        setCategoryOverride(cat);
        setInspectedMarket({
          marketPda: trimmed,
          question: q,
          category: cat,
          spotYes: st.price,
          lEff: st.lEff,
          secondsLeft: st.secondsLeft,
          endTs: mAcc.endTs.toNumber(),
          authority: mAcc.authority.toBase58(),
          collateralValid,
          resolvedOrExpired: st.resolved || st.expired,
          existingSeriesCount: existingCount,
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setInspectedMarket(null);
          setPdaInspectError(err instanceof Error ? err.message : "Could not load market");
        }
      })
      .finally(() => {
        if (!cancelled) setPdaInspectBusy(false);
      });

    return () => {
      cancelled = true;
    };
  }, [app.network, app.sdk, pdaInput]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { All: 0, Crypto: 0, Macro: 0, Tech: 0, Sports: 0 };
    const sourceList = venue === "predict-pm-amm" ? markets : app.kalshiMarkets;
    counts.All = sourceList.length;
    for (const item of sourceList) {
      counts[item.category] = (counts[item.category] ?? 0) + 1;
    }
    return counts;
  }, [app.kalshiMarkets, markets, venue]);

  const filteredPredictMarkets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return markets.filter((m) => {
      if (category !== "All" && m.category !== category) return false;
      if (
        q &&
        !m.question.toLowerCase().includes(q) &&
        !m.resolutionSource.toLowerCase().includes(q) &&
        !m.marketPda.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [category, markets, query]);

  const filteredKalshiMarkets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return app.kalshiMarkets.filter((m) => {
      if (category !== "All" && m.category !== category) return false;
      if (q && !m.question.toLowerCase().includes(q) && !m.ticker.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [app.kalshiMarkets, category, query]);

  const filteredScannerItems = useMemo(() => {
    const q = scannerQuery.trim().toLowerCase();
    return discoveredItems.filter((item) => {
      if (scannerCat !== "All" && item.category !== scannerCat) return false;
      if (q && !item.question.toLowerCase().includes(q) && !item.marketPda.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [discoveredItems, scannerCat, scannerQuery]);

  const activePreviewSpot =
    listMode === "import" ? (inspectedMarket?.spotYes ?? 0.5) : newInitialProbPct / 100;

  const selectedStrikesBps = useMemo(() => {
    if (chainPreset === "full") return [3500, 5000, 6500];
    if (chainPreset === "atm") return [roundAtmStrikeBps(activePreviewSpot)];
    const parsed = Math.round(Number(customStrikeCents) * 100);
    if (!Number.isFinite(parsed) || parsed < 500 || parsed > 9500) return [5000];
    return [parsed];
  }, [activePreviewSpot, chainPreset, customStrikeCents]);

  const bvnChainPreview = useMemo(() => {
    const nowSec = Math.floor(Date.now() / 1000);
    const eventEnd =
      listMode === "import" && inspectedMarket
        ? inspectedMarket.endTs
        : nowSec + newDurationHours * 3_600;
    const secsLeft = Math.max(3_600, eventEnd - nowSec);
    const optEnd = Math.max(
      nowSec + 1_800,
      Math.min(nowSec + 7 * 86_400, eventEnd - Math.min(21_600, Math.floor(secsLeft * 0.2))),
    );
    const alpha = computeAlpha(nowSec, optEnd, eventEnd);
    const p0 = Math.min(0.98, Math.max(0.02, activePreviewSpot));

    return selectedStrikesBps.map((strikeBps) => {
      const k = strikeBps / 10_000;
      return {
        strikeBps,
        callFair: priceCall(p0, k, alpha),
        putFair: pricePut(p0, k, alpha),
      };
    });
  }, [activePreviewSpot, inspectedMarket, listMode, newDurationHours, selectedStrikesBps]);

  const questionByteLen = useMemo(
    () => new TextEncoder().encode(newQuestion.trim()).length,
    [newQuestion],
  );

  const isDeploying =
    deployLifecycle.phase === "requesting_quote" ||
    deployLifecycle.phase === "simulating" ||
    deployLifecycle.phase === "awaiting_signature" ||
    deployLifecycle.phase === "confirming";

  const canDeployChain =
    !isDeploying &&
    !app.capabilities.isPaused &&
    (listMode === "import"
      ? Boolean(
          inspectedMarket &&
            inspectedMarket.collateralValid &&
            !inspectedMarket.resolvedOrExpired,
        )
      : questionByteLen >= 4 &&
        questionByteLen <= 64 &&
        Number(newDepositUsdc) >= 10);

  const handleDeployChain = async () => {
    if (!canDeployChain) return;
    try {
      const res = await app.listMarketWithOptionChain({
        marketPda: listMode === "import" ? inspectedMarket?.marketPda : undefined,
        createNewMarket:
          listMode === "create"
            ? {
                name: newQuestion.trim(),
                durationSecs: newDurationHours * 3_600,
                initialPriceBps: Math.round(newInitialProbPct * 100),
                depositUsdc: Number(newDepositUsdc),
              }
            : undefined,
        categoryOverride: listMode === "import" ? categoryOverride : newCategory,
        strikesBps: selectedStrikesBps,
        seedInitialAsks,
        onLifecycle: setDeployLifecycle,
      });

      if (res.marketPda) {
        setTimeout(() => {
          handleClose();
        }, 650);
      }
    } catch {
      // error surfaced inside deployLifecycle & toast
    }
  };

  return (
    <BottomSheet
      open={isOpen}
      onClose={handleClose}
      size="xl"
      title={tab === "browse" ? "Browse Markets" : "Add a Prediction Market"}
      subtitle={
        tab === "browse"
          ? "Live markets across Crypto, Macro, Tech & Sports · Press ⌘K anytime"
          : "Enable Call & Put options on an existing market or launch a brand-new one"
      }
      headerRight={
        <button
          type="button"
          onClick={() => setTab(tab === "browse" ? "list" : "browse")}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-[12px] font-semibold transition-colors ${
            tab === "list"
              ? "border border-border bg-surface-muted text-ink hover:border-border-strong"
              : "btn-electric"
          }`}
        >
          {tab === "browse" ? (
            <>
              <Plus className="h-3.5 w-3.5" />
              Add Market
            </>
          ) : (
            <>
              <Layers className="h-3.5 w-3.5" />
              Back to Markets
            </>
          )}
        </button>
      }
    >
      {tab === "browse" ? (
        <div className="space-y-4">
          {/* Venue Source Selector */}
          <div className="editorial-well grid grid-cols-1 gap-1 rounded-xl border border-border p-1 sm:grid-cols-2">
            {(["predict-pm-amm", "dflow-kalshi"] as const).map((v) => {
              const desc = VENUE_ADAPTER_DESCRIPTORS[v];
              const active = venue === v;
              const count = v === "predict-pm-amm" ? markets.length : app.kalshiMarkets.length;
              return (
                <button
                  key={v}
                  type="button"
                  onClick={() => setVenue(v)}
                  className={`flex min-h-[48px] items-center justify-between gap-2 rounded-lg px-3.5 py-2 text-left transition-all ${
                    active
                      ? "bg-surface-elevated text-ink shadow-2xs"
                      : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13px] font-bold">{desc.shortLabel}</span>
                      <Badge tone={v === "predict-pm-amm" ? "call" : "brand"}>
                        {desc.badgeLabel}
                      </Badge>
                    </div>
                    <p className="truncate text-[11px] text-ink-muted">
                      {v === "predict-pm-amm"
                        ? "Live trading · Protected bets, options & perps"
                        : "Live Kalshi probabilities · Indicative option prices"}
                    </p>
                  </div>
                  <span className="font-mono text-[12px] font-semibold tabular-nums text-ink-secondary">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search + Quick "+ Add Market" CTA */}
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="editorial-well flex min-h-[44px] flex-1 items-center gap-2 rounded-xl border border-border px-3.5 focus-within:border-accent focus-within:bg-surface">
              <Search className="h-4 w-4 shrink-0 text-ink-muted" />
              <input
                id="market-explorer-search"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  venue === "predict-pm-amm"
                    ? "Search questions, topics, or market addresses..."
                    : "Search live Kalshi events..."
                }
                aria-label="Search prediction markets"
                className="w-full bg-transparent py-2 text-[14px] text-ink placeholder:text-ink-muted focus:outline-none"
              />
            </div>

            {venue === "predict-pm-amm" ? (
              <button
                type="button"
                onClick={() => setTab("list")}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-accent-border bg-accent-soft px-4 text-[13px] font-semibold text-accent-text transition-colors hover:bg-accent hover:text-white"
              >
                <Plus className="h-4 w-4" />
                Add Market
              </button>
            ) : null}
          </div>

          {/* Category Filter Pills with Live Counts */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              const cnt = categoryCounts[cat] ?? 0;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold transition-colors ${
                    active
                      ? "bg-contrast text-contrast-ink"
                      : "border border-border bg-surface text-ink-secondary hover:border-border-strong hover:text-ink"
                  }`}
                >
                  <span>{cat}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? "opacity-75" : "text-ink-muted"
                    }`}
                  >
                    {cnt}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Venue 1: Live Predict Markets */}
          {venue === "predict-pm-amm" ? (
            filteredPredictMarkets.length === 0 ? (
              <div className="space-y-3 rounded-2xl border border-dashed border-border bg-surface-muted/50 p-6 text-center">
                <p className="text-[14px] font-semibold text-ink">No matching markets found</p>
                <p className="text-[12px] text-ink-secondary">
                  Clear your search filter or add a new prediction market in one click.
                </p>
                <button
                  type="button"
                  onClick={() => setTab("list")}
                  className="btn-electric inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-[13px] font-semibold"
                >
                  <Plus className="h-4 w-4" />
                  Add Market
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {filteredPredictMarkets.map((m) => {
                  const selected = m.id === selectedMarketId;
                  const nextExpiry = m.series.reduce(
                    (min, s) => (min === 0 ? s.optionExpiryTs : Math.min(min, s.optionExpiryTs)),
                    0,
                  );
                  const liveAskCount = m.series.reduce((sum, s) => sum + s.asks.length, 0);
                  const hasSeries = m.series.length > 0;

                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col justify-between rounded-2xl border p-4 transition-all ${
                        selected
                          ? "border-accent bg-accent-soft"
                          : "border-border bg-surface hover:border-border-strong"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          handleSelect(m.id);
                          handleClose();
                        }}
                        className="w-full space-y-3 text-left"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone="muted">{m.category}</Badge>
                            {hasSeries ? (
                              <Badge tone="brand">
                                {m.series.length} OPTIONS · {liveAskCount} OFFERS
                              </Badge>
                            ) : (
                              <Badge tone="call">LIVE POOL</Badge>
                            )}
                            {m.spotReference ? (
                              <Badge tone="muted" className="font-mono tabular-nums">
                                {m.spotReference.asset} $
                                {m.spotReference.spotUsd.toLocaleString("en-US", {
                                  maximumFractionDigits: m.spotReference.spotUsd >= 1000 ? 0 : 2,
                                })}
                              </Badge>
                            ) : null}
                          </div>
                          {selected ? (
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-white">
                              <Check className="h-3.5 w-3.5" />
                            </span>
                          ) : null}
                        </div>

                        <p className="line-clamp-2 text-[15px] font-bold leading-5 text-ink">
                          {m.question}
                        </p>

                        <ProbabilityMeter spotYes={m.spotYes} compact />
                      </button>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-2.5 text-[11px]">
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums text-ink-muted">
                          <Clock className="h-3 w-3" />
                          {m.lastTradeTs
                            ? `Traded ${formatRelativeTime(m.lastTradeTs)}`
                            : nextExpiry > 0
                              ? `Expires ${formatCountdown(nextExpiry)}`
                              : m.secondsLeft > 0
                                ? `Ends ${formatCountdown(Math.floor(Date.now() / 1000) + m.secondsLeft)}`
                                : "Ended"}
                        </span>

                        {hasSeries ? (
                          <button
                            type="button"
                            onClick={() => {
                              handleSelect(m.id);
                              handleClose();
                            }}
                            className="inline-flex items-center gap-1 font-semibold text-accent-text hover:underline"
                          >
                            Trade <ArrowRight className="h-3 w-3" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setPdaInput(m.marketPda);
                              setListMode("import");
                              setTab("list");
                            }}
                            className="inline-flex items-center gap-1 font-semibold text-accent-text hover:underline"
                          >
                            Enable Options <ArrowRight className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            /* Venue 2: Live Kalshi Feed Preview */
            <div className="space-y-3">
              <div className="rounded-xl border border-accent-border bg-accent-soft px-4 py-3 text-[12px] leading-5 text-ink">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-accent-text">
                    <Globe className="h-4 w-4" />
                    Live Kalshi Event Feed
                  </span>
                  <Badge tone="brand">REAL-MONEY ODDS · VIEW ONLY</Badge>
                </div>
                <p className="mt-1 text-ink-secondary">
                  High-volume regulated orderbook odds streamed directly from Kalshi with indicative
                  Call and Put prices. Direct SPL outcome execution coming soon.
                </p>
              </div>

              {app.loadingKalshi ? (
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-40 animate-pulse rounded-2xl border border-border bg-surface-muted"
                    />
                  ))}
                </div>
              ) : filteredKalshiMarkets.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-surface-muted/50 p-6 text-center text-[13px] text-ink-secondary">
                  No Kalshi events matched your filter right now.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {filteredKalshiMarkets.map((km) => (
                    <div
                      key={km.id}
                      className="space-y-3 rounded-2xl border border-border bg-surface p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone="brand">Kalshi</Badge>
                          <Badge tone="muted">{km.category}</Badge>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                          24h Vol {Math.round(km.volume24h).toLocaleString("en-US")}
                        </span>
                      </div>

                      <p className="line-clamp-2 text-[14px] font-bold leading-5 text-ink">
                        {km.question}
                      </p>

                      <ProbabilityMeter spotYes={km.spotYes} compact />

                      {km.yesBid != null && km.yesAsk != null ? (
                        <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-ink-muted">
                          <span>
                            Bid {formatCents(km.yesBid, 1)} / Ask {formatCents(km.yesAsk, 1)}
                          </span>
                          <span>{km.ticker}</span>
                        </div>
                      ) : null}

                      <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-surface-muted p-2 text-center font-mono text-[11px] tabular-nums">
                        {km.indicativeChain.map((c) => (
                          <div
                            key={c.strikeBps}
                            className="rounded-lg border border-border bg-surface px-2 py-1"
                          >
                            <p className="font-semibold text-ink-sand">
                              {formatStrikeCents(c.strikeBps)} Strike
                            </p>
                            <p className="text-call">Call {formatCents(c.bvnCallUsdc, 1)}</p>
                            <p className="text-put">Put {formatCents(c.bvnPutUsdc, 1)}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* TAB 2: ADD OR CREATE A MARKET */
        <div className="space-y-5">
          {/* Sub-mode Switcher */}
          <div className="editorial-well grid grid-cols-2 gap-1 rounded-xl border border-border p-1">
            <button
              type="button"
              onClick={() => setListMode("import")}
              className={`min-h-[44px] rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-all ${
                listMode === "import"
                  ? "bg-surface-elevated text-ink shadow-2xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              Import Existing Market
              {totalActivePredict > 0 ? (
                <span className="ml-1.5 font-mono text-[11px] text-accent-text">
                  ({totalActivePredict} live)
                </span>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => setListMode("create")}
              className={`min-h-[44px] rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-all ${
                listMode === "create"
                  ? "bg-surface-elevated text-ink shadow-2xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              Create New Market
            </button>
          </div>

          {listMode === "import" ? (
            <div className="space-y-4">
              {/* Direct Address Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="list-market-pda-input"
                    className="text-[13px] font-semibold text-ink"
                  >
                    Paste a Market Address
                  </label>
                  <span className="text-[11px] text-ink-muted">Open listing</span>
                </div>
                <div className="editorial-well flex min-h-[46px] items-center gap-2 rounded-xl border border-border px-3.5 focus-within:border-accent focus-within:bg-surface">
                  <input
                    id="list-market-pda-input"
                    type="text"
                    value={pdaInput}
                    onChange={(e) => setPdaInput(e.target.value)}
                    placeholder="Paste market address or pick one below..."
                    className="w-full bg-transparent py-2 font-mono text-[13px] text-ink placeholder:text-ink-muted focus:outline-none"
                  />
                  {pdaInspectBusy ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent-text" />
                  ) : null}
                </div>
                {pdaInspectError ? (
                  <p className="text-[12px] font-medium text-put">{pdaInspectError}</p>
                ) : null}
              </div>

              {/* Verified Market Preview Card */}
              {inspectedMarket ? (
                <div className="space-y-3 rounded-2xl border border-accent-border bg-accent-soft p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="brand">
                        <CheckCircle2 className="h-3 w-3" /> VERIFIED MARKET
                      </Badge>
                      <Badge tone="muted">{inspectedMarket.category}</Badge>
                      {inspectedMarket.existingSeriesCount > 0 ? (
                        <Badge tone="call">
                          {inspectedMarket.existingSeriesCount} OPTIONS LIVE
                        </Badge>
                      ) : null}
                    </div>
                    <a
                      href={solscanAccountUrl(inspectedMarket.marketPda, app.network)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-accent-text hover:underline"
                    >
                      Solscan <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>

                  <p className="text-[15px] font-bold text-ink">{inspectedMarket.question}</p>

                  <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-surface p-2.5 font-mono text-[12px] tabular-nums">
                    <div>
                      <span className="font-sans text-[10px] font-medium text-ink-muted">
                        YES Chance
                      </span>
                      <p className="font-semibold text-call">
                        {formatProbPct(inspectedMarket.spotYes, 1)}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="font-sans text-[10px] font-medium text-ink-muted">
                        Closes In
                      </span>
                      <p className="font-semibold text-ink">
                        {formatCountdown(inspectedMarket.endTs)}
                      </p>
                    </div>
                  </div>

                  {!inspectedMarket.collateralValid ? (
                    <p className="text-[12px] font-semibold text-put">
                      This market uses an unsupported settlement currency.
                    </p>
                  ) : inspectedMarket.resolvedOrExpired ? (
                    <p className="text-[12px] font-semibold text-put">
                      This market has already ended. Choose an active market below.
                    </p>
                  ) : null}
                </div>
              ) : null}

              {/* Live Market Directory */}
              <div className="space-y-3 rounded-2xl border border-border bg-surface-muted/60 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[13px] font-bold text-ink">
                      Or Choose From Active Markets
                    </p>
                    <p className="text-[11px] text-ink-secondary">
                      Tap any active market to enable options on it
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={scanningPredict}
                    onClick={() => {
                      setScanningPredict(true);
                      app
                        .scanPredictMarkets(true)
                        .then((r) => {
                          setDiscoveredItems(r.items);
                          setTotalActivePredict(r.totalActive);
                        })
                        .finally(() => setScanningPredict(false));
                    }}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-border bg-surface px-2.5 text-[11px] font-semibold text-ink-secondary hover:text-ink"
                  >
                    <RefreshCw className={`h-3 w-3 ${scanningPredict ? "animate-spin" : ""}`} />
                    Refresh
                  </button>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="flex min-h-[38px] flex-1 items-center gap-2 rounded-xl border border-border bg-surface px-3">
                    <Search className="h-3.5 w-3.5 text-ink-muted" />
                    <input
                      type="text"
                      value={scannerQuery}
                      onChange={(e) => setScannerQuery(e.target.value)}
                      placeholder="Filter active markets (e.g. ETH, Fed, Arsenal)..."
                      className="w-full bg-transparent text-[12px] text-ink placeholder:text-ink-muted focus:outline-none"
                    />
                  </div>
                  <div className="no-scrollbar flex gap-1 overflow-x-auto">
                    {CATEGORIES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setScannerCat(c)}
                        className={`min-h-[32px] shrink-0 rounded-full px-2.5 text-[11px] font-semibold ${
                          scannerCat === c
                            ? "bg-contrast text-contrast-ink"
                            : "border border-border bg-surface text-ink-secondary"
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                {scanningPredict ? (
                  <div className="flex items-center justify-center gap-2 py-6 text-[12px] text-ink-secondary">
                    <Loader2 className="h-4 w-4 animate-spin text-accent-text" />
                    Loading active markets...
                  </div>
                ) : (
                  <div className="max-h-[210px] space-y-1.5 overflow-y-auto pr-1">
                    {filteredScannerItems.slice(0, 40).map((item) => {
                      const chosen = pdaInput.trim() === item.marketPda;
                      return (
                        <button
                          key={item.marketPda}
                          type="button"
                          onClick={() => setPdaInput(item.marketPda)}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition-colors ${
                            chosen
                              ? "border-accent bg-accent-soft"
                              : "border-border bg-surface hover:border-border-strong"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <Badge tone="muted">{item.category}</Badge>
                              {item.existingSeriesCount > 0 ? (
                                <Badge tone="brand">{item.existingSeriesCount} options</Badge>
                              ) : null}
                            </div>
                            <p className="mt-1 truncate text-[13px] font-semibold text-ink">
                              {item.question}
                            </p>
                          </div>
                          <div className="shrink-0 text-right font-mono tabular-nums">
                            <p className="text-[13px] font-semibold text-call">
                              YES {formatProbPct(item.spotYes, 0)}
                            </p>
                            <p className="text-[10px] text-ink-muted">
                              {formatCountdown(item.endTs)}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Sub-Mode B: Create New Market */
            <div className="space-y-4 rounded-2xl border border-border bg-surface-muted/60 p-4">
              {/* 1-Tap 4-Category Templates */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-muted">
                  Quick-Fill 4-Category Templates
                </span>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {[
                    {
                      cat: "Crypto" as MarketCategory,
                      label: "Crypto · BTC",
                      q: "Will BTC trade above $52,000 within 7 days?",
                      prob: 35,
                      hrs: 168,
                    },
                    {
                      cat: "Macro" as MarketCategory,
                      label: "Macro · Fed",
                      q: "Will the Fed hold or hike rates at the next FOMC?",
                      prob: 50,
                      hrs: 168,
                    },
                    {
                      cat: "Tech" as MarketCategory,
                      label: "Tech · AI",
                      q: "Will OpenAI release a new flagship model this week?",
                      prob: 45,
                      hrs: 168,
                    },
                    {
                      cat: "Sports" as MarketCategory,
                      label: "Sports · EPL",
                      q: "Will Arsenal win their next Premier League match?",
                      prob: 60,
                      hrs: 72,
                    },
                  ].map((tpl) => (
                    <button
                      key={tpl.cat}
                      type="button"
                      onClick={() => {
                        setNewQuestion(tpl.q);
                        setNewCategory(tpl.cat);
                        setNewInitialProbPct(tpl.prob);
                        setNewDurationHours(tpl.hrs);
                      }}
                      className={`min-h-[34px] rounded-xl border px-2.5 text-[11.5px] font-semibold transition-colors ${
                        newQuestion === tpl.q
                          ? "border-accent bg-accent-soft text-accent-text"
                          : "border-border bg-surface text-ink-secondary hover:border-border-strong hover:text-ink"
                      }`}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="new-predict-question"
                    className="text-[13px] font-semibold text-ink"
                  >
                    Market Question
                  </label>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      questionByteLen > 64 ? "font-semibold text-put" : "text-ink-muted"
                    }`}
                  >
                    {questionByteLen} / 64 chars
                  </span>
                </div>
                <input
                  id="new-predict-question"
                  type="text"
                  value={newQuestion}
                  onChange={(e) => setNewQuestion(e.target.value)}
                  placeholder="e.g. Will BTC trade above $52,000 within 7 days?"
                  className="min-h-[46px] w-full rounded-xl border border-border bg-surface px-3.5 text-[14px] text-ink placeholder:text-ink-muted focus:border-accent"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <span className="text-[12px] font-semibold text-ink-secondary">Category</span>
                  <div className="grid grid-cols-2 gap-1">
                    {MARKET_CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setNewCategory(cat)}
                        className={`min-h-[36px] rounded-lg border text-[12px] font-semibold ${
                          newCategory === cat
                            ? "border-accent bg-accent-soft text-accent-text"
                            : "border-border bg-surface text-ink-secondary"
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-ink-secondary">
                      Starting YES Odds
                    </span>
                    <span className="font-mono text-[13px] font-bold tabular-nums text-call">
                      {newInitialProbPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={85}
                    step={5}
                    value={newInitialProbPct}
                    onChange={(e) => setNewInitialProbPct(Number(e.target.value))}
                    aria-label="Starting YES odds"
                    className="editorial-range mt-2 w-full"
                  />
                  <div className="flex justify-between font-mono text-[10px] text-ink-muted">
                    <span>15%</span>
                    <span>50%</span>
                    <span>85%</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[12px] font-semibold text-ink-secondary">Duration</span>
                  <div className="grid grid-cols-2 gap-1">
                    {[
                      { label: "48h", hrs: 48 },
                      { label: "72h", hrs: 72 },
                      { label: "7d", hrs: 168 },
                      { label: "14d", hrs: 336 },
                    ].map((d) => (
                      <button
                        key={d.label}
                        type="button"
                        onClick={() => setNewDurationHours(d.hrs)}
                        className={`min-h-[36px] rounded-lg border font-mono text-[12px] font-semibold ${
                          newDurationHours === d.hrs
                            ? "border-accent bg-accent-soft text-accent-text"
                            : "border-border bg-surface text-ink-secondary"
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <NumericInput
                id="new-market-seed-usdc"
                label="Starting Liquidity"
                value={newDepositUsdc}
                onChange={setNewDepositUsdc}
                suffix="USDC"
                chips={
                  app.network === "mainnet"
                    ? [
                        { label: "$25", value: "25" },
                        { label: "$35", value: "35" },
                        { label: "$60", value: "60" },
                      ]
                    : [
                        { label: "$40", value: "40" },
                        { label: "$80", value: "80" },
                        { label: "$120", value: "120" },
                      ]
                }
              />
            </div>
          )}

          {/* Option Chain Configuration */}
          <div className="space-y-4 rounded-2xl border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-bold text-ink">Option Strikes</h3>
                <p className="text-[12px] text-ink-secondary">
                  Choose which Call and Put strikes to activate for this market
                </p>
              </div>
              {listMode === "import" ? (
                <div className="flex items-center gap-1">
                  {MARKET_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryOverride(cat)}
                      className={`min-h-[30px] rounded-full px-2.5 text-[11px] font-semibold ${
                        categoryOverride === cat
                          ? "bg-contrast text-contrast-ink"
                          : "border border-border bg-surface-muted text-ink-secondary"
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => setChainPreset("full")}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  chainPreset === "full"
                    ? "border-accent bg-accent-soft"
                    : "border-border bg-surface-muted/60 hover:border-border-strong"
                }`}
              >
                <p className="text-[13px] font-bold text-ink">35¢ / 50¢ / 65¢</p>
                <p className="mt-0.5 font-mono text-[11px] text-accent-text">
                  3 Calls + 3 Puts
                </p>
              </button>

              <button
                type="button"
                onClick={() => setChainPreset("atm")}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  chainPreset === "atm"
                    ? "border-accent bg-accent-soft"
                    : "border-border bg-surface-muted/60 hover:border-border-strong"
                }`}
              >
                <p className="text-[13px] font-bold text-ink">
                  Closest Strike ({roundAtmStrikeBps(activePreviewSpot) / 100}¢)
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-ink-secondary">
                  1 Call + 1 Put
                </p>
              </button>

              <button
                type="button"
                onClick={() => setChainPreset("custom")}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  chainPreset === "custom"
                    ? "border-accent bg-accent-soft"
                    : "border-border bg-surface-muted/60 hover:border-border-strong"
                }`}
              >
                <p className="text-[13px] font-bold text-ink">Custom Strike</p>
                <p className="mt-0.5 font-mono text-[11px] text-ink-secondary">
                  Any strike 5¢ – 95¢
                </p>
              </button>
            </div>

            {chainPreset === "custom" ? (
              <NumericInput
                id="custom-strike-cents"
                label="Custom Strike (¢)"
                value={customStrikeCents}
                onChange={setCustomStrikeCents}
                suffix="CENTS"
                chips={[
                  { label: "25¢", value: "25" },
                  { label: "40¢", value: "40" },
                  { label: "60¢", value: "60" },
                  { label: "75¢", value: "75" },
                ]}
              />
            ) : null}

            {/* Estimated Starting Prices for Selected Strikes */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {bvnChainPreview.map((row) => (
                <div
                  key={row.strikeBps}
                  className="rounded-xl border border-border bg-surface-muted/75 px-3 py-2 font-mono text-[12px] tabular-nums"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-ink-sand">
                      {formatStrikeCents(row.strikeBps)} Strike
                    </span>
                    <span className="text-[10px] text-ink-muted">EST. PRICE</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px]">
                    <span className="text-call">Call {formatCents(row.callFair, 1)}</span>
                    <span className="text-put">Put {formatCents(row.putFair, 1)}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Optional Initial Liquidity Toggle */}
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-surface-muted/75 p-3">
              <input
                type="checkbox"
                checked={seedInitialAsks}
                onChange={(e) => setSeedInitialAsks(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#2F6BFF]"
              />
              <div className="text-[12px] leading-4">
                <span className="font-semibold text-ink">
                  Also post opening Call &amp; Put offers
                </span>
                <p className="mt-0.5 text-ink-secondary">
                  Makes Protected Bets and Options immediately tradable on the new market.
                </p>
              </div>
            </label>

            {deployLifecycle.phase !== "idle" ? (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-[12px] ${
                  deployLifecycle.phase === "finalized"
                    ? "border-call-border bg-call-soft text-call"
                    : deployLifecycle.phase === "tx_failed" ||
                        deployLifecycle.phase === "simulation_failed"
                      ? "border-put-border bg-put-soft text-put"
                      : "border-border bg-surface-muted text-ink"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    {deployLifecycle.phase === "finalized" ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {deployLifecycle.label}
                  </span>
                  {deployLifecycle.signature ? (
                    <a
                      href={solscanTxUrl(deployLifecycle.signature, app.network)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono underline"
                    >
                      Solscan <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
                {deployLifecycle.error ? (
                  <p className="mt-1 break-words opacity-90">{deployLifecycle.error}</p>
                ) : null}
              </div>
            ) : null}

            <button
              type="button"
              disabled={!canDeployChain}
              onClick={() => void handleDeployChain()}
              className="btn-electric flex h-[52px] w-full items-center justify-center gap-2 rounded-xl px-4 text-[15px] font-semibold disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Sparkles className="h-4 w-4" />
              {isDeploying
                ? deployLifecycle.label
                : listMode === "create"
                  ? `Create Market & Enable ${selectedStrikesBps.length * 2} Options`
                  : `Enable ${selectedStrikesBps.length * 2} Options`}
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
