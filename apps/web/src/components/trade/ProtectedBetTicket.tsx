"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, ShieldCheck, Sparkles } from "lucide-react";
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
import { formatCents, formatStrikeCents, formatUsdc } from "../../lib/format";
import { NumericInput } from "../ui/Primitives";
import type { PayoffPreviewModel } from "./PayoffChart";
import { RiskDisclosure } from "./RiskDisclosure";

export function ProtectedBetTicket({
  market,
  selectedSeriesPda: externalSeriesPda,
  onSelectSeries,
  onPreviewChange,
}: {
  market: MarketView;
  selectedSeriesPda?: string | null;
  onSelectSeries?: (pda: string) => void;
  onPreviewChange: (model: PayoffPreviewModel | null) => void;
}) {
  const {
    network,
    capabilities,
    apiOnline,
    programExecutable,
    activePubkey,
    balances,
    sdk,
    isQuoteStale,
    setWalletModalOpen,
    listMarketWithOptionChain,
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

  const [internalPda, setInternalPda] = useState<string>(putSeriesList[0]?.seriesPda ?? "");
  const [budgetStr, setBudgetStr] = useState("10");
  const [lifecycle, setLifecycle] = useState<TxLifecycleState>({ phase: "idle", label: "" });
  const [deployBusy, setDeployBusy] = useState(false);

  const activePda =
    externalSeriesPda && putSeriesList.some((s) => s.seriesPda === externalSeriesPda)
      ? externalSeriesPda
      : internalPda;

  const setSelectedSeriesPda = (pda: string) => {
    setInternalPda(pda);
    onSelectSeries?.(pda);
  };

  useEffect(() => {
    if (putSeriesList.length > 0 && !putSeriesList.some((s) => s.seriesPda === activePda)) {
      const midIdx = Math.floor(putSeriesList.length / 2);
      const fallback = putSeriesList[midIdx]?.seriesPda ?? putSeriesList[0].seriesPda;
      setInternalPda(fallback);
      onSelectSeries?.(fallback);
    }
  }, [activePda, onSelectSeries, putSeriesList]);

  const selectedPut: SeriesView | null = useMemo(
    () => putSeriesList.find((s) => s.seriesPda === activePda) ?? putSeriesList[0] ?? null,
    [activePda, putSeriesList],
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
    const floorRetentionPct =
      effectiveSpend > 0 ? Math.min(100, (guaranteedFloorUsdc / effectiveSpend) * 100) : 0;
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
      floorRetentionPct,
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

  const chips =
    maxNotional != null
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

  const handleDeployChainInline = async () => {
    setDeployBusy(true);
    try {
      await listMarketWithOptionChain({
        marketPda: market.marketPda,
        categoryOverride: market.category,
        strikesBps: [3500, 5000, 6500],
        seedInitialAsks: true,
        onLifecycle: setLifecycle,
      });
    } catch {
      // surfaced via lifecycle
    } finally {
      setDeployBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (!activePubkey) {
      setWalletModalOpen(true);
      return;
    }
    if (!selectedPut || !preview || !canExecute) return;

    const budgetUsdcRaw = BigInt(Math.floor(budgetUsdc * 1_000_000));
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

  if (putSeriesList.length === 0) {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-[#B45309]/25 bg-[#FFFBEB] p-4 space-y-2.5 text-[13px]">
          <p className="font-bold text-[#141413]">
            {network === "mainnet" && !programExecutable
              ? "Mainnet Option Chains Queued for Go/No-Go Launch"
              : "No Option Chain Deployed on This Market Yet"}
          </p>
          <p className="text-[12px] leading-5 text-[#57534E]">
            {network === "mainnet" && !programExecutable
              ? "Live Spark $PREDICT Mainnet probability is shown on the left. Switch to Devnet Sandbox to execute 1-click Protected Bets today."
              : "Deploy a permissionless 35¢ / 50¢ / 65¢ Call & Put option chain on this $PREDICT market via create_series to unlock 1-Click Protected Bets."}
          </p>
          {network === "devnet" || programExecutable ? (
            <button
              type="button"
              disabled={deployBusy}
              onClick={() => void handleDeployChainInline()}
              className="inline-flex h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 text-[14px] font-semibold text-white hover:bg-[#0D5E58] disabled:opacity-50"
            >
              {deployBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {deployBusy ? lifecycle.label || "Deploying Chain..." : "1-Click Deploy Option Chain"}
            </button>
          ) : null}
        </div>
        <RiskDisclosure />
      </div>
    );
  }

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
          <span className="text-[13px] font-semibold text-[#57534E]">Floor Strike (K)</span>
          <span className="text-[11px] font-medium text-[#8A8680]">
            Backed 1:1 by Cash-Secured Put
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {putSeriesList.map((s) => {
            const active = selectedPut?.seriesPda === s.seriesPda;
            const askPrice = s.bestAskPriceRaw ? Number(s.bestAskPriceRaw) / 1_000_000 : null;
            return (
              <button
                key={s.seriesPda}
                type="button"
                onClick={() => setSelectedSeriesPda(s.seriesPda)}
                className={`flex min-h-[52px] flex-col justify-center rounded-xl border px-3 py-1.5 text-left transition-all ${
                  active
                    ? "border-[#0F766E] bg-[#F0FDFA] text-[#141413] shadow-2xs"
                    : "border-[#E7E5E0] bg-white text-[#57534E] hover:border-[#0F766E]/60"
                }`}
              >
                <span className="font-mono text-[13px] font-bold tabular-nums text-[#141413]">
                  {formatStrikeCents(s.strikeBps)} Floor
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[#57534E]">
                  {askPrice != null ? `Put ${formatCents(askPrice, 1)}` : "No asks"}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Outcome Preview Box (#F0FDFA border #0F766E/20) */}
      {preview && selectedPut ? (
        <div className="rounded-2xl border border-[#0F766E]/25 bg-[#F0FDFA] p-4 space-y-3 text-[13px]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-bold text-[#0F766E]">
              <ShieldCheck className="h-4 w-4" />
              Guaranteed Floor
            </span>
            <span className="font-mono text-[16px] font-bold tabular-nums text-[#0F766E]">
              Min {formatUsdc(preview.guaranteedFloorUsdc)}
            </span>
          </div>

          {/* Visual Floor Retention Meter */}
          <div className="space-y-1">
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-white border border-[#0F766E]/15">
              <div
                className="h-full bg-[#0F766E] transition-all duration-300"
                style={{ width: `${preview.floorRetentionPct}%` }}
              />
            </div>
            <div className="flex justify-between font-mono text-[11px] tabular-nums text-[#57534E]">
              <span>{preview.floorRetentionPct.toFixed(0)}% capital floor if YES → 0¢</span>
              <span>Unhedged spot → $0.00</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-xl bg-white/90 p-2.5 border border-[#0F766E]/15">
            <div>
              <span className="text-[11px] font-medium text-[#8A8680]">Max Loss (Known)</span>
              <p className="font-mono text-[14px] font-bold tabular-nums text-[#B91C1C]">
                -{formatUsdc(preview.maxLossUsdc)}
              </p>
            </div>
            <div className="text-right">
              <span className="text-[11px] font-medium text-[#8A8680]">Net Profit if YES = $1</span>
              <p className="font-mono text-[14px] font-bold tabular-nums text-[#0F766E]">
                +{formatUsdc(preview.maxUpsideUsdc)} (+{preview.upsidePct.toFixed(0)}%)
              </p>
            </div>
          </div>

          {/* Plain-English Outcome Clarity */}
          <p className="rounded-lg bg-white/80 px-2.5 py-2 text-[11.5px] leading-4 text-[#57534E] border border-[#0F766E]/10">
            Spend <strong className="font-mono text-[#141413]">{formatUsdc(preview.effectiveSpend)}</strong> →
            If YES resolves <strong className="font-mono text-[#0F766E]">$1</strong>, collect{" "}
            <strong className="font-mono text-[#0F766E]">
              {formatUsdc(preview.effectiveSpend + preview.maxUpsideUsdc)}
            </strong>
            . Even if YES crashes to <strong className="font-mono text-[#B91C1C]">0¢</strong>, your Put
            guarantees <strong className="font-mono text-[#0F766E]">{formatUsdc(preview.guaranteedFloorUsdc)}</strong> back.
          </p>

          <div className="border-t border-[#0F766E]/15 pt-2.5 space-y-1 text-[11px] text-[#57534E]">
            <div className="flex items-center justify-between gap-2">
              <span>Atomic v0 Bundle</span>
              <span className="font-mono font-semibold text-[#141413]">
                {preview.qty.toFixed(2)} YES + {preview.qty.toFixed(2)} Put
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Fees ($PREDICT 2% + Protocol 0.5%)</span>
              <span className="font-mono tabular-nums text-[#57534E]">
                {formatUsdc(preview.pmAmmFeeUsdc + preview.protocolFeeUsdc, 3)}
              </span>
            </div>
            {preview.depthLimited ? (
              <p className="font-medium text-[#B45309]">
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
            <span className="inline-flex items-center gap-1.5 font-semibold">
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
        id="execute-protected-bet-btn"
        disabled={activePubkey ? !canExecute : false}
        onClick={() => void handleSubmit()}
        className="flex h-[52px] w-full items-center justify-center rounded-xl bg-[#0F766E] px-4 text-[15px] font-semibold text-white transition-all hover:bg-[#0D5E58] disabled:cursor-not-allowed disabled:opacity-45"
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
