"use client";

import { Plus } from "lucide-react";
import { ActiveAsksAndWriters } from "../../components/earn/ActiveAsksAndWriters";
import { UnderwritingTicket } from "../../components/earn/UnderwritingTicket";
import { Badge } from "../../components/ui/Primitives";
import { useApp } from "../../features/capabilities/AppContext";

/**
 * View 2: Earn (/earn) — Direct P2P Underwriting & Collateral.
 * Capability-gated: Vault & Yield UI is strictly omitted when capabilities.canUseYield === false.
 */
export default function EarnPage() {
  const { capabilities, openMarketSelector } = useApp();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[24px] font-bold leading-[30px] tracking-[-0.02em] text-[#141413] md:text-[28px] md:leading-[34px]">
              Earn via Direct P2P Underwriting
            </h1>
            <Badge tone="brand">UPFRONT USDC</Badge>
          </div>
          <p className="max-w-2xl text-[14px] leading-5 text-[#57534E]">
            Write 100% collateralized Covered Calls or Cash-Secured Puts directly onto the Solana
            orderbook. Upfront premium settles immediately on fill — zero fabricated APYs.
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

      {/* 3-Step Honest Underwriting Mechanics Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="editorial-card rounded-2xl p-3.5">
          <p className="font-mono text-[11px] font-bold text-[#0F766E]">STEP 01 · LOCK 1:1</p>
          <p className="mt-1 text-[13px] font-bold text-[#141413]">
            Physical SPL Collateral Only
          </p>
          <p className="mt-0.5 text-[12px] text-[#57534E]">
            Calls lock YES tokens (1-tx swap + ask); Puts lock Strike × Qty USDC. Zero leverage or margin calls.
          </p>
        </div>
        <div className="editorial-card rounded-2xl p-3.5">
          <p className="font-mono text-[11px] font-bold text-[#0F766E]">STEP 02 · COLLECT INSTANTLY</p>
          <p className="mt-1 text-[13px] font-bold text-[#141413]">
            Direct Wallet-to-Wallet Premium
          </p>
          <p className="mt-0.5 text-[12px] text-[#57534E]">
            When a trader buys your ask, USDC premium routes directly to your wallet ATA in the same transaction.
          </p>
        </div>
        <div className="editorial-card rounded-2xl p-3.5">
          <p className="font-mono text-[11px] font-bold text-[#0F766E]">STEP 03 · UNPAUSABLE EXIT</p>
          <p className="mt-1 text-[13px] font-bold text-[#141413]">
            Cancel Unfilled or Settle Expired
          </p>
          <p className="mt-0.5 text-[12px] text-[#57534E]">
            Cancel unfilled asks anytime, or claim physical settlement proceeds after assignment or expiry.
          </p>
        </div>
      </div>

      {/* Mobile: Single-column stack · Tablet/Desktop: 2-column split */}
      <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-12">
        <div className="md:col-span-6">
          <UnderwritingTicket />
        </div>
        <div className="md:col-span-6">
          <ActiveAsksAndWriters />
        </div>
      </div>

      {/* Section 4.3.C: Capability-Gated Yield Vault (strictly omitted when canUseYield === false) */}
      {capabilities.canUseYield ? (
        <section className="editorial-card rounded-2xl p-5">
          <h2 className="text-[16px] font-semibold text-[#141413]">Collateral Yield Vault</h2>
        </section>
      ) : null}
    </div>
  );
}
