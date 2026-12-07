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
import { GaussianContourArt } from "../ui/MarketVisuals";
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
    if (!Number.isFinite(budgetUsdc) || budgetUsdc <= 0) return "Enter a valid amount.";
    if (maxNotional != null && budgetUsdc > maxNotional) {
      return `Mainnet limit: max $${maxNotional.toFixed(0)} per trade.`;
    }
    if (maxNotional != null && preview && preview.putLiabilityUsdc > maxNotional) {
      return `Protected payout ($${preview.putLiabilityUsdc.toFixed(2)}) exceeds the $${maxNotional} Mainnet trade limit.`;
    }
    if (balances && budgetUsdc > balances.usdc) {
      return `Insufficient balance (${formatUsdc(balances.usdc)} available).`;
    }
    if (selectedPut && !selectedPut.bestAskPriceRaw) {
      return "No protection available at this level right now. Try another floor.";
    }
    return null;
  }, [balances, budgetStr, budgetUsdc, maxNotional, preview, selectedPut]);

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
      setLifecycle({ phase: "simulating", label: "Preparing order..." });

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
        if (!res.ok) throw new Error(data.error ?? "Unable to prepare Protected Bet");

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
          throw new Error("This market is currently unavailable");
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
        setLifecycle({ phase: "tx_failed", label: "Order failed", error: msg });
        pushToast({ tone: "danger", title: "Protected Bet Failed", description: msg });
      }
    }
  };

  if (putSeriesList.length === 0) {
    return (
      <div className="space-y-4">
        <div className="space-y-2.5 rounded-2xl border border-notice-border bg-notice-bg p-4 text-[13px]">
          <p className="font-bold text-ink">
            {network === "mainnet" && !programExecutable
              ? "Mainnet Options Opening Soon"
              : "Options Not Enabled on This Market Yet"}
          </p>
          <p className="text-[12px] leading-5 text-ink-secondary">
            {network === "mainnet" && !programExecutable
              ? "Switch to Testnet to try Protected Bets with free play funds."
              : "Enable 35¢ / 50¢ / 65¢ options on this market in one click to unlock Protected Bets."}
          </p>
          {network === "devnet" || programExecutable ? (
            <button
              type="button"
              disabled={deployBusy}
              onClick={() => void handleDeployChainInline()}
              className="btn-electric inline-flex h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px] font-semibold disabled:opacity-50"
            >
              {deployBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {deployBusy ? lifecycle.label || "Enabling Options..." : "Enable Options (1-Click)"}
            </button>
          ) : null}
        </div>
        <RiskDisclosure />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Unified Pay -> Protected Outcome Card (inspired by modern swap/order cards) */}
      <div className="relative overflow-hidden rounded-[22px] border border-border bg-surface-muted/75 p-4">
        <GaussianContourArt className="absolute -top-6 -right-10 h-[155px] w-[210px] opacity-60" />

        <div className="relative z-10 space-y-3.5">
          {/* You Pay Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[12px]">
              <label htmlFor="protected-bet-budget" className="font-medium text-ink-secondary">
                You pay
              </label>
              <span className="font-mono text-[11.5px] tabular-nums text-ink-muted">
                {balances ? `Balance ${formatUsdc(balances.usdc)}` : "USDC"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <input
                id="protected-bet-budget"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={budgetStr}
                placeholder="0.00"
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^0-9.]/g, "");
                  if ((cleaned.match(/\./g) ?? []).length <= 1) {
                    setBudgetStr(cleaned);
                  }
                }}
                className="w-full bg-transparent font-mono text-[30px] font-bold leading-none tracking-[-0.02em] tabular-nums text-ink placeholder:text-ink-muted focus:outline-none"
              />
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface-elevated px-3 py-1.5 font-mono text-[12px] font-bold text-ink">
                <span className="h-2 w-2 rounded-full bg-accent" />
                USDC
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {chips.map((c) => {
                const active = budgetStr === c.value;
                return (
                  <button
                    key={c.label}
                    type="button"
                    onClick={() => setBudgetStr(c.value)}
                    className={`h-7 rounded-full border px-2.5 font-mono text-[11.5px] font-semibold tabular-nums transition-colors ${
                      active
                        ? "border-accent bg-accent-soft text-accent-text"
                        : "border-border bg-surface/90 text-ink-secondary hover:border-border-strong hover:text-ink"
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="h-px w-full bg-border" />

          {/* You Get / Guaranteed Floor Preview */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-ink-secondary">If YES wins</p>
              <p className="mt-1 font-mono text-[24px] font-bold leading-none tracking-[-0.02em] tabular-nums text-call">
                {preview ? formatUsdc(preview.effectiveSpend + preview.maxUpsideUsdc) : "$0.00"}
              </p>
            </div>
            <div className="text-right">
              <p className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-accent-text">
                <ShieldCheck className="h-3.5 w-3.5" />
                Min floor
              </p>
              <p className="mt-1 font-mono text-[17px] font-bold leading-none tabular-nums text-ink">
                {preview ? formatUsdc(preview.guaranteedFloorUsdc) : "$0.00"}
              </p>
            </div>
          </div>

          {validationError ? (
            <p className="text-[12px] font-medium text-put" role="alert">
              {validationError}
            </p>
          ) : null}
        </div>
      </div>

      {/* Protection Floor Selector Pills */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[12px]">
          <span className="font-semibold text-ink-secondary">Protection floor</span>
          <span className="text-[11px] text-ink-muted">1:1 Put-backed</span>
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
                className={`flex min-h-[52px] flex-col justify-center rounded-2xl border px-3 py-1.5 text-left transition-all ${
                  active
                    ? "border-accent bg-accent-soft text-ink shadow-2xs"
                    : "border-border bg-surface text-ink-secondary hover:border-border-strong"
                }`}
              >
                <span className="font-mono text-[13px] font-bold tabular-nums text-ink">
                  {formatStrikeCents(s.strikeBps)} Floor
                </span>
                <span className="font-mono text-[11px] tabular-nums text-put">
                  {askPrice != null ? `Put ${formatCents(askPrice, 1)}` : "Unavailable"}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {lifecycle.phase !== "idle" ? (
        <div
          className={`rounded-2xl border px-3.5 py-2.5 text-[12px] ${
            lifecycle.phase === "finalized"
              ? "border-call-border bg-call-soft text-call"
              : lifecycle.phase === "tx_failed" || lifecycle.phase === "simulation_failed"
                ? "border-put-border bg-put-soft text-put"
                : "border-border bg-surface-muted text-ink"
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

      {/* Rounded-Full Primary CTA */}
      <button
        type="button"
        id="execute-protected-bet-btn"
        disabled={activePubkey ? !canExecute : false}
        onClick={() => void handleSubmit()}
        className="btn-electric flex h-[52px] w-full items-center justify-center rounded-full px-5 text-[15px] font-semibold disabled:cursor-not-allowed disabled:opacity-45"
      >
        {!activePubkey
          ? "Connect wallet to trade"
          : capabilities.isPaused
            ? "New Orders Paused"
            : isQuoteStale
              ? "Updating Prices..."
              : isBusy
                ? lifecycle.label
                : preview
                  ? `Place Protected Bet · ${formatUsdc(preview.effectiveSpend)}`
                  : "Enter Amount"}
      </button>

      {/* Clean Scannable Details Key-Value Card */}
      {preview && selectedPut ? (
        <div className="space-y-2.5 pt-1">
          <p className="text-[13px] font-bold tracking-[-0.01em] text-ink">Details</p>

          <div className="divide-y divide-border rounded-2xl border border-border bg-surface-muted/55 px-3.5 text-[12.5px]">
            <div className="flex items-center justify-between py-2.5">
              <span className="text-ink-muted">Guaranteed floor</span>
              <span className="font-mono font-bold tabular-nums text-accent-text">
                {formatUsdc(preview.guaranteedFloorUsdc)} ({preview.floorRetentionPct.toFixed(0)}%)
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-ink-muted">Max possible loss</span>
              <span className="font-mono font-bold tabular-nums text-put">
                -{formatUsdc(preview.maxLossUsdc)}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-ink-muted">Net profit if YES wins</span>
              <span className="font-mono font-bold tabular-nums text-call">
                +{formatUsdc(preview.maxUpsideUsdc)} (+{preview.upsidePct.toFixed(0)}%)
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-ink-muted">Position received</span>
              <span className="font-mono font-semibold tabular-nums text-ink">
                {preview.qty.toFixed(2)} YES + {preview.qty.toFixed(2)} Put
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-ink-muted">Est. swap &amp; protocol fee</span>
              <span className="font-mono tabular-nums text-ink-secondary">
                {formatUsdc(preview.pmAmmFeeUsdc + preview.protocolFeeUsdc, 3)}
              </span>
            </div>
          </div>

          {preview.depthLimited ? (
            <p className="text-[11.5px] font-medium text-ink-sand">
              Capped by available Put liquidity ({preview.qty.toFixed(2)} contracts).
            </p>
          ) : null}
        </div>
      ) : null}

      <RiskDisclosure />
    </div>
  );
}
