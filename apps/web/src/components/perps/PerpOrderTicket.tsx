"use client";

import { useEffect, useMemo, useState } from "react";
import {
  computeLiquidationPrice,
  computeMaxLeverage,
  DEFAULT_RAMP_SECS,
  type PerpSide,
  perpUnleveredUnitCost,
} from "@prob-option/math";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import type { PerpMarketView, TxLifecycleState } from "../../features/capabilities/types";
import { solscanTxUrl } from "../../lib/constants";
import { formatProbPct, formatUsdc } from "../../lib/format";
import { Badge, NumericInput } from "../ui/Primitives";
import type { PerpPayoffPreviewModel } from "./PerpPayoffAndEnvelopeChart";

const MARGIN_PRESETS = ["5", "10", "25", "50"];

export function PerpOrderTicket({
  market,
  onPreviewChange,
}: {
  market: PerpMarketView;
  onPreviewChange?: (model: PerpPayoffPreviewModel | null) => void;
}) {
  const {
    network,
    capabilities,
    activePubkey,
    balances,
    perpProgramExecutable,
    setWalletModalOpen,
    openPerpPosition,
    deployPerpMarketWithLp,
  } = useApp();

  const [side, setSide] = useState<PerpSide>("long");
  const [marginStr, setMarginStr] = useState("10");
  const [requestedLev, setRequestedLev] = useState(3.0);
  const [seedLpUsdc, setSeedLpUsdc] = useState<number>(network === "mainnet" ? 25 : 100);
  const [lifecycle, setLifecycle] = useState<TxLifecycleState>({ phase: "idle", label: "" });

  useEffect(() => {
    setSeedLpUsdc(network === "mainnet" ? 25 : 100);
  }, [network]);

  const levBreakdown = useMemo(
    () =>
      computeMaxLeverage(
        market.markPrice,
        market.secsToCutoff,
        market.rampSecs || DEFAULT_RAMP_SECS,
        market.baseMaxLeverage || 5.0,
      ),
    [market.baseMaxLeverage, market.markPrice, market.rampSecs, market.secsToCutoff],
  );

  const effectiveLev = Math.min(levBreakdown.maxLeverage, Math.max(1.0, requestedLev));

  useEffect(() => {
    if (requestedLev > levBreakdown.maxLeverage) {
      setRequestedLev(Number(levBreakdown.maxLeverage.toFixed(2)));
    }
  }, [levBreakdown.maxLeverage, requestedLev]);

  const marginUsdc = Math.max(0, Number(marginStr) || 0);
  const unitCost1x = perpUnleveredUnitCost(side, market.markPrice);
  const qtyContracts = unitCost1x > 0 ? (marginUsdc * effectiveLev) / unitCost1x : 0;
  const maxProfitUsdc =
    side === "long"
      ? qtyContracts * (1 - market.markPrice)
      : qtyContracts * market.markPrice;
  const liqPrice = computeLiquidationPrice(side, market.markPrice, effectiveLev);

  const excessLev = Math.max(0, effectiveLev - 1);
  const onChainJumpFeeBps = Math.min(150, 4 * excessLev * excessLev);
  const cost1xUsdc = qtyContracts * unitCost1x;
  const jumpRiskFeeUsdc = (cost1xUsdc * onChainJumpFeeBps) / 10_000;
  const takerFeeUsdc = (cost1xUsdc * 10) / 10_000;
  const totalRequiredUsdc = marginUsdc + jumpRiskFeeUsdc + takerFeeUsdc;

  const freeLpUsdc = Number(market.solvency.freeLpUsdcRaw) / 1_000_000;
  const exceedsMainnetCap =
    capabilities.maxNotionalUsdc != null && qtyContracts > capabilities.maxNotionalUsdc;
  const exceedsFreeLp = market.deployedOnChain && maxProfitUsdc > freeLpUsdc;
  const insufficientUsdc = Boolean(balances && totalRequiredUsdc > balances.usdc + 1e-6);

  useEffect(() => {
    if (!onPreviewChange) return;
    onPreviewChange({
      side,
      spotYes: market.indexPrice,
      entryMark: market.markPrice,
      marginUsdc: Math.max(1, marginUsdc),
      qtyContracts: Math.max(0.1, qtyContracts),
      leverage: effectiveLev,
      liqPrice,
      maxProfitUsdc,
      secsToCutoff: market.secsToCutoff,
      rampSecs: market.rampSecs,
      baseMaxLeverage: market.baseMaxLeverage,
    });
  }, [
    effectiveLev,
    liqPrice,
    marginUsdc,
    market.baseMaxLeverage,
    market.indexPrice,
    market.markPrice,
    market.rampSecs,
    market.secsToCutoff,
    maxProfitUsdc,
    onPreviewChange,
    qtyContracts,
    side,
  ]);

  const isBusy =
    lifecycle.phase === "requesting_quote" ||
    lifecycle.phase === "simulating" ||
    lifecycle.phase === "awaiting_signature" ||
    lifecycle.phase === "confirming";

  const canSubmit =
    !isBusy &&
    !capabilities.isPaused &&
    market.deployedOnChain &&
    !market.inCutoffWindow &&
    !market.isCutoffSettled &&
    marginUsdc >= 1 &&
    qtyContracts > 0 &&
    !exceedsMainnetCap &&
    !exceedsFreeLp &&
    !insufficientUsdc;

  const handleOpen = async () => {
    if (!activePubkey) {
      setWalletModalOpen(true);
      return;
    }
    if (!canSubmit) return;
    try {
      await openPerpPosition({
        perpMarketPda: market.perpMarketPda,
        pmAmmMarketPda: market.pmAmmMarketPda,
        side,
        qtyContracts,
        marginUsdc,
        markPrice: market.markPrice,
        onLifecycle: setLifecycle,
      });
    } catch {
      // surfaced via lifecycle banner & toast
    }
  };

  return (
    <div className="editorial-card space-y-4 rounded-2xl p-4 md:p-5">
      {/* Direction Switcher: Long YES (Emerald) | Short YES (Crimson) */}
      <div
        className="editorial-well grid grid-cols-2 gap-1 rounded-xl border border-border p-1"
        role="tablist"
        aria-label="Perpetual trade direction"
      >
        <button
          id="perp-side-long"
          type="button"
          role="tab"
          aria-selected={side === "long"}
          onClick={() => setSide("long")}
          className={`flex min-h-[48px] flex-col items-center justify-center rounded-lg px-2 py-1.5 transition-all ${
            side === "long"
              ? "bg-call-soft text-call shadow-2xs ring-1 ring-call-border"
              : "text-ink-secondary hover:text-ink"
          }`}
        >
          <span className="inline-flex items-center gap-1 text-[13px] font-bold">
            <ArrowUpRight className="h-4 w-4" />
            Long YES
          </span>
          <span className="font-mono text-[11px] tabular-nums opacity-85">
            YES {formatProbPct(market.markPrice, 1)}
          </span>
        </button>

        <button
          id="perp-side-short"
          type="button"
          role="tab"
          aria-selected={side === "short"}
          onClick={() => setSide("short")}
          className={`flex min-h-[48px] flex-col items-center justify-center rounded-lg px-2 py-1.5 transition-all ${
            side === "short"
              ? "bg-put-soft text-put shadow-2xs ring-1 ring-put-border"
              : "text-ink-secondary hover:text-ink"
          }`}
        >
          <span className="inline-flex items-center gap-1 text-[13px] font-bold">
            <ArrowDownRight className="h-4 w-4" />
            Short YES
          </span>
          <span className="font-mono text-[11px] tabular-nums opacity-85">
            NO {formatProbPct(1 - market.markPrice, 1)}
          </span>
        </button>
      </div>

      {/* Margin Input */}
      <NumericInput
        id="perp-margin-input"
        label="Margin"
        helper={balances ? `Balance: ${formatUsdc(balances.usdc)}` : undefined}
        value={marginStr}
        onChange={setMarginStr}
        suffix="USDC"
        placeholder="10"
        chips={MARGIN_PRESETS.map((preset) => ({ label: `$${preset}`, value: preset }))}
      />

      {/* Leverage Slider */}
      <div className="space-y-2 rounded-xl border border-border bg-surface-muted/75 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="perp-leverage-slider" className="text-[12px] font-semibold text-ink">
            Leverage
          </label>
          <div className="flex items-center gap-1.5 font-mono tabular-nums">
            <span className="text-[15px] font-bold text-accent-text">
              {effectiveLev.toFixed(2)}x
            </span>
            <Badge tone="muted">MAX {levBreakdown.maxLeverage.toFixed(2)}x</Badge>
          </div>
        </div>
        <input
          id="perp-leverage-slider"
          type="range"
          min="1"
          max={Math.max(1, levBreakdown.maxLeverage)}
          step="0.1"
          value={effectiveLev}
          disabled={levBreakdown.maxLeverage <= 1.05}
          onChange={(e) => setRequestedLev(Number(e.target.value))}
          className="editorial-range w-full"
        />
        <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums text-ink-muted">
          <span>1.0x (No Liq)</span>
          <span className="font-sans">Scales automatically near close</span>
          <span>{levBreakdown.maxLeverage.toFixed(1)}x</span>
        </div>
      </div>

      {/* Payout & Liquidation Safety Gauge */}
      <div className="space-y-3 rounded-2xl border border-accent-border bg-accent-soft p-3.5">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-accent-text">
            <ShieldCheck className="h-4 w-4" />
            Max Profit (100% Backed)
          </span>
          <span className="font-mono text-[14px] font-bold tabular-nums text-call">
            +{formatUsdc(maxProfitUsdc)}
          </span>
        </div>

        {/* Visual Probability Cushion & Liquidation Gauge */}
        {(() => {
          const entryPct = Math.round(market.markPrice * 1000) / 10;
          const liqPct = Math.round(liqPrice * 1000) / 10;
          const cushionPts = effectiveLev <= 1.001 ? 100 : Math.abs(entryPct - liqPct);
          const healthTone =
            effectiveLev <= 1.001 || cushionPts >= 18
              ? {
                  label: effectiveLev <= 1.001 ? "No Liquidation" : "Wide Cushion",
                  color: "text-call bg-call-soft border-call-border",
                }
              : cushionPts >= 9
                ? {
                    label: "Moderate Cushion",
                    color: "text-notice-text bg-notice-bg border-notice-border",
                  }
                : {
                    label: "Tight Buffer",
                    color: "text-put bg-put-soft border-put-border",
                  };

          return (
            <div className="space-y-2 rounded-xl border border-border bg-surface p-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-ink-secondary">Liquidation Cushion</span>
                <span
                  className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${healthTone.color}`}
                >
                  {effectiveLev <= 1.001
                    ? healthTone.label
                    : `${cushionPts.toFixed(1)} pts · ${healthTone.label}`}
                </span>
              </div>
              <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-surface-muted">
                {effectiveLev > 1.001 ? (
                  <div
                    className="absolute top-0 bottom-0 bg-put/30"
                    style={
                      side === "long"
                        ? { left: "0%", width: `${Math.max(2, liqPct)}%` }
                        : { left: `${Math.min(98, liqPct)}%`, right: "0%" }
                    }
                  />
                ) : null}
                {effectiveLev > 1.001 ? (
                  <div
                    className="absolute top-0 bottom-0 bg-accent/35"
                    style={
                      side === "long"
                        ? { left: `${liqPct}%`, width: `${Math.max(1, entryPct - liqPct)}%` }
                        : { left: `${entryPct}%`, width: `${Math.max(1, liqPct - entryPct)}%` }
                    }
                  />
                ) : null}
                {effectiveLev > 1.001 ? (
                  <div
                    className="absolute top-0 bottom-0 w-[2.5px] bg-put"
                    style={{ left: `${Math.min(99, Math.max(1, liqPct))}%` }}
                  />
                ) : null}
                <div
                  className="absolute top-0 bottom-0 w-[3px] rounded-full bg-ink"
                  style={{ left: `${Math.min(99, Math.max(1, entryPct))}%` }}
                />
              </div>
              <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-ink-muted">
                <span>0%</span>
                <span className="text-ink">
                  Entry {entryPct.toFixed(1)}%
                  {effectiveLev > 1.001 ? ` · Liq ${liqPct.toFixed(1)}%` : ""}
                </span>
                <span>100%</span>
              </div>
            </div>
          );
        })()}

        <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-surface p-2.5 font-mono tabular-nums">
          <div>
            <p className="font-sans text-[11px] text-ink-muted">Max Loss</p>
            <p className="text-[14px] font-bold text-put">-{formatUsdc(marginUsdc)}</p>
          </div>
          <div className="text-right">
            <p className="font-sans text-[11px] text-ink-muted">Liquidation Price</p>
            <p className="text-[14px] font-bold text-ink">
              {effectiveLev <= 1.001 ? "None (1x)" : formatProbPct(liqPrice, 1)}
            </p>
          </div>
        </div>

        <div className="space-y-1 text-[12px] text-ink-secondary">
          <div className="flex items-center justify-between">
            <span>Position Size</span>
            <span className="font-mono font-semibold tabular-nums text-ink">
              {qtyContracts.toFixed(2)} {side === "long" ? "YES" : "SHORT"} contracts
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Liquidity Fee</span>
            <span className="font-mono tabular-nums text-ink">
              {formatUsdc(jumpRiskFeeUsdc, 3)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Trading Fee (0.10%)</span>
            <span className="font-mono tabular-nums text-ink">
              {formatUsdc(takerFeeUsdc, 3)}
            </span>
          </div>
          <div className="flex items-center justify-between border-t border-border pt-1 font-semibold text-ink">
            <span>Total Cost</span>
            <span className="font-mono tabular-nums">{formatUsdc(totalRequiredUsdc)}</span>
          </div>
        </div>
      </div>

      {/* Inline Warnings / Activation Prompt */}
      {!market.deployedOnChain ? (
        <div className="space-y-2.5 rounded-xl border border-notice-border bg-notice-bg p-3.5 text-[12px] text-ink-secondary">
          <p className="font-semibold text-ink">
            {perpProgramExecutable
              ? "Perpetual Trading Ready to Activate"
              : "Perpetual Trading Coming Soon"}
          </p>
          <p className="leading-4">
            {perpProgramExecutable
              ? "Seed initial USDC pool liquidity in one transaction so traders can open leveraged Long and Short positions."
              : "Live market odds, leverage limits, and payoff previews are active. Live order execution is opening soon."}
          </p>
          {perpProgramExecutable ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-ink-secondary">
                  Starting Pool Liquidity
                </span>
                <div className="flex items-center gap-1">
                  {[25, 50, 100].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setSeedLpUsdc(amt)}
                      className={`min-h-[28px] rounded-lg border px-2.5 font-mono text-[11px] font-semibold tabular-nums transition-colors ${
                        seedLpUsdc === amt
                          ? "border-accent bg-accent-soft text-accent-text"
                          : "border-border bg-surface text-ink-secondary hover:text-ink"
                      }`}
                    >
                      ${amt}
                    </button>
                  ))}
                </div>
              </div>
              <button
                id="perp-deploy-market-btn"
                type="button"
                disabled={isBusy}
                onClick={() => {
                  void deployPerpMarketWithLp({
                    pmAmmMarketPda: market.pmAmmMarketPda,
                    yesMint: market.yesMint,
                    initialLpUsdc: seedLpUsdc,
                    onLifecycle: setLifecycle,
                  }).catch(() => {});
                }}
                className="btn-electric inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl px-4 text-[13px] font-semibold disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                {isBusy ? lifecycle.label : `Activate Market ($${seedLpUsdc} USDC Liquidity)`}
              </button>
            </div>
          ) : null}
        </div>
      ) : exceedsMainnetCap ? (
        <div className="flex items-start gap-2 rounded-xl border border-notice-border bg-notice-bg p-3 text-[12px] text-notice-text">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent-text" />
          <span>
            Mainnet orders are capped at{" "}
            <span className="font-mono">${capabilities.maxNotionalUsdc}</span> size per trade.
            Reduce margin or leverage to stay within{" "}
            <span className="font-mono">{capabilities.maxNotionalUsdc}</span> contracts.
          </span>
        </div>
      ) : exceedsFreeLp ? (
        <div className="flex items-start gap-2 rounded-xl border border-notice-border bg-notice-bg p-3 text-[12px] text-notice-text">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent-text" />
          <span>
            Max payout (<span className="font-mono">{formatUsdc(maxProfitUsdc)}</span>) exceeds
            available pool liquidity (<span className="font-mono">{formatUsdc(freeLpUsdc)}</span>).
            Reduce your trade size to continue.
          </span>
        </div>
      ) : null}

      {/* Lifecycle Feedback Banner */}
      {lifecycle.phase !== "idle" ? (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-[12px] ${
            lifecycle.phase === "finalized"
              ? "border-call-border bg-call-soft text-call"
              : lifecycle.phase === "tx_failed" ||
                  lifecycle.phase === "simulation_failed" ||
                  lifecycle.phase === "quote_error"
                ? "border-put-border bg-put-soft text-put"
                : "border-border bg-surface-muted text-ink"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              {lifecycle.phase === "finalized" ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : isBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : null}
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

      {/* Risk Disclosure */}
      <p className="rounded-xl border border-notice-border bg-notice-bg/75 px-3 py-2 text-[11px] leading-4 text-ink-secondary">
        Isolated margin: your maximum loss is the margin you post. Open positions settle
        automatically without penalty 2 hours before the event ends.
      </p>

      {/* Primary CTA */}
      <button
        id="perp-submit-order-btn"
        type="button"
        disabled={activePubkey ? !canSubmit : false}
        onClick={() => void handleOpen()}
        className={`flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px] font-bold text-white transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
          side === "long"
            ? "bg-call hover:bg-call-hover"
            : "bg-put hover:bg-put-hover"
        }`}
      >
        {!activePubkey
          ? "Connect Wallet to Trade"
          : isBusy
            ? lifecycle.label
            : !market.deployedOnChain
              ? perpProgramExecutable
                ? "Activate Market Above First"
                : "Opening Soon"
              : market.inCutoffWindow
                ? "Market Closing Soon"
                : insufficientUsdc
                  ? "Insufficient Balance"
                  : `Open ${effectiveLev.toFixed(1)}x ${side === "long" ? "Long YES" : "Short YES"}`}
      </button>
    </div>
  );
}
