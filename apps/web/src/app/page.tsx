"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Info,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { InlinePositionsPanel } from "../components/positions/PositionsDrawer";
import { MarketSelectorSheet } from "../components/trade/MarketSelectorSheet";
import { OptionsTicket } from "../components/trade/OptionsTicket";
import { PayoffChart, type PayoffPreviewModel } from "../components/trade/PayoffChart";
import { ProtectedBetTicket } from "../components/trade/ProtectedBetTicket";
import { Badge } from "../components/ui/Primitives";
import { useApp } from "../features/capabilities/AppContext";
import { solscanAccountUrl } from "../lib/constants";
import { formatCountdown, formatProbPct, truncatePubkey } from "../lib/format";

export default function TradePage() {
  const {
    network,
    setNetwork,
    markets,
    selectedMarket,
    selectedMarketId,
    setSelectedMarketId,
    loadingMarkets,
    quoteAgeMs,
  } = useApp();

  const [selectorOpen, setSelectorOpen] = useState(false);
  const [resolutionExpanded, setResolutionExpanded] = useState(false);
  const [mode, setMode] = useState<"protected-bet" | "options">("protected-bet");
  const [payoffPreview, setPayoffPreview] = useState<PayoffPreviewModel | null>(null);

  if (loadingMarkets && !selectedMarket) {
    return (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <div className="h-44 animate-pulse rounded-2xl border border-[#E7E5E0] bg-white" />
          <div className="h-64 animate-pulse rounded-2xl border border-[#E7E5E0] bg-white" />
        </div>
        <div className="h-[460px] animate-pulse rounded-2xl border border-[#E7E5E0] bg-white lg:col-span-5" />
      </div>
    );
  }

  if (!selectedMarket) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-[#E7E5E0] bg-white p-6 text-center space-y-4">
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
            ? "ProbOption refuses to fabricate prices or mock markets. Switch to the live Devnet Sandbox to test 1-click Protected Bets, BVN-priced Calls & Puts, and on-chain collateral proofs right now."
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
  const sourceLabel =
    selectedMarket.source === "predict-pm-amm" ? "PREDICT · pm-AMM" : "DFlow · Kalshi";

  return (
    <div className="space-y-5">
      {/* Editorial Hero Tagline */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-[#57534E]">
          Know your max loss before you tap ·{" "}
          <span className="text-[#141413]">Zero margin liquidations</span> · Verifiable on-chain
          collateral
        </p>
        <span className="font-mono text-[11px] tabular-nums text-[#8A8680]">
          Live quote updated {Math.floor(quoteAgeMs / 1000)}s ago
        </span>
      </div>

      {/* Asymmetric 12-Col Desktop Workspace (7/5 Split) + Thumb-First Mobile Flow */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:gap-6">
        {/* LEFT COLUMN (7 cols on Desktop): Market Header, Payoff Chart, Desktop Inline Positions */}
        <div className="space-y-5 lg:col-span-7">
          {/* A. Market Header & Resolution Authority Badge */}
          <section className="rounded-2xl border border-[#E7E5E0] bg-white p-4 md:p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="info">{sourceLabel}</Badge>
                  <Badge tone="muted">{selectedMarket.category}</Badge>
                  {selectedMarket.resolved ? (
                    <Badge tone="warning">RESOLVED</Badge>
                  ) : (
                    <Badge tone="brand">LIVE</Badge>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectorOpen(true)}
                  className="group flex items-start gap-2 text-left"
                >
                  <h1 className="text-[20px] font-bold leading-7 tracking-[-0.02em] text-[#141413] group-hover:text-[#0F766E] md:text-[24px] md:leading-[30px]">
                    {selectedMarket.question}
                  </h1>
                  <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] text-[#57534E] transition-colors group-hover:border-[#0F766E] group-hover:text-[#0F766E]">
                    <SlidersHorizontal className="h-4 w-4" />
                  </span>
                </button>
              </div>
            </div>

            {/* Live Telemetry Row */}
            <div className="grid grid-cols-3 gap-2.5 rounded-xl bg-[#FAF9F6] p-3">
              <div>
                <p className="text-[11px] font-medium text-[#8A8680]">Spot YES (P₀)</p>
                <p className="mt-0.5 font-mono text-[20px] font-semibold leading-[26px] tabular-nums text-[#0F766E]">
                  {selectedMarket.spotYes != null ? formatProbPct(selectedMarket.spotYes) : "--%"}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-[#8A8680]">Spot NO (1 − P₀)</p>
                <p className="mt-0.5 font-mono text-[20px] font-semibold leading-[26px] tabular-nums text-[#425F9B]">
                  {selectedMarket.spotNo != null ? formatProbPct(selectedMarket.spotNo) : "--%"}
                </p>
              </div>
              <div className="text-right">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A8680]">
                  <Clock className="h-3 w-3" />
                  Option Expiry
                </p>
                <p className="mt-0.5 font-mono text-[16px] font-semibold leading-[26px] tabular-nums text-[#141413]">
                  {nextOptionExpiry > 0 ? formatCountdown(nextOptionExpiry) : "—"}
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
                <span className="inline-flex items-center gap-1.5 text-[#57534E] min-w-0">
                  <Info className="h-3.5 w-3.5 shrink-0 text-[#425F9B]" />
                  <span className="truncate font-medium text-[#141413]">
                    {selectedMarket.resolutionAuthorityLabel}
                  </span>
                  <span className="hidden text-[#8A8680] sm:inline">
                    · Source: {selectedMarket.resolutionSource}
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
                      className="inline-flex items-center gap-1 font-medium text-[#0F766E] underline"
                    >
                      Market on Solscan <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              ) : null}
            </div>
          </section>

          {/* Desktop Payoff Chart (shown here on lg+, and below Ticket on mobile) */}
          <div className="hidden lg:block">
            <PayoffChart model={payoffPreview} />
          </div>

          {/* Desktop Inline Open Positions */}
          <InlinePositionsPanel />
        </div>

        {/* RIGHT COLUMN (5 cols on Desktop): Sticky Mode Switcher + Active Order Ticket */}
        <aside className="space-y-4 lg:sticky lg:top-[84px] lg:col-span-5">
          <div className="rounded-2xl border border-[#E7E5E0] bg-white p-4 md:p-5 space-y-4">
            {/* B. Mode Switcher (Protected Bet default | 10x Options) */}
            <div
              className="grid grid-cols-2 gap-1 rounded-xl bg-[#F3F2EE] p-1"
              role="tablist"
              aria-label="Trade strategy mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "protected-bet"}
                onClick={() => setMode("protected-bet")}
                className={`flex min-h-[48px] flex-col items-center justify-center rounded-lg px-2 py-1.5 transition-colors ${
                  mode === "protected-bet"
                    ? "bg-white text-[#141413] shadow-2xs"
                    : "text-[#57534E] hover:text-[#141413]"
                }`}
              >
                <span className="inline-flex items-center gap-1 text-[13px] font-semibold">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0F766E]" />
                  Protected Bet
                </span>
                <span className="text-[11px] font-medium text-[#0F766E]">Guaranteed Floor</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mode === "options"}
                onClick={() => setMode("options")}
                className={`flex min-h-[48px] flex-col items-center justify-center rounded-lg px-2 py-1.5 transition-colors ${
                  mode === "options"
                    ? "bg-white text-[#141413] shadow-2xs"
                    : "text-[#57534E] hover:text-[#141413]"
                }`}
              >
                <span className="text-[13px] font-semibold">10x Options</span>
                <span className="text-[11px] font-medium text-[#8A8680]">Calls &amp; Puts</span>
              </button>
            </div>

            {mode === "protected-bet" ? (
              <ProtectedBetTicket market={selectedMarket} onPreviewChange={setPayoffPreview} />
            ) : (
              <OptionsTicket market={selectedMarket} onPreviewChange={setPayoffPreview} />
            )}
          </div>

          {/* Mobile Payoff Chart directly beneath ticket */}
          <div className="lg:hidden">
            <PayoffChart model={payoffPreview} />
          </div>
        </aside>
      </div>

      {/* Market Selector Bottom Sheet / Modal */}
      <MarketSelectorSheet
        open={selectorOpen}
        onClose={() => setSelectorOpen(false)}
        markets={markets}
        selectedMarketId={selectedMarketId}
        onSelect={setSelectedMarketId}
      />
    </div>
  );
}
