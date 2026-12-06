"use client";

import { useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Loader2,
  PlusCircle,
  ShieldAlert,
  XCircle,
} from "lucide-react";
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
    <section className="editorial-card space-y-3 rounded-2xl p-4 md:p-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold tracking-[-0.01em] text-ink">
            Open Perpetual Positions
          </h2>
          <p className="text-[12px] text-ink-secondary">
            Close anytime, add margin, or settle before event close
          </p>
        </div>
        <Badge tone={perpPositions.length > 0 ? "brand" : "muted"} className="font-mono tabular-nums">
          {perpPositions.length} OPEN
        </Badge>
      </div>

      {!activePubkey ? (
        <div className="space-y-2.5 rounded-xl border border-dashed border-border bg-surface-muted/50 p-5 text-center">
          <p className="text-[13px] font-semibold text-ink">
            Connect a wallet to view your perpetual positions
          </p>
          <button
            type="button"
            onClick={() => setWalletModalOpen(true)}
            className="btn-electric inline-flex min-h-[38px] items-center justify-center rounded-xl px-4 text-[12px] font-semibold"
          >
            Connect Wallet
          </button>
        </div>
      ) : perpPositions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface-muted/50 p-5 text-center">
          <p className="text-[13px] text-ink-secondary">
            You have no open perpetual positions yet.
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
                className="space-y-2.5 rounded-xl border border-border bg-surface-muted/60 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge tone={pos.side === "long" ? "call" : "put"}>
                      <span className="inline-flex items-center gap-0.5">
                        {pos.side === "long" ? (
                          <ArrowUpRight className="h-3 w-3" />
                        ) : (
                          <ArrowDownRight className="h-3 w-3" />
                        )}
                        {pos.side === "long" ? "LONG" : "SHORT"} {pos.leverage.toFixed(1)}x
                      </span>
                    </Badge>
                    <p className="truncate text-[13px] font-bold text-ink">{pos.question}</p>
                  </div>
                  <span
                    className={`font-mono text-[14px] font-bold tabular-nums ${
                      pnl >= 0 ? "text-call" : "text-put"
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
                    <p className="font-sans text-[10.5px] text-ink-muted">Size</p>
                    <p className="font-semibold text-ink">{qty.toFixed(2)} ct</p>
                  </div>
                  <div>
                    <p className="font-sans text-[10.5px] text-ink-muted">Margin</p>
                    <p className="font-semibold text-ink">{formatRawUsdc(pos.marginUsdcRaw)}</p>
                  </div>
                  <div>
                    <p className="font-sans text-[10.5px] text-ink-muted">Entry → Now</p>
                    <p className="font-semibold text-ink">
                      {(pos.entryPriceBps / 100).toFixed(1)}¢ → {(pos.markPriceBps / 100).toFixed(1)}¢
                    </p>
                  </div>
                  <div>
                    <p className="font-sans text-[10.5px] text-ink-muted">Liquidation</p>
                    <p className="font-semibold text-put">
                      {pos.leverage <= 1.01 ? "None" : formatProbPct(pos.liquidationPrice, 1)}
                    </p>
                  </div>
                  <div>
                    <p className="font-sans text-[10.5px] text-ink-muted">Funding</p>
                    <p className={fund > 0 ? "font-semibold text-put" : "font-semibold text-call"}>
                      {fund > 0 ? `-${formatUsdc(fund, 3)}` : `+${formatUsdc(-fund, 3)}`}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() => void handleTopUp(pos)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-border bg-surface-elevated px-3 text-[12px] font-semibold text-ink hover:border-accent disabled:opacity-50"
                  >
                    {isAdding ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <PlusCircle className="h-3.5 w-3.5 text-accent-text" />
                    )}
                    +$5 Margin
                  </button>

                  {pos.cutoffSettleable ? (
                    <button
                      type="button"
                      disabled={Boolean(busyKey)}
                      onClick={() => void handleSettle(pos)}
                      className="btn-electric inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-[12px] font-semibold disabled:opacity-50"
                    >
                      {isSettling ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5" />
                      )}
                      Settle Position
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={Boolean(busyKey)}
                      onClick={() => void handleClose(pos)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-put-border bg-surface-elevated px-3 text-[12px] font-semibold text-put hover:bg-put-soft disabled:opacity-50"
                    >
                      {isClosing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" />
                      )}
                      Close Position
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
