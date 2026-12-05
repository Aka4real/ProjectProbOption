"use client";

import { ArrowUpRight, CheckCircle2, Globe, Layers, Plus } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { VENUE_ADAPTER_DESCRIPTORS } from "../../features/markets/venueAdapters";
import { formatCents, formatProbPct, formatStrikeCents } from "../../lib/format";
import { Badge } from "../ui/Primitives";

/**
 * Multi-Venue Outcome Adapter Architecture Section on `/proof` (Phase 6 / Multi-Source Spec).
 * Showcases live `PREDICT · pm-AMM` V3.1 execution alongside live `DFlow · Kalshi` regulated
 * binary probability feeds mapped into bounded BVN option chains.
 */
export function MultiVenueArchitecture() {
  const { markets, kalshiMarkets, loadingKalshi, openMarketSelector } = useApp();

  const totalPredictSeries = markets.reduce((sum, m) => sum + m.series.length, 0);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[20px] font-bold tracking-[-0.02em] text-[#141413]">
            Multi-Venue Outcome Adapter Architecture
          </h2>
          <p className="text-[13px] text-[#57534E]">
            ProbOption&apos;s 9-instruction physical vault engine settles any Solana binary{" "}
            <span className="font-mono">YES</span> SPL outcome mint + <span className="font-mono">USDC</span>{" "}
            without external price oracles.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openMarketSelector("list")}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 text-[12px] font-semibold text-white transition-colors hover:bg-[#0D5E58]"
        >
          <Plus className="h-3.5 w-3.5" />
          List Any $PREDICT Market
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Adapter 1: Spark $PREDICT pm-AMM */}
        <div className="editorial-card rounded-2xl p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E] border border-[#0F766E]/20">
                <Layers className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-[16px] font-bold text-[#141413]">
                  {VENUE_ADAPTER_DESCRIPTORS["predict-pm-amm"].shortLabel}
                </h3>
                <p className="font-mono text-[11px] text-[#57534E]">
                  Program GV1FMG…N16y · Dynamic Liquidity pm-AMM
                </p>
              </div>
            </div>
            <Badge tone="brand">
              <CheckCircle2 className="h-3 w-3" /> LIVE V3.1
            </Badge>
          </div>

          <p className="text-[13px] leading-5 text-[#57534E]">
            {VENUE_ADAPTER_DESCRIPTORS["predict-pm-amm"].description}
          </p>

          <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#FAF9F6] p-3 text-[12px] border border-[#E7E5E0]/80">
            <div>
              <span className="text-[#8A8680]">Tracked Markets</span>
              <p className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-[#141413]">
                {markets.length} active (756+ on-chain)
              </p>
            </div>
            <div>
              <span className="text-[#8A8680]">Live OptionSeries</span>
              <p className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-[#0F766E]">
                {totalPredictSeries} series
              </p>
            </div>
          </div>

          <div className="space-y-1 text-[12px] text-[#57534E]">
            <p>
              <strong className="text-[#141413]">Collateral:</strong>{" "}
              {VENUE_ADAPTER_DESCRIPTORS["predict-pm-amm"].collateralSpec}
            </p>
            <p>
              <strong className="text-[#141413]">Settlement:</strong>{" "}
              {VENUE_ADAPTER_DESCRIPTORS["predict-pm-amm"].settlementSpec}
            </p>
          </div>
        </div>

        {/* Adapter 2: DFlow · Kalshi SPL Outcome Tokens */}
        <div className="editorial-card rounded-2xl p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EAF0FA] text-[#425F9B] border border-[#425F9B]/20">
                <Globe className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-[16px] font-bold text-[#141413]">
                  {VENUE_ADAPTER_DESCRIPTORS["dflow-kalshi"].shortLabel}
                </h3>
                <p className="font-mono text-[11px] text-[#57534E]">
                  Regulated CFTC Binary Feed · Solana SPL Outcome Adapter
                </p>
              </div>
            </div>
            <Badge tone="info">V3.2 ADAPTER</Badge>
          </div>

          <p className="text-[13px] leading-5 text-[#57534E]">
            {VENUE_ADAPTER_DESCRIPTORS["dflow-kalshi"].description}
          </p>

          {loadingKalshi ? (
            <div className="h-24 animate-pulse rounded-xl bg-[#FAF9F6]" />
          ) : kalshiMarkets.length > 0 ? (
            <div className="space-y-2">
              {kalshiMarkets.slice(0, 2).map((km) => {
                const mid50 = km.indicativeChain.find((c) => c.strikeBps === 5000) ?? km.indicativeChain[0];
                return (
                  <div
                    key={km.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2 text-[12px]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#141413]">{km.question}</p>
                      <p className="font-mono text-[10px] text-[#8A8680]">
                        {km.ticker} · K={mid50 ? formatStrikeCents(mid50.strikeBps) : "50¢"} BVN Call{" "}
                        {mid50 ? formatCents(mid50.bvnCallUsdc, 1) : "—"} / Put{" "}
                        {mid50 ? formatCents(mid50.bvnPutUsdc, 1) : "—"}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-[13px] font-bold tabular-nums text-[#425F9B]">
                      YES {formatProbPct(km.spotYes, 0)}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="rounded-xl bg-[#FAF9F6] p-3 text-[12px] text-[#57534E]">
              Live Kalshi public feed ready via <span className="font-mono">/api/venues/kalshi</span>.
            </p>
          )}

          <button
            type="button"
            onClick={() => openMarketSelector("browse")}
            className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#425F9B] hover:underline"
          >
            Explore All Live Multi-Venue Feeds <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
