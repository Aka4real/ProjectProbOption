"use client";

import { ShieldAlert } from "lucide-react";

/**
 * Mandatory Risk Disclosure rendered directly above Execute CTAs
 * (Section 4.1.E of Master_Design_Specification.md).
 */
export function RiskDisclosure() {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-[#B91C1C]/15 bg-[#FEF2F2]/70 px-3.5 py-2.5 text-[12px] leading-4 text-[#57534E]">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
      <p>
        No margin liquidation. Max loss = upfront premium before exercise. Physical exercise creates
        a separate position in the underlying YES token.
      </p>
    </div>
  );
}
