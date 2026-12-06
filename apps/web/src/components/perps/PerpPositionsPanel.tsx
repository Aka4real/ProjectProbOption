"use client";

import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, Loader2, PlusCircle, ShieldAlert, XCircle } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import type { PerpPositionView } from "../../features/capabilities/types";
import { formatProbPct, formatRawUsdc, formatSignedUsdc, formatUsdc } from "../../lib/format";
import { Badge } from "../ui/Primitives";

export function PerpPositionsPanel({ compact = false }: { compact?: boolean }) {
  const {
    activePubkey,
    perpPositions,
    setWalletModalOpen,
    addPerpMargin,
    closePerpPosition,
    liquidateOrSettlePerp,
  } = useApp();

  const [busyKey, setBusyKey] = useState<string | null>(null);

  const handleClose = async (pos: PerpPositionView) => {
    setBusyKey(`close-${pos.positionPda}`);
    try {
      await closePerpPosition({
        perpMarketPda: pos.perpMarketPda,
        pmAmmMarketPda: pos.pmAmmMarketPda,
        side: pos.side,
        qtyRaw: pos.qtyRaw,
        markPriceBps: pos.markPriceBps,
      });
    } catch {
      // toast handled by AppContext
    } finally {
      setBusyKey(null);
    }
  };

  const handleTopUp = async (pos: PerpPositionView) => {
    setBusyKey(`margin-${pos.positionPda}`);
    try {
      await addPerpMargin({
        perpMarketPda: pos.perpMarketPda,
        side: pos.side,
        amountUsdc: 5,
      });
    } catch {
      // toast handled by AppContext
    } finally {
      setBusyKey(null);
    }
  };

  const handleSettle = async (pos: PerpPositionView) => {
    setBusyKey(`settle-${pos.positionPda}`);
    try {
      await liquidateOrSettlePerp({
        perpMarketPda: pos.perpMarketPda,
        pmAmmMarketPda: pos.pmAmmMarketPda,
        trader: activePubkey?.toBase58() ?? "",
        side: pos.side,
      });
    } catch {
      // toast handled by AppContext
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section className="editorial-card rounded-2xl p-4 md:p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold tracking-[-0.01em] text-[#141413]">
            Open Event Perp Positions
          </h2>
          <p className="text-[12px] text-[#57534E]">
            Unpausable exits, margin top-ups &amp; penalty-free pre-resolution cutoff settlement
          </p>
        </div>
        <Badge tone={perpPositions.length > 0 ? "brand" : "muted"} className="font-mono tabular-nums">
          {perpPositions.length} OPEN
        </Badge>
      </div>

      {!activePubkey ? (
        <div className="rounded-xl border border-dashed border-[#E7E5E0] bg-[#FAF9F6] p-5 text-center space-y-2.5">
          <p className="text-[13px] font-semibold text-[#141413]">
            Connect a wallet to view your isolated Event Perp positions
          </p>
          <button
            type="button"
            onClick={() => setWalletModalOpen(true)}
            className="inline-flex min-h-[38px] items-center justify-center rounded-xl bg-[#0F766E] px-4 text-[12px] font-semibold text-white hover:bg-[#0D5E58]"
          >
            Connect Wallet
          </button>
        </div>
      ) : perpPositions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#E7E5E0] bg-[#FAF9F6] p-5 text-center">
          <p className="text-[13px] text-[#57534E]">
            No open Event Perp positions under this wallet yet.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {perpPositions.map((pos) => {
            const pnl = Number(pos.unrealizedPnlUsdcRaw) / 1_000_000;
            const fund = Number(pos.fundingOwedUsdcRaw) / 1_000_000;
            const qty = Number(pos.qtyRaw) / 1_000_000;
            const isClosing = busyKey === `close-${pos.positionPda}`;
            const isAdding = busyKey === `margin-${pos.positionPda}`;
            const isSettling = busyKey === `settle-${pos.positionPda}`;

            return (
              <div
                key={pos.positionPda}
                className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6]/65 p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Badge tone={pos.side === "long" ? "brand" : "danger"}>
                      <span className="inline-flex items-center gap-0.5">
                        {pos.side === "long" ? (
                          <ArrowUpRight className="h-3 w-3" />
                        ) : (
                          <ArrowDownRight className="h-3 w-3" />
                        )}
                        {pos.side === "long" ? "LONG" : "SHORT"} {pos.leverage.toFixed(1)}x
                      </span>
                    </Badge>
                    <p className="truncate text-[13px] font-bold text-[#141413]">{pos.question}</p>
                  </div>
                  <span
                    className={`font-mono text-[14px] font-bold tabular-nums ${
                      pnl >= 0 ? "text-[#0F766E]" : "text-[#B91C1C]"
                    }`}
                  >
                    {formatSignedUsdc(pnl)}
                  </span>
                </div>

                <div
                  className={`grid gap-2 font-mono text-[11.5px] tabular-nums ${
                    compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-5"
                  }`}
                >
                  <div>
                    <p className="font-sans text-[10.5px] text-[#8A8680]">Size</p>
                    <p className="font-semibold text-[#141413]">{qty.toFixed(2)} ct</p>
                  </div>
                  <div>
                    <p className="font-sans text-[10.5px] text-[#8A8680]">Margin</p>
                    <p className="font-semibold text-[#141413]">{formatRawUsdc(pos.marginUsdcRaw)}</p>
                  </div>
                  <div>
                    <p className="font-sans text-[10.5px] text-[#8A8680]">Entry → Mark</p>
                    <p className="font-semibold text-[#141413]">
                      {(pos.entryPriceBps / 100).toFixed(1)}¢ → {(pos.markPriceBps / 100).toFixed(1)}¢
                    </p>
                  </div>
                  <div>
                    <p className="font-sans text-[10.5px] text-[#8A8680]">Knockout</p>
                    <p className="font-semibold text-[#B91C1C]">
                      {pos.leverage <= 1.01 ? "None" : formatProbPct(pos.liquidationPrice, 1)}
                    </p>
                  </div>
                  <div>
                    <p className="font-sans text-[10.5px] text-[#8A8680]">Funding</p>
                    <p className={fund > 0 ? "font-semibold text-[#B91C1C]" : "font-semibold text-[#0F766E]"}>
                      {fund > 0 ? `-${formatUsdc(fund, 3)}` : `+${formatUsdc(-fund, 3)}`}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() => void handleTopUp(pos)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#E7E5E0] bg-white px-3 text-[12px] font-semibold text-[#141413] hover:border-[#0F766E] disabled:opacity-50"
                  >
                    {isAdding ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <PlusCircle className="h-3.5 w-3.5 text-[#0F766E]" />
                    )}
                    +$5 Margin
                  </button>

                  {pos.cutoffSettleable ? (
                    <button
                      type="button"
                      disabled={Boolean(busyKey)}
                      onClick={() => void handleSettle(pos)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#0F766E] px-3 text-[12px] font-semibold text-white hover:bg-[#0D5E58] disabled:opacity-50"
                    >
                      {isSettling ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5" />
                      )}
                      Settle Cutoff (0% Penalty)
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={Boolean(busyKey)}
                      onClick={() => void handleClose(pos)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#B91C1C]/30 bg-white px-3 text-[12px] font-semibold text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-50"
                    >
                      {isClosing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" />
                      )}
                      Close 100%
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
