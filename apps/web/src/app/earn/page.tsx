"use client";

import { ActiveAsksAndWriters } from "../../components/earn/ActiveAsksAndWriters";
import { UnderwritingTicket } from "../../components/earn/UnderwritingTicket";
import { Badge } from "../../components/ui/Primitives";
import { useApp } from "../../features/capabilities/AppContext";

/**
 * View 2: Earn (/earn) — Direct P2P Underwriting & Collateral.
 * Capability-gated: Vault & Yield UI is strictly omitted when capabilities.canUseYield === false.
 */
export default function EarnPage() {
  const { capabilities } = useApp();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-[24px] font-bold leading-[30px] tracking-[-0.02em] text-[#141413] md:text-[28px] md:leading-[34px]">
              Earn via Direct P2P Underwriting
            </h1>
            <Badge tone="brand">Upfront USDC</Badge>
          </div>
          <p className="max-w-2xl text-[14px] leading-5 text-[#57534E]">
            Write 100% collateralized Covered Calls or Cash-Secured Puts directly onto the Solana
            orderbook. Upfront premium settles immediately on fill — zero fabricated APYs.
          </p>
        </div>
        {capabilities.maxNotionalUsdc != null ? (
          <Badge tone="warning" className="font-mono tabular-nums">
            Mainnet Beta Cap: ${capabilities.maxNotionalUsdc} / tx
          </Badge>
        ) : null}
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
        <section className="rounded-2xl border border-[#E7E5E0] bg-white p-5">
          <h2 className="text-[16px] font-semibold text-[#141413]">Collateral Yield Vault</h2>
        </section>
      ) : null}
    </div>
  );
}
