"use client";

import { ShieldAlert } from "lucide-react";

export function RiskDisclosure() {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-notice-border bg-notice-bg/75 px-3.5 py-2.5 text-[12px] leading-4 text-ink-secondary">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-accent-text" aria-hidden="true" />
      <p>
        No margin liquidation. Your maximum loss is the upfront amount you pay. Exercising an
        option settles into YES shares or USDC.
      </p>
    </div>
  );
}
