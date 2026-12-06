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
    activateBurnerWallet,
    fundBurnerWallet,
    resetBurnerWallet,
    isQuoteStale,
    quoteAgeMs,
    refreshAll,
  } = useApp();

  const [copied, setCopied] = useState(false);

  const demoLowSol =
    capabilities.isDevnetSandbox &&
    activeWalletKind === "burner" &&
    balances !== null &&
    balances.sol < 0.002;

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
                    {balances ? `${formatUsdc(balances.usdc)} play funds` : "--"}
                    <span className="mx-1.5 text-ink-muted">·</span>
                    <span className={demoLowSol ? "text-put" : "text-ink-secondary"}>
                      {balances ? `${balances.sol.toFixed(3)} SOL` : "-- SOL"}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void fundBurnerWallet()}
                    disabled={burnerStatus === "funding"}
                    className="min-h-[30px] rounded-full border border-accent-border bg-accent-soft px-2.5 text-[11px] font-semibold text-accent-text transition-colors hover:bg-accent hover:text-white"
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
              ) : (
                <button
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

          {demoLowSol ? (
            <div className="border-t border-put-border bg-put-soft">
              <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-[12px] text-put md:px-6 lg:px-8">
                <p className="font-medium">
                  Your practice wallet needs a small amount of test SOL for network fees. Tap{" "}
                  <strong>Top Up</strong> or get free test SOL:
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void copyDemoAddress()}
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-put-border bg-surface-elevated px-2.5 text-[11px] font-semibold text-ink"
                  >
                    {copied ? <Check className="h-3 w-3 text-call" /> : <Copy className="h-3 w-3" />}
                    {copied ? "Address Copied" : "Copy Address"}
                  </button>
                  <a
                    href="https://faucet.solana.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-full bg-put px-2.5 text-[11px] font-semibold text-white hover:bg-put-hover"
                  >
                    Get Test SOL
                    <ExternalLink className="h-3 w-3" />
                  </a>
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
