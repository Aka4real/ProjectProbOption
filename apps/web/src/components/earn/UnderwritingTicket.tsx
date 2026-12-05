"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ExternalLink, Info, RefreshCw } from "lucide-react";
import { PublicKey } from "@solana/web3.js";
import { useApp } from "../../features/capabilities/AppContext";
import type { MarketView, SeriesView, TxLifecycleState } from "../../features/capabilities/types";
import {
  API_BASE_URL,
  PM_AMM_SWAP_FEE_BPS,
  QUOTE_STALE_MS,
  solscanTxUrl,
} from "../../lib/constants";
import { formatCents, formatProbPct, formatStrikeCents, formatUsdc } from "../../lib/format";
import { Badge, NumericInput } from "../ui/Primitives";

export function UnderwritingTicket() {
  const {
    network,
    capabilities,
    apiOnline,
    activePubkey,
    balances,
    sdk,
    markets,
    selectedMarketId,
    setSelectedMarketId,
    isQuoteStale,
    setWalletModalOpen,
    executeSignedV0Base64,
    executeInstructionsDirect,
    pushToast,
  } = useApp();

  const [strategy, setStrategy] = useState<"covered_call" | "cash_secured_put">("covered_call");
  const targetSide = strategy === "covered_call" ? "call" : "put";

  const activeMarket: MarketView | null = useMemo(
    () => markets.find((m) => m.id === selectedMarketId) ?? markets[0] ?? null,
    [markets, selectedMarketId],
  );

  const matchingSeries = useMemo(
    () =>
      (activeMarket?.series ?? [])
        .filter((s) => s.side === targetSide)
        .sort((a, b) => a.strikeBps - b.strikeBps),
    [activeMarket, targetSide],
  );

  const [selectedSeriesPda, setSelectedSeriesPda] = useState<string>("");
  const [qtyStr, setQtyStr] = useState("10");
  const [askPriceStr, setAskPriceStr] = useState("");
  const [lifecycle, setLifecycle] = useState<TxLifecycleState>({ phase: "idle", label: "" });

  useEffect(() => {
    if (
      matchingSeries.length > 0 &&
      !matchingSeries.some((s) => s.seriesPda === selectedSeriesPda)
    ) {
      setSelectedSeriesPda(matchingSeries[0].seriesPda);
    }
  }, [matchingSeries, selectedSeriesPda]);

  const selectedSeries: SeriesView | null = useMemo(
    () =>
      matchingSeries.find((s) => s.seriesPda === selectedSeriesPda) ?? matchingSeries[0] ?? null,
    [matchingSeries, selectedSeriesPda],
  );

  const suggestedAsk = useMemo(() => {
    if (!selectedSeries?.bvnFairUsdc) return null;
    // Live BVN fair value + 2% spread, bounded inside (0.005, 0.99)
    return Math.min(0.99, Math.max(0.005, selectedSeries.bvnFairUsdc * 1.02));
  }, [selectedSeries]);

  // Pre-fill ask price with live BVN fair value + spread when switching series
  useEffect(() => {
    if (suggestedAsk != null) {
      setAskPriceStr(suggestedAsk.toFixed(4));
    } else {
      setAskPriceStr("");
    }
  }, [selectedSeries?.seriesPda, suggestedAsk]);

  const qty = Number(qtyStr);
  const askPrice = Number(askPriceStr);
  const maxNotional = capabilities.maxNotionalUsdc;

  const preview = useMemo(() => {
    if (!selectedSeries || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(askPrice) || askPrice <= 0) {
      return null;
    }
    const upfrontPremiumUsdc = qty * askPrice;
    const spotYes = activeMarket?.spotYes ?? 0.5;
    const pmAmmGrossMult = 1 / (1 - PM_AMM_SWAP_FEE_BPS / 10_000);

    if (strategy === "covered_call") {
      // Atomic USDC -> YES swap + post_ask(Call) locking `qty` YES tokens
      const estUsdcForYesSwap = qty * spotYes * pmAmmGrossMult;
      const estPmAmmFee = estUsdcForYesSwap * (PM_AMM_SWAP_FEE_BPS / 10_000);
      const maxLiabilityUsdc = qty * (1 - selectedSeries.strike);
      return {
        upfrontPremiumUsdc,
        collateralLabel: `${qty.toFixed(2)} YES tokens`,
        estUsdcRequired: estUsdcForYesSwap,
        estPmAmmFee,
        maxLiabilityUsdc,
        assignedSettlement: `${formatUsdc(qty * selectedSeries.strike)} USDC`,
      };
    }

    // Cash-Secured Put: locks qty * K USDC directly
    const lockedUsdc = qty * selectedSeries.strike;
    return {
      upfrontPremiumUsdc,
      collateralLabel: `${formatUsdc(lockedUsdc)} USDC`,
      estUsdcRequired: lockedUsdc,
      estPmAmmFee: 0,
      maxLiabilityUsdc: lockedUsdc,
      assignedSettlement: `${qty.toFixed(2)} YES tokens`,
    };
  }, [activeMarket?.spotYes, askPrice, qty, selectedSeries, strategy]);

  const validationError = useMemo(() => {
    if (!qtyStr || !askPriceStr) return null;
    if (!Number.isFinite(qty) || qty <= 0) return "Enter a valid contract quantity.";
    if (!Number.isFinite(askPrice) || askPrice <= 0 || askPrice >= 1) {
      return "Ask price must be strictly between $0.0001 and $0.9999.";
    }
    if (maxNotional != null && preview && preview.maxLiabilityUsdc > maxNotional) {
      return `Worst-case contractual liability (${formatUsdc(preview.maxLiabilityUsdc)}) exceeds $${maxNotional} Mainnet Beta cap.`;
    }
    if (balances && preview && preview.estUsdcRequired > balances.usdc) {
      return `Insufficient ${capabilities.isDevnetSandbox ? "devUSDC" : "USDC"} (${formatUsdc(balances.usdc)} available).`;
    }
    return null;
  }, [askPrice, askPriceStr, balances, capabilities.isDevnetSandbox, maxNotional, preview, qty, qtyStr]);

  const isBusy =
    lifecycle.phase === "requesting_quote" ||
    lifecycle.phase === "simulating" ||
    lifecycle.phase === "awaiting_signature" ||
    lifecycle.phase === "confirming";

  const canExecute =
    Boolean(activeMarket && selectedSeries && preview && !validationError) &&
    !capabilities.isPaused &&
    !isQuoteStale &&
    !isBusy;

  const handleSubmit = async () => {
    if (!activePubkey) {
      setWalletModalOpen(true);
      return;
    }
    if (!activeMarket || !selectedSeries || !preview || !canExecute) return;

    const qtyRaw = BigInt(Math.max(1, Math.floor(qty * 1_000_000)));
    const pricePerUnitRaw = BigInt(Math.max(1, Math.round(askPrice * 1_000_000)));
    const txType = strategy === "covered_call" ? "earn_covered_call" : "earn_cash_secured_put";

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
      setLifecycle({ phase: "simulating", label: "Simulating CU & Collateral Lock..." });

      if (apiOnline) {
        const res = await fetch(`${API_BASE_URL}/api/tx/earn-write`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            maker: activePubkey.toBase58(),
            seriesPda: selectedSeries.seriesPda,
            qtyRaw: qtyRaw.toString(),
            pricePerUnitRaw: pricePerUnitRaw.toString(),
            bufferBps: 50,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Underwriting build failed");

        await executeSignedV0Base64({
          label: strategy === "covered_call" ? "Covered Call Ask" : "Cash-Secured Put Ask",
          txBase64: data.transactionBase64,
          blockhash: data.blockhash,
          lastValidBlockHeight: data.lastValidBlockHeight,
          quoteExpiresAtMs: data.expiresAtMs ?? Date.now() + QUOTE_STALE_MS,
          txType,
          isPmAmmSwap: strategy === "covered_call",
          pmAmmVolumeUsdcRaw: data.summary?.usdcSwapInRaw ?? "0",
          pmAmmFeeUsdcRaw: data.summary?.pmAmmSwapFeeUsdcRaw ?? "0",
          notionalUsdcRaw: data.summary?.upfrontPremiumIfFilledUsdcRaw ?? "0",
          seriesPda: selectedSeries.seriesPda,
          marketPda: activeMarket.marketPda,
          onLifecycle: trackLifecycle,
        });
      } else {
        const series = await sdk.fetchSeries(new PublicKey(selectedSeries.seriesPda));
        if (!series) throw new Error("OptionSeries not found on-chain");
        let instructions;
        let swapVol = "0";
        let swapFee = "0";
        if (strategy === "covered_call") {
          const mAcc = await sdk.pmAmm.fetchMarket(series.pmAmmMarket);
          if (!mAcc) throw new Error("Underlying pm-AMM market not found");
          const cc = await sdk.buildCoveredCallWriteIxs({
            maker: activePubkey,
            marketPda: series.pmAmmMarket,
            marketAccount: mAcc,
            callSeries: series,
            qtyRaw,
            pricePerUnitRaw,
            bufferBps: 50,
          });
          instructions = cc.instructions;
          swapVol = String(cc.usdcInRaw);
          swapFee = String(cc.pmAmmSwapFeeUsdcRaw);
        } else {
          instructions = await sdk.buildCashSecuredPutWriteIxs({
            maker: activePubkey,
            putSeries: series,
            qtyRaw,
            pricePerUnitRaw,
          });
        }

        await executeInstructionsDirect({
          label: strategy === "covered_call" ? "Covered Call Ask" : "Cash-Secured Put Ask",
          instructions,
          quoteExpiresAtMs: Date.now() + QUOTE_STALE_MS,
          txType,
          isPmAmmSwap: strategy === "covered_call",
          pmAmmVolumeUsdcRaw: swapVol,
          pmAmmFeeUsdcRaw: swapFee,
          notionalUsdcRaw: Math.round(preview.upfrontPremiumUsdc * 1_000_000).toString(),
          seriesPda: selectedSeries.seriesPda,
          marketPda: activeMarket.marketPda,
          onLifecycle: trackLifecycle,
        });
      }
    } catch (err) {
      if (!executionHandled) {
        const msg = err instanceof Error ? err.message : String(err);
        setLifecycle({ phase: "tx_failed", label: "Underwriting failed", error: msg });
        pushToast({ tone: "danger", title: "Post Ask Failed", description: msg });
      }
    }
  };

  return (
    <section className="editorial-card rounded-2xl p-4 md:p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-[18px] font-semibold tracking-[-0.01em] text-[#141413]">
            1-Click P2P Underwriting
          </h2>
          <p className="text-[12px] text-[#57534E]">
            Post a fully-collateralized ask on-chain. Premium settles immediately on fill.
          </p>
        </div>
        <Badge tone="brand">100% BACKED</Badge>
      </div>

      {/* Strategy Toggle */}
      <div
        className="grid grid-cols-2 gap-1 rounded-xl bg-[#F3F2EE] p-1"
        role="tablist"
        aria-label="Underwriting strategy"
      >
        <button
          type="button"
          role="tab"
          aria-selected={strategy === "covered_call"}
          onClick={() => setStrategy("covered_call")}
          className={`flex min-h-[48px] flex-col items-center justify-center rounded-lg px-2 py-1.5 transition-colors ${
            strategy === "covered_call"
              ? "bg-white text-[#141413] shadow-2xs"
              : "text-[#57534E] hover:text-[#141413]"
          }`}
        >
          <span className="text-[13px] font-semibold">Covered Call</span>
          <span className="text-[11px] text-[#0F766E]">1 tx · Swap YES + Ask</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={strategy === "cash_secured_put"}
          onClick={() => setStrategy("cash_secured_put")}
          className={`flex min-h-[48px] flex-col items-center justify-center rounded-lg px-2 py-1.5 transition-colors ${
            strategy === "cash_secured_put"
              ? "bg-white text-[#141413] shadow-2xs"
              : "text-[#57534E] hover:text-[#141413]"
          }`}
        >
          <span className="text-[13px] font-semibold">Cash-Secured Put</span>
          <span className="text-[11px] text-[#57534E]">Lock USDC at Strike K</span>
        </button>
      </div>

      {/* Market Selector */}
      {markets.length > 0 ? (
        <div className="space-y-1.5">
          <label htmlFor="earn-market-select" className="text-[13px] font-semibold text-[#57534E]">
            Underlying Prediction Market
          </label>
          <select
            id="earn-market-select"
            value={activeMarket?.id ?? ""}
            onChange={(e) => setSelectedMarketId(e.target.value)}
            className="min-h-[46px] w-full rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3 text-[13px] font-semibold text-[#141413] focus:border-[#0F766E] focus:bg-white focus:outline-none"
          >
            {markets.map((m) => (
              <option key={m.id} value={m.id}>
                [{m.category}] {m.question} (YES{" "}
                {m.spotYes != null ? formatProbPct(m.spotYes, 0) : "--"} · {m.series.length} series)
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {/* Strike Selector */}
      <div className="space-y-2">
        <span className="text-[13px] font-semibold text-[#57534E]">Strike (K)</span>
        {matchingSeries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#B45309]/35 bg-[#FFFBEB] p-3.5 space-y-2 text-[12px] text-[#57534E]">
            <p className="font-semibold text-[#141413]">
              No {targetSide === "call" ? "Call" : "Put"} series deployed on this market yet.
            </p>
            <p>
              Use <strong>List &amp; Underwrite New Market</strong> above to deploy a permissionless
              35¢ / 50¢ / 65¢ chain on this $PREDICT market first.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {matchingSeries.map((s) => {
              const active = selectedSeries?.seriesPda === s.seriesPda;
              return (
                <button
                  key={s.seriesPda}
                  type="button"
                  onClick={() => setSelectedSeriesPda(s.seriesPda)}
                  className={`flex min-h-[50px] flex-col justify-center rounded-xl border px-3 py-1.5 text-left transition-all ${
                    active
                      ? "border-[#0F766E] bg-[#F0FDFA] shadow-2xs"
                      : "border-[#E7E5E0] bg-white hover:border-[#0F766E]/60"
                  }`}
                >
                  <span className="font-mono text-[13px] font-bold tabular-nums text-[#141413]">
                    {formatStrikeCents(s.strikeBps)} {targetSide === "call" ? "Call" : "Put"}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-[#57534E]">
                    BVN {s.bvnFairUsdc != null ? formatCents(s.bvnFairUsdc, 1) : "—"}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Quantity & Ask Price Inputs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <NumericInput
          id="earn-qty-input"
          label="Contracts to Write"
          value={qtyStr}
          onChange={setQtyStr}
          suffix="QTY"
          chips={[
            { label: "5", value: "5" },
            { label: "10", value: "10" },
            { label: "25", value: "25" },
          ]}
        />

        <div className="space-y-1.5">
          <NumericInput
            id="earn-ask-price"
            label="Ask Price / Unit"
            value={askPriceStr}
            onChange={setAskPriceStr}
            suffix="USDC"
            helper={suggestedAsk != null ? `BVN+2%: ${suggestedAsk.toFixed(4)}` : undefined}
          />
          {suggestedAsk != null ? (
            <button
              type="button"
              onClick={() => setAskPriceStr(suggestedAsk.toFixed(4))}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F766E] hover:underline"
            >
              <RefreshCw className="h-3 w-3" /> Reset to BVN Fair + 2%
            </button>
          ) : null}
        </div>
      </div>

      {validationError ? (
        <p className="text-[12px] font-medium text-[#B91C1C]" role="alert">
          {validationError}
        </p>
      ) : null}

      {/* Honest Upfront Premium Display — NEVER FABRICATED APY */}
      {preview && selectedSeries ? (
        <div className="rounded-2xl border border-[#0F766E]/20 bg-[#F0FDFA] p-4 space-y-2.5 text-[13px]">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#0F766E]">Upfront Premium Earned</span>
            <span className="font-mono text-[18px] font-semibold tabular-nums text-[#0F766E]">
              +{formatUsdc(preview.upfrontPremiumUsdc, 2)} USDC
            </span>
          </div>
          <p className="text-[11px] text-[#57534E]">
            Paid immediately to your wallet when a buyer fills your ask. No fabricated APY.
          </p>

          <div className="border-t border-[#0F766E]/15 pt-2.5 space-y-1.5 text-[12px]">
            <div className="flex items-center justify-between">
              <span className="text-[#57534E]">Collateral Locked On-Chain</span>
              <span className="font-mono font-semibold tabular-nums text-[#141413]">
                {preview.collateralLabel}
              </span>
            </div>
            {strategy === "covered_call" ? (
              <div className="flex items-center justify-between">
                <span className="text-[#57534E]">Atomic $PREDICT Swap (incl. 2% fee)</span>
                <span className="font-mono tabular-nums text-[#141413]">
                  ~{formatUsdc(preview.estUsdcRequired, 2)} USDC
                </span>
              </div>
            ) : null}
            <div className="flex items-center justify-between">
              <span className="text-[#57534E]">If Assigned (Physical Settlement)</span>
              <span className="font-mono tabular-nums text-[#141413]">
                Receive {preview.assignedSettlement}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {/* Mandatory Paid-Risk Disclosure (Section 4.3.A) */}
      <div className="flex items-start gap-2 rounded-xl border border-[#B45309]/25 bg-[#FFFBEB] px-3.5 py-2.5 text-[12px] leading-4 text-[#57534E]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
        <p>
          You are paid upfront to take directional/assignment risk. If assigned, your collateral
          settles physically at strike K.
        </p>
      </div>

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

      <button
        type="button"
        disabled={activePubkey ? !canExecute : false}
        onClick={() => void handleSubmit()}
        className="flex h-[52px] w-full items-center justify-center rounded-xl bg-[#0F766E] px-4 text-[15px] font-semibold text-white transition-colors hover:bg-[#0D5E58] disabled:cursor-not-allowed disabled:opacity-45"
      >
        {!activePubkey
          ? "Connect Wallet to Underwrite"
          : capabilities.isPaused
            ? "New Asks Paused"
            : isQuoteStale
              ? "Refreshing Live Quote..."
              : isBusy
                ? lifecycle.label
                : strategy === "covered_call"
                  ? "Write Covered Call (1 Tx)"
                  : "Write Cash-Secured Put"}
      </button>
    </section>
  );
}
