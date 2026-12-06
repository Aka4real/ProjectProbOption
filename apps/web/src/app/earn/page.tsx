"use client";

import { useState } from "react";
import { Flame, Plus, ShieldCheck } from "lucide-react";
import { ActiveAsksAndWriters } from "../../components/earn/ActiveAsksAndWriters";
import { PerpLpPoolPanel } from "../../components/earn/PerpLpPoolPanel";
import { UnderwritingTicket } from "../../components/earn/UnderwritingTicket";
import { Badge } from "../../components/ui/Primitives";
import { useApp } from "../../features/capabilities/AppContext";

/**
 * View 2: Earn (/earn) — Direct P2P Options Underwriting & Event Perp LP Pools (pLP).
 * Capability-gated: Yield vault UI strictly omitted when capabilities.canUseYield === false.
 */
export default function EarnPage() {
  const { capabilities, openMarketSelector } = useApp();
  const [earnTab, setEarnTab] = useState<"options" | "plp">("options");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[24px] font-bold leading-[30px] tracking-[-0.02em] text-[#141413] md:text-[28px] md:leading-[34px]">
              Earn via Direct Underwriting &amp; Perp LP Pools
            </h1>
            <Badge tone="brand">UPFRONT USDC · ZERO FAKE APY</Badge>
          </div>
          <p className="max-w-2xl text-[14px] leading-5 text-[#57534E]">
            Write 100% collateralized Covered Calls &amp; Cash-Secured Puts directly onto the Solana
            orderbook, or supply USDC to Event Perp <span className="font-mono">pLP</span> vaults to
            earn real BVN jump-risk spreads and Gaussian funding skew.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {capabilities.maxNotionalUsdc != null ? (
            <Badge tone="warning" className="font-mono tabular-nums">
              Mainnet Beta Cap: ${capabilities.maxNotionalUsdc} / tx
            </Badge>
          ) : null}
          <button
            type="button"
            onClick={() => openMarketSelector("list")}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 text-[12px] font-semibold text-white transition-colors hover:bg-[#0D5E58]"
          >
            <Plus className="h-3.5 w-3.5" />
            List &amp; Underwrite New Market
          </button>
        </div>
      </div>

      {/* Mode Switcher: Options P2P Underwriting vs Event Perp LP Pools (pLP) */}
      <div
        className="editorial-well inline-grid w-full max-w-lg grid-cols-2 gap-1 rounded-xl p-1"
        role="tablist"
        aria-label="Earn venue selector"
      >
        <button
          id="earn-tab-options"
          type="button"
          role="tab"
          aria-selected={earnTab === "options"}
          onClick={() => setEarnTab("options")}
          className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-bold transition-all ${
            earnTab === "options"
              ? "bg-white text-[#141413] shadow-2xs"
              : "text-[#57534E] hover:text-[#141413]"
          }`}
        >
          <ShieldCheck className="h-4 w-4 text-[#0F766E]" />
          Options Underwriting (P2P)
        </button>
        <button
          id="earn-tab-plp"
          type="button"
          role="tab"
          aria-selected={earnTab === "plp"}
          onClick={() => setEarnTab("plp")}
          className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-bold transition-all ${
            earnTab === "plp"
              ? "bg-white text-[#141413] shadow-2xs"
              : "text-[#57534E] hover:text-[#141413]"
          }`}
        >
          <Flame className="h-4 w-4 text-[#0F766E]" />
          Event Perp LP Pools (pLP)
        </button>
      </div>

      {earnTab === "options" ? (
        <>
          {/* 3-Step Honest Underwriting Mechanics Strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="editorial-card rounded-2xl p-3.5">
              <p className="font-mono text-[11px] font-bold text-[#0F766E]">STEP 01 · LOCK 1:1</p>
              <p className="mt-1 text-[13px] font-bold text-[#141413]">
                Physical SPL Collateral Only
              </p>
              <p className="mt-0.5 text-[12px] text-[#57534E]">
                Calls lock YES tokens (1-tx swap + ask); Puts lock Strike × Qty USDC. Zero leverage
                or margin calls.
              </p>
            </div>
            <div className="editorial-card rounded-2xl p-3.5">
              <p className="font-mono text-[11px] font-bold text-[#0F766E]">
                STEP 02 · COLLECT INSTANTLY
              </p>
              <p className="mt-1 text-[13px] font-bold text-[#141413]">
                Direct Wallet-to-Wallet Premium
              </p>
              <p className="mt-0.5 text-[12px] text-[#57534E]">
                When a trader buys your ask, USDC premium routes directly to your wallet ATA in the
                same transaction.
              </p>
            </div>
            <div className="editorial-card rounded-2xl p-3.5">
              <p className="font-mono text-[11px] font-bold text-[#0F766E]">
                STEP 03 · UNPAUSABLE EXIT
              </p>
              <p className="mt-1 text-[13px] font-bold text-[#141413]">
                Cancel Unfilled or Settle Expired
              </p>
              <p className="mt-0.5 text-[12px] text-[#57534E]">
                Cancel unfilled asks anytime, or claim physical settlement proceeds after assignment
                or expiry.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-12">
            <div className="md:col-span-6">
              <UnderwritingTicket />
            </div>
            <div className="md:col-span-6">
              <ActiveAsksAndWriters />
            </div>
          </div>
        </>
      ) : (
        <PerpLpPoolPanel />
      )}

      {capabilities.canUseYield ? (
        <section className="editorial-card rounded-2xl p-5">
          <h2 className="text-[16px] font-semibold text-[#141413]">Collateral Yield Vault</h2>
        </section>
      ) : null}
    </div>
  );
}
