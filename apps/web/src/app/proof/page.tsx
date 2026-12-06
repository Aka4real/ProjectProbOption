"use client";

import { ExternalLink, Lock, ShieldCheck, Wallet } from "lucide-react";
import { PerpSolvencyAndFundingProof } from "../../components/proof/PerpSolvencyAndFundingProof";
import { SolvencyProofGrid } from "../../components/proof/SolvencyProofGrid";
import { Badge } from "../../components/ui/Primitives";
import { useApp } from "../../features/capabilities/AppContext";
import {
  GITHUB_REPO_URL,
  resolveProbOptionProgramId,
  resolveProbPerpsProgramId,
  solscanAccountUrl,
} from "../../lib/constants";

export default function ProofPage() {
  const { network, markets } = useApp();
  const totalSeries = markets.reduce((sum, m) => sum + m.series.length, 0);
  const optionsProgramId = resolveProbOptionProgramId(network);
  const perpsProgramId = resolveProbPerpsProgramId(network);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-serif text-[32px] leading-[1.08] tracking-[-0.015em] text-ink md:text-[38px]">
              Reserves &amp; <span className="italic text-ink-sand">Security</span>
            </h1>
            <Badge tone={network === "mainnet" ? "brand" : "warning"}>
              {network === "mainnet" ? "MAINNET" : "TESTNET"}
            </Badge>
          </div>
          <p className="max-w-2xl text-[14px] leading-5 text-ink-secondary">
            Every option and perpetual payout is backed 1:1 by reserves held on Solana. Verify live
            balances and contracts directly on Solscan at any time.
          </p>
        </div>

        {/* Clean Verification Links */}
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <a
            href={solscanAccountUrl(optionsProgramId, network)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 py-2 font-semibold text-accent-text transition-colors hover:border-accent"
          >
            Options Contract
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <a
            href={solscanAccountUrl(perpsProgramId, network)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 py-2 font-semibold text-accent-text transition-colors hover:border-accent"
          >
            Perpetuals Contract
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <span className="rounded-xl border border-border bg-surface px-3 py-2 font-mono text-[11.5px] font-semibold tabular-nums text-ink-sand">
            {markets.length} Markets · {totalSeries} Options
          </span>
        </div>
      </div>

      <SolvencyProofGrid />
      <PerpSolvencyAndFundingProof />

      {/* Consumer Safety & Risk Disclosures */}
      <section id="disclosures" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[20px] font-bold tracking-[-0.02em] text-ink">
              Safety &amp; Risk Notice
            </h2>
            <p className="text-[13px] text-ink-secondary">
              How your funds are protected and what to keep in mind before trading.
            </p>
          </div>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 py-2 text-[12px] font-semibold text-ink transition-colors hover:border-accent hover:text-accent-text"
          >
            View Open-Source Code
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          <div className="editorial-card space-y-2 rounded-2xl p-4">
            <div className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
              <Wallet className="h-4 w-4" />
            </div>
            <h3 className="text-[15px] font-semibold text-ink">Non-Custodial</h3>
            <p className="text-[13px] leading-5 text-ink-secondary">
              Your funds remain in your own wallet or locked in transparent on-chain reserve
              accounts. ProbOption cannot withdraw user collateral.
            </p>
          </div>

          <div className="editorial-card space-y-2 rounded-2xl p-4">
            <div className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
              <Lock className="h-4 w-4" />
            </div>
            <h3 className="text-[15px] font-semibold text-ink">Always Open to Exit</h3>
            <p className="text-[13px] leading-5 text-ink-secondary">
              Closing open positions, exercising options, cancelling offers, and withdrawing
              available liquidity remain accessible at all times.
            </p>
          </div>

          <div className="editorial-card space-y-2 rounded-2xl p-4">
            <div className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <h3 className="text-[15px] font-semibold text-ink">Defined Risk</h3>
            <p className="text-[13px] leading-5 text-ink-secondary">
              Options and protected bets cap your maximum loss at what you pay upfront. Perpetuals
              use isolated margin with a $25 per-trade limit on Mainnet.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
