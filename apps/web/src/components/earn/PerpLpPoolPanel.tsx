"use client";

import { useMemo, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  ExternalLink,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import type { TxLifecycleState } from "../../features/capabilities/types";
import { solscanAccountUrl, solscanTxUrl } from "../../lib/constants";
import { formatRawUsdc, formatUsdc } from "../../lib/format";
import { Badge, NumericInput } from "../ui/Primitives";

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
      <div className="editorial-card rounded-2xl p-6 text-center text-[13px] text-ink-secondary">
        Loading live liquidity pools...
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
      {/* Left: Deposit / Withdraw Liquidity Ticket */}
      <div className="editorial-card space-y-4 rounded-2xl p-5 md:col-span-6">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-ink">Perpetual Liquidity Pool</h2>
            <p className="text-[12px] text-ink-secondary">
              Supply USDC to back perpetual markets and earn a share of trading fees.
            </p>
          </div>
          <Badge tone="brand" className="shrink-0 whitespace-nowrap">
            REAL FEES
          </Badge>
        </div>

        {/* Market Picker */}
        <div className="space-y-1.5">
          <label htmlFor="plp-market-select" className="text-[12px] font-semibold text-ink">
            Select Market Pool
          </label>
          <select
            id="plp-market-select"
            value={activeMarket.perpMarketPda}
            onChange={(e) => setSelectedPda(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-border bg-surface-muted px-3 text-[13px] font-semibold text-ink focus:border-accent focus:bg-surface-elevated focus:outline-none"
          >
            {perpMarkets.map((m) => (
              <option key={m.perpMarketPda} value={m.perpMarketPda}>
                [{m.category}] {m.question} (
                {m.deployedOnChain ? `Pool ${formatRawUsdc(m.lpEquityUsdcRaw)}` : "Coming Soon"})
              </option>
            ))}
          </select>
        </div>

        {/* Action Toggle */}
        <div className="editorial-well grid grid-cols-2 gap-1 rounded-xl border border-border p-1">
          <button
            id="plp-action-deposit"
            type="button"
            onClick={() => setAction("deposit")}
            className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold transition-all ${
              action === "deposit"
                ? "bg-surface-elevated text-accent-text shadow-2xs"
                : "text-ink-secondary hover:text-ink"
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
              action === "withdraw"
                ? "bg-surface-elevated text-ink shadow-2xs"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            <ArrowUpFromLine className="h-4 w-4" />
            Withdraw
          </button>
        </div>

        {/* Amount Input */}
        <NumericInput
          id="plp-amount-input"
          label={action === "deposit" ? "Deposit Amount" : "Pool Shares to Withdraw"}
          helper={
            action === "deposit"
              ? `Balance: ${balances ? formatUsdc(balances.usdc) : "--"}`
              : `Your shares: ${userShares.toFixed(2)} (~${formatUsdc(userValueUsdc)})`
          }
          value={amountStr}
          onChange={setAmountStr}
          suffix={action === "deposit" ? "USDC" : "SHARES"}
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

        {/* Pool Summary */}
        <div className="space-y-1.5 rounded-xl border border-border bg-surface-muted/75 p-3.5 text-[12px]">
          <div className="flex justify-between">
            <span className="text-ink-secondary">Pool Share Price</span>
            <span className="font-mono font-semibold tabular-nums text-ink">
              ${sharePrice.toFixed(4)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-secondary">Available to Withdraw</span>
            <span className="font-mono font-semibold tabular-nums text-accent-text">
              {formatUsdc(freeUsdc)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-secondary">Fees Earned by Pool</span>
            <span className="font-mono font-semibold tabular-nums text-call">
              {formatRawUsdc(activeMarket.cumulativeFeesToLpRaw)}
            </span>
          </div>
        </div>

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
          className="btn-electric flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px] font-bold disabled:cursor-not-allowed disabled:opacity-45"
        >
          {!activePubkey
            ? "Connect Wallet to Provide Liquidity"
            : !perpProgramExecutable
              ? "Liquidity Pools Opening Soon"
              : isBusy
                ? lifecycle.label
                : !activeMarket.deployedOnChain
                  ? `Activate Pool with ${formatUsdc(numAmt)}`
                  : action === "deposit"
                    ? `Deposit ${formatUsdc(numAmt)}`
                    : `Withdraw ${numAmt.toFixed(2)} Shares`}
        </button>
      </div>

      {/* Right: Live Pool Health Card */}
      <div className="space-y-4 md:col-span-6">
        <div className="editorial-card space-y-4 rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[14px] font-bold text-ink">
              <ShieldCheck className="h-4 w-4 text-accent-text" />
              Pool Health &amp; Reserves
            </span>
            {activeMarket.deployedOnChain ? (
              <a
                href={solscanAccountUrl(activeMarket.usdcVault, network)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-accent-text hover:underline"
              >
                Verify on Solscan <ExternalLink className="h-3 w-3" />
              </a>
            ) : (
              <Badge tone="warning">COMING SOON</Badge>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
            <div className="rounded-xl border border-border bg-surface-muted/75 p-3">
              <p className="font-sans text-[11px] text-ink-muted">Total Pool Liquidity</p>
              <p className="mt-0.5 text-[16px] font-bold text-ink">{formatUsdc(lpEquity)}</p>
            </div>
            <div className="rounded-xl border border-border bg-surface-muted/75 p-3">
              <p className="font-sans text-[11px] text-ink-muted">Reserved for Trades</p>
              <p className="mt-0.5 text-[16px] font-bold text-ink-sand">{formatUsdc(reqReserve)}</p>
            </div>
            <div className="rounded-xl border border-border bg-surface-muted/75 p-3">
              <p className="font-sans text-[11px] text-ink-muted">Pool Utilization</p>
              <p className="mt-0.5 text-[16px] font-bold text-accent-text">
                {activeMarket.solvency.utilizationPct.toFixed(1)}%
              </p>
            </div>
            <div className="rounded-xl border border-border bg-surface-muted/75 p-3">
              <p className="font-sans text-[11px] text-ink-muted">Net Open Interest</p>
              <p className="mt-0.5 text-[16px] font-bold text-ink">
                {netOiSkew >= 0 ? "+" : ""}
                {netOiSkew.toFixed(1)} YES
              </p>
            </div>
          </div>

          <p className="text-[12px] leading-5 text-ink-secondary">
            Your USDC stays locked on Solana to back open trades and automatically earns a pro-rata
            share of trading and liquidity fees. Unreserved liquidity can be withdrawn at any time.
          </p>
        </div>
      </div>
    </div>
  );
}
