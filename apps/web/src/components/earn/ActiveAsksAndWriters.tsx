"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, Layers, XCircle } from "lucide-react";
import { PublicKey } from "@solana/web3.js";
import { useApp } from "../../features/capabilities/AppContext";
import { API_BASE_URL, QUOTE_STALE_MS } from "../../lib/constants";
import {
  formatCents,
  formatCountdown,
  formatRawQty,
  formatRawUsdc,
  formatStrikeCents,
  truncatePubkey,
} from "../../lib/format";
import { Badge } from "../ui/Primitives";

export function ActiveAsksAndWriters() {
  const {
    apiOnline,
    activePubkey,
    sdk,
    markets,
    executeSignedV0Base64,
    executeInstructionsDirect,
    pushToast,
  } = useApp();

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const walletStr = activePubkey?.toBase58() ?? null;

  const { myAsks, allAsks, myWriters } = useMemo(() => {
    const mineAsks: Array<{
      marketQuestion: string;
      marketPda: string;
      seriesPda: string;
      side: "call" | "put";
      strikeBps: number;
      optionExpiryTs: number;
      slotId: string;
      maker: string;
      pricePerUnitRaw: string;
      remainingQtyRaw: string;
      lockedCollateralRaw: string;
    }> = [];
    const bookAsks: typeof mineAsks = [];

    const mineWriters: Array<{
      marketQuestion: string;
      marketPda: string;
      seriesPda: string;
      side: "call" | "put";
      strikeBps: number;
      optionExpiryTs: number;
      writer: string;
      unassignedContractsRaw: string;
      assignedContractsRaw: string;
      entryEpoch: number;
      assignmentEpoch: number;
      settleable: boolean;
    }> = [];

    for (const m of markets) {
      for (const s of m.series) {
        for (const a of s.asks) {
          const row = {
            marketQuestion: m.question,
            marketPda: m.marketPda,
            seriesPda: s.seriesPda,
            side: s.side,
            strikeBps: s.strikeBps,
            optionExpiryTs: s.optionExpiryTs,
            ...a,
          };
          bookAsks.push(row);
          if (walletStr && a.maker === walletStr) {
            mineAsks.push(row);
          }
        }
        for (const w of s.writers) {
          if (walletStr && w.writer === walletStr) {
            mineWriters.push({
              marketQuestion: m.question,
              marketPda: m.marketPda,
              seriesPda: s.seriesPda,
              side: s.side,
              strikeBps: s.strikeBps,
              optionExpiryTs: s.optionExpiryTs,
              assignmentEpoch: s.assignmentEpoch,
              ...w,
            });
          }
        }
      }
    }

    return { myAsks: mineAsks, allAsks: bookAsks, myWriters: mineWriters };
  }, [markets, walletStr]);

  // Cancel Ask is UNPAUSABLE (Section 3.3 & Section 4.3.B)
  const handleCancelAsk = async (seriesPda: string, marketPda: string, slotId: string) => {
    if (!activePubkey) return;
    const key = `cancel-${seriesPda}-${slotId}`;
    setBusyKey(key);
    try {
      if (apiOnline) {
        const res = await fetch(`${API_BASE_URL}/api/tx/cancel-ask`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            maker: activePubkey.toBase58(),
            seriesPda,
            slotId,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Cancel Ask failed");

        await executeSignedV0Base64({
          label: "Cancel Ask",
          txBase64: data.transactionBase64,
          blockhash: data.blockhash,
          lastValidBlockHeight: data.lastValidBlockHeight,
          quoteExpiresAtMs: data.expiresAtMs ?? Date.now() + QUOTE_STALE_MS,
          txType: "cancel_ask",
          seriesPda,
          marketPda,
        });
      } else {
        const series = await sdk.fetchSeries(new PublicKey(seriesPda));
        if (!series) throw new Error("OptionSeries not found on-chain");
        const ix = await sdk.buildCancelAskIx({
          maker: activePubkey,
          series,
          slotId: BigInt(slotId),
        });
        await executeInstructionsDirect({
          label: "Cancel Ask",
          instructions: [ix],
          quoteExpiresAtMs: Date.now() + QUOTE_STALE_MS,
          txType: "cancel_ask",
          seriesPda,
          marketPda,
        });
      }
    } catch (err) {
      pushToast({
        tone: "danger",
        title: "Cancel Ask Failed",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyKey(null);
    }
  };

  // Settle Writer is UNPAUSABLE & PERMISSIONLESS (Section 3.3 & Section 4.3.B)
  const handleSettleWriter = async (seriesPda: string, marketPda: string, writer: string) => {
    if (!activePubkey) return;
    const key = `settle-${seriesPda}-${writer}`;
    setBusyKey(key);
    try {
      if (apiOnline) {
        const res = await fetch(`${API_BASE_URL}/api/tx/settle-writer`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            cranker: activePubkey.toBase58(),
            writer,
            seriesPda,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Settle Writer failed");

        await executeSignedV0Base64({
          label: "Settle & Claim",
          txBase64: data.transactionBase64,
          blockhash: data.blockhash,
          lastValidBlockHeight: data.lastValidBlockHeight,
          quoteExpiresAtMs: data.expiresAtMs ?? Date.now() + QUOTE_STALE_MS,
          txType: "settle_writer",
          seriesPda,
          marketPda,
        });
      } else {
        const series = await sdk.fetchSeries(new PublicKey(seriesPda));
        if (!series) throw new Error("OptionSeries not found on-chain");
        const ixs = await sdk.buildSettleWriterIxs({
          cranker: activePubkey,
          writer: new PublicKey(writer),
          series,
        });
        await executeInstructionsDirect({
          label: "Settle & Claim",
          instructions: ixs,
          quoteExpiresAtMs: Date.now() + QUOTE_STALE_MS,
          txType: "settle_writer",
          seriesPda,
          marketPda,
        });
      }
    } catch (err) {
      pushToast({
        tone: "danger",
        title: "Settle Writer Failed",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Unfilled Asks */}
      <section className="rounded-2xl border border-[#E7E5E0] bg-white p-4 md:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-semibold text-[#141413]">Your Active Unfilled Asks</h2>
            <p className="text-[12px] text-[#57534E]">
              Cancel anytime to unlock collateral — remains 100% live even if entries are paused.
            </p>
          </div>
          <Badge tone={myAsks.length > 0 ? "brand" : "muted"} className="font-mono tabular-nums">
            {myAsks.length}
          </Badge>
        </div>

        {myAsks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E7E5E0] bg-[#FAF9F6] p-4 text-[13px] text-[#57534E]">
            {activePubkey
              ? "You have no active unfilled asks. Post a Covered Call or Cash-Secured Put on the left to earn upfront USDC premium."
              : "Connect your wallet to view and cancel your active asks."}
          </div>
        ) : (
          <div className="space-y-2.5">
            {myAsks.map((a) => {
              const key = `cancel-${a.seriesPda}-${a.slotId}`;
              return (
                <div
                  key={key}
                  className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={a.side === "call" ? "brand" : "danger"}>
                          {a.side === "call" ? "CALL" : "PUT"} {formatStrikeCents(a.strikeBps)}
                        </Badge>
                        <span className="font-mono text-[11px] tabular-nums text-[#8A8680]">
                          Slot #{a.slotId} · {formatCountdown(a.optionExpiryTs)}
                        </span>
                      </div>
                      <p className="mt-1 text-[13px] font-semibold text-[#141413] line-clamp-1">
                        {a.marketQuestion}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyKey === key}
                      onClick={() => void handleCancelAsk(a.seriesPda, a.marketPda, a.slotId)}
                      className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border border-[#B91C1C]/30 bg-white px-3 text-[12px] font-semibold text-[#B91C1C] transition-colors hover:bg-[#FEF2F2] disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {busyKey === key ? "Cancelling..." : "Cancel Ask"}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[12px]">
                    <div>
                      <span className="text-[#8A8680]">Ask Price</span>
                      <p className="font-mono font-semibold tabular-nums text-[#141413]">
                        {formatCents(Number(a.pricePerUnitRaw) / 1_000_000, 2)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#8A8680]">Remaining Qty</span>
                      <p className="font-mono font-semibold tabular-nums text-[#141413]">
                        {formatRawQty(a.remainingQtyRaw)}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-[#8A8680]">Locked Collateral</span>
                      <p className="font-mono font-semibold tabular-nums text-[#141413]">
                        {a.side === "call"
                          ? `${formatRawQty(a.lockedCollateralRaw)} YES`
                          : formatRawUsdc(a.lockedCollateralRaw)}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Assigned / Expired Writer Slots */}
      <section className="rounded-2xl border border-[#E7E5E0] bg-white p-4 md:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-semibold text-[#141413]">Your Writer Slots</h2>
            <p className="text-[12px] text-[#57534E]">
              Claim settlement proceeds after assignment or unlock collateral after option expiry.
            </p>
          </div>
          <Badge tone={myWriters.length > 0 ? "brand" : "muted"} className="font-mono tabular-nums">
            {myWriters.length}
          </Badge>
        </div>

        {myWriters.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E7E5E0] bg-[#FAF9F6] p-4 text-[13px] text-[#57534E]">
            No filled writer slots under the connected wallet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {myWriters.map((w) => {
              const key = `settle-${w.seriesPda}-${w.writer}`;
              return (
                <div
                  key={key}
                  className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={w.side === "call" ? "brand" : "danger"}>
                          {w.side === "call" ? "CALL" : "PUT"} {formatStrikeCents(w.strikeBps)}
                        </Badge>
                        <Badge tone={w.settleable ? "brand" : "muted"}>
                          {w.settleable ? "SETTLEABLE" : "ACTIVE"}
                        </Badge>
                      </div>
                      <p className="mt-1 text-[13px] font-semibold text-[#141413] line-clamp-1">
                        {w.marketQuestion}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!w.settleable || busyKey === key}
                      onClick={() => void handleSettleWriter(w.seriesPda, w.marketPda, w.writer)}
                      className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl bg-[#0F766E] px-3 text-[12px] font-semibold text-white transition-colors hover:bg-[#0D5E58] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {busyKey === key ? "Settling..." : "Settle & Claim"}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[12px]">
                    <div>
                      <span className="text-[#8A8680]">Unassigned</span>
                      <p className="font-mono font-semibold tabular-nums text-[#141413]">
                        {formatRawQty(w.unassignedContractsRaw)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#8A8680]">Assigned</span>
                      <p className="font-mono font-semibold tabular-nums text-[#0F766E]">
                        {formatRawQty(w.assignedContractsRaw)}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-[#8A8680]">Epoch</span>
                      <p className="font-mono font-medium tabular-nums text-[#57534E]">
                        #{w.entryEpoch} / #{w.assignmentEpoch}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Live On-Chain Orderbook Summary */}
      <section className="rounded-2xl border border-[#E7E5E0] bg-white p-4 md:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#141413]">
            <Layers className="h-4 w-4 text-[#0F766E]" />
            Live On-Chain P2P Asks
          </h3>
          <span className="font-mono text-[12px] tabular-nums text-[#8A8680]">
            {allAsks.length} active
          </span>
        </div>

        {allAsks.length === 0 ? (
          <p className="text-[12px] text-[#57534E]">No live asks found on this cluster.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[#E7E5E0] text-[#8A8680]">
                  <th className="py-2 pr-2 font-medium">Series</th>
                  <th className="py-2 px-2 font-medium">Ask</th>
                  <th className="py-2 px-2 font-medium">Qty</th>
                  <th className="py-2 pl-2 text-right font-medium">Maker</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E0]/70">
                {allAsks.slice(0, 8).map((a) => (
                  <tr key={`${a.seriesPda}-${a.slotId}`}>
                    <td className="py-2 pr-2">
                      <Badge tone={a.side === "call" ? "brand" : "danger"}>
                        {a.side === "call" ? "CALL" : "PUT"} {formatStrikeCents(a.strikeBps)}
                      </Badge>
                    </td>
                    <td className="py-2 px-2 font-mono font-semibold tabular-nums text-[#141413]">
                      {formatCents(Number(a.pricePerUnitRaw) / 1_000_000, 2)}
                    </td>
                    <td className="py-2 px-2 font-mono tabular-nums text-[#57534E]">
                      {formatRawQty(a.remainingQtyRaw)}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono tabular-nums text-[#8A8680]">
                      {truncatePubkey(a.maker, 3)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
