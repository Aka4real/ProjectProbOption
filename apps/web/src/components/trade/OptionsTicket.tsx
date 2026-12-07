"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, Sparkles } from "lucide-react";
import { PublicKey } from "@solana/web3.js";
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
import { GaussianContourArt } from "../ui/MarketVisuals";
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
    if (!selectedSeries) return "No options available for this side.";
    if (selectedSeries.asks.length === 0) return "No offers available at this strike.";
    if (preview?.insufficientDepth) {
      return `Only ${preview.filled.toFixed(2)} contracts currently available.`;
    }
    if (maxNotional != null && preview && preview.maxPayout > maxNotional) {
      return `Max payout ($${preview.maxPayout.toFixed(2)}) exceeds the $${maxNotional} Mainnet trade limit.`;
    }
    if (balances && preview && preview.totalCost > balances.usdc) {
      return `Insufficient balance (${formatUsdc(balances.usdc)} available).`;
    }
    return null;
  }, [balances, maxNotional, preview, qty, qtyStr, selectedSeries]);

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
      setLifecycle({ phase: "simulating", label: "Preparing order..." });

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
        if (!res.ok) throw new Error(data.error ?? "Unable to prepare order");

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
        if (!config || !series) throw new Error("This option is currently unavailable");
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
        setLifecycle({ phase: "tx_failed", label: "Order failed", error: msg });
        pushToast({ tone: "danger", title: "Buy Option Failed", description: msg });
      }
    }
  };

  const qtyChips = [
    { label: "5", value: "5" },
    { label: "10", value: "10" },
    { label: "25", value: "25" },
    ...(capabilities.isDevnetSandbox ? [{ label: "50", value: "50" }] : []),
  ];

  return (
    <div className="space-y-4">
      {/* Side Toggle Pill: Call (YES Up) vs Put (YES Down) */}
      <div
        className="grid grid-cols-2 gap-1 rounded-full border border-border bg-surface-muted p-1"
        role="group"
        aria-label="Option side"
      >
        <button
          type="button"
          onClick={() => handleSideSwitch("call")}
          className={`min-h-[40px] rounded-full text-[13px] font-bold transition-all ${
            side === "call"
              ? "bg-call text-white shadow-2xs"
              : "text-ink-secondary hover:text-ink"
          }`}
        >
          Call · YES Up
        </button>
        <button
          type="button"
          onClick={() => handleSideSwitch("put")}
          className={`min-h-[40px] rounded-full text-[13px] font-bold transition-all ${
            side === "put"
              ? "bg-put text-white shadow-2xs"
              : "text-ink-secondary hover:text-ink"
          }`}
        >
          Put · YES Down
        </button>
      </div>

      {/* Strike Selector */}
      {sideSeries.length === 0 ? (
        <div className="space-y-2.5 rounded-[22px] border border-notice-border bg-notice-bg p-4 text-[13px]">
          <p className="font-bold text-ink">
            No {side === "call" ? "Call" : "Put"} Options Listed Yet
          </p>
          <p className="text-[12px] text-ink-secondary">
            Enable 35¢ / 50¢ / 65¢ Call and Put options on this market in one click.
          </p>
          {network === "devnet" || programExecutable ? (
            <button
              type="button"
              disabled={deployBusy}
              onClick={() => void handleDeployChainInline()}
              className="btn-electric inline-flex h-[46px] w-full items-center justify-center gap-2 rounded-full px-4 text-[13px] font-semibold disabled:opacity-50"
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
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-semibold text-ink-secondary">Strike &amp; ask</span>
            <span className="text-[11px] text-ink-muted">Live offers</span>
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
                  className={`flex min-h-[52px] flex-col justify-center rounded-2xl border px-3 py-1.5 text-left transition-all ${
                    active
                      ? side === "call"
                        ? "border-call bg-call-soft shadow-2xs"
                        : "border-put bg-put-soft shadow-2xs"
                      : "border-border bg-surface hover:border-border-strong"
                  }`}
                >
                  <span className="font-mono text-[13px] font-bold tabular-nums text-ink">
                    {formatStrikeCents(s.strikeBps)} {side === "call" ? "Call" : "Put"}
                  </span>
                  <span
                    className={`font-mono text-[11px] font-semibold tabular-nums ${
                      side === "call" ? "text-call" : "text-put"
                    }`}
                  >
                    {bestAsk != null ? formatCents(bestAsk, 1) : "Unavailable"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Unified Contracts -> Max Payout Order Card */}
      <div className="relative overflow-hidden rounded-[22px] border border-border bg-surface-muted/75 p-4">
        <GaussianContourArt className="absolute -top-6 -right-10 h-[155px] w-[210px] opacity-60" />

        <div className="relative z-10 space-y-3.5">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[12px]">
              <label htmlFor="option-qty-input" className="font-medium text-ink-secondary">
                Contracts
              </label>
              <span className="font-mono text-[11.5px] tabular-nums text-ink-muted">
                {balances ? `Balance ${formatUsdc(balances.usdc)}` : "USDC"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <input
                id="option-qty-input"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={qtyStr}
                placeholder="0"
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^0-9.]/g, "");
                  if ((cleaned.match(/\./g) ?? []).length <= 1) {
                    setQtyStr(cleaned);
                  }
                }}
                className="w-full bg-transparent font-mono text-[30px] font-bold leading-none tracking-[-0.02em] tabular-nums text-ink placeholder:text-ink-muted focus:outline-none"
              />
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface-elevated px-3 py-1.5 font-mono text-[11.5px] font-bold text-ink">
                <span className={`h-2 w-2 rounded-full ${side === "call" ? "bg-call" : "bg-put"}`} />
                {side === "call" ? "CALL" : "PUT"}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {qtyChips.map((c) => {
                const active = qtyStr === c.value;
                return (
                  <button
                    key={c.label}
                    type="button"
                    onClick={() => setQtyStr(c.value)}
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

          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-ink-secondary">Max payout</p>
              <p className="mt-1 font-mono text-[24px] font-bold leading-none tracking-[-0.02em] tabular-nums text-call">
                {preview ? formatUsdc(preview.maxPayout) : "$0.00"}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11.5px] font-medium text-ink-muted">Max return</p>
              <p className="mt-1 font-mono text-[18px] font-bold leading-none tabular-nums text-accent-text">
                {preview ? `${preview.leverage.toFixed(1)}x` : "—"}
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
        id="execute-option-btn"
        disabled={activePubkey ? !canExecute : false}
        onClick={() => void handleSubmit()}
        className={`flex h-[52px] w-full items-center justify-center rounded-full px-5 text-[15px] font-semibold text-white transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
          side === "call"
            ? "bg-call hover:bg-call-hover"
            : "bg-put hover:bg-put-hover"
        }`}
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
                  ? `Buy ${side === "call" ? "Call" : "Put"} · ${formatUsdc(preview.totalCost)}`
                  : "Enter Contracts"}
      </button>

      {/* Clean Scannable Details Key-Value Card */}
      {preview && selectedSeries ? (
        <div className="space-y-2.5 pt-1">
          <p className="text-[13px] font-bold tracking-[-0.01em] text-ink">Details</p>

          <div className="divide-y divide-border rounded-2xl border border-border bg-surface-muted/55 px-3.5 text-[12.5px]">
            <div className="flex items-center justify-between py-2.5">
              <span className="text-ink-muted">Upfront cost (max loss)</span>
              <span className="font-mono font-bold tabular-nums text-put">
                {formatUsdc(preview.totalCost)}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-ink-muted">Avg price / contract</span>
              <span className="font-mono font-semibold tabular-nums text-ink">
                {formatCents(preview.avgCostPerContract, 1)}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-ink-muted">Break-even YES</span>
              <span className="font-mono font-bold tabular-nums text-ink">
                {formatProbPct(Math.min(1, Math.max(0, preview.breakeven)), 1)}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-ink-muted">Net max profit</span>
              <span className="font-mono font-bold tabular-nums text-call">
                +{formatUsdc(Math.max(0, preview.maxPayout - preview.totalCost))} ({preview.leverage.toFixed(1)}x)
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-ink-muted">Protocol fee</span>
              <span className="font-mono tabular-nums text-ink-secondary">
                {formatUsdc(preview.protocolFee, 3)}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      <RiskDisclosure />
    </div>
  );
}
