"use client";

import { ExternalLink } from "lucide-react";
import { BvnComparisonChart } from "../../components/proof/BvnComparisonChart";
import { MainnetScorecard } from "../../components/proof/MainnetScorecard";
import { MultiVenueArchitecture } from "../../components/proof/MultiVenueArchitecture";
import { PerpSolvencyAndFundingProof } from "../../components/proof/PerpSolvencyAndFundingProof";
import { SolvencyProofGrid } from "../../components/proof/SolvencyProofGrid";
import { Badge } from "../../components/ui/Primitives";
import { useApp } from "../../features/capabilities/AppContext";
import {
  PM_AMM_PROGRAM_ID_STR,
  PROB_OPTION_PROGRAM_ID_STR,
  PROB_PERPS_PROGRAM_ID_STR,
  solscanAccountUrl,
} from "../../lib/constants";
import { truncatePubkey } from "../../lib/format";

/**
 * View 3: Proof & Traction (/proof) — Scannable in 15 seconds on mobile or desktop.
 */
export default function ProofPage() {
  const { network, markets } = useApp();
  const totalSeries = markets.reduce((sum, m) => sum + m.series.length, 0);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[24px] font-bold leading-[30px] tracking-[-0.02em] text-[#141413] md:text-[28px] md:leading-[34px]">
              On-Chain Proof, Perps Solvency &amp; Traction
            </h1>
            <Badge tone={network === "mainnet" ? "brand" : "warning"}>
              {network === "mainnet" ? "MAINNET BETA · $25 CAP" : "DEVNET SANDBOX"}
            </Badge>
          </div>
          <p className="max-w-2xl text-[14px] leading-5 text-[#57534E]">
            Radical mathematical honesty: inspect live SPL collateral vaults for both Options and
            Resolution-Aware Event Perps, multi-venue outcome adapters, segmented Mainnet $PREDICT
            traction, and bounded BVN + Gaussian-score proofs.
          </p>
        </div>

        {/* Live Protocol Verification Strip */}
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
          <a
            href={solscanAccountUrl(PROB_OPTION_PROGRAM_ID_STR, network)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-xl border border-[#E7E5E0] bg-white px-3 py-2 font-semibold text-[#0F766E] hover:border-[#0F766E]"
          >
            prob_option ({truncatePubkey(PROB_OPTION_PROGRAM_ID_STR, 4)}){" "}
            <ExternalLink className="h-3 w-3" />
          </a>
          <a
            href={solscanAccountUrl(PROB_PERPS_PROGRAM_ID_STR, network)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-xl border border-[#E7E5E0] bg-white px-3 py-2 font-semibold text-[#0F766E] hover:border-[#0F766E]"
          >
            prob_perps ({truncatePubkey(PROB_PERPS_PROGRAM_ID_STR, 4)}){" "}
            <ExternalLink className="h-3 w-3" />
          </a>
          <a
            href={solscanAccountUrl(PM_AMM_PROGRAM_ID_STR, network)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-xl border border-[#E7E5E0] bg-white px-3 py-2 font-semibold text-[#425F9B] hover:border-[#425F9B]"
          >
            $PREDICT ({truncatePubkey(PM_AMM_PROGRAM_ID_STR, 4)}){" "}
            <ExternalLink className="h-3 w-3" />
          </a>
          <span className="rounded-xl border border-[#E7E5E0] bg-white px-3 py-2 font-semibold text-[#141413]">
            {markets.length} Markets · {totalSeries} Series
          </span>
        </div>
      </div>

      <SolvencyProofGrid />
      <PerpSolvencyAndFundingProof />
      <MultiVenueArchitecture />
      <MainnetScorecard />
      <BvnComparisonChart />
    </div>
  );
}
