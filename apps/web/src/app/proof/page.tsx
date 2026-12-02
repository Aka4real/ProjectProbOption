"use client";

import { BvnComparisonChart } from "../../components/proof/BvnComparisonChart";
import { MainnetScorecard } from "../../components/proof/MainnetScorecard";
import { SolvencyProofGrid } from "../../components/proof/SolvencyProofGrid";
import { Badge } from "../../components/ui/Primitives";
import { useApp } from "../../features/capabilities/AppContext";

/**
 * View 3: Proof & Traction (/proof) — Scannable in 15 seconds on mobile or desktop.
 */
export default function ProofPage() {
  const { network } = useApp();

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-[24px] font-bold leading-[30px] tracking-[-0.02em] text-[#141413] md:text-[28px] md:leading-[34px]">
              On-Chain Proof &amp; Traction
            </h1>
            <Badge tone={network === "mainnet" ? "brand" : "warning"}>
              {network === "mainnet" ? "MAINNET BETA" : "DEVNET SANDBOX"}
            </Badge>
          </div>
          <p className="max-w-2xl text-[14px] leading-5 text-[#57534E]">
            Radical mathematical honesty: inspect live SPL collateral vaults, strictly segmented
            Mainnet $PREDICT traction, and bounded BVN pricing proofs.
          </p>
        </div>
      </div>

      <SolvencyProofGrid />
      <MainnetScorecard />
      <BvnComparisonChart />
    </div>
  );
}
