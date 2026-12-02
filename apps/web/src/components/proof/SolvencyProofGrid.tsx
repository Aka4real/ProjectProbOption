"use client";

import { useMemo } from "react";
import { CheckCircle2, ExternalLink, ShieldCheck, XCircle } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { solscanAccountUrl } from "../../lib/constants";
import { formatRawQty, formatRawUsdc, formatStrikeCents, truncatePubkey } from "../../lib/format";
import { Badge } from "../ui/Primitives";

/**
 * Hero Section of /proof (Section 4.4.1 of Master_Design_Specification.md).
 * NEVER displays a single vague USD percentage. Renders all 4 distinct asset-specific
 * on-chain collateral checks with SOLVENT pills, exact font-mono balances, and Solscan vault links.
 */
export function SolvencyProofGrid() {
  const { network, markets } = useApp();

  const summary = useMemo(() => {
    let callLockedYes = 0n;
    let callRequiredYes = 0n;
    let callAllSolvent = true;

    let putLockedUsdc = 0n;
    let putRequiredUsdc = 0n;
    let putAllSolvent = true;

    let callSettlementUsdc = 0n;
    let callAssignedContracts = 0n;
    let callSettlementSolvent = true;

    let putSettlementYes = 0n;
    let putAssignedContracts = 0n;
    let putSettlementSolvent = true;

    const rows: Array<{
      marketQuestion: string;
      seriesPda: string;
      side: "call" | "put";
      strikeBps: number;
      collateralVault: string;
      settlementVault: string;
      allSolvent: boolean;
      lockedLabel: string;
      requiredLabel: string;
      settlementLabel: string;
    }> = [];

    for (const m of markets) {
      for (const s of m.series) {
        const sol = s.solvency;
        if (!sol) continue;

        if (sol.coveredCalls.applicable) {
          callLockedYes += BigInt(sol.coveredCalls.lockedYes);
          callRequiredYes += BigInt(sol.coveredCalls.requiredYes);
          if (!sol.coveredCalls.solvent) callAllSolvent = false;
        }
        if (sol.cashSecuredPuts.applicable) {
          putLockedUsdc += BigInt(sol.cashSecuredPuts.lockedUsdc);
          putRequiredUsdc += BigInt(sol.cashSecuredPuts.requiredUsdcFloor);
          if (!sol.cashSecuredPuts.solvent) putAllSolvent = false;
        }
        if (sol.assignedCallProceeds.applicable) {
          callSettlementUsdc += BigInt(sol.assignedCallProceeds.settlementUsdc);
          callAssignedContracts += BigInt(s.unsettledAssignedRaw);
          if (!sol.assignedCallProceeds.solvent) callSettlementSolvent = false;
        }
        if (sol.assignedPutProceeds.applicable) {
          putSettlementYes += BigInt(sol.assignedPutProceeds.settlementYes);
          putAssignedContracts += BigInt(s.unsettledAssignedRaw);
          if (!sol.assignedPutProceeds.solvent) putSettlementSolvent = false;
        }

        rows.push({
          marketQuestion: m.question,
          seriesPda: s.seriesPda,
          side: s.side,
          strikeBps: s.strikeBps,
          collateralVault: s.collateralVault,
          settlementVault: s.settlementVault,
          allSolvent: sol.allSolvent,
          lockedLabel:
            s.side === "call"
              ? `${formatRawQty(sol.coveredCalls.lockedYes)} YES`
              : `${formatRawUsdc(sol.cashSecuredPuts.lockedUsdc)} USDC`,
          requiredLabel:
            s.side === "call"
              ? `${formatRawQty(sol.coveredCalls.requiredYes)} YES`
              : `${formatRawUsdc(sol.cashSecuredPuts.requiredUsdcFloor)} USDC`,
          settlementLabel:
            s.side === "call"
              ? `${formatRawUsdc(sol.assignedCallProceeds.settlementUsdc)} USDC`
              : `${formatRawQty(sol.assignedPutProceeds.settlementYes)} YES`,
        });
      }
    }

    return {
      rows,
      checks: [
        {
          id: "covered-calls",
          index: "01",
          title: "Covered Calls",
          invariant: "Locked YES ≥ Outstanding Calls",
          actual: `${formatRawQty(callLockedYes)} YES`,
          required: `${formatRawQty(callRequiredYes)} YES`,
          solvent: callAllSolvent,
        },
        {
          id: "cash-secured-puts",
          index: "02",
          title: "Cash-Secured Puts",
          invariant: "Locked USDC ≥ Outstanding Puts × K",
          actual: `${formatRawUsdc(putLockedUsdc)} USDC`,
          required: `${formatRawUsdc(putRequiredUsdc)} USDC`,
          solvent: putAllSolvent,
        },
        {
          id: "assigned-calls",
          index: "03",
          title: "Assigned Call Proceeds",
          invariant: "Settlement USDC ≥ Assigned Calls × K",
          actual: `${formatRawUsdc(callSettlementUsdc)} USDC`,
          required: `${formatRawQty(callAssignedContracts)} assigned`,
          solvent: callSettlementSolvent,
        },
        {
          id: "assigned-puts",
          index: "04",
          title: "Assigned Put Proceeds",
          invariant: "Settlement YES ≥ Assigned Puts",
          actual: `${formatRawQty(putSettlementYes)} YES`,
          required: `${formatRawQty(putAssignedContracts)} assigned`,
          solvent: putSettlementSolvent,
        },
      ],
    };
  }, [markets]);

  const hasSeries = summary.rows.length > 0;
  const allFourPass = hasSeries && summary.checks.every((c) => c.solvent);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[20px] font-bold tracking-[-0.02em] text-[#141413]">
            4-Check Asset-Specific Collateral Proof
          </h2>
          <p className="text-[13px] text-[#57534E]">
            Verified directly from SPL token vaults on Solana — exact underlying asset parity, never
            a single blended USD ratio.
          </p>
        </div>
        <Badge tone={!hasSeries ? "muted" : allFourPass ? "brand" : "danger"}>
          {!hasSeries ? (
            "LOADING VAULTS..."
          ) : allFourPass ? (
            <>
              <ShieldCheck className="h-3.5 w-3.5" /> ALL 4 CHECKS SOLVENT
            </>
          ) : (
            <>
              <XCircle className="h-3.5 w-3.5" /> CHECK FAILED
            </>
          )}
        </Badge>
      </div>

      {/* 4 Distinct Asset-Specific Solvency Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {summary.checks.map((c) => (
          <div
            key={c.id}
            className="rounded-2xl border border-[#E7E5E0] bg-white p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold text-[#8A8680]">
                CHECK {c.index}
              </span>
              <Badge tone={c.solvent ? "brand" : "danger"}>
                {c.solvent ? (
                  <>
                    <CheckCircle2 className="h-3 w-3" /> SOLVENT
                  </>
                ) : (
                  "ALERT"
                )}
              </Badge>
            </div>

            <div>
              <h3 className="text-[15px] font-semibold text-[#141413]">{c.title}</h3>
              <p className="mt-0.5 font-mono text-[11px] text-[#57534E]">{c.invariant}</p>
            </div>

            <div className="space-y-1 border-t border-[#E7E5E0] pt-2.5 text-[12px]">
              <div className="flex items-center justify-between">
                <span className="text-[#8A8680]">Vault Balance</span>
                <span className="font-mono font-semibold tabular-nums text-[#0F766E]">
                  {c.actual}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#8A8680]">Required</span>
                <span className="font-mono tabular-nums text-[#141413]">{c.required}</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Per-Series Vault Solscan Proof Table */}
      {summary.rows.length > 0 ? (
        <div className="rounded-2xl border border-[#E7E5E0] bg-white p-4 md:p-5">
          <h3 className="text-[14px] font-semibold text-[#141413] mb-3">
            Per-Series On-Chain Vault Addresses
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[#E7E5E0] text-[#8A8680]">
                  <th className="py-2 pr-3 font-medium">Series</th>
                  <th className="py-2 px-3 font-medium">Locked / Required</th>
                  <th className="py-2 px-3 font-medium">Settlement Vault</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 pl-3 text-right font-medium">Solscan Vaults</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E0]/70">
                {summary.rows.map((r) => (
                  <tr key={r.seriesPda}>
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2">
                        <Badge tone={r.side === "call" ? "brand" : "danger"}>
                          {r.side === "call" ? "CALL" : "PUT"} {formatStrikeCents(r.strikeBps)}
                        </Badge>
                        <span className="hidden max-w-[200px] truncate text-[#57534E] md:inline">
                          {r.marketQuestion}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[#141413]">
                      <span className="font-semibold text-[#0F766E]">{r.lockedLabel}</span>
                      <span className="text-[#8A8680]"> / {r.requiredLabel}</span>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[#141413]">
                      {r.settlementLabel}
                    </td>
                    <td className="py-2.5 px-3">
                      <Badge tone={r.allSolvent ? "brand" : "danger"}>
                        {r.allSolvent ? "SOLVENT" : "CHECK"}
                      </Badge>
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      <div className="inline-flex items-center gap-2 font-mono text-[11px]">
                        <a
                          href={solscanAccountUrl(r.collateralVault, network)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 text-[#0F766E] hover:underline"
                        >
                          Collat ({truncatePubkey(r.collateralVault, 3)})
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <a
                          href={solscanAccountUrl(r.settlementVault, network)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 text-[#425F9B] hover:underline"
                        >
                          Settle ({truncatePubkey(r.settlementVault, 3)})
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}
