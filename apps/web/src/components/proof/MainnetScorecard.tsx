"use client";

import { useState } from "react";
import { ExternalLink, ShieldAlert } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { solscanTxUrl } from "../../lib/constants";
import { formatRawUsdc, formatRelativeTime, truncatePubkey } from "../../lib/format";
import { Badge } from "../ui/Primitives";

type SegmentKey = "external_organic" | "incentivized" | "team_test";

const SEGMENT_TABS: Array<{ key: SegmentKey; label: string }> = [
  { key: "external_organic", label: "External Organic" },
  { key: "incentivized", label: "Incentivized" },
  { key: "team_test", label: "Team / Test" },
];

/**
 * Segmented Live Mainnet $PREDICT Scorecard (Section 4.4.2 of Master_Design_Specification.md).
 * Devnet sandbox & shock trades are strictly excluded from all Mainnet metrics.
 */
export function MainnetScorecard() {
  const { mainnetScorecard } = useApp();
  const [segment, setSegment] = useState<SegmentKey>("external_organic");

  const stats = mainnetScorecard.segments[segment];
  const filteredTxs = mainnetScorecard.recentMainnetTxs.filter((tx) => tx.segment === segment);

  return (
    <section className="rounded-2xl border border-[#E7E5E0] bg-white p-4 md:p-6 space-y-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[20px] font-bold tracking-[-0.02em] text-[#141413]">
              Live Mainnet $PREDICT Scorecard
            </h2>
            <Badge tone="brand">MAINNET ONLY</Badge>
          </div>
          <p className="mt-1 inline-flex items-center gap-1.5 text-[12px] font-medium text-[#B45309]">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            Devnet sandbox &amp; shock trades are strictly excluded from all Mainnet metrics.
          </p>
        </div>

        {/* Segment Tabs */}
        <div
          className="inline-flex rounded-xl bg-[#F3F2EE] p-1"
          role="tablist"
          aria-label="Mainnet traction segments"
        >
          {SEGMENT_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={segment === t.key}
              onClick={() => setSegment(t.key)}
              className={`min-h-[38px] rounded-lg px-3 text-[12px] font-semibold transition-colors ${
                segment === t.key
                  ? "bg-white text-[#141413] shadow-2xs"
                  : "text-[#57534E] hover:text-[#141413]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* 4 KPI Cards (2x2 Mobile, 4-col Desktop) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-4">
          <p className="text-[12px] font-medium text-[#57534E]">Unique Mainnet Wallets</p>
          <p className="mt-1.5 font-mono text-[24px] font-bold leading-[30px] tabular-nums text-[#141413]">
            {stats.uniqueWallets.toLocaleString("en-US")}
          </p>
        </div>

        <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-4">
          <p className="text-[12px] font-medium text-[#57534E]">Real $PREDICT Swaps</p>
          <p className="mt-1.5 font-mono text-[24px] font-bold leading-[30px] tabular-nums text-[#0F766E]">
            {stats.realPmAmmSwaps.toLocaleString("en-US")}
          </p>
        </div>

        <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-4">
          <p className="text-[12px] font-medium text-[#57534E]">pm-AMM Volume (USDC)</p>
          <p className="mt-1.5 font-mono text-[24px] font-bold leading-[30px] tabular-nums text-[#141413]">
            {formatRawUsdc(stats.pmAmmVolumeUsdcRaw)}
          </p>
        </div>

        <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-4">
          <p className="text-[12px] font-medium text-[#57534E]">2% pm-AMM Fees Generated</p>
          <p className="mt-1.5 font-mono text-[24px] font-bold leading-[30px] tabular-nums text-[#0F766E]">
            {formatRawUsdc(stats.pmAmmFeesUsdcRaw)}
          </p>
        </div>
      </div>

      {/* Verifiable Mainnet Signatures Table */}
      <div className="space-y-2">
        <h3 className="text-[13px] font-semibold text-[#141413]">
          Verified Mainnet Transactions ({SEGMENT_TABS.find((t) => t.key === segment)?.label})
        </h3>
        {filteredTxs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E7E5E0] bg-[#FAF9F6] p-4 text-[12px] text-[#57534E]">
            0 confirmed Mainnet transactions in this segment so far. Every Mainnet trade recorded on
            Solana will appear here with its verifiable Solscan signature — zero fabricated metrics.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[#E7E5E0] text-[#8A8680]">
                  <th className="py-2 pr-3 font-medium">Action</th>
                  <th className="py-2 px-3 font-medium">Wallet</th>
                  <th className="py-2 px-3 font-medium">pm-AMM Volume</th>
                  <th className="py-2 px-3 font-medium">2% Fee</th>
                  <th className="py-2 pl-3 text-right font-medium">Proof</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E0]/70">
                {filteredTxs.map((tx) => (
                  <tr key={tx.signature}>
                    <td className="py-2 pr-3 font-medium text-[#141413]">
                      {tx.txType}
                      <span className="ml-2 font-mono text-[11px] text-[#8A8680]">
                        {formatRelativeTime(tx.blockTime)}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-[#57534E]">
                      {truncatePubkey(tx.wallet, 4)}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-[#141413]">
                      {formatRawUsdc(tx.pmAmmVolumeUsdcRaw)}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-[#0F766E]">
                      {formatRawUsdc(tx.pmAmmFeeUsdcRaw)}
                    </td>
                    <td className="py-2 pl-3 text-right">
                      <a
                        href={solscanTxUrl(tx.signature, "mainnet")}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[#0F766E] hover:underline"
                      >
                        Solscan <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
