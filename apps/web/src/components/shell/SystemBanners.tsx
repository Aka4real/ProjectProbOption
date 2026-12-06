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
      {/* 1. Testnet Practice Bar — Hidden on Mainnet */}
      {capabilities.isDevnetSandbox ? (
        <div className="border-b border-[#B45309]/20 bg-[#FFFBEB]/90">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-4 py-2 md:px-6 lg:px-8">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#B45309]/10 px-2.5 py-0.5 text-[11px] font-bold tracking-[0.03em] text-[#B45309]">
                <Flame className="h-3.5 w-3.5" />
                TESTNET MODE
              </span>

              {activeWalletKind === "burner" ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full border border-[#B45309]/20 bg-white px-2.5 py-0.5 font-mono text-[12px] font-semibold tabular-nums text-[#141413]">
                    {balances ? `${formatUsdc(balances.usdc)} play funds` : "--"}
                    <span className="mx-1.5 text-[#8A8680]">·</span>
                    <span className={demoLowSol ? "text-[#B91C1C]" : "text-[#57534E]"}>
                      {balances ? `${balances.sol.toFixed(3)} SOL` : "-- SOL"}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void fundBurnerWallet()}
                    disabled={burnerStatus === "funding"}
                    className="min-h-[30px] rounded-full border border-[#B45309]/30 bg-white px-2.5 text-[11px] font-semibold text-[#141413] transition-colors hover:border-[#B45309]"
                  >
                    {burnerStatus === "funding" ? "Adding funds..." : "Top Up"}
                  </button>
                  <button
                    type="button"
                    onClick={resetBurnerWallet}
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-[#E7E5E0] bg-white px-2.5 text-[11px] font-medium text-[#57534E] hover:text-[#141413]"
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
                  className="min-h-[32px] rounded-full bg-[#B45309] px-3 text-[12px] font-semibold text-white transition-colors hover:bg-[#92400E] disabled:opacity-60"
                >
                  {burnerStatus === "funding"
                    ? "Setting up practice wallet..."
                    : "Try with $1,000 Play Funds"}
                </button>
              )}
            </div>

            <span className="hidden text-[11px] text-[#57534E] sm:inline">
              Practice mode using free test funds with no real value
            </span>
          </div>

          {demoLowSol ? (
            <div className="border-t border-[#B91C1C]/15 bg-[#FEF2F2]">
              <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-[12px] text-[#B91C1C] md:px-6 lg:px-8">
                <p className="font-medium">
                  Your practice wallet needs a small amount of test SOL for network fees. Tap{" "}
                  <strong>Top Up</strong> or get free test SOL:
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void copyDemoAddress()}
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-[#B91C1C]/30 bg-white px-2.5 text-[11px] font-semibold text-[#141413]"
                  >
                    {copied ? <Check className="h-3 w-3 text-[#0F766E]" /> : <Copy className="h-3 w-3" />}
                    {copied ? "Address Copied" : "Copy Address"}
                  </button>
                  <a
                    href="https://faucet.solana.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-full bg-[#B91C1C] px-2.5 text-[11px] font-semibold text-white hover:bg-[#991B1B]"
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
        <div className="border-b border-[#B91C1C]/20 bg-[#FEF2F2]">
          <div className="mx-auto flex max-w-7xl items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium text-[#B91C1C] md:px-6 lg:px-8">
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
        <div className="border-b border-[#E7E5E0] bg-[#FAF9F6]">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2 text-[12px] text-[#B45309] md:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-2">
              <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
              <p className="leading-4 font-medium">
                Updating live prices… (last updated{" "}
                <span className="font-mono font-semibold tabular-nums">
                  {Math.floor(quoteAgeMs / 1000)}s
                </span>{" "}
                ago)
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="shrink-0 whitespace-nowrap rounded-full border border-[#B45309]/30 bg-white px-3 py-1 text-[12px] font-semibold text-[#B45309] hover:bg-[#FFFBEB]"
            >
              Refresh
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
