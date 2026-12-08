"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRightLeft, CheckCircle2, ExternalLink, Layers } from "lucide-react";
import { PublicKey } from "@solana/web3.js";
import { useApp } from "../../features/capabilities/AppContext";
import type { PositionView, TxLifecycleState } from "../../features/capabilities/types";
import { API_BASE_URL, QUOTE_STALE_MS, solscanTxUrl } from "../../lib/constants";
import {
  formatCountdown,
  formatRawQty,
  formatStrikeCents,
  formatUsdc,
} from "../../lib/format";
import { Badge, BottomSheet, NumericInput } from "../ui/Primitives";

export function HonestExerciseDrawer({
  position,
  marketQuestion,
  onClose,
  onSwitchToTakeProfit,
}: {
  position: PositionView | null;
  marketQuestion: string;
  onClose: () => void;
  onSwitchToTakeProfit?: (pos: PositionView) => void;
}) {
  const {
    network,
    apiOnline,
    activePubkey,
    sdk,
    isQuoteStale,
    ensureSignerWallet,
    executeSignedV0Base64,
    executeInstructionsDirect,
    pushToast,
  } = useApp();

  const [mode, setMode] = useState<"atomic" | "physical">("atomic");
  const [qtyInput, setQtyInput] = useState("");
  const [lifecycle, setLifecycle] = useState<TxLifecycleState>({ phase: "idle", label: "" });

  const maxQty = position ? Number(position.qtyRaw) / 1_000_000 : 0;

  useEffect(() => {
    if (position) {
      setQtyInput((Number(position.qtyRaw) / 1_000_000).toFixed(2));
      setMode("atomic");
      setLifecycle({ phase: "idle", label: "" });
    }
  }, [position]);

  const parsedQty = Number(qtyInput);
  const validQty = Number.isFinite(parsedQty) && parsedQty > 0 && parsedQty <= maxQty + 1e-6;
  const ratio =
    maxQty > 0 && Number.isFinite(parsedQty) ? Math.min(1, Math.max(0, parsedQty / maxQty)) : 0;

  const breakdown = useMemo(() => {
    if (!position) return null;
    const bvnUsdc = (Number(position.bvnValueUsdcRaw) / 1_000_000) * ratio;
    const tpUsdc = (Number(position.earlyTakeProfitUsdcRaw) / 1_000_000) * ratio;
    const netAtomicUsdc = (Number(position.executableIntrinsicUsdcRaw) / 1_000_000) * ratio;
    const feeUsdc = (Number(position.pmAmmFeeUsdcRaw) / 1_000_000) * ratio;
    const grossIntrinsicUsdc = netAtomicUsdc + feeUsdc;
    const forfeitedUsdc = (Number(position.forfeitedTimeValueUsdcRaw) / 1_000_000) * ratio;
    const strike = position.strikeBps / 10_000;
    const strikeCostUsdc = (Number.isFinite(parsedQty) ? parsedQty : 0) * strike;

    return {
      bvnUsdc,
      tpUsdc,
      grossIntrinsicUsdc,
      feeUsdc,
      netAtomicUsdc,
      forfeitedUsdc,
      strikeCostUsdc,
    };
  }, [parsedQty, position, ratio]);

  if (!position || !breakdown) return null;

  const isCall = position.side === "call";
  const strikeLabel = formatStrikeCents(position.strikeBps);
  const isBusy =
    lifecycle.phase === "requesting_quote" ||
    lifecycle.phase === "simulating" ||
    lifecycle.phase === "awaiting_signature" ||
    lifecycle.phase === "confirming";

  const blockedByStaleQuote = mode === "atomic" && isQuoteStale;

  const handleExercise = async () => {
    if (!ensureSignerWallet() || !activePubkey || !validQty) return;
    const qtyRaw =
      Math.abs(parsedQty - maxQty) < 0.0005
        ? BigInt(position.qtyRaw)
        : BigInt(Math.max(1, Math.floor(parsedQty * 1_000_000)));

    try {
      setLifecycle({ phase: "requesting_quote", label: "Preparing exercise transaction..." });

      if (apiOnline) {
        const res = await fetch(`${API_BASE_URL}/api/tx/exercise-atomic`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            exerciser: activePubkey.toBase58(),
            seriesPda: position.seriesPda,
            qtyRaw: qtyRaw.toString(),
            mode,
            slippageBps: 150,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error ?? "Failed to build exercise transaction");
        }
        await executeSignedV0Base64({
          label: mode === "atomic" ? "Exercise to USDC" : "Exercise to YES",
          txBase64: data.transactionBase64,
          blockhash: data.blockhash,
          lastValidBlockHeight: data.lastValidBlockHeight,
          quoteExpiresAtMs: data.expiresAtMs ?? Date.now() + QUOTE_STALE_MS,
          txType: mode === "atomic" ? "exercise_atomic" : "exercise_physical",
          isPmAmmSwap: mode === "atomic",
          pmAmmFeeUsdcRaw: data.breakdown?.pmAmmSwapFeeUsdcRaw ?? "0",
          notionalUsdcRaw: data.breakdown?.expectedNetUsdcRaw ?? "0",
          seriesPda: position.seriesPda,
          marketPda: position.marketPda,
          onLifecycle: setLifecycle,
        });
      } else {
        const series = await sdk.fetchSeries(new PublicKey(position.seriesPda));
        if (!series) throw new Error("This option is currently unavailable");
        let instructions;
        let feeRaw = "0";
        let netRaw = "0";
        if (mode === "physical") {
          instructions = await sdk.buildPhysicalExerciseIxs({
            exerciser: activePubkey,
            series,
            qtyRaw,
          });
        } else {
          const mAcc = await sdk.pmAmm.fetchMarket(series.pmAmmMarket);
          if (!mAcc) throw new Error("Market is currently unavailable");
          const built = await sdk.buildAtomicExerciseIxs({
            exerciser: activePubkey,
            marketPda: series.pmAmmMarket,
            marketAccount: mAcc,
            series,
            qtyRaw,
            slippageBps: 150,
          });
          instructions = built.instructions;
          feeRaw = String(built.pmAmmSwapFeeUsdcRaw);
          netRaw = built.expectedNetUsdcRaw.toString();
        }
        await executeInstructionsDirect({
          label: mode === "atomic" ? "Exercise to USDC" : "Exercise to YES",
          instructions,
          quoteExpiresAtMs: Date.now() + QUOTE_STALE_MS,
          txType: mode === "atomic" ? "exercise_atomic" : "exercise_physical",
          isPmAmmSwap: mode === "atomic",
          pmAmmFeeUsdcRaw: feeRaw,
          notionalUsdcRaw: netRaw,
          seriesPda: position.seriesPda,
          marketPda: position.marketPda,
          onLifecycle: setLifecycle,
        });
      }

      setTimeout(() => onClose(), 800);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLifecycle({ phase: "tx_failed", label: "Exercise failed", error: msg });
      pushToast({ tone: "danger", title: "Exercise Failed", description: msg });
    }
  };

  return (
    <BottomSheet
      open={Boolean(position)}
      onClose={onClose}
      title="Exercise Option"
      subtitle={`${isCall ? "CALL" : "PUT"} ${strikeLabel} · Expires in ${formatCountdown(position.optionExpiryTs)}`}
    >
      <div className="space-y-4">
        {/* Market Header */}
        <div className="rounded-xl border border-border bg-surface-muted/75 p-3">
          <div className="flex items-center justify-between gap-2">
            <Badge tone={isCall ? "call" : "put"}>
              {isCall ? `CALL ${strikeLabel}` : `PUT ${strikeLabel}`}
            </Badge>
            <span className="font-mono text-[12px] tabular-nums text-ink-secondary">
              Holding {formatRawQty(position.qtyRaw)} contracts
            </span>
          </div>
          <p className="mt-1.5 text-[14px] font-semibold leading-5 text-ink">
            {marketQuestion}
          </p>
        </div>

        {/* Mode Toggle: Settle to USDC vs Settle to YES */}
        <div
          className="editorial-well grid grid-cols-2 gap-1 rounded-xl border border-border p-1"
          role="group"
          aria-label="Settlement currency"
        >
          <button
            type="button"
            onClick={() => setMode("atomic")}
            className={`flex min-h-[44px] flex-col items-center justify-center rounded-lg px-2 py-1.5 text-center transition-colors ${
              mode === "atomic"
                ? "bg-surface-elevated text-ink shadow-2xs"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            <span className="inline-flex items-center gap-1 text-[13px] font-semibold">
              <ArrowRightLeft className="h-3.5 w-3.5 text-accent-text" />
              Settle to USDC
            </span>
            <span className="text-[11px] text-ink-muted">Instant USDC payout</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("physical")}
            className={`flex min-h-[44px] flex-col items-center justify-center rounded-lg px-2 py-1.5 text-center transition-colors ${
              mode === "physical"
                ? "bg-surface-elevated text-ink shadow-2xs"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            <span className="inline-flex items-center gap-1 text-[13px] font-semibold">
              <Layers className="h-3.5 w-3.5 text-accent-text" />
              Settle to YES
            </span>
            <span className="text-[11px] text-ink-muted">
              {isCall ? "Pay strike, receive YES" : "Deliver YES, receive strike"}
            </span>
          </button>
        </div>

        {/* Quantity Input */}
        <NumericInput
          id="exercise-qty-input"
          label="Contracts to Exercise"
          value={qtyInput}
          onChange={setQtyInput}
          suffix="CONTRACTS"
          helper={`Max ${maxQty.toFixed(2)}`}
          error={qtyInput && !validQty ? `Enter between 0.01 and ${maxQty.toFixed(2)}` : null}
          chips={[
            { label: "25%", value: (maxQty * 0.25).toFixed(2) },
            { label: "50%", value: (maxQty * 0.5).toFixed(2) },
            { label: "100% Max", value: maxQty.toFixed(2) },
          ]}
        />

        {/* Payout Breakdown */}
        <div className="editorial-card space-y-2.5 rounded-2xl p-4 text-[13px]">
          <div className="flex items-center justify-between">
            <span className="text-ink-secondary">Estimated Market Value</span>
            <span className="font-mono font-medium tabular-nums text-ink">
              {formatUsdc(breakdown.bvnUsdc, 4)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-ink-secondary">Exercise Value</span>
            <span className="font-mono font-medium tabular-nums text-ink">
              {formatUsdc(breakdown.grossIntrinsicUsdc, 4)}
            </span>
          </div>

          {breakdown.forfeitedUsdc > 0.0001 ? (
            <div className="flex items-center justify-between rounded-xl border border-put-border bg-put-soft px-3 py-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-put">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Time Value Given Up
              </span>
              <span className="font-mono font-semibold tabular-nums text-put">
                -{formatUsdc(breakdown.forfeitedUsdc, 4)}
              </span>
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <span className="text-ink-secondary">Time Value Given Up</span>
              <span className="font-mono tabular-nums text-call">$0.0000</span>
            </div>
          )}

          {mode === "atomic" ? (
            <div className="flex items-center justify-between">
              <span className="text-ink-secondary">Estimated Conversion Fee</span>
              <span className="font-mono tabular-nums text-ink-secondary">
                -{formatUsdc(breakdown.feeUsdc, 4)}
              </span>
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <span className="text-ink-secondary">
                {isCall ? "Strike Cost" : "YES Shares Delivered"}
              </span>
              <span className="font-mono font-medium tabular-nums text-ink">
                {isCall
                  ? `${formatUsdc(breakdown.strikeCostUsdc, 4)} USDC`
                  : `${Number.isFinite(parsedQty) ? parsedQty.toFixed(2) : "0.00"} YES`}
              </span>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-border pt-2.5">
            <span className="font-semibold text-ink">
              {mode === "atomic" ? "Est. Payout (USDC)" : "You Receive"}
            </span>
            <span className="font-mono text-[16px] font-semibold tabular-nums text-call">
              {mode === "atomic"
                ? formatUsdc(breakdown.netAtomicUsdc, 4)
                : isCall
                  ? `${Number.isFinite(parsedQty) ? parsedQty.toFixed(2) : "0.00"} YES`
                  : `${formatUsdc(breakdown.strikeCostUsdc, 4)} USDC`}
            </span>
          </div>
        </div>

        {/* Recommendation when Instant Sell beats Exercise */}
        {breakdown.forfeitedUsdc > 0.001 && breakdown.tpUsdc > breakdown.netAtomicUsdc && onSwitchToTakeProfit ? (
          <div className="rounded-xl border border-accent-border bg-accent-soft p-3 text-[12px] leading-5 text-ink">
            <p className="font-semibold text-accent-text">
              Instant Sell pays {formatUsdc(breakdown.tpUsdc, 4)} USDC (keeps remaining time value)
            </p>
            <p className="mt-0.5 text-ink-secondary">
              Exercising early gives up remaining time value before expiry. Selling your option
              instead returns more.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onSwitchToTakeProfit(position);
              }}
              className="btn-electric mt-2 inline-flex min-h-[36px] items-center rounded-lg px-3 text-[12px] font-semibold"
            >
              Use Instant Sell Instead
            </button>
          </div>
        ) : null}

        {/* Settlement Notice */}
        <p className="text-[12px] leading-4 text-ink-secondary">
          {mode === "physical"
            ? "Settling to YES delivers the underlying YES shares (or exchanges your YES shares for USDC on a Put)."
            : "Converts your option directly into USDC in a single confirmation. Reverts automatically if prices move past your limit."}
        </p>

        {/* Lifecycle Status Feedback */}
        {lifecycle.phase !== "idle" ? (
          <div
            className={`rounded-xl border px-3 py-2 text-[12px] ${
              lifecycle.phase === "finalized"
                ? "border-call-border bg-call-soft text-call"
                : lifecycle.phase === "tx_failed" || lifecycle.phase === "simulation_failed"
                  ? "border-put-border bg-put-soft text-put"
                  : "border-border bg-surface-muted text-ink"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium">
                {lifecycle.phase === "finalized" ? <CheckCircle2 className="h-4 w-4" /> : null}
                {lifecycle.label}
              </span>
              {lifecycle.signature ? (
                <a
                  href={solscanTxUrl(lifecycle.signature, network)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono underline"
                >
                  Solscan <ExternalLink className="h-3 w-3" />
                </a>
              ) : null}
            </div>
            {lifecycle.error ? <p className="mt-1 break-words opacity-90">{lifecycle.error}</p> : null}
          </div>
        ) : null}

        {/* Primary CTA */}
        <button
          type="button"
          disabled={!validQty || isBusy || blockedByStaleQuote}
          onClick={() => void handleExercise()}
          className="flex h-[52px] w-full items-center justify-center rounded-xl bg-contrast px-4 text-[14px] font-semibold text-contrast-ink transition-colors hover:bg-contrast-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isBusy
            ? lifecycle.label
            : blockedByStaleQuote
              ? "Updating Prices..."
              : mode === "atomic"
                ? `Exercise to USDC · Est. ${formatUsdc(breakdown.netAtomicUsdc, 2)}`
                : `Confirm Exercise (${Number.isFinite(parsedQty) ? parsedQty.toFixed(2) : "0"})`}
        </button>
      </div>
    </BottomSheet>
  );
}
