"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, ExternalLink, Layers, Loader2, Sparkles } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import type { MarketView, SeriesView, TxLifecycleState } from "../../features/capabilities/types";
import { solscanTxUrl } from "../../lib/constants";
import { formatCents, formatStrikeCents } from "../../lib/format";
import { Badge } from "../ui/Primitives";

/**
 * Institutional Side-by-Side Probability Option Chain Matrix (`Calls | STRIKE K | Puts`).
 * Clicking any Call or Put leg focuses that exact series in the sticky Order Ticket.
 * When `market.series.length === 0`, provides a 1-click permissionless chain deployment card.
 */
export function OptionChainMatrix({
  market,
  selectedSeriesPda,
  onSelectLeg,
}: {
  market: MarketView;
  selectedSeriesPda?: string | null;
  onSelectLeg: (side: "call" | "put", seriesPda: string) => void;
}) {
  const { network, programExecutable, listMarketWithOptionChain, openMarketSelector } = useApp();
  const [deployLifecycle, setDeployLifecycle] = useState<TxLifecycleState>({
    phase: "idle",
    label: "",
  });

  const rows = useMemo(() => {
    const byStrike = new Map<
      number,
      { strikeBps: number; call?: SeriesView; put?: SeriesView }
    >();
    for (const s of market.series) {
      const existing = byStrike.get(s.strikeBps) ?? { strikeBps: s.strikeBps };
      if (s.side === "call") existing.call = s;
      else existing.put = s;
      byStrike.set(s.strikeBps, existing);
    }
    return [...byStrike.values()].sort((a, b) => a.strikeBps - b.strikeBps);
  }, [market.series]);

  const isDeploying =
    deployLifecycle.phase === "simulating" ||
    deployLifecycle.phase === "awaiting_signature" ||
    deployLifecycle.phase === "confirming";

  if (rows.length === 0) {
    return (
      <section className="editorial-card rounded-2xl p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#0F766E]" />
            <h2 className="text-[15px] font-bold text-[#141413]">
              Probability Option Chain (Unlisted Market)
            </h2>
          </div>
          <Badge tone="warning">0 SERIES ON-CHAIN</Badge>
        </div>

        <p className="text-[13px] leading-5 text-[#57534E]">
          {network === "mainnet" && !programExecutable
            ? "This live Spark $PREDICT Mainnet market is tracked directly from Solana Mainnet. ProbOption's V3.1 program is queued for Mainnet Go/No-Go deployment ($25 Beta cap) — switch to Devnet Sandbox to deploy and trade live option chains right now."
            : "ProbOption's create_series instruction is 100% permissionless. Deploy a full 35¢ / 50¢ / 65¢ Call & Put chain on this $PREDICT market in one click."}
        </p>

        {deployLifecycle.phase !== "idle" ? (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-[12px] ${
              deployLifecycle.phase === "finalized"
                ? "border-[#0F766E]/30 bg-[#F0FDFA] text-[#0F766E]"
                : deployLifecycle.phase === "tx_failed" ||
                    deployLifecycle.phase === "simulation_failed"
                  ? "border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]"
                  : "border-[#E7E5E0] bg-[#FAF9F6] text-[#141413]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                {deployLifecycle.phase === "finalized" ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                {deployLifecycle.label}
              </span>
              {deployLifecycle.signature ? (
                <a
                  href={solscanTxUrl(deployLifecycle.signature, network)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono underline"
                >
                  Solscan <ExternalLink className="h-3 w-3" />
                </a>
              ) : null}
            </div>
            {deployLifecycle.error ? (
              <p className="mt-1 break-words opacity-90">{deployLifecycle.error}</p>
            ) : null}
          </div>
        ) : null}

        {network === "devnet" || programExecutable ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isDeploying}
              onClick={() => {
                void listMarketWithOptionChain({
                  marketPda: market.marketPda,
                  categoryOverride: market.category,
                  strikesBps: [3500, 5000, 6500],
                  seedInitialAsks: true,
                  onLifecycle: setDeployLifecycle,
                }).catch(() => {});
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F766E] px-4 text-[13px] font-semibold text-white transition-colors hover:bg-[#0D5E58] disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {isDeploying ? deployLifecycle.label : "Deploy 35¢ / 50¢ / 65¢ Chain + Initial Asks"}
            </button>

            <button
              type="button"
              onClick={() => openMarketSelector("list")}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E7E5E0] bg-white px-3.5 text-[13px] font-semibold text-[#141413] hover:border-[#0F766E]"
            >
              Customize Strikes
            </button>
          </div>
        ) : null}
      </section>
    );
  }

  const spot = market.spotYes ?? 0.5;
  const spotInsertIndex = rows.findIndex((r) => r.strikeBps / 10_000 >= spot);

  const renderSpotDivider = () => (
    <tr key="live-spot-divider" className="bg-[#FAF9F6]">
      <td colSpan={7} className="px-3 py-1.5">
        <div className="flex items-center gap-2.5">
          <span className="h-[1px] flex-1 bg-[#0F766E]/35" />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#0F766E]/30 bg-white px-2.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-[#0F766E]">
            LIVE SPOT YES {(spot * 100).toFixed(1)}% ({(spot * 100).toFixed(1)}¢)
          </span>
          <span className="h-[1px] flex-1 bg-[#0F766E]/35" />
        </div>
      </td>
    </tr>
  );

  return (
    <section className="editorial-card rounded-2xl p-4 md:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold tracking-[-0.01em] text-[#141413]">
            Live Probability Option Chain
          </h2>
          <p className="text-[12px] text-[#57534E]">
            Tap any Call or Put quote to load into the order ticket · Shaded rows indicate ITM strikes
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge tone="brand" className="font-mono tabular-nums">
            SPOT {(spot * 100).toFixed(1)}¢
          </Badge>
          <Badge tone="muted" className="font-mono tabular-nums">
            {market.series.length} SERIES
          </Badge>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] border-collapse text-[12px]">
          <thead>
            <tr className="border-b border-[#E7E5E0] text-[10.5px] font-semibold uppercase tracking-[0.03em] text-[#8A8680]">
              <th className="py-2 pr-2 text-left text-[#0F766E]">Calls (YES Up)</th>
              <th className="py-2 px-2 text-right">BVN / TP Bid</th>
              <th className="py-2 px-2 text-right">Best Ask</th>
              <th className="py-2 px-3 text-center text-[#141413]">Strike K</th>
              <th className="py-2 px-2 text-left">Best Ask</th>
              <th className="py-2 px-2 text-left">BVN / TP Bid</th>
              <th className="py-2 pl-2 text-right text-[#B91C1C]">Puts (Floor)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E7E5E0]/70 font-mono tabular-nums">
            {rows.flatMap((r, idx) => {
              const k = r.strikeBps / 10_000;
              const isAtm = Math.abs(spot - k) <= 0.08;
              const callItm = k < spot;
              const putItm = k > spot;
              const callAsk = r.call?.bestAskPriceRaw
                ? Number(r.call.bestAskPriceRaw) / 1_000_000
                : null;
              const putAsk = r.put?.bestAskPriceRaw
                ? Number(r.put.bestAskPriceRaw) / 1_000_000
                : null;
              const callDepth = r.call
                ? r.call.asks.reduce((s, a) => s + Number(a.remainingQtyRaw) / 1e6, 0)
                : 0;
              const putDepth = r.put
                ? r.put.asks.reduce((s, a) => s + Number(a.remainingQtyRaw) / 1e6, 0)
                : 0;

              const callSelected = Boolean(r.call && selectedSeriesPda === r.call.seriesPda);
              const putSelected = Boolean(r.put && selectedSeriesPda === r.put.seriesPda);

              const rowEl = (
                <tr key={r.strikeBps} className="group transition-colors hover:bg-[#FAF9F6]/80">
                  {/* Call Delta + Depth */}
                  <td className={`py-2 pr-2 pl-1.5 text-left ${callItm ? "bg-[#F0FDFA]/45" : ""}`}>
                    {r.call ? (
                      <button
                        type="button"
                        onClick={() => onSelectLeg("call", r.call!.seriesPda)}
                        className="flex flex-col items-start text-left"
                      >
                        <span className="text-[11px] font-semibold text-[#141413]">
                          Δ {r.call.greeks ? r.call.greeks.deltaCall.toFixed(2) : "—"}
                          {callItm ? (
                            <span className="ml-1 font-sans text-[9px] font-bold text-[#0F766E]">
                              ITM
                            </span>
                          ) : null}
                        </span>
                        <span className="text-[10px] text-[#8A8680]">
                          {callDepth > 0 ? `${callDepth.toFixed(0)} avail` : "0 avail"}
                        </span>
                      </button>
                    ) : (
                      <span className="text-[#8A8680]">—</span>
                    )}
                  </td>

                  {/* Call BVN Fair + Instant TP Bid */}
                  <td className={`py-2 px-2 text-right ${callItm ? "bg-[#F0FDFA]/45" : ""}`}>
                    <div className="text-[#141413]">
                      {r.call?.bvnFairUsdc != null ? formatCents(r.call.bvnFairUsdc, 1) : "—"}
                    </div>
                    <div className="text-[10px] text-[#8A8680]">
                      {r.call?.earlyTakeProfitBidUsdc != null
                        ? `Bid ${formatCents(r.call.earlyTakeProfitBidUsdc, 1)}`
                        : "—"}
                    </div>
                  </td>

                  {/* Call Best Ask Pill */}
                  <td className={`py-2 px-2 text-right ${callItm ? "bg-[#F0FDFA]/45" : ""}`}>
                    {r.call ? (
                      <button
                        type="button"
                        onClick={() => onSelectLeg("call", r.call!.seriesPda)}
                        className={`inline-flex min-h-[34px] min-w-[66px] items-center justify-center rounded-lg border px-2.5 text-[12px] font-semibold transition-colors ${
                          callSelected
                            ? "border-[#0F766E] bg-[#0F766E] text-white"
                            : "border-[#0F766E]/25 bg-[#F0FDFA] text-[#0F766E] hover:bg-[#0F766E] hover:text-white"
                        }`}
                      >
                        {callAsk != null ? formatCents(callAsk, 1) : "—"}
                      </button>
                    ) : null}
                  </td>

                  {/* Center Strike Pillar */}
                  <td className="py-2 px-3 text-center">
                    <div className="inline-flex flex-col items-center rounded-lg bg-[#F3F2EE] px-2.5 py-1">
                      <span className="text-[13px] font-bold text-[#141413]">
                        {formatStrikeCents(r.strikeBps)}
                      </span>
                      {isAtm ? (
                        <span className="font-sans text-[9px] font-bold uppercase tracking-[0.04em] text-[#0F766E]">
                          ATM
                        </span>
                      ) : null}
                    </div>
                  </td>

                  {/* Put Best Ask Pill */}
                  <td className={`py-2 px-2 text-left ${putItm ? "bg-[#FEF2F2]/40" : ""}`}>
                    {r.put ? (
                      <button
                        type="button"
                        onClick={() => onSelectLeg("put", r.put!.seriesPda)}
                        className={`inline-flex min-h-[34px] min-w-[66px] items-center justify-center rounded-lg border px-2.5 text-[12px] font-semibold transition-colors ${
                          putSelected
                            ? "border-[#B91C1C] bg-[#B91C1C] text-white"
                            : "border-[#B91C1C]/25 bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#B91C1C] hover:text-white"
                        }`}
                      >
                        {putAsk != null ? formatCents(putAsk, 1) : "—"}
                      </button>
                    ) : null}
                  </td>

                  {/* Put BVN Fair + Instant TP Bid */}
                  <td className={`py-2 px-2 text-left ${putItm ? "bg-[#FEF2F2]/40" : ""}`}>
                    <div className="text-[#141413]">
                      {r.put?.bvnFairUsdc != null ? formatCents(r.put.bvnFairUsdc, 1) : "—"}
                    </div>
                    <div className="text-[10px] text-[#8A8680]">
                      {r.put?.earlyTakeProfitBidUsdc != null
                        ? `Bid ${formatCents(r.put.earlyTakeProfitBidUsdc, 1)}`
                        : "—"}
                    </div>
                  </td>

                  {/* Put Delta + Depth */}
                  <td className={`py-2 pl-2 pr-1.5 text-right ${putItm ? "bg-[#FEF2F2]/40" : ""}`}>
                    {r.put ? (
                      <button
                        type="button"
                        onClick={() => onSelectLeg("put", r.put!.seriesPda)}
                        className="ml-auto flex flex-col items-end text-right"
                      >
                        <span className="text-[11px] font-semibold text-[#141413]">
                          {putItm ? (
                            <span className="mr-1 font-sans text-[9px] font-bold text-[#B91C1C]">
                              ITM
                            </span>
                          ) : null}
                          Δ {r.put.greeks ? r.put.greeks.deltaPut.toFixed(2) : "—"}
                        </span>
                        <span className="text-[10px] text-[#8A8680]">
                          {putDepth > 0 ? `${putDepth.toFixed(0)} avail` : "0 avail"}
                        </span>
                      </button>
                    ) : (
                      <span className="text-[#8A8680]">—</span>
                    )}
                  </td>
                </tr>
              );

              if (spotInsertIndex === idx) {
                return [renderSpotDivider(), rowEl];
              }
              return [rowEl];
            })}
            {spotInsertIndex === -1 ? renderSpotDivider() : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
