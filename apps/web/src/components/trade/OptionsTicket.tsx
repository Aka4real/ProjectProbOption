"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, ExternalLink, Loader2, Sparkles } from "lucide-react";
import { PublicKey } from "@solana/web3.js";
import { callCeiling, putCeiling } from "@prob-option/math";
import { useApp } from "../../features/capabilities/AppContext";
import type { MarketView, SeriesView, TxLifecycleState } from "../../features/capabilities/types";
import {
  API_BASE_URL,
  PROTOCOL_BUYER_FEE_BPS,
  QUOTE_STALE_MS,
  solscanTxUrl,
} from "../../lib/constants";
import {
  formatCents,
  formatProbPct,
  formatStrikeCents,
  formatUsdc,
} from "../../lib/format";
import { NumericInput } from "../ui/Primitives";
import type { PayoffPreviewModel } from "./PayoffChart";
import { RiskDisclosure } from "./RiskDisclosure";

export function OptionsTicket({
  market,
  externalSide,
  selectedSeriesPda: externalSeriesPda,
  onSelectLeg,
  onPreviewChange,
}: {
  market: MarketView;
  externalSide?: "call" | "put";
  selectedSeriesPda?: string | null;
  onSelectLeg?: (side: "call" | "put", seriesPda: string) => void;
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

  const [internalSide, setInternalSide] = useState<"call" | "put">("call");
  const side = externalSide ?? internalSide;

  const sideSeries = useMemo(
    () =>
      market.series
        .filter((s) => s.side === side)
        .sort((a, b) => a.strikeBps - b.strikeBps),
    [market.series, side],
  );

  const [internalSeriesPda, setInternalSeriesPda] = useState<string>(
    sideSeries[0]?.seriesPda ?? "",
  );
  const [qtyStr, setQtyStr] = useState("10");
  const [showGreeks, setShowGreeks] = useState(false);
  const [lifecycle, setLifecycle] = useState<TxLifecycleState>({ phase: "idle", label: "" });
  const [deployBusy, setDeployBusy] = useState(false);

  const activeSeriesPda =
    externalSeriesPda && sideSeries.some((s) => s.seriesPda === externalSeriesPda)
      ? externalSeriesPda
      : internalSeriesPda;

  const handleSideSwitch = (nextSide: "call" | "put") => {
    setInternalSide(nextSide);
    const nextList = market.series
      .filter((s) => s.side === nextSide)
      .sort((a, b) => a.strikeBps - b.strikeBps);
    const target = nextList[Math.floor(nextList.length / 2)]?.seriesPda ?? nextList[0]?.seriesPda ?? "";
    setInternalSeriesPda(target);
    if (target) onSelectLeg?.(nextSide, target);
  };

  useEffect(() => {
    if (sideSeries.length > 0 && !sideSeries.some((s) => s.seriesPda === activeSeriesPda)) {
      const mid = sideSeries[Math.floor(sideSeries.length / 2)]?.seriesPda ?? sideSeries[0].seriesPda;
      setInternalSeriesPda(mid);
      onSelectLeg?.(side, mid);
    }
  }, [activeSeriesPda, onSelectLeg, side, sideSeries]);

  const selectedSeries: SeriesView | null = useMemo(
    () => sideSeries.find((s) => s.seriesPda === activeSeriesPda) ?? sideSeries[0] ?? null,
    [activeSeriesPda, sideSeries],
  );

  const qty = Number(qtyStr);
  const maxNotional = capabilities.maxNotionalUsdc;

  const preview = useMemo(() => {
    if (!selectedSeries || !Number.isFinite(qty) || qty <= 0) return null;
    if (selectedSeries.asks.length === 0) return null;

    let rem = qty;
    let totalPremium = 0;
    let filled = 0;
    let highestAskRaw = 0n;

    for (const ask of selectedSeries.asks) {
      if (rem <= 1e-9) break;
      const askQty = Number(ask.remainingQtyRaw) / 1_000_000;
      const askPrice = Number(ask.pricePerUnitRaw) / 1_000_000;
      const take = Math.min(rem, askQty);
      if (take > 0) {
        totalPremium += take * askPrice;
        filled += take;
        rem -= take;
        const pBig = BigInt(ask.pricePerUnitRaw);
        if (pBig > highestAskRaw) highestAskRaw = pBig;
      }
    }

    if (filled <= 0) return null;
    const protocolFee = totalPremium * (PROTOCOL_BUYER_FEE_BPS / 10_000);
    const totalCost = totalPremium + protocolFee;
    const avgCostPerContract = totalCost / filled;
    const maxPayout =
      selectedSeries.side === "call"
        ? filled * (1 - selectedSeries.strike)
        : filled * selectedSeries.strike;
    const breakeven =
      selectedSeries.side === "call"
        ? selectedSeries.strike + avgCostPerContract
        : selectedSeries.strike - avgCostPerContract;
    const leverage = totalCost > 0 ? maxPayout / totalCost : 0;

    return {
      filled,
      insufficientDepth: filled + 1e-6 < qty,
      totalPremium,
      protocolFee,
      totalCost,
      avgCostPerContract,
      maxPayout,
      breakeven,
      leverage,
      highestAskRaw,
    };
  }, [qty, selectedSeries]);

  useEffect(() => {
    if (!preview || !selectedSeries || market.spotYes == null) {
      onPreviewChange(null);
      return;
    }
    onPreviewChange({
      mode: "option",
      side: selectedSeries.side,
      spotYes: market.spotYes,
      strike: selectedSeries.strike,
      qty: preview.filled,
      upfrontCostUsdc: preview.totalCost,
      optionExpiryTs: selectedSeries.optionExpiryTs,
      eventExpiryTs: selectedSeries.eventExpiryTs,
    });
  }, [market.spotYes, onPreviewChange, preview, selectedSeries]);

  const validationError = useMemo(() => {
    if (!qtyStr) return null;
    if (!Number.isFinite(qty) || qty <= 0) return "Enter a valid contract quantity.";
    if (!selectedSeries) return "No series available for this side.";
    if (selectedSeries.asks.length === 0) return "No open asks at this strike.";
    if (preview?.insufficientDepth) {
      return `Only ${preview.filled.toFixed(2)} contracts available on the orderbook.`;
    }
    if (maxNotional != null && preview && preview.maxPayout > maxNotional) {
      return `Worst-case contractual liability ($${preview.maxPayout.toFixed(2)}) exceeds $${maxNotional} Mainnet Beta cap.`;
    }
    if (balances && preview && preview.totalCost > balances.usdc) {
      return `Insufficient ${capabilities.isDevnetSandbox ? "devUSDC" : "USDC"} (${formatUsdc(balances.usdc)} available).`;
    }
    return null;
  }, [balances, capabilities.isDevnetSandbox, maxNotional, preview, qty, qtyStr, selectedSeries]);

  const isBusy =
    lifecycle.phase === "requesting_quote" ||
    lifecycle.phase === "simulating" ||
    lifecycle.phase === "awaiting_signature" ||
    lifecycle.phase === "confirming";

  const canExecute =
    Boolean(selectedSeries && preview && !validationError) &&
    !capabilities.isPaused &&
    !isQuoteStale &&
    !isBusy;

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
      // handled in lifecycle
    } finally {
      setDeployBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (!activePubkey) {
      setWalletModalOpen(true);
      return;
    }
    if (!selectedSeries || !preview || !canExecute) return;

    const qtyRaw = BigInt(Math.max(1, Math.floor(preview.filled * 1_000_000)));
    const maxPricePerUnitRaw = (preview.highestAskRaw * 102n) / 100n + 1000n;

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
        const res = await fetch(`${API_BASE_URL}/api/tx/buy-option`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            buyer: activePubkey.toBase58(),
            seriesPda: selectedSeries.seriesPda,
            qtyRaw: qtyRaw.toString(),
            maxPricePerUnitRaw: maxPricePerUnitRaw.toString(),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Option quote failed");

        await executeSignedV0Base64({
          label: `Buy ${selectedSeries.side === "call" ? "Call" : "Put"}`,
          txBase64: data.transactionBase64,
          blockhash: data.blockhash,
          lastValidBlockHeight: data.lastValidBlockHeight,
          quoteExpiresAtMs: data.expiresAtMs ?? Date.now() + QUOTE_STALE_MS,
          txType: "buy_option",
          isPmAmmSwap: false,
          notionalUsdcRaw: data.plan?.totalCostUsdcRaw ?? "0",
          seriesPda: selectedSeries.seriesPda,
          marketPda: market.marketPda,
          onLifecycle: trackLifecycle,
        });
      } else {
        const [config, series] = await Promise.all([
          sdk.fetchProtocolConfig(),
          sdk.fetchSeries(new PublicKey(selectedSeries.seriesPda)),
        ]);
        if (!config || !series) throw new Error("OptionSeries not found on-chain");
        const built = await sdk.buildBuyOptionIxs({
          buyer: activePubkey,
          series,
          config,
          qtyRaw,
          maxPricePerUnitRaw,
        });
        await executeInstructionsDirect({
          label: `Buy ${selectedSeries.side === "call" ? "Call" : "Put"}`,
          instructions: built.instructions,
          quoteExpiresAtMs: Date.now() + QUOTE_STALE_MS,
          txType: "buy_option",
          isPmAmmSwap: false,
          notionalUsdcRaw: built.plan.totalCostUsdc.toString(),
          seriesPda: selectedSeries.seriesPda,
          marketPda: market.marketPda,
          onLifecycle: trackLifecycle,
        });
      }
    } catch (err) {
      if (!executionHandled) {
        const msg = err instanceof Error ? err.message : String(err);
        setLifecycle({ phase: "tx_failed", label: "Execution failed", error: msg });
        pushToast({ tone: "danger", title: "Buy Option Failed", description: msg });
      }
    }
  };

  const ceilingVal =
    selectedSeries && market.spotYes != null
      ? selectedSeries.side === "call"
        ? callCeiling(market.spotYes, selectedSeries.strike)
        : putCeiling(market.spotYes, selectedSeries.strike)
      : null;

  return (
    <div className="space-y-4">
      {/* Side Toggle: Buy Call (Emerald) | Buy Put (Terracotta) */}
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Option side">
        <button
          type="button"
          onClick={() => handleSideSwitch("call")}
          className={`min-h-[46px] rounded-xl border text-[13px] font-bold transition-all ${
            side === "call"
              ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E] shadow-2xs"
              : "border-[#E7E5E0] bg-white text-[#57534E] hover:text-[#141413]"
          }`}
        >
          Buy Call (YES Up)
        </button>
        <button
          type="button"
          onClick={() => handleSideSwitch("put")}
          className={`min-h-[46px] rounded-xl border text-[13px] font-bold transition-all ${
            side === "put"
              ? "border-[#B91C1C] bg-[#FEF2F2] text-[#B91C1C] shadow-2xs"
              : "border-[#E7E5E0] bg-white text-[#57534E] hover:text-[#141413]"
          }`}
        >
          Buy Put (YES Down)
        </button>
      </div>

      {/* Strike Selector */}
      {sideSeries.length === 0 ? (
        <div className="rounded-2xl border border-[#B45309]/25 bg-[#FFFBEB] p-4 space-y-2.5 text-[13px]">
          <p className="font-bold text-[#141413]">
            No {side === "call" ? "Call" : "Put"} Series Listed Yet
          </p>
          <p className="text-[12px] text-[#57534E]">
            Deploy a permissionless 35¢ / 50¢ / 65¢ Call &amp; Put chain on this $PREDICT market in
            one click.
          </p>
          {network === "devnet" || programExecutable ? (
            <button
              type="button"
              disabled={deployBusy}
              onClick={() => void handleDeployChainInline()}
              className="inline-flex h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 text-[13px] font-semibold text-white hover:bg-[#0D5E58] disabled:opacity-50"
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
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#57534E]">
              Strike (K) &amp; Live Ask
            </span>
            <span className="text-[11px] font-medium text-[#8A8680]">BVN-quoted P2P book</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {sideSeries.map((s) => {
              const active = selectedSeries?.seriesPda === s.seriesPda;
              const bestAsk = s.bestAskPriceRaw ? Number(s.bestAskPriceRaw) / 1_000_000 : null;
              return (
                <button
                  key={s.seriesPda}
                  type="button"
                  onClick={() => {
                    setInternalSeriesPda(s.seriesPda);
                    onSelectLeg?.(side, s.seriesPda);
                  }}
                  className={`flex min-h-[52px] flex-col justify-center rounded-xl border px-3 py-1.5 text-left transition-all ${
                    active
                      ? side === "call"
                        ? "border-[#0F766E] bg-[#F0FDFA] shadow-2xs"
                        : "border-[#B91C1C] bg-[#FEF2F2] shadow-2xs"
                      : "border-[#E7E5E0] bg-white hover:border-[#141413]/40"
                  }`}
                >
                  <span className="font-mono text-[13px] font-bold tabular-nums text-[#141413]">
                    {formatStrikeCents(s.strikeBps)} {side === "call" ? "Call" : "Put"}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-[#57534E]">
                    {bestAsk != null ? `Ask ${formatCents(bestAsk, 1)}` : "No asks"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Quantity Input */}
      <NumericInput
        id="option-qty-input"
        label="Contract Quantity"
        value={qtyStr}
        onChange={setQtyStr}
        suffix="CONTRACTS"
        helper={balances ? `Bal: ${formatUsdc(balances.usdc)}` : undefined}
        error={validationError}
        chips={[
          { label: "5", value: "5" },
          { label: "10", value: "10" },
          { label: "25", value: "25" },
          ...(capabilities.isDevnetSandbox ? [{ label: "50", value: "50" }] : []),
        ]}
      />

      {/* 2x2 Metrics Grid */}
      {preview && selectedSeries ? (
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3">
            <p className="text-[11px] font-medium text-[#8A8680]">Upfront Cost (Max Loss)</p>
            <p className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-[#B91C1C]">
              {formatUsdc(preview.totalCost)}
            </p>
            <p className="font-mono text-[10px] tabular-nums text-[#8A8680]">
              incl. {formatUsdc(preview.protocolFee, 3)} fee (0.5%)
            </p>
          </div>

          <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3">
            <p className="text-[11px] font-medium text-[#8A8680]">Breakeven YES</p>
            <p className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-[#141413]">
              {formatProbPct(Math.min(1, Math.max(0, preview.breakeven)), 1)}
            </p>
            <p className="font-mono text-[10px] tabular-nums text-[#8A8680]">
              Avg {formatCents(preview.avgCostPerContract, 1)} / contract
            </p>
          </div>

          <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3">
            <p className="text-[11px] font-medium text-[#8A8680]">
              Max Payout ({side === "call" ? "$1 − K" : "K"})
            </p>
            <p className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-[#0F766E]">
              {formatUsdc(preview.maxPayout)}
            </p>
          </div>

          <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3">
            <p className="text-[11px] font-medium text-[#8A8680]">Effective Leverage</p>
            <p className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-[#141413]">
              {preview.leverage.toFixed(2)}x
            </p>
          </div>
        </div>
      ) : null}

      {/* Robinhood-inspired Plain-English Consequence Summary */}
      {preview && selectedSeries ? (
        <div className="rounded-xl border border-[#E7E5E0] bg-white px-3.5 py-2.5 text-[12px] leading-5 text-[#57534E]">
          <p className="text-[11px] font-bold uppercase tracking-[0.03em] text-[#8A8680]">
            Plain-English Outcome
          </p>
          <p className="mt-1">
            Pay{" "}
            <strong className="font-mono tabular-nums text-[#141413]">
              {formatUsdc(preview.totalCost)}
            </strong>{" "}
            upfront.{" "}
            {side === "call" ? (
              <>
                If YES reaches <strong className="font-mono text-[#0F766E]">100¢</strong>, payout is{" "}
                <strong className="font-mono text-[#0F766E]">
                  {formatUsdc(preview.maxPayout)}
                </strong>{" "}
                (net{" "}
                <strong className="font-mono text-[#0F766E]">
                  +{formatUsdc(Math.max(0, preview.maxPayout - preview.totalCost))}
                </strong>
                ). Below{" "}
                <strong className="font-mono text-[#141413]">
                  {formatStrikeCents(selectedSeries.strikeBps)}
                </strong>{" "}
                at expiry, loss is strictly capped at{" "}
                <strong className="font-mono text-[#B91C1C]">
                  {formatUsdc(preview.totalCost)}
                </strong>
                .
              </>
            ) : (
              <>
                If YES drops to <strong className="font-mono text-[#0F766E]">0¢</strong>, payout is{" "}
                <strong className="font-mono text-[#0F766E]">
                  {formatUsdc(preview.maxPayout)}
                </strong>{" "}
                (net{" "}
                <strong className="font-mono text-[#0F766E]">
                  +{formatUsdc(Math.max(0, preview.maxPayout - preview.totalCost))}
                </strong>
                ). Above{" "}
                <strong className="font-mono text-[#141413]">
                  {formatStrikeCents(selectedSeries.strikeBps)}
                </strong>{" "}
                at expiry, loss is strictly capped at{" "}
                <strong className="font-mono text-[#B91C1C]">
                  {formatUsdc(preview.totalCost)}
                </strong>
                .
              </>
            )}
          </p>
        </div>
      ) : null}

      {/* Progressive Disclosure: BVN Fair Value & Greeks */}
      {selectedSeries?.greeks ? (
        <div className="rounded-xl border border-[#E7E5E0] bg-white">
          <button
            type="button"
            onClick={() => setShowGreeks((v) => !v)}
            className="flex min-h-[42px] w-full items-center justify-between px-3.5 text-[12px] font-semibold text-[#57534E] hover:text-[#141413]"
          >
            <span>BVN Fair Value &amp; Greeks</span>
            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[#141413]">
              {selectedSeries.bvnFairUsdc != null
                ? `Fair ${formatCents(selectedSeries.bvnFairUsdc, 2)}`
                : ""}
              {showGreeks ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </span>
          </button>
          {showGreeks ? (
            <div className="grid grid-cols-2 gap-2 border-t border-[#E7E5E0] px-3.5 py-3 text-[12px]">
              <div className="flex justify-between">
                <span className="text-[#8A8680]">Delta (Δ)</span>
                <span className="font-mono tabular-nums text-[#141413]">
                  {(side === "call"
                    ? selectedSeries.greeks.deltaCall
                    : selectedSeries.greeks.deltaPut
                  ).toFixed(3)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8A8680]">Catalyst-Vega</span>
                <span className="font-mono tabular-nums text-[#141413]">
                  {selectedSeries.greeks.catalystVega.toFixed(3)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8A8680]">Gamma (Γ)</span>
                <span className="font-mono tabular-nums text-[#141413]">
                  {selectedSeries.greeks.gamma.toFixed(3)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8A8680]">No-Arb Ceiling</span>
                <span className="font-mono tabular-nums text-[#0F766E]">
                  {ceilingVal != null ? formatCents(ceilingVal, 2) : "—"}
                </span>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <RiskDisclosure />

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

      <button
        type="button"
        id="execute-option-btn"
        disabled={activePubkey ? !canExecute : false}
        onClick={() => void handleSubmit()}
        className={`flex h-[52px] w-full items-center justify-center rounded-xl px-4 text-[15px] font-semibold text-white transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
          side === "call"
            ? "bg-[#0F766E] hover:bg-[#0D5E58]"
            : "bg-[#B91C1C] hover:bg-[#991B1B]"
        }`}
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
                  ? `Buy ${side === "call" ? "Call" : "Put"} · ${formatUsdc(preview.totalCost)}`
                  : "Enter Quantity"}
      </button>
    </div>
  );
}
