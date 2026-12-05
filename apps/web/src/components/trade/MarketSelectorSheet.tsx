"use client";

import { useEffect, useMemo, useState } from "react";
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
  const isOpen = openProp ?? app.marketSelectorOpen;
  const handleClose = onCloseProp ?? (() => app.setMarketSelectorOpen(false));
  const markets = marketsProp ?? app.markets;
  const selectedMarketId = selectedIdProp ?? app.selectedMarketId;
  const handleSelect = onSelectProp ?? app.setSelectedMarketId;

  const [tab, setTab] = useState<"browse" | "list">(initialTab ?? app.marketSelectorTab);
  const [venue, setVenue] = useState<MarketVenueSource>("predict-pm-amm");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All");

  // Permissionless "+ List Market" Studio State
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

  // Live On-Chain $PREDICT Scanner State
  const [discoveredItems, setDiscoveredItems] = useState<DiscoveredPredictMarketItem[]>([]);
  const [totalActivePredict, setTotalActivePredict] = useState<number>(0);
  const [scanningPredict, setScanningPredict] = useState(false);
  const [scannerQuery, setScannerQuery] = useState("");
  const [scannerCat, setScannerCat] = useState<(typeof CATEGORIES)[number]>("All");

  // Create Brand-New $PREDICT Market State
  const [newQuestion, setNewQuestion] = useState("");
  const [newCategory, setNewCategory] = useState<MarketCategory>("Tech");
  const [newInitialProbPct, setNewInitialProbPct] = useState(50);
  const [newDurationHours, setNewDurationHours] = useState(168); // 7 days
  const [newDepositUsdc, setNewDepositUsdc] = useState("80");

  // Chain Configuration State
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
      setTab(initialTab ?? app.marketSelectorTab);
      setDeployLifecycle({ phase: "idle", label: "" });
    }
  }, [app.marketSelectorTab, initialTab, isOpen]);

  // Trigger on-chain $PREDICT scan when user opens the "+ List Market" tab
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

  // Live PDA Inspector whenever user pastes or selects a $PREDICT Market PDA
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
      setPdaInspectError("Invalid Solana base58 public key.");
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
            `No Spark $PREDICT market found at ${truncatePubkey(trimmed, 6)} on ${
              app.network === "mainnet" ? "Mainnet" : "Devnet"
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
          setPdaInspectError(err instanceof Error ? err.message : "Failed to inspect PDA");
        }
      })
      .finally(() => {
        if (!cancelled) setPdaInspectBusy(false);
      });

    return () => {
      cancelled = true;
    };
  }, [app.network, app.sdk, pdaInput]);

  // Category counts for Explore tab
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

  // Compute target strikes & live BVN preview for "+ List Market"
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
      // error state surfaced inside deployLifecycle & toast
    }
  };

  return (
    <BottomSheet
      open={isOpen}
      onClose={handleClose}
      size="xl"
      title={
        tab === "browse"
          ? "Market Explorer & Multi-Venue Feeds"
          : "List Any $PREDICT Market (Permissionless)"
      }
      subtitle={
        tab === "browse"
          ? "Live on-chain probabilities across Crypto, Macro, Tech & Sports · Shortcut ⌘K"
          : "Open options layer: deploy Call & Put chains on any of 756+ live $PREDICT markets via create_series"
      }
      headerRight={
        <button
          type="button"
          onClick={() => setTab(tab === "browse" ? "list" : "browse")}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-[12px] font-semibold transition-colors ${
            tab === "list"
              ? "border border-[#E7E5E0] bg-[#FAF9F6] text-[#141413] hover:bg-[#F3F2EE]"
              : "bg-[#0F766E] text-white hover:bg-[#0D5E58]"
          }`}
        >
          {tab === "browse" ? (
            <>
              <Plus className="h-3.5 w-3.5" />
              List Market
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
          {/* Venue Source Selector (PREDICT · pm-AMM vs DFlow · Kalshi) */}
          <div className="editorial-well grid grid-cols-1 gap-1 rounded-xl p-1 sm:grid-cols-2">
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
                      ? "bg-white text-[#141413] shadow-2xs"
                      : "text-[#57534E] hover:text-[#141413]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[13px] font-bold">{desc.shortLabel}</span>
                      <Badge tone={v === "predict-pm-amm" ? "brand" : "info"}>
                        {v === "predict-pm-amm" ? "LIVE" : "V3.2 ADAPTER"}
                      </Badge>
                    </div>
                    <p className="truncate text-[11px] text-[#8A8680]">
                      {v === "predict-pm-amm"
                        ? "Atomic Solana execution · Physical SPL vaults"
                        : "Live CFTC binary feed · Indicative BVN chains"}
                    </p>
                  </div>
                  <span className="font-mono text-[12px] font-semibold tabular-nums text-[#57534E]">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search + Quick "+ List Market" CTA */}
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="editorial-well flex min-h-[44px] flex-1 items-center gap-2 rounded-xl border border-[#E7E5E0] px-3.5 focus-within:border-[#0F766E] focus-within:bg-white">
              <Search className="h-4 w-4 shrink-0 text-[#8A8680]" />
              <input
                id="market-explorer-search"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  venue === "predict-pm-amm"
                    ? "Search questions, categories, oracle feeds, or Market PDAs..."
                    : "Search live regulated Kalshi binary events or tickers..."
                }
                aria-label="Search prediction markets"
                className="w-full bg-transparent py-2 text-[14px] text-[#141413] placeholder:text-[#8A8680] focus:outline-none"
              />
            </div>

            {venue === "predict-pm-amm" ? (
              <button
                type="button"
                onClick={() => setTab("list")}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#0F766E]/30 bg-[#F0FDFA] px-4 text-[13px] font-semibold text-[#0F766E] transition-colors hover:bg-[#0F766E] hover:text-white"
              >
                <Plus className="h-4 w-4" />
                + List Any $PREDICT Market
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
                      ? "bg-[#141413] text-white"
                      : "border border-[#E7E5E0] bg-white text-[#57534E] hover:border-[#141413]/40 hover:text-[#141413]"
                  }`}
                >
                  <span>{cat}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? "text-white/80" : "text-[#8A8680]"
                    }`}
                  >
                    {cnt}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Venue 1: Live PREDICT · pm-AMM Markets */}
          {venue === "predict-pm-amm" ? (
            filteredPredictMarkets.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#E7E5E0] bg-[#FAF9F6] p-6 text-center space-y-3">
                <p className="text-[14px] font-semibold text-[#141413]">
                  No matching markets in this filter
                </p>
                <p className="text-[12px] text-[#57534E]">
                  Clear your search filter or import any of the 756+ live $PREDICT markets on-chain in
                  one click.
                </p>
                <button
                  type="button"
                  onClick={() => setTab("list")}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0F766E] px-4 text-[13px] font-semibold text-white hover:bg-[#0D5E58]"
                >
                  <Plus className="h-4 w-4" />
                  List Any $PREDICT Market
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
                          ? "border-[#0F766E] bg-[#F0FDFA]/55"
                          : "border-[#E7E5E0] bg-white hover:border-[#0F766E]/60 hover:bg-[#FAF9F6]/60"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          handleSelect(m.id);
                          handleClose();
                        }}
                        className="w-full text-left space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone="muted">{m.category}</Badge>
                            {hasSeries ? (
                              <Badge tone="brand">
                                {m.series.length} SERIES · {liveAskCount} ASKS
                              </Badge>
                            ) : (
                              <Badge tone="warning">READY TO LIST</Badge>
                            )}
                          </div>
                          {selected ? (
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F766E] text-white">
                              <Check className="h-3.5 w-3.5" />
                            </span>
                          ) : null}
                        </div>

                        <p className="text-[15px] font-bold leading-5 text-[#141413] line-clamp-2">
                          {m.question}
                        </p>

                        <ProbabilityMeter spotYes={m.spotYes} compact />
                      </button>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#E7E5E0]/80 pt-2.5 text-[11px]">
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#8A8680]">
                          <Clock className="h-3 w-3" />
                          {nextExpiry > 0
                            ? `Opt ${formatCountdown(nextExpiry)}`
                            : m.secondsLeft > 0
                              ? `Event ${formatCountdown(Math.floor(Date.now() / 1000) + m.secondsLeft)}`
                              : "Expired"}
                        </span>

                        {hasSeries ? (
                          <button
                            type="button"
                            onClick={() => {
                              handleSelect(m.id);
                              handleClose();
                            }}
                            className="inline-flex items-center gap-1 font-semibold text-[#0F766E] hover:underline"
                          >
                            Trade Options <ArrowRight className="h-3 w-3" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setPdaInput(m.marketPda);
                              setListMode("import");
                              setTab("list");
                            }}
                            className="inline-flex items-center gap-1 font-semibold text-[#B45309] hover:underline"
                          >
                            Deploy Chain (1-Click) <ArrowRight className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            /* Venue 2: Regulated DFlow · Kalshi Multi-Venue Adapter Preview */
            <div className="space-y-3">
              <div className="rounded-xl border border-[#425F9B]/25 bg-[#EAF0FA]/60 px-4 py-3 text-[12px] leading-5 text-[#141413]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#425F9B]">
                    <Globe className="h-4 w-4" />
                    DFlow · Kalshi Regulated Outcome Token Adapter (Post-V3.1 Multi-Venue)
                  </span>
                  <Badge tone="info">READ-ONLY LIVE ORACLE</Badge>
                </div>
                <p className="mt-1 text-[#57534E]">
                  Probabilities below stream live from Kalshi&apos;s public binary orderbook and are
                  priced via <span className="font-mono">@prob-option/math</span> BVN integration.
                  ProbOption&apos;s physical SPL vaults lock any binary <span className="font-mono">YES</span>{" "}
                  outcome mint + <span className="font-mono">USDC</span> with zero price-oracle changes.
                </p>
              </div>

              {app.loadingKalshi ? (
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-40 animate-pulse rounded-2xl border border-[#E7E5E0] bg-[#FAF9F6]"
                    />
                  ))}
                </div>
              ) : filteredKalshiMarkets.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#E7E5E0] bg-[#FAF9F6] p-6 text-center text-[13px] text-[#57534E]">
                  No live Kalshi binary markets matched your filter right now.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {filteredKalshiMarkets.map((km) => (
                    <div
                      key={km.id}
                      className="rounded-2xl border border-[#E7E5E0] bg-white p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone="info">DFlow · Kalshi</Badge>
                          <Badge tone="muted">{km.category}</Badge>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-[#8A8680]">
                          {km.ticker}
                        </span>
                      </div>

                      <p className="text-[14px] font-bold leading-5 text-[#141413] line-clamp-2">
                        {km.question}
                      </p>

                      <ProbabilityMeter spotYes={km.spotYes} compact />

                      <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#FAF9F6] p-2 text-center font-mono text-[11px] tabular-nums">
                        {km.indicativeChain.map((c) => (
                          <div key={c.strikeBps} className="rounded-lg bg-white px-2 py-1 border border-[#E7E5E0]/70">
                            <p className="font-semibold text-[#141413]">
                              {formatStrikeCents(c.strikeBps)} Strike
                            </p>
                            <p className="text-[#0F766E]">C {formatCents(c.bvnCallUsdc, 1)}</p>
                            <p className="text-[#B91C1C]">P {formatCents(c.bvnPutUsdc, 1)}</p>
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
        /* TAB 2: PERMISSIONLESS "+ LIST ANY $PREDICT MARKET" STUDIO */
        <div className="space-y-5">
          {/* Sub-mode Switcher: Import Existing PDA vs Create New $PREDICT Market */}
          <div className="editorial-well grid grid-cols-2 gap-1 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setListMode("import")}
              className={`min-h-[44px] rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-all ${
                listMode === "import"
                  ? "bg-white text-[#141413] shadow-2xs"
                  : "text-[#57534E] hover:text-[#141413]"
              }`}
            >
              Import Live $PREDICT Market
              <span className="ml-1.5 font-mono text-[11px] text-[#0F766E]">
                ({totalActivePredict > 0 ? `${totalActivePredict} live` : "756+"})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setListMode("create")}
              className={`min-h-[44px] rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-all ${
                listMode === "create"
                  ? "bg-white text-[#141413] shadow-2xs"
                  : "text-[#57534E] hover:text-[#141413]"
              }`}
            >
              Create Brand-New $PREDICT Market
            </button>
          </div>

          {listMode === "import" ? (
            <div className="space-y-4">
              {/* Direct PDA Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="list-market-pda-input"
                    className="text-[13px] font-semibold text-[#141413]"
                  >
                    Paste Any Spark $PREDICT Market PDA
                  </label>
                  <span className="font-mono text-[11px] text-[#8A8680]">
                    100% permissionless create_series
                  </span>
                </div>
                <div className="editorial-well flex min-h-[46px] items-center gap-2 rounded-xl border border-[#E7E5E0] px-3.5 focus-within:border-[#0F766E] focus-within:bg-white">
                  <input
                    id="list-market-pda-input"
                    type="text"
                    value={pdaInput}
                    onChange={(e) => setPdaInput(e.target.value)}
                    placeholder="e.g. BnL3uNdGcbcXaCngomtChbfTntK76F7CUFkQqPnZ3T5k"
                    className="w-full bg-transparent py-2 font-mono text-[13px] text-[#141413] placeholder:text-[#8A8680] focus:outline-none"
                  />
                  {pdaInspectBusy ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#0F766E]" />
                  ) : null}
                </div>
                {pdaInspectError ? (
                  <p className="text-[12px] font-medium text-[#B91C1C]">{pdaInspectError}</p>
                ) : null}
              </div>

              {/* Verified On-Chain Market Preview Card */}
              {inspectedMarket ? (
                <div className="rounded-2xl border border-[#0F766E]/30 bg-[#F0FDFA]/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="brand">
                        <CheckCircle2 className="h-3 w-3" /> VERIFIED $PREDICT PDA
                      </Badge>
                      <Badge tone="muted">{inspectedMarket.category}</Badge>
                      {inspectedMarket.existingSeriesCount > 0 ? (
                        <Badge tone="info">
                          {inspectedMarket.existingSeriesCount} SERIES ALREADY LIVE
                        </Badge>
                      ) : null}
                    </div>
                    <a
                      href={solscanAccountUrl(inspectedMarket.marketPda, app.network)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#0F766E] hover:underline"
                    >
                      {truncatePubkey(inspectedMarket.marketPda, 4)}{" "}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>

                  <p className="text-[15px] font-bold text-[#141413]">{inspectedMarket.question}</p>

                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-white p-2.5 font-mono text-[12px] tabular-nums border border-[#E7E5E0]">
                    <div>
                      <span className="text-[10px] font-sans font-medium text-[#8A8680]">
                        Spot YES (P₀)
                      </span>
                      <p className="font-semibold text-[#0F766E]">
                        {formatProbPct(inspectedMarket.spotYes, 1)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] font-sans font-medium text-[#8A8680]">
                        Pool L_eff
                      </span>
                      <p className="font-semibold text-[#141413]">
                        {(inspectedMarket.lEff / 1_000_000).toFixed(1)}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] font-sans font-medium text-[#8A8680]">
                        Event Expiry
                      </span>
                      <p className="font-semibold text-[#141413]">
                        {formatCountdown(inspectedMarket.endTs)}
                      </p>
                    </div>
                  </div>

                  {!inspectedMarket.collateralValid ? (
                    <p className="text-[12px] font-semibold text-[#B91C1C]">
                      Collateral mint mismatch: this market does not settle in the cluster&apos;s canonical USDC mint.
                    </p>
                  ) : inspectedMarket.resolvedOrExpired ? (
                    <p className="text-[12px] font-semibold text-[#B91C1C]">
                      This $PREDICT market is already resolved or expired. Choose an active market below.
                    </p>
                  ) : null}
                </div>
              ) : null}

              {/* Live On-Chain $PREDICT Scanner */}
              <div className="rounded-2xl border border-[#E7E5E0] bg-[#FAF9F6] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[13px] font-bold text-[#141413]">
                      Or Pick From Live On-Chain $PREDICT Markets
                    </p>
                    <p className="text-[11px] text-[#57534E]">
                      Scanned directly from program{" "}
                      <span className="font-mono">GV1FMG…N16y</span> · Tap any market to load its PDA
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
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[#E7E5E0] bg-white px-2.5 text-[11px] font-semibold text-[#57534E] hover:text-[#141413]"
                  >
                    <RefreshCw className={`h-3 w-3 ${scanningPredict ? "animate-spin" : ""}`} />
                    Refresh Scan
                  </button>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="flex min-h-[38px] flex-1 items-center gap-2 rounded-xl border border-[#E7E5E0] bg-white px-3">
                    <Search className="h-3.5 w-3.5 text-[#8A8680]" />
                    <input
                      type="text"
                      value={scannerQuery}
                      onChange={(e) => setScannerQuery(e.target.value)}
                      placeholder="Filter 756+ live $PREDICT markets (e.g. ETH, Fed, Arsenal, NVDA)..."
                      className="w-full bg-transparent text-[12px] text-[#141413] placeholder:text-[#8A8680] focus:outline-none"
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
                            ? "bg-[#141413] text-white"
                            : "border border-[#E7E5E0] bg-white text-[#57534E]"
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                {scanningPredict ? (
                  <div className="flex items-center justify-center gap-2 py-6 text-[12px] text-[#57534E]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#0F766E]" />
                    Scanning live Spark $PREDICT accounts on Solana...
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
                              ? "border-[#0F766E] bg-[#F0FDFA]"
                              : "border-[#E7E5E0] bg-white hover:border-[#0F766E]/50"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <Badge tone="muted">{item.category}</Badge>
                              {item.existingSeriesCount > 0 ? (
                                <Badge tone="brand">{item.existingSeriesCount} series</Badge>
                              ) : null}
                              <span className="font-mono text-[10px] text-[#8A8680]">
                                {truncatePubkey(item.marketPda, 4)}
                              </span>
                            </div>
                            <p className="mt-1 truncate text-[13px] font-semibold text-[#141413]">
                              {item.question}
                            </p>
                          </div>
                          <div className="shrink-0 text-right font-mono tabular-nums">
                            <p className="text-[13px] font-semibold text-[#0F766E]">
                              YES {formatProbPct(item.spotYes, 0)}
                            </p>
                            <p className="text-[10px] text-[#8A8680]">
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
            /* Sub-Mode B: Create Brand-New $PREDICT Market */
            <div className="rounded-2xl border border-[#E7E5E0] bg-[#FAF9F6] p-4 space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="new-predict-question"
                    className="text-[13px] font-semibold text-[#141413]"
                  >
                    New Prediction Market Question
                  </label>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      questionByteLen > 64 ? "font-semibold text-[#B91C1C]" : "text-[#8A8680]"
                    }`}
                  >
                    {questionByteLen} / 64 bytes
                  </span>
                </div>
                <input
                  id="new-predict-question"
                  type="text"
                  value={newQuestion}
                  onChange={(e) => setNewQuestion(e.target.value)}
                  placeholder="e.g. Will OpenAI or Google release a flagship AI model by Dec 15?"
                  className="min-h-[46px] w-full rounded-xl border border-[#E7E5E0] bg-white px-3.5 text-[14px] text-[#141413] placeholder:text-[#8A8680] focus:border-[#0F766E]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <span className="text-[12px] font-semibold text-[#57534E]">Category</span>
                  <div className="grid grid-cols-2 gap-1">
                    {MARKET_CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setNewCategory(cat)}
                        className={`min-h-[36px] rounded-lg border text-[12px] font-semibold ${
                          newCategory === cat
                            ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                            : "border-[#E7E5E0] bg-white text-[#57534E]"
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[#57534E]">
                      Initial Spot YES
                    </span>
                    <span className="font-mono text-[13px] font-bold tabular-nums text-[#0F766E]">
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
                    aria-label="Initial YES probability"
                    className="editorial-range mt-2 w-full"
                  />
                  <div className="flex justify-between font-mono text-[10px] text-[#8A8680]">
                    <span>15%</span>
                    <span>50%</span>
                    <span>85%</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[12px] font-semibold text-[#57534E]">Event Window</span>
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
                            ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                            : "border-[#E7E5E0] bg-white text-[#57534E]"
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
                label="Initial $PREDICT AMM Liquidity"
                value={newDepositUsdc}
                onChange={setNewDepositUsdc}
                suffix={app.capabilities.isDevnetSandbox ? "devUSDC" : "USDC"}
                chips={[
                  { label: "$40", value: "40" },
                  { label: "$80", value: "80" },
                  { label: "$120", value: "120" },
                ]}
              />
            </div>
          )}

          {/* Option Chain Deployment Configuration */}
          <div className="rounded-2xl border border-[#E7E5E0] bg-white p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-bold text-[#141413]">
                  Option Chain Specification
                </h3>
                <p className="text-[12px] text-[#57534E]">
                  Deploys physical YES &amp; USDC vault-backed Call and Put SPL mints via{" "}
                  <span className="font-mono">create_series</span>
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
                          ? "bg-[#141413] text-white"
                          : "border border-[#E7E5E0] bg-[#FAF9F6] text-[#57534E]"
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
                    ? "border-[#0F766E] bg-[#F0FDFA]"
                    : "border-[#E7E5E0] bg-[#FAF9F6]/60 hover:border-[#141413]/30"
                }`}
              >
                <p className="text-[13px] font-bold text-[#141413]">35¢ / 50¢ / 65¢ Chain</p>
                <p className="mt-0.5 font-mono text-[11px] text-[#0F766E]">
                  6 Series (3 Calls + 3 Puts)
                </p>
              </button>

              <button
                type="button"
                onClick={() => setChainPreset("atm")}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  chainPreset === "atm"
                    ? "border-[#0F766E] bg-[#F0FDFA]"
                    : "border-[#E7E5E0] bg-[#FAF9F6]/60 hover:border-[#141413]/30"
                }`}
              >
                <p className="text-[13px] font-bold text-[#141413]">
                  ATM Pair ({roundAtmStrikeBps(activePreviewSpot) / 100}¢)
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-[#57534E]">
                  2 Series · 1 Atomic v0 Tx
                </p>
              </button>

              <button
                type="button"
                onClick={() => setChainPreset("custom")}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  chainPreset === "custom"
                    ? "border-[#0F766E] bg-[#F0FDFA]"
                    : "border-[#E7E5E0] bg-[#FAF9F6]/60 hover:border-[#141413]/30"
                }`}
              >
                <p className="text-[13px] font-bold text-[#141413]">Custom Strike (¢)</p>
                <p className="mt-0.5 font-mono text-[11px] text-[#57534E]">
                  Any strike 5¢ – 95¢
                </p>
              </button>
            </div>

            {chainPreset === "custom" ? (
              <NumericInput
                id="custom-strike-cents"
                label="Custom Strike Price (¢)"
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

            {/* Live BVN Quote Preview for Selected Strikes */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {bvnChainPreview.map((row) => (
                <div
                  key={row.strikeBps}
                  className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2 font-mono text-[12px] tabular-nums"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#141413]">
                      K = {formatStrikeCents(row.strikeBps)}
                    </span>
                    <span className="text-[10px] text-[#8A8680]">BVN FAIR</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px]">
                    <span className="text-[#0F766E]">Call {formatCents(row.callFair, 1)}</span>
                    <span className="text-[#B91C1C]">Put {formatCents(row.putFair, 1)}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Optional Initial BVN Liquidity Toggle */}
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3">
              <input
                type="checkbox"
                checked={seedInitialAsks}
                onChange={(e) => setSeedInitialAsks(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#0F766E]"
              />
              <div className="text-[12px] leading-4">
                <span className="font-semibold text-[#141413]">
                  Also post initial BVN-priced Covered Call &amp; Cash-Secured Put asks
                </span>
                <p className="mt-0.5 text-[#57534E]">
                  Makes Protected Bets and 10x Options immediately executable on the new market.
                </p>
              </div>
            </label>

            {deployLifecycle.phase !== "idle" ? (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-[12px] ${
                  deployLifecycle.phase === "finalized"
                    ? "border-[#0F766E]/30 bg-[#F0FDFA] text-[#0F766E]"
                    : deployLifecycle.phase === "tx_failed" ||
                        deployLifecycle.phase === "simulation_failed"
                      ? "border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]"
                      : "border-[#E7E5E0] bg-[#FAF9F6] text-[#141413]"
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
              className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 text-[15px] font-semibold text-white transition-colors hover:bg-[#0D5E58] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Sparkles className="h-4 w-4" />
              {isDeploying
                ? deployLifecycle.label
                : listMode === "create"
                  ? `Create $PREDICT Market & Deploy ${selectedStrikesBps.length * 2} Series`
                  : `Deploy ${selectedStrikesBps.length * 2} Option Series On-Chain`}
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
