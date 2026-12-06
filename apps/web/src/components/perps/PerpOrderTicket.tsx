"use client";

import { useEffect, useMemo, useState } from "react";
import {
  computeBvnJumpRiskPremium,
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
import { formatCents, formatProbPct, formatUsdc } from "../../lib/format";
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
  const [lifecycle, setLifecycle] = useState<TxLifecycleState>({ phase: "idle", label: "" });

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

  // Auto-clamp slider to dynamic L_max(P, tau)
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

  // On-chain deterministic jump-risk fee + exact BVN gap-through-liquidation Put/Call valuation
  const excessLev = Math.max(0, effectiveLev - 1);
  const onChainJumpFeeBps = Math.min(150, 4 * excessLev * excessLev);
  const cost1xUsdc = qtyContracts * unitCost1x;
  const jumpRiskFeeUsdc = (cost1xUsdc * onChainJumpFeeBps) / 10_000;
  const bvnIndicativeJumpUsdc =
    qtyContracts *
    computeBvnJumpRiskPremium(
      side,
      market.indexPrice,
      liqPrice,
      Math.max(300, market.eventExpiryTs - Math.floor(Date.now() / 1000)),
    );
  const takerFeeUsdc = (cost1xUsdc * 10) / 10_000; // 10 bps default taker fee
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
    <div className="editorial-card rounded-2xl p-4 md:p-5 space-y-4">
      {/* Direction Switcher: Long YES | Short YES */}
      <div
        className="editorial-well grid grid-cols-2 gap-1 rounded-xl p-1"
        role="tablist"
        aria-label="Event Perp direction"
      >
        <button
          id="perp-side-long"
          type="button"
          role="tab"
          aria-selected={side === "long"}
          onClick={() => setSide("long")}
          className={`flex min-h-[48px] flex-col items-center justify-center rounded-lg px-2 py-1.5 transition-all ${
            side === "long"
              ? "bg-white text-[#0F766E] shadow-2xs"
              : "text-[#57534E] hover:text-[#141413]"
          }`}
        >
          <span className="inline-flex items-center gap-1 text-[13px] font-bold">
            <ArrowUpRight className="h-4 w-4" />
            Long YES
          </span>
          <span className="font-mono text-[11px] tabular-nums opacity-85">
            Mark {formatProbPct(market.markPrice, 1)}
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
              ? "bg-white text-[#B91C1C] shadow-2xs"
              : "text-[#57534E] hover:text-[#141413]"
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

      {/* Isolated Margin Input */}
      <NumericInput
        id="perp-margin-input"
        label={`Isolated Margin (${capabilities.isDevnetSandbox ? "devUSDC" : "USDC"})`}
        helper={balances ? `Avail: ${formatUsdc(balances.usdc)}` : undefined}
        value={marginStr}
        onChange={setMarginStr}
        suffix={capabilities.isDevnetSandbox ? "devUSDC" : "USDC"}
        placeholder="10"
        chips={MARGIN_PRESETS.map((preset) => ({ label: `$${preset}`, value: preset }))}
      />

      {/* Dynamic Resolution-Aware Leverage Slider (1.0x -> L_max(P, tau)) */}
      <div className="space-y-2 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="perp-leverage-slider" className="text-[12px] font-semibold text-[#141413]">
            Dynamic Leverage
          </label>
          <div className="flex items-center gap-1.5 font-mono tabular-nums">
            <span className="text-[15px] font-bold text-[#0F766E]">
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
        <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums text-[#8A8680]">
          <span>1.0x (No Liq)</span>
          <span>
            Boundary {(levBreakdown.boundaryFactor * 100).toFixed(0)}% · Time{" "}
            {(levBreakdown.timeFactor * 100).toFixed(0)}%
          </span>
          <span>{levBreakdown.maxLeverage.toFixed(1)}x</span>
        </div>
      </div>

      {/* Hero Zero-Bad-Debt Summary Well + Visual Knockout Safety Gauge */}
      <div className="rounded-2xl border border-[#0F766E]/20 bg-[#F0FDFA]/55 p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#0F766E]">
            <ShieldCheck className="h-4 w-4" />
            100% Reserved Max Payout (Zero ADL)
          </span>
          <span className="font-mono text-[14px] font-bold tabular-nums text-[#0F766E]">
            +{formatUsdc(maxProfitUsdc)}
          </span>
        </div>

        {/* Hyperliquid/Drift-inspired Visual Probability Cushion & Knockout Gauge */}
        {(() => {
          const entryPct = Math.round(market.markPrice * 1000) / 10;
          const liqPct = Math.round(liqPrice * 1000) / 10;
          const cushionPts =
            effectiveLev <= 1.001
              ? 100
              : Math.abs(entryPct - liqPct);
          const healthTone =
            effectiveLev <= 1.001 || cushionPts >= 18
              ? { label: effectiveLev <= 1.001 ? "No Liquidation" : "Wide Cushion", color: "text-[#0F766E] bg-[#F0FDFA] border-[#0F766E]/25" }
              : cushionPts >= 9
                ? { label: "Moderate Cushion", color: "text-[#B45309] bg-[#FFFBEB] border-[#B45309]/25" }
                : { label: "Tight Buffer", color: "text-[#B91C1C] bg-[#FEF2F2] border-[#B91C1C]/25" };

          return (
            <div className="rounded-xl border border-[#E7E5E0]/90 bg-white p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-[#57534E]">Knockout Safety Gauge</span>
                <span
                  className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${healthTone.color}`}
                >
                  {effectiveLev <= 1.001
                    ? healthTone.label
                    : `${cushionPts.toFixed(1)} pts · ${healthTone.label}`}
                </span>
              </div>
              <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[#F3F2EE]">
                {/* Knockout danger zone */}
                {effectiveLev > 1.001 ? (
                  <div
                    className="absolute top-0 bottom-0 bg-[#B91C1C]/25"
                    style={
                      side === "long"
                        ? { left: "0%", width: `${Math.max(2, liqPct)}%` }
                        : { left: `${Math.min(98, liqPct)}%`, right: "0%" }
                    }
                  />
                ) : null}
                {/* Safe cushion band between knockout and entry */}
                {effectiveLev > 1.001 ? (
                  <div
                    className="absolute top-0 bottom-0 bg-[#0F766E]/30"
                    style={
                      side === "long"
                        ? { left: `${liqPct}%`, width: `${Math.max(1, entryPct - liqPct)}%` }
                        : { left: `${entryPct}%`, width: `${Math.max(1, liqPct - entryPct)}%` }
                    }
                  />
                ) : null}
                {/* Knockout marker tick */}
                {effectiveLev > 1.001 ? (
                  <div
                    className="absolute top-0 bottom-0 w-[2.5px] bg-[#B91C1C]"
                    style={{ left: `${Math.min(99, Math.max(1, liqPct))}%` }}
                  />
                ) : null}
                {/* Entry Mark marker dot */}
                <div
                  className="absolute top-0 bottom-0 w-[3px] rounded-full bg-[#141413]"
                  style={{ left: `${Math.min(99, Math.max(1, entryPct))}%` }}
                />
              </div>
              <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-[#8A8680]">
                <span>0%</span>
                <span className="text-[#141413]">
                  Entry {entryPct.toFixed(1)}%
                  {effectiveLev > 1.001 ? ` · Liq ${liqPct.toFixed(1)}%` : ""}
                </span>
                <span>100%</span>
              </div>
            </div>
          );
        })()}

        <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#E7E5E0]/90 bg-white p-2.5 font-mono tabular-nums">
          <div>
            <p className="font-sans text-[11px] text-[#8A8680]">Max Loss (Isolated)</p>
            <p className="text-[14px] font-bold text-[#B91C1C]">-{formatUsdc(marginUsdc)}</p>
          </div>
          <div className="text-right">
            <p className="font-sans text-[11px] text-[#8A8680]">Knockout / Liq Price</p>
            <p className="text-[14px] font-bold text-[#141413]">
              {effectiveLev <= 1.001 ? "None (1x)" : formatProbPct(liqPrice, 1)}
            </p>
          </div>
        </div>

        <div className="space-y-1 text-[12px] text-[#57534E]">
          <div className="flex items-center justify-between">
            <span>Position Size</span>
            <span className="font-mono font-semibold tabular-nums text-[#141413]">
              {qtyContracts.toFixed(2)} {side === "long" ? "YES" : "SHORT"} contracts
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>BVN Jump-Risk Spread (to pLP)</span>
            <span className="font-mono tabular-nums text-[#141413]">
              {formatUsdc(jumpRiskFeeUsdc, 3)}{" "}
              <span className="text-[10.5px] text-[#8A8680]">
                (BVN {formatCents(bvnIndicativeJumpUsdc / Math.max(1, qtyContracts), 2)}/ct)
              </span>
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Protocol Taker Fee (0.10%)</span>
            <span className="font-mono tabular-nums text-[#141413]">
              {formatUsdc(takerFeeUsdc, 3)}
            </span>
          </div>
          <div className="flex items-center justify-between border-t border-[#E7E5E0]/80 pt-1 font-semibold text-[#141413]">
            <span>Total Upfront USDC</span>
            <span className="font-mono tabular-nums">{formatUsdc(totalRequiredUsdc)}</span>
          </div>
        </div>
      </div>

      {/* Inline Warnings / Unlisted Deployment Prompt */}
      {!market.deployedOnChain ? (
        <div className="rounded-xl border border-[#B45309]/25 bg-[#FFFBEB] p-3.5 space-y-2.5 text-[12px] text-[#57534E]">
          <p className="font-semibold text-[#141413]">
            {perpProgramExecutable
              ? "Event Perp Market Not Yet Initialized On-Chain"
              : `prob_perps Program Pending ${network === "mainnet" ? "Mainnet" : "Devnet"} Deploy`}
          </p>
          <p className="leading-4">
            {perpProgramExecutable
              ? "create_perp_market is 100% permissionless on any live Spark $PREDICT market. Deploy this perp market + initial pLP pool in 1 click."
              : "Live $PREDICT index, Gaussian-score funding, BVN jump-risk spread, and L_max(P, τ) envelope are computed live from Solana RPC. Deploy prob_perps via Anchor to execute on-chain."}
          </p>
          {perpProgramExecutable ? (
            <button
              id="perp-deploy-market-btn"
              type="button"
              disabled={isBusy}
              onClick={() => {
                void deployPerpMarketWithLp({
                  pmAmmMarketPda: market.pmAmmMarketPda,
                  yesMint: market.yesMint,
                  initialLpUsdc: 100,
                  onLifecycle: setLifecycle,
                }).catch(() => {});
              }}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] px-4 text-[13px] font-semibold text-white hover:bg-[#0D5E58] disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {isBusy ? lifecycle.label : "Deploy Perp Market + Seed $100 pLP"}
            </button>
          ) : null}
        </div>
      ) : exceedsMainnetCap ? (
        <div className="flex items-start gap-2 rounded-xl border border-[#B45309]/25 bg-[#FFFBEB] p-3 text-[12px] text-[#B45309]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Mainnet Beta enforces a hard <span className="font-mono">${capabilities.maxNotionalUsdc}</span>{" "}
            contractual face-value cap per transaction. Reduce margin or leverage so size is ≤{" "}
            <span className="font-mono">{capabilities.maxNotionalUsdc}</span> contracts.
          </span>
        </div>
      ) : exceedsFreeLp ? (
        <div className="flex items-start gap-2 rounded-xl border border-[#B45309]/25 bg-[#FFFBEB] p-3 text-[12px] text-[#B45309]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Max payout (<span className="font-mono">{formatUsdc(maxProfitUsdc)}</span>) exceeds free
            pLP reserve (<span className="font-mono">{formatUsdc(freeLpUsdc)}</span>). Deposit USDC
            on <span className="font-semibold">/earn</span> or reduce size.
          </span>
        </div>
      ) : null}

      {/* Lifecycle Feedback Banner */}
      {lifecycle.phase !== "idle" ? (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-[12px] ${
            lifecycle.phase === "finalized"
              ? "border-[#0F766E]/30 bg-[#F0FDFA] text-[#0F766E]"
              : lifecycle.phase === "tx_failed" ||
                  lifecycle.phase === "simulation_failed" ||
                  lifecycle.phase === "quote_error"
                ? "border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]"
                : "border-[#E7E5E0] bg-[#FAF9F6] text-[#141413]"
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

      {/* Mandatory Event Perp Risk Disclosure */}
      <p className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2 text-[11px] leading-4 text-[#57534E]">
        Isolated margin only: max loss equals posted margin. Positions auto-settle penalty-free at
        TWAP index 2h before event resolution to prevent binary terminal-jump bad debt.
      </p>

      {/* Primary CTA */}
      <button
        id="perp-submit-order-btn"
        type="button"
        disabled={activePubkey ? !canSubmit : false}
        onClick={() => void handleOpen()}
        className={`flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px] font-bold text-white transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
          side === "long"
            ? "bg-[#0F766E] hover:bg-[#0D5E58]"
            : "bg-[#B91C1C] hover:bg-[#991B1B]"
        }`}
      >
        {!activePubkey
          ? "Connect Wallet to Trade Event Perps"
          : isBusy
            ? lifecycle.label
            : !market.deployedOnChain
              ? "Deploy Perp Market Above First"
              : market.inCutoffWindow
                ? "Reduce-Only Cutoff Active"
                : insufficientUsdc
                  ? "Insufficient USDC Balance"
                  : `Open ${effectiveLev.toFixed(1)}x ${side === "long" ? "Long YES" : "Short YES"}`}
      </button>
    </div>
  );
}
