"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Flame,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { formatUsdc } from "../../lib/format";

export function SystemBanners() {
  const {
    capabilities,
    activePubkey,
    activeWalletKind,
    balances,
    burnerStatus,
    burnerError,
    activateBurnerWallet,
    fundActiveWallet,
    resetBurnerWallet,
    isQuoteStale,
    quoteAgeMs,
    refreshAll,
  } = useApp();

  const [copied, setCopied] = useState(false);

  const walletLowUsdc =
    capabilities.isDevnetSandbox &&
    activePubkey !== null &&
    balances !== null &&
    balances.usdc < 1;

  const walletLowSol =
    capabilities.isDevnetSandbox &&
    activePubkey !== null &&
    balances !== null &&
    balances.sol < 0.002;

  const showFundingNotice =
    capabilities.isDevnetSandbox &&
    activePubkey !== null &&
    burnerStatus !== "funding" &&
    (Boolean(burnerError) || walletLowUsdc || walletLowSol);

  const fundingNoticeMessage = burnerError
    ? burnerError
    : walletLowUsdc && walletLowSol
      ? "Your testnet wallet currently has $0.00 play funds and needs test SOL for network fees. Tap Retry Top Up to claim from the faucet."
      : walletLowUsdc
        ? "Your testnet wallet currently has $0.00 play funds. Tap Retry Top Up to claim $1,000 test funds."
        : "Your testnet wallet needs a small amount of test SOL for network fees. Tap Retry Top Up or claim free test SOL:";

  const copyDemoAddress = async () => {
    if (!activePubkey) return;
    try {
      await navigator.clipboard.writeText(activePubkey.toBase58());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="w-full">
      {/* 1. Testnet Practice Ribbon — Architectural Charcoal/Sand + Electric Blue CTA */}
      {capabilities.isDevnetSandbox ? (
        <div className="border-b border-notice-border bg-notice-bg">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-4 py-2 md:px-6 lg:px-8">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-surface/60 px-2.5 py-0.5 text-[11px] font-bold tracking-[0.04em] text-notice-text">
                <Flame className="h-3.5 w-3.5 text-accent-text" />
                TESTNET MODE
              </span>

              {activeWalletKind === "burner" ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full border border-border bg-surface-elevated px-2.5 py-0.5 font-mono text-[12px] font-semibold tabular-nums text-ink">
                    <span className={walletLowUsdc ? "text-put" : "text-ink"}>
                      {balances ? `${formatUsdc(balances.usdc)} play funds` : "--"}
                    </span>
                    <span className="mx-1.5 text-ink-muted">·</span>
                    <span className={walletLowSol ? "text-put" : "text-ink-secondary"}>
                      {balances ? `${balances.sol.toFixed(3)} SOL` : "-- SOL"}
                    </span>
                  </span>
                  <button
                    id="devnet-topup-btn"
                    type="button"
                    onClick={() => void fundActiveWallet()}
                    disabled={burnerStatus === "funding"}
                    className="min-h-[30px] rounded-full border border-accent-border bg-accent-soft px-2.5 text-[11px] font-semibold text-accent-text transition-colors hover:bg-accent hover:text-white disabled:opacity-60"
                  >
                    {burnerStatus === "funding" ? "Adding funds..." : "Top Up"}
                  </button>
                  <button
                    type="button"
                    onClick={resetBurnerWallet}
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-border bg-surface-elevated px-2.5 text-[11px] font-medium text-ink-secondary hover:text-ink"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                </div>
              ) : activeWalletKind === "adapter" ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full border border-border bg-surface-elevated px-2.5 py-0.5 font-mono text-[12px] font-semibold tabular-nums text-ink">
                    <span className={walletLowUsdc ? "text-put" : "text-ink"}>
                      {balances ? `${formatUsdc(balances.usdc)} play funds` : "--"}
                    </span>
                    <span className="mx-1.5 text-ink-muted">·</span>
                    <span className={walletLowSol ? "text-put" : "text-ink-secondary"}>
                      {balances ? `${balances.sol.toFixed(3)} SOL` : "-- SOL"}
                    </span>
                  </span>
                  <button
                    id="devnet-topup-btn"
                    type="button"
                    onClick={() => void fundActiveWallet()}
                    disabled={burnerStatus === "funding"}
                    className={
                      walletLowUsdc
                        ? "btn-electric min-h-[30px] rounded-full px-3 text-[11px] font-semibold disabled:opacity-60"
                        : "min-h-[30px] rounded-full border border-accent-border bg-accent-soft px-2.5 text-[11px] font-semibold text-accent-text transition-colors hover:bg-accent hover:text-white disabled:opacity-60"
                    }
                  >
                    {burnerStatus === "funding" ? "Adding play funds..." : "Get $1,000 Play Funds"}
                  </button>
                </div>
              ) : (
                <button
                  id="devnet-try-play-funds-btn"
                  type="button"
                  onClick={() => void activateBurnerWallet()}
                  disabled={burnerStatus === "funding"}
                  className="btn-electric min-h-[32px] rounded-full px-3.5 text-[12px] font-semibold disabled:opacity-60"
                >
                  {burnerStatus === "funding"
                    ? "Setting up practice wallet..."
                    : "Try with $1,000 Play Funds"}
                </button>
              )}
            </div>

            <span className="hidden text-[11px] text-ink-secondary sm:inline">
              Practice mode using free test funds with no real value
            </span>
          </div>

          {showFundingNotice ? (
            <div className="border-t border-put-border bg-put-soft" role="status">
              <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-[12px] text-put md:px-6 lg:px-8">
                <p className="font-medium leading-4">{fundingNoticeMessage}</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void fundActiveWallet()}
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-full bg-accent px-2.5 text-[11px] font-semibold text-white hover:bg-accent-hover"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Retry Top Up
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyDemoAddress()}
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-put-border bg-surface-elevated px-2.5 text-[11px] font-semibold text-ink"
                  >
                    {copied ? <Check className="h-3 w-3 text-call" /> : <Copy className="h-3 w-3" />}
                    {copied ? "Address Copied" : "Copy Address"}
                  </button>
                  {walletLowSol ? (
                    <a
                      href="https://faucet.solana.com/"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-full bg-put px-2.5 text-[11px] font-semibold text-white hover:bg-put-hover"
                    >
                      Get Test SOL
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 2. Pause Notice */}
      {capabilities.isPaused ? (
        <div className="border-b border-put-border bg-put-soft">
          <div className="mx-auto flex max-w-7xl items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium text-put md:px-6 lg:px-8">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <p>
              New orders are temporarily paused. Closing positions, exercising options, and
              cancelling open orders remain available.
            </p>
          </div>
        </div>
      ) : null}

      {/* 3. Live Price Refresh Banner */}
      {isQuoteStale ? (
        <div className="border-b border-border bg-surface">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2 text-[12px] text-ink-secondary md:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-2">
              <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-accent-text" />
              <p className="leading-4 font-medium">
                Updating live prices… (last updated{" "}
                <span className="font-mono font-semibold tabular-nums text-ink">
                  {Math.floor(quoteAgeMs / 1000)}s
                </span>{" "}
                ago)
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="shrink-0 whitespace-nowrap rounded-full border border-accent-border bg-accent-soft px-3 py-1 text-[12px] font-semibold text-accent-text hover:bg-accent hover:text-white"
            >
              Refresh
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
