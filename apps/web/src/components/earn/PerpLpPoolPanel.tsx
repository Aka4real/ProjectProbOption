"use client";

import { useMemo, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, CheckCircle2, ExternalLink, Loader2, ShieldCheck } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import type { TxLifecycleState } from "../../features/capabilities/types";
import { solscanAccountUrl, solscanTxUrl } from "../../lib/constants";
import { formatRawUsdc, formatUsdc } from "../../lib/format";
import { Badge, NumericInput } from "../ui/Primitives";

/**
 * Perp LP Pool (pLP) panel for /earn.
 * Radical financial honesty: displays live realized LP fee revenue, reserve utilization %,
 * and $PREDICT delta-hedge OI skew — ZERO fabricated APYs.
 */
export function PerpLpPoolPanel() {
  const {
    network,
    capabilities,
    activePubkey,
    balances,
    perpMarkets,
    perpProgramExecutable,
    setWalletModalOpen,
    depositPerpLp,
    withdrawPerpLp,
    deployPerpMarketWithLp,
  } = useApp();

  const [selectedPda, setSelectedPda] = useState<string>("");
  const [action, setAction] = useState<"deposit" | "withdraw">("deposit");
  const [amountStr, setAmountStr] = useState("50");
  const [lifecycle, setLifecycle] = useState<TxLifecycleState>({ phase: "idle", label: "" });

  const activeMarket = useMemo(() => {
    if (perpMarkets.length === 0) return null;
    return perpMarkets.find((m) => m.perpMarketPda === selectedPda) ?? perpMarkets[0]!;
  }, [perpMarkets, selectedPda]);

  const isBusy =
    lifecycle.phase === "simulating" ||
    lifecycle.phase === "awaiting_signature" ||
    lifecycle.phase === "confirming";

  if (!activeMarket) {
    return (
      <div className="editorial-card rounded-2xl p-6 text-center text-[13px] text-[#57534E]">
        Loading live Event Perp LP vaults from Solana RPC...
      </div>
    );
  }

  const lpEquity = Number(activeMarket.lpEquityUsdcRaw) / 1_000_000;
  const reqReserve = Number(activeMarket.solvency.requiredReserveRaw) / 1_000_000;
  const freeUsdc = Number(activeMarket.solvency.freeLpUsdcRaw) / 1_000_000;
  const userShares = Number(activeMarket.userLpSharesRaw) / 1_000_000;
  const totalShares = Number(activeMarket.totalLpSharesRaw) / 1_000_000;
  const sharePrice = totalShares > 0 ? lpEquity / totalShares : 1.0;
  const userValueUsdc = userShares * sharePrice;
  const netOiSkew = (Number(activeMarket.longOiRaw) - Number(activeMarket.shortOiRaw)) / 1_000_000;

  const numAmt = Math.max(0, Number(amountStr) || 0);

  const handleSubmit = async () => {
    if (!activePubkey) {
      setWalletModalOpen(true);
      return;
    }
    if (numAmt <= 0) return;
    try {
      if (!activeMarket.deployedOnChain) {
        await deployPerpMarketWithLp({
          pmAmmMarketPda: activeMarket.pmAmmMarketPda,
          yesMint: activeMarket.yesMint,
          initialLpUsdc: numAmt,
          onLifecycle: setLifecycle,
        });
        return;
      }
      if (action === "deposit") {
        await depositPerpLp({
          perpMarketPda: activeMarket.perpMarketPda,
          usdcAmount: numAmt,
          onLifecycle: setLifecycle,
        });
      } else {
        await withdrawPerpLp({
          perpMarketPda: activeMarket.perpMarketPda,
          sharesAmount: numAmt,
          onLifecycle: setLifecycle,
        });
      }
    } catch {
      // handled in lifecycle & toast
    }
  };

  return (
    <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-12">
      {/* Left: Deposit / Withdraw pLP Ticket */}
      <div className="editorial-card rounded-2xl p-5 space-y-4 md:col-span-6">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-[#141413]">Perp Liquidity Pool (pLP)</h2>
            <p className="text-[12px] text-[#57534E]">
              Back Event Perps with USDC · Earn BVN jump-risk spreads + net funding skew
            </p>
          </div>
          <Badge tone="brand" className="shrink-0 whitespace-nowrap">
            ZERO FABRICATED APY
          </Badge>
        </div>

        {/* Market Picker */}
        <div className="space-y-1.5">
          <label htmlFor="plp-market-select" className="text-[12px] font-semibold text-[#141413]">
            Event Perp Market Vault
          </label>
          <select
            id="plp-market-select"
            value={activeMarket.perpMarketPda}
            onChange={(e) => setSelectedPda(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-[#E7E5E0] bg-white px-3 text-[13px] font-semibold text-[#141413] focus:border-[#0F766E] focus:outline-none"
          >
            {perpMarkets.map((m) => (
              <option key={m.perpMarketPda} value={m.perpMarketPda}>
                [{m.category}] {m.question} (
                {m.deployedOnChain ? `pLP ${formatRawUsdc(m.lpEquityUsdcRaw)}` : "Unlisted"})
              </option>
            ))}
          </select>
        </div>

        {/* Action Toggle */}
        <div className="editorial-well grid grid-cols-2 gap-1 rounded-xl p-1">
          <button
            id="plp-action-deposit"
            type="button"
            onClick={() => setAction("deposit")}
            className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold transition-all ${
              action === "deposit" ? "bg-white text-[#0F766E] shadow-2xs" : "text-[#57534E]"
            }`}
          >
            <ArrowDownToLine className="h-4 w-4" />
            Deposit USDC
          </button>
          <button
            id="plp-action-withdraw"
            type="button"
            onClick={() => setAction("withdraw")}
            className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold transition-all ${
              action === "withdraw" ? "bg-white text-[#141413] shadow-2xs" : "text-[#57534E]"
            }`}
          >
            <ArrowUpFromLine className="h-4 w-4" />
            Withdraw pLP
          </button>
        </div>

        {/* Amount Input */}
        <NumericInput
          id="plp-amount-input"
          label={
            action === "deposit"
              ? `Deposit (${capabilities.isDevnetSandbox ? "devUSDC" : "USDC"})`
              : "Burn pLP Shares"
          }
          helper={
            action === "deposit"
              ? `Wallet: ${balances ? formatUsdc(balances.usdc) : "--"}`
              : `Your pLP: ${userShares.toFixed(2)} (~${formatUsdc(userValueUsdc)})`
          }
          value={amountStr}
          onChange={setAmountStr}
          suffix={action === "deposit" ? (capabilities.isDevnetSandbox ? "devUSDC" : "USDC") : "pLP"}
          placeholder="50"
          chips={
            action === "deposit"
              ? [
                  { label: "$25", value: "25" },
                  { label: "$50", value: "50" },
                  { label: "$100", value: "100" },
                  { label: "$250", value: "250" },
                ]
              : undefined
          }
        />

        {/* Transparent Share & Withdrawal Telemetry */}
        <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3.5 space-y-1.5 text-[12px]">
          <div className="flex justify-between">
            <span className="text-[#57534E]">pLP Share Price</span>
            <span className="font-mono font-semibold tabular-nums text-[#141413]">
              ${sharePrice.toFixed(4)} / pLP
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#57534E]">Free Unreserved Liquidity</span>
            <span className="font-mono font-semibold tabular-nums text-[#0F766E]">
              {formatUsdc(freeUsdc)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#57534E]">Realized LP Fees Earned</span>
            <span className="font-mono font-semibold tabular-nums text-[#141413]">
              {formatRawUsdc(activeMarket.cumulativeFeesToLpRaw)}
            </span>
          </div>
        </div>

        {lifecycle.phase !== "idle" ? (
          <div
            className={`rounded-xl border px-3 py-2 text-[12px] ${
              lifecycle.phase === "finalized"
                ? "border-[#0F766E]/30 bg-[#F0FDFA] text-[#0F766E]"
                : lifecycle.phase === "tx_failed" || lifecycle.phase === "simulation_failed"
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
            {lifecycle.error ? <p className="mt-1 opacity-90">{lifecycle.error}</p> : null}
          </div>
        ) : null}

        <button
          id="plp-submit-btn"
          type="button"
          disabled={
            activePubkey
              ? isBusy ||
                !perpProgramExecutable ||
                numAmt <= 0 ||
                (action === "deposit" && capabilities.isPaused)
              : false
          }
          onClick={() => void handleSubmit()}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 text-[14px] font-bold text-white transition-colors hover:bg-[#0D5E58] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {!activePubkey
            ? "Connect Wallet to Provide pLP"
            : !perpProgramExecutable
              ? `prob_perps Pending ${network === "mainnet" ? "Mainnet" : "Devnet"} Deploy`
              : isBusy
                ? lifecycle.label
                : !activeMarket.deployedOnChain
                  ? `Initialize Perp Market & Seed ${formatUsdc(numAmt)}`
                  : action === "deposit"
                    ? `Deposit ${formatUsdc(numAmt)} into pLP Vault`
                    : `Withdraw ${numAmt.toFixed(2)} pLP (Unpausable)`}
        </button>
      </div>

      {/* Right: Live Pool Health, Delta-Hedge Telemetry & Solvency Card */}
      <div className="space-y-4 md:col-span-6">
        <div className="editorial-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[14px] font-bold text-[#141413]">
              <ShieldCheck className="h-4 w-4 text-[#0F766E]" />
              Vault Utilization &amp; $PREDICT Delta-Hedge State
            </span>
            {activeMarket.deployedOnChain ? (
              <a
                href={solscanAccountUrl(activeMarket.usdcVault, network)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#0F766E] hover:underline"
              >
                Vault <ExternalLink className="h-3 w-3" />
              </a>
            ) : (
              <Badge tone="warning">UNLISTED</Badge>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
            <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3">
              <p className="font-sans text-[11px] text-[#8A8680]">Total pLP Equity</p>
              <p className="mt-0.5 text-[16px] font-bold text-[#141413]">{formatUsdc(lpEquity)}</p>
            </div>
            <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3">
              <p className="font-sans text-[11px] text-[#8A8680]">Reserved Max Payout</p>
              <p className="mt-0.5 text-[16px] font-bold text-[#425F9B]">{formatUsdc(reqReserve)}</p>
            </div>
            <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3">
              <p className="font-sans text-[11px] text-[#8A8680]">Reserve Utilization</p>
              <p className="mt-0.5 text-[16px] font-bold text-[#0F766E]">
                {activeMarket.solvency.utilizationPct.toFixed(1)}%
              </p>
            </div>
            <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3">
              <p className="font-sans text-[11px] text-[#8A8680]">Net OI Skew (pm-AMM Hedge)</p>
              <p className="mt-0.5 text-[16px] font-bold text-[#141413]">
                {netOiSkew >= 0 ? "+" : ""}
                {netOiSkew.toFixed(1)} YES
              </p>
            </div>
          </div>

          <p className="text-[12px] leading-5 text-[#57534E]">
            When net OI skew exceeds the keeper delta threshold, the off-chain delta-hedger
            executes live offsetting swaps directly through Spark&apos;s{" "}
            <span className="font-mono">$PREDICT</span> pm-AMM — neutralizing directional inventory
            while preserving 100% pure USDC backing inside the on-chain{" "}
            <span className="font-mono">usdc_vault</span>.
          </p>
        </div>
      </div>
    </div>
  );
}
