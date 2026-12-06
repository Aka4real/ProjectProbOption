"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, ExternalLink, Layers, Loader2, Sparkles } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import type { MarketView, SeriesView, TxLifecycleState } from "../../features/capabilities/types";
import { solscanTxUrl } from "../../lib/constants";
import { formatCents, formatStrikeCents } from "../../lib/format";
import { Badge } from "../ui/Primitives";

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
      <section className="editorial-card space-y-3.5 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-accent-text" />
            <h2 className="text-[15px] font-bold text-ink">Option Chain</h2>
          </div>
          <Badge tone="warning">NOT ACTIVE YET</Badge>
        </div>

        <p className="text-[13px] leading-5 text-ink-secondary">
          {network === "mainnet" && !programExecutable
            ? "Options on Mainnet are opening soon. Switch to Testnet to try live Call & Put chains with free play funds."
            : "Enable 35¢ / 50¢ / 65¢ Call and Put options on this market in one click."}
        </p>

        {deployLifecycle.phase !== "idle" ? (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-[12px] ${
              deployLifecycle.phase === "finalized"
                ? "border-call-border bg-call-soft text-call"
                : deployLifecycle.phase === "tx_failed" ||
                    deployLifecycle.phase === "simulation_failed"
                  ? "border-put-border bg-put-soft text-put"
                  : "border-border bg-surface-muted text-ink"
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
              className="btn-electric inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-[13px] font-semibold disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {isDeploying ? deployLifecycle.label : "Enable 35¢ / 50¢ / 65¢ Options"}
            </button>

            <button
              type="button"
              onClick={() => openMarketSelector("list")}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3.5 text-[13px] font-semibold text-ink hover:border-accent"
            >
              Choose Strikes
            </button>
          </div>
        ) : null}
      </section>
    );
  }

  const spot = market.spotYes;
  const spotInsertIndex = spot != null ? rows.findIndex((r) => r.strikeBps / 10_000 >= spot) : -2;

  const renderSpotDivider = () =>
    spot != null ? (
      <tr key="live-spot-divider" className="bg-surface-muted/60">
        <td colSpan={7} className="px-3 py-1.5">
          <div className="flex items-center gap-2.5">
            <span className="h-[1px] flex-1 bg-accent/40" />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-border bg-surface-elevated px-2.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-accent-text">
              CURRENT YES {(spot * 100).toFixed(1)}¢
            </span>
            <span className="h-[1px] flex-1 bg-accent/40" />
          </div>
        </td>
      </tr>
    ) : null;

  return (
    <section className="editorial-card space-y-3 rounded-2xl p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold tracking-[-0.01em] text-ink">
            Option Chain
          </h2>
          <p className="text-[12px] text-ink-secondary">
            Tap any Call or Put price to trade · Shaded strikes are currently in the money
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge tone="brand" className="font-mono tabular-nums">
            YES {spot != null ? `${(spot * 100).toFixed(1)}¢` : "—"}
          </Badge>
          <Badge tone="muted" className="font-mono tabular-nums">
            {market.series.length} OPTIONS
          </Badge>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] border-collapse text-[12px]">
          <thead>
            <tr className="border-b border-border text-[10.5px] font-semibold uppercase tracking-[0.03em] text-ink-muted">
              <th className="py-2 pr-2 text-left text-call">Calls (YES Up)</th>
              <th className="py-2 px-2 text-right">Est. / Sell</th>
              <th className="py-2 px-2 text-right">Buy Price</th>
              <th className="py-2 px-3 text-center text-ink-sand">Strike</th>
              <th className="py-2 px-2 text-left">Buy Price</th>
              <th className="py-2 px-2 text-left">Est. / Sell</th>
              <th className="py-2 pl-2 text-right text-put">Puts (Floor)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70 font-mono tabular-nums">
            {rows.flatMap((r, idx) => {
              const k = r.strikeBps / 10_000;
              const isAtm = spot != null && Math.abs(spot - k) <= 0.08;
              const callItm = spot != null && k < spot;
              const putItm = spot != null && k > spot;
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
                <tr key={r.strikeBps} className="group transition-colors hover:bg-surface-elevated/70">
                  {/* Call Status + Available */}
                  <td className={`py-2 pr-2 pl-1.5 text-left ${callItm ? "bg-call-soft/45" : ""}`}>
                    {r.call ? (
                      <button
                        type="button"
                        onClick={() => onSelectLeg("call", r.call!.seriesPda)}
                        className="flex flex-col items-start text-left"
                      >
                        <span className="font-sans text-[11px] font-semibold">
                          {callItm ? (
                            <span className="text-call">In the Money</span>
                          ) : (
                            <span className="text-ink-secondary">Max {formatCents(1 - k, 0)}</span>
                          )}
                        </span>
                        <span className="text-[10px] text-ink-muted">
                          {callDepth > 0 ? `${callDepth.toFixed(0)} avail` : "0 avail"}
                        </span>
                      </button>
                    ) : (
                      <span className="text-ink-muted">—</span>
                    )}
                  </td>

                  {/* Call Est. Value + Early Sell */}
                  <td className={`py-2 px-2 text-right ${callItm ? "bg-call-soft/45" : ""}`}>
                    <div className="text-ink">
                      {r.call?.bvnFairUsdc != null ? formatCents(r.call.bvnFairUsdc, 1) : "—"}
                    </div>
                    <div className="text-[10px] text-ink-muted">
                      {r.call?.earlyTakeProfitBidUsdc != null
                        ? `Sell ${formatCents(r.call.earlyTakeProfitBidUsdc, 1)}`
                        : "—"}
                    </div>
                  </td>

                  {/* Call Buy Price Pill (Distinct Emerald) */}
                  <td className={`py-2 px-2 text-right ${callItm ? "bg-call-soft/45" : ""}`}>
                    {r.call ? (
                      <button
                        type="button"
                        onClick={() => onSelectLeg("call", r.call!.seriesPda)}
                        className={`inline-flex min-h-[34px] min-w-[66px] items-center justify-center rounded-lg border px-2.5 text-[12px] font-semibold transition-colors ${
                          callSelected
                            ? "border-call bg-call text-white"
                            : "border-call-border bg-call-soft text-call hover:bg-call hover:text-white"
                        }`}
                      >
                        {callAsk != null ? formatCents(callAsk, 1) : "—"}
                      </button>
                    ) : null}
                  </td>

                  {/* Center Strike Pillar (Sand/Charcoal spine) */}
                  <td className="py-2 px-3 text-center">
                    <div className="inline-flex flex-col items-center rounded-lg border border-border bg-surface-muted px-2.5 py-1">
                      <span className="text-[13px] font-bold text-ink-sand">
                        {formatStrikeCents(r.strikeBps)}
                      </span>
                      {isAtm ? (
                        <span className="font-sans text-[9px] font-bold uppercase tracking-[0.04em] text-accent-text">
                          NEAR
                        </span>
                      ) : null}
                    </div>
                  </td>

                  {/* Put Buy Price Pill (Distinct Crimson) */}
                  <td className={`py-2 px-2 text-left ${putItm ? "bg-put-soft/45" : ""}`}>
                    {r.put ? (
                      <button
                        type="button"
                        onClick={() => onSelectLeg("put", r.put!.seriesPda)}
                        className={`inline-flex min-h-[34px] min-w-[66px] items-center justify-center rounded-lg border px-2.5 text-[12px] font-semibold transition-colors ${
                          putSelected
                            ? "border-put bg-put text-white"
                            : "border-put-border bg-put-soft text-put hover:bg-put hover:text-white"
                        }`}
                      >
                        {putAsk != null ? formatCents(putAsk, 1) : "—"}
                      </button>
                    ) : null}
                  </td>

                  {/* Put Est. Value + Early Sell */}
                  <td className={`py-2 px-2 text-left ${putItm ? "bg-put-soft/45" : ""}`}>
                    <div className="text-ink">
                      {r.put?.bvnFairUsdc != null ? formatCents(r.put.bvnFairUsdc, 1) : "—"}
                    </div>
                    <div className="text-[10px] text-ink-muted">
                      {r.put?.earlyTakeProfitBidUsdc != null
                        ? `Sell ${formatCents(r.put.earlyTakeProfitBidUsdc, 1)}`
                        : "—"}
                    </div>
                  </td>

                  {/* Put Status + Available */}
                  <td className={`py-2 pl-2 pr-1.5 text-right ${putItm ? "bg-put-soft/45" : ""}`}>
                    {r.put ? (
                      <button
                        type="button"
                        onClick={() => onSelectLeg("put", r.put!.seriesPda)}
                        className="ml-auto flex flex-col items-end text-right"
                      >
                        <span className="font-sans text-[11px] font-semibold">
                          {putItm ? (
                            <span className="text-put">In the Money</span>
                          ) : (
                            <span className="text-ink-secondary">Max {formatCents(k, 0)}</span>
                          )}
                        </span>
                        <span className="text-[10px] text-ink-muted">
                          {putDepth > 0 ? `${putDepth.toFixed(0)} avail` : "0 avail"}
                        </span>
                      </button>
                    ) : (
                      <span className="text-ink-muted">—</span>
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
