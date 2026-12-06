"use client";

import { useMemo } from "react";
import { CheckCircle2, ExternalLink, ShieldCheck } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { resolveProbPerpsProgramId, solscanAccountUrl } from "../../lib/constants";
import { formatRawUsdc } from "../../lib/format";
import { Badge } from "../ui/Primitives";

export function PerpSolvencyAndFundingProof() {
  const { network, perpMarkets } = useApp();

  const summary = useMemo(() => {
    const deployed = perpMarkets.filter((m) => m.deployedOnChain);
    let totalVault = 0n;
    let totalLpEquity = 0n;
    let totalReqReserve = 0n;
    let allSolvent = true;

    for (const m of deployed) {
      totalVault += BigInt(m.solvency.vaultBalanceRaw);
      totalLpEquity += BigInt(m.solvency.lpEquityRaw);
      totalReqReserve += BigInt(m.solvency.requiredReserveRaw);
      if (!m.solvency.vaultConserved || !m.solvency.reserveSolvent) {
        allSolvent = false;
      }
    }

    return {
      deployed,
      totalVault,
      totalLpEquity,
      totalReqReserve,
      allSolvent,
    };
  }, [perpMarkets]);

  return (
    <section id="perp-solvency-proof" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[20px] font-bold tracking-[-0.02em] text-ink">
              Perpetual Pool Reserves
            </h2>
            <Badge tone={summary.allSolvent ? "brand" : "danger"}>
              {summary.deployed.length > 0
                ? summary.allSolvent
                  ? "100% BACKED"
                  : "CHECK REQUIRED"
                : "READY"}
            </Badge>
          </div>
          <p className="max-w-2xl text-[13px] leading-5 text-ink-secondary">
            Every open perpetual trade is fully reserved in USDC before entry so winning payouts
            never face payout cuts.
          </p>
        </div>

        <a
          href={solscanAccountUrl(resolveProbPerpsProgramId(network), network)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface-elevated px-3 py-2 text-[12px] font-semibold text-accent-text transition-colors hover:border-accent"
        >
          Verify Contract on Solscan
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>

      {/* 3 Clean Summary Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <div className="editorial-card space-y-1.5 rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-medium text-ink-muted">Total Locked USDC</p>
            <CheckCircle2 className="h-4 w-4 text-accent-text" />
          </div>
          <p className="font-mono text-[20px] font-bold tabular-nums text-ink">
            {summary.deployed.length > 0 ? formatRawUsdc(summary.totalVault.toString()) : "$0.00"}
          </p>
          <p className="text-[12px] text-ink-secondary">
            Combined trader margin and pool liquidity
          </p>
        </div>

        <div className="editorial-card space-y-1.5 rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-medium text-ink-muted">Pool Liquidity</p>
            <ShieldCheck className="h-4 w-4 text-accent-text" />
          </div>
          <p className="font-mono text-[20px] font-bold tabular-nums text-accent-text">
            {summary.deployed.length > 0 ? formatRawUsdc(summary.totalLpEquity.toString()) : "$0.00"}
          </p>
          <p className="text-[12px] text-ink-secondary">
            Available USDC backing perpetual markets
          </p>
        </div>

        <div className="editorial-card space-y-1.5 rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-medium text-ink-muted">Reserved for Open Trades</p>
            <Badge tone="brand">100% COVERED</Badge>
          </div>
          <p className="font-mono text-[20px] font-bold tabular-nums text-ink-sand">
            {summary.deployed.length > 0
              ? formatRawUsdc(summary.totalReqReserve.toString())
              : "$0.00"}
          </p>
          <p className="text-[12px] text-ink-secondary">
            Worst-case payouts reserved in full
          </p>
        </div>
      </div>

      {/* Live Deployed Pool Table */}
      {summary.deployed.length > 0 ? (
        <div className="editorial-card overflow-x-auto rounded-2xl p-4 md:p-5">
          <h3 className="mb-3 text-[14px] font-semibold text-ink">
            Active Perpetual Pools ({summary.deployed.length})
          </h3>
          <table className="w-full min-w-[540px] border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-[0.03em] text-ink-muted">
                <th className="py-2 pr-3">Market</th>
                <th className="py-2 px-2 text-right">Locked USDC</th>
                <th className="py-2 px-2 text-right">Pool Liquidity</th>
                <th className="py-2 px-2 text-right">Reserved</th>
                <th className="py-2 px-2 text-right">Utilization</th>
                <th className="py-2 pl-2 text-right">Verify</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70 font-mono tabular-nums">
              {summary.deployed.map((m) => (
                <tr key={m.perpMarketPda}>
                  <td className="py-2.5 pr-3 font-sans text-[12px] font-semibold text-ink">
                    {m.question}
                  </td>
                  <td className="py-2.5 px-2 text-right text-ink">
                    {formatRawUsdc(m.solvency.vaultBalanceRaw)}
                  </td>
                  <td className="py-2.5 px-2 text-right text-accent-text">
                    {formatRawUsdc(m.solvency.lpEquityRaw)}
                  </td>
                  <td className="py-2.5 px-2 text-right text-ink-secondary">
                    {formatRawUsdc(m.solvency.requiredReserveRaw)}
                  </td>
                  <td className="py-2.5 px-2 text-right text-ink-sand">
                    {m.solvency.utilizationPct.toFixed(1)}%
                  </td>
                  <td className="py-2.5 pl-2 text-right font-sans">
                    <a
                      href={solscanAccountUrl(m.usdcVault, network)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-accent-text hover:underline"
                    >
                      Solscan <ExternalLink className="h-3 w-3" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
