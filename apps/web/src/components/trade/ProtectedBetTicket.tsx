"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ExternalLink, ShieldCheck } from "lucide-react";
import { PublicKey } from "@solana/web3.js";
import { useApp } from "../../features/capabilities/AppContext";
import type { MarketView, SeriesView, TxLifecycleState } from "../../features/capabilities/types";
import {
  API_BASE_URL,
  PM_AMM_SWAP_FEE_BPS,
  PROTOCOL_BUYER_FEE_BPS,
  QUOTE_STALE_MS,
  solscanTxUrl,
} from "../../lib/constants";
import {
  formatCents,
  formatStrikeCents,
  formatUsdc,
} from "../../lib/format";
import { NumericInput } from "../ui/Primitives";
import type { PayoffPreviewModel } from "./PayoffChart";
import { RiskDisclosure } from "./RiskDisclosure";

export function ProtectedBetTicket({
  market,
  onPreviewChange,
}: {
  market: MarketView;
  onPreviewChange: (model: PayoffPreviewModel | null) => void;
}) {
  const {
    network,
    capabilities,
    apiOnline,
    activePubkey,
    balances,
    sdk,
    isQuoteStale,
    setWalletModalOpen,
    executeSignedV0Base64,
    executeInstructionsDirect,
    pushToast,
  } = useApp();

  const putSeriesList = useMemo(
    () =>
      market.series
        .filter((s) => s.side === "put")
        .sort((a, b) => a.strikeBps - b.strikeBps),
    [market.series],
  );

  const [selectedSeriesPda, setSelectedSeriesPda] = useState<string>(
    putSeriesList[0]?.seriesPda ?? "",
  );
  const [budgetStr, setBudgetStr] = useState("10");
  const [lifecycle, setLifecycle] = useState<TxLifecycleState>({ phase: "idle", label: "" });

  useEffect(() => {
    if (
      putSeriesList.length > 0 &&
      !putSeriesList.some((s) => s.seriesPda === selectedSeriesPda)
    ) {
      setSelectedSeriesPda(putSeriesList[0].seriesPda);
    }
  }, [putSeriesList, selectedSeriesPda]);

  const selectedPut: SeriesView | null = useMemo(
    () => putSeriesList.find((s) => s.seriesPda === selectedSeriesPda) ?? putSeriesList[0] ?? null,
    [putSeriesList, selectedSeriesPda],
  );

  const budgetUsdc = Number(budgetStr);
  const maxNotional = capabilities.maxNotionalUsdc;

  // Deterministic preview matching sdk.buildProtectedBetIxs (0% fabrication)
  const preview = useMemo(() => {
    if (!selectedPut || market.spotYes == null || !Number.isFinite(budgetUsdc) || budgetUsdc <= 0) {
      return null;
    }
    const bestAskRaw = selectedPut.bestAskPriceRaw ? Number(selectedPut.bestAskPriceRaw) : null;
    if (bestAskRaw == null || bestAskRaw <= 0) return null;

    const putAskUsdc = bestAskRaw / 1_000_000;
    const spotYes = market.spotYes;
    const feeMultiplier = 1 + PROTOCOL_BUYER_FEE_BPS / 10_000;
    const pmAmmGrossMultiplier = 1 / (1 - PM_AMM_SWAP_FEE_BPS / 10_000);
    // Cost per 1 paired unit (1 YES bought via $PREDICT 2% fee + 1 Put bought via orderbook + 0.5% fee)
    const unitCost = spotYes * pmAmmGrossMultiplier + putAskUsdc * feeMultiplier;
    const totalAvailableAskQty = selectedPut.asks.reduce(
      (sum, a) => sum + Number(a.remainingQtyRaw) / 1_000_000,
      0,
    );
    if (unitCost <= 0 || totalAvailableAskQty <= 0) return null;

    const qty = Math.min(budgetUsdc / unitCost, totalAvailableAskQty);
    const yesSwapUsdc = qty * spotYes * pmAmmGrossMultiplier;
    const pmAmmFeeUsdc = yesSwapUsdc * (PM_AMM_SWAP_FEE_BPS / 10_000);
    const putPremiumUsdc = qty * putAskUsdc;
    const protocolFeeUsdc = putPremiumUsdc * (PROTOCOL_BUYER_FEE_BPS / 10_000);
    const effectiveSpend = yesSwapUsdc + putPremiumUsdc + protocolFeeUsdc;

    const guaranteedFloorUsdc = qty * selectedPut.strike;
    const maxLossUsdc = Math.max(0, effectiveSpend - guaranteedFloorUsdc);
    const maxUpsideUsdc = Math.max(0, qty * 1.0 - effectiveSpend);
    const upsidePct = effectiveSpend > 0 ? (maxUpsideUsdc / effectiveSpend) * 100 : 0;
    const putLiabilityUsdc = qty * selectedPut.strike;

    return {
      qty,
      putAskUsdc,
      yesSwapUsdc,
      pmAmmFeeUsdc,
      putPremiumUsdc,
      protocolFeeUsdc,
      effectiveSpend,
      guaranteedFloorUsdc,
      maxLossUsdc,
      maxUpsideUsdc,
      upsidePct,
      putLiabilityUsdc,
      depthLimited: budgetUsdc / unitCost > totalAvailableAskQty,
    };
  }, [budgetUsdc, market.spotYes, selectedPut]);

  useEffect(() => {
    if (!preview || !selectedPut || market.spotYes == null) {
      onPreviewChange(null);
      return;
    }
    onPreviewChange({
      mode: "protected-bet",
      spotYes: market.spotYes,
      strike: selectedPut.strike,
      budgetUsdc: preview.effectiveSpend,
      qty: preview.qty,
      guaranteedFloorUsdc: preview.guaranteedFloorUsdc,
      maxLossUsdc: preview.maxLossUsdc,
      maxUpsideUsdc: preview.maxUpsideUsdc,
    });
  }, [market.spotYes, onPreviewChange, preview, selectedPut]);

  const validationError = useMemo(() => {
    if (!budgetStr) return null;
    if (!Number.isFinite(budgetUsdc) || budgetUsdc <= 0) return "Enter a valid USDC budget.";
    if (maxNotional != null && budgetUsdc > maxNotional) {
      return `Mainnet Beta cap: max $${maxNotional.toFixed(0)} USDC per transaction.`;
    }
    if (maxNotional != null && preview && preview.putLiabilityUsdc > maxNotional) {
      return `Put notional liability ($${preview.putLiabilityUsdc.toFixed(2)}) exceeds $${maxNotional} Mainnet Beta cap.`;
    }
    if (balances && budgetUsdc > balances.usdc) {
      return `Insufficient ${capabilities.isDevnetSandbox ? "devUSDC" : "USDC"} balance (${formatUsdc(balances.usdc)} available).`;
    }
    if (selectedPut && !selectedPut.bestAskPriceRaw) {
      return "No active Put asks at this strike. Try another floor or underwrite on Earn.";
    }
    return null;
  }, [balances, budgetStr, budgetUsdc, capabilities.isDevnetSandbox, maxNotional, preview, selectedPut]);

  const isBusy =
    lifecycle.phase === "requesting_quote" ||
    lifecycle.phase === "simulating" ||
    lifecycle.phase === "awaiting_signature" ||
    lifecycle.phase === "confirming";

  const canExecute =
    Boolean(selectedPut && preview && !validationError) &&
    !capabilities.isPaused &&
    !isQuoteStale &&
    !isBusy;

  const chips = maxNotional != null
    ? [
        { label: "$5", value: "5" },
        { label: "$10", value: "10" },
        { label: `$${maxNotional} Max`, value: String(maxNotional) },
      ]
    : [
        { label: "$5", value: "5" },
        { label: "$10", value: "10" },
        { label: "$25", value: "25" },
        { label: "$50", value: "50" },
      ];

  const handleSubmit = async () => {
    if (!activePubkey) {
      setWalletModalOpen(true);
      return;
    }
    if (!selectedPut || !preview || !canExecute) return;

    const budgetUsdcRaw = BigInt(Math.floor(budgetUsdc * 1_000_000));
    // Allow 3% ask slippage tolerance above best ask
    const bestAskBig = BigInt(selectedPut.bestAskPriceRaw ?? "0");
    const maxPutPricePerUnitRaw = (bestAskBig * 103n) / 100n + 1000n;

    let executionHandled = false;
    const trackLifecycle = (s: TxLifecycleState) => {
      setLifecycle(s);
      if (
        s.phase === "simulation_failed" ||
        s.phase === "wallet_rejected" ||
        s.phase === "tx_failed" ||
        s.phase === "confirmation_timeout" ||
        s.phase === "quote_expired"
      ) {
        executionHandled = true;
      }
    };

    try {
      setLifecycle({ phase: "simulating", label: "Simulating CU & Slippage..." });

      if (apiOnline) {
        const res = await fetch(`${API_BASE_URL}/api/tx/protected-bet`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            buyer: activePubkey.toBase58(),
            marketPda: market.marketPda,
            putSeriesPda: selectedPut.seriesPda,
            budgetUsdcRaw: budgetUsdcRaw.toString(),
            maxPutPricePerUnitRaw: maxPutPricePerUnitRaw.toString(),
            slippageBps: 150,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Protected Bet quote failed");

        await executeSignedV0Base64({
          label: "Protected Bet",
          txBase64: data.transactionBase64,
          blockhash: data.blockhash,
          lastValidBlockHeight: data.lastValidBlockHeight,
          quoteExpiresAtMs: data.expiresAtMs ?? Date.now() + QUOTE_STALE_MS,
          txType: "protected_bet",
          isPmAmmSwap: true,
          pmAmmVolumeUsdcRaw: data.quote?.usdcForYesSwapRaw ?? "0",
          pmAmmFeeUsdcRaw: data.quote?.pmAmmSwapFeeUsdcRaw ?? "0",
          notionalUsdcRaw: data.quote?.totalBudgetUsedUsdcRaw ?? budgetUsdcRaw.toString(),
          seriesPda: selectedPut.seriesPda,
          marketPda: market.marketPda,
          onLifecycle: trackLifecycle,
        });
      } else {
        const [config, putSeries, mAcc] = await Promise.all([
          sdk.fetchProtocolConfig(),
          sdk.fetchSeries(new PublicKey(selectedPut.seriesPda)),
          sdk.pmAmm.fetchMarket(new PublicKey(market.marketPda)),
        ]);
        if (!config || !putSeries || !mAcc) {
          throw new Error("On-chain market or Put series unavailable");
        }
        const built = await sdk.buildProtectedBetIxs({
          buyer: activePubkey,
          marketPda: new PublicKey(market.marketPda),
          marketAccount: mAcc,
          putSeries,
          config,
          budgetUsdcRaw,
          maxPutPricePerUnitRaw,
          slippageBps: 150,
        });
        await executeInstructionsDirect({
          label: "Protected Bet",
          instructions: built.instructions,
          quoteExpiresAtMs: Date.now() + QUOTE_STALE_MS,
          txType: "protected_bet",
          isPmAmmSwap: true,
          pmAmmVolumeUsdcRaw: built.usdcForYesSwapRaw.toString(),
          pmAmmFeeUsdcRaw: built.pmAmmSwapFeeUsdcRaw.toString(),
          notionalUsdcRaw: built.totalBudgetUsedUsdcRaw.toString(),
          seriesPda: selectedPut.seriesPda,
          marketPda: market.marketPda,
          onLifecycle: trackLifecycle,
        });
      }
    } catch (err) {
      if (!executionHandled) {
        const msg = err instanceof Error ? err.message : String(err);
        setLifecycle({ phase: "tx_failed", label: "Execution failed", error: msg });
        pushToast({ tone: "danger", title: "Protected Bet Failed", description: msg });
      }
    }
  };

  return (
    <div className="space-y-4">
      {/* Budget Input */}
      <NumericInput
        id="protected-bet-budget"
        label="Budget (USDC)"
        value={budgetStr}
        onChange={setBudgetStr}
        suffix={capabilities.isDevnetSandbox ? "devUSDC" : "USDC"}
        helper={balances ? `Bal: ${formatUsdc(balances.usdc)}` : undefined}
        error={validationError}
        chips={chips}
      />

      {/* Floor Strike Selector */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-medium text-[#57534E]">Floor Strike (K)</span>
          <span className="text-[11px] text-[#8A8680]">Protected by Put Option</span>
        </div>

        {putSeriesList.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E7E5E0] bg-[#FAF9F6] p-3 text-[12px] text-[#57534E]">
            No Put option series listed on this market yet.
          </div>
        ) : (
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            {putSeriesList.map((s) => {
              const active = selectedPut?.seriesPda === s.seriesPda;
              const askPrice = s.bestAskPriceRaw ? Number(s.bestAskPriceRaw) / 1_000_000 : null;
              return (
                <button
                  key={s.seriesPda}
                  type="button"
                  onClick={() => setSelectedSeriesPda(s.seriesPda)}
                  className={`flex min-h-[48px] shrink-0 flex-col justify-center rounded-xl border px-3.5 py-1.5 text-left transition-colors ${
                    active
                      ? "border-[#0F766E] bg-[#F0FDFA] text-[#141413]"
                      : "border-[#E7E5E0] bg-white text-[#57534E] hover:border-[#0F766E]/60"
                  }`}
                >
                  <span className="font-mono text-[13px] font-semibold tabular-nums text-[#141413]">
                    {formatStrikeCents(s.strikeBps)} Floor
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-[#57534E]">
                    {askPrice != null ? `Put ${formatCents(askPrice, 1)}` : "No asks"}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Outcome Preview Box (#F0FDFA border #0F766E/20) */}
      {preview && selectedPut ? (
        <div className="rounded-2xl border border-[#0F766E]/20 bg-[#F0FDFA] p-4 space-y-2.5 text-[13px]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F766E]">
              <ShieldCheck className="h-4 w-4" />
              Guaranteed Floor
            </span>
            <span className="font-mono text-[15px] font-semibold tabular-nums text-[#0F766E]">
              Min value {formatUsdc(preview.guaranteedFloorUsdc)}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[#57534E]">Max Loss (known upfront)</span>
            <span className="font-mono font-semibold tabular-nums text-[#B91C1C]">
              {formatUsdc(preview.maxLossUsdc)}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[#57534E]">Upside if YES = $1.00</span>
            <span className="font-mono font-semibold tabular-nums text-[#141413]">
              +{formatUsdc(preview.maxUpsideUsdc)}{" "}
              <span className="text-[#0F766E]">(+{preview.upsidePct.toFixed(0)}%)</span>
            </span>
          </div>

          <div className="border-t border-[#0F766E]/15 pt-2.5 space-y-1 text-[12px] text-[#57534E]">
            <div className="flex items-center justify-between gap-2">
              <span>Atomic Route</span>
              <span className="font-mono text-[11px] font-medium text-[#141413]">
                1 tx · $PREDICT Swap (2% fee) + Put Option
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Estimated Fees ($PREDICT 2% + Protocol 0.5%)</span>
              <span className="font-mono text-[11px] tabular-nums text-[#57534E]">
                {formatUsdc(preview.pmAmmFeeUsdc + preview.protocolFeeUsdc, 3)}
              </span>
            </div>
            {preview.depthLimited ? (
              <p className="text-[11px] font-medium text-[#B45309]">
                Capped by available Put ask depth ({preview.qty.toFixed(2)} contracts).
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Mandatory Risk Disclosure */}
      <RiskDisclosure />

      {/* Deterministic Lifecycle Banner */}
      {lifecycle.phase !== "idle" ? (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-[12px] ${
            lifecycle.phase === "finalized"
              ? "border-[#0F766E]/30 bg-[#F0FDFA] text-[#0F766E]"
              : lifecycle.phase === "tx_failed" || lifecycle.phase === "simulation_failed"
                ? "border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]"
                : "border-[#E7E5E0] bg-[#FAF9F6] text-[#141413]"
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

      {/* Primary Mobile/Desktop Execute CTA */}
      <button
        type="button"
        disabled={activePubkey ? !canExecute : false}
        onClick={() => void handleSubmit()}
        className="flex h-[52px] w-full items-center justify-center rounded-xl bg-[#0F766E] px-4 text-[15px] font-semibold text-white transition-colors hover:bg-[#0D5E58] disabled:cursor-not-allowed disabled:opacity-45"
      >
        {!activePubkey
          ? "Connect Wallet to Trade"
          : capabilities.isPaused
            ? "New Entries Paused"
            : isQuoteStale
              ? "Refreshing Live Quote..."
              : isBusy
                ? lifecycle.label
                : preview
                  ? `Buy Protected Bet · ${formatUsdc(preview.effectiveSpend)}`
                  : "Enter Budget"}
      </button>
    </div>
  );
}
