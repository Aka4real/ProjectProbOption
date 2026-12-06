"use client";

import { useMemo } from "react";
import { CheckCircle2, ExternalLink, ShieldCheck, XCircle } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { solscanAccountUrl } from "../../lib/constants";
import { formatRawQty, formatRawUsdc, formatStrikeCents } from "../../lib/format";
import { Badge } from "../ui/Primitives";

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
          title: "Call Reserves",
          subtitle: "YES shares locked to cover all open Calls",
          actual: `${formatRawQty(callLockedYes)} YES`,
          required: `${formatRawQty(callRequiredYes)} YES`,
          solvent: callAllSolvent,
        },
        {
          id: "cash-secured-puts",
          title: "Put Reserves",
          subtitle: "USDC locked to guarantee all Put floors",
          actual: `${formatRawUsdc(putLockedUsdc)} USDC`,
          required: `${formatRawUsdc(putRequiredUsdc)} USDC`,
          solvent: putAllSolvent,
        },
        {
          id: "assigned-calls",
          title: "Call Settlement Ready",
          subtitle: "USDC ready for Call sellers to claim",
          actual: `${formatRawUsdc(callSettlementUsdc)} USDC`,
          required: `${formatRawQty(callAssignedContracts)} exercised`,
          solvent: callSettlementSolvent,
        },
        {
          id: "assigned-puts",
          title: "Put Settlement Ready",
          subtitle: "YES shares ready for Put sellers to claim",
          actual: `${formatRawQty(putSettlementYes)} YES`,
          required: `${formatRawQty(putAssignedContracts)} exercised`,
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
            Options Reserves
          </h2>
          <p className="text-[13px] text-[#57534E]">
            Live balances held on Solana backing every active Call and Put option.
          </p>
        </div>
        <Badge tone={!hasSeries ? "muted" : allFourPass ? "brand" : "danger"}>
          {!hasSeries ? (
            "LOADING RESERVES..."
          ) : allFourPass ? (
            <>
              <ShieldCheck className="h-3.5 w-3.5" /> 100% BACKED
            </>
          ) : (
            <>
              <XCircle className="h-3.5 w-3.5" /> ATTENTION NEEDED
            </>
          )}
        </Badge>
      </div>

      {/* 4 Clean Reserve Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {summary.checks.map((c) => (
          <div
            key={c.id}
            className="editorial-card rounded-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[14px] font-semibold text-[#141413]">{c.title}</h3>
              <Badge tone={c.solvent ? "brand" : "danger"}>
                {c.solvent ? (
                  <>
                    <CheckCircle2 className="h-3 w-3" /> BACKED
                  </>
                ) : (
                  "ALERT"
                )}
              </Badge>
            </div>

            <p className="text-[12px] leading-4 text-[#57534E]">{c.subtitle}</p>

            <div className="space-y-1 border-t border-[#E7E5E0] pt-2.5 text-[12px]">
              <div className="flex items-center justify-between">
                <span className="text-[#8A8680]">Locked</span>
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

      {/* Per-Option Reserve Accounts Table */}
      {summary.rows.length > 0 ? (
        <div className="editorial-card rounded-2xl p-4 md:p-5">
          <h3 className="text-[14px] font-semibold text-[#141413] mb-3">
            Reserve Balances by Option
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[#E7E5E0] text-[#8A8680]">
                  <th className="py-2 pr-3 font-medium">Option</th>
                  <th className="py-2 px-3 font-medium">Locked / Required</th>
                  <th className="py-2 px-3 font-medium">Ready to Claim</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 pl-3 text-right font-medium">Verify</th>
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
                        {r.allSolvent ? "BACKED" : "CHECK"}
                      </Badge>
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      <a
                        href={solscanAccountUrl(r.collateralVault, network)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[#0F766E] hover:underline"
                      >
                        Solscan
                        <ExternalLink className="h-3 w-3" />
                      </a>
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
