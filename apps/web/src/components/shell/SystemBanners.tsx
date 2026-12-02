"use client";

import { AlertTriangle, Flame, RefreshCw, RotateCcw, Zap } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { formatUsdc } from "../../lib/format";

/**
 * Persistent System Banners rendered directly beneath TopHeader (Section 3.3):
 *  1. Devnet Sandbox Bar (STRICTLY HIDDEN on Mainnet)
 *  2. Non-Blocking Pause Banner (when capabilities.isPaused === true)
 *  3. Stale Quote / RPC Indicator (when marketState > 15s old)
 */
export function SystemBanners() {
  const {
    capabilities,
    activeWalletKind,
    balances,
    burnerStatus,
    activateBurnerWallet,
    fundBurnerWallet,
    resetBurnerWallet,
    triggerDevnetShock,
    shockBusy,
    selectedMarket,
    isQuoteStale,
    quoteAgeMs,
    refreshAll,
  } = useApp();

  return (
    <div className="w-full">
      {/* 1. Devnet Sandbox Bar — STRICTLY HIDDEN ON MAINNET */}
      {capabilities.isDevnetSandbox ? (
        <div className="border-b border-[#B45309]/20 bg-[#FFFBEB]">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 md:px-6 lg:px-8">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#B45309]">
                <Flame className="h-4 w-4" />
                DEVNET SANDBOX
              </span>

              {activeWalletKind === "burner" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[12px] font-semibold tabular-nums text-[#141413]">
                    {balances ? `${formatUsdc(balances.usdc).replace("$", "")} devUSDC` : "-- devUSDC"}
                    <span className="mx-1 text-[#8A8680]">·</span>
                    {balances ? `${balances.sol.toFixed(3)} SOL` : "-- SOL"}
                  </span>
                  <button
                    type="button"
                    onClick={() => void fundBurnerWallet()}
                    disabled={burnerStatus === "funding"}
                    className="min-h-[32px] rounded-full border border-[#B45309]/30 bg-white px-2.5 text-[12px] font-medium text-[#141413] hover:border-[#B45309]"
                  >
                    {burnerStatus === "funding" ? "Funding..." : "Fund"}
                  </button>
                  <button
                    type="button"
                    onClick={resetBurnerWallet}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[#E7E5E0] bg-white px-2.5 text-[12px] font-medium text-[#57534E] hover:text-[#141413]"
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
                    ? "Funding Burner..."
                    : "1-Tap Burner Wallet (1,000 devUSDC)"}
                </button>
              )}

              <span className="hidden text-[11px] text-[#57534E] lg:inline">
                Sandbox mode · Excluded from Mainnet traction.
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={shockBusy}
                onClick={() =>
                  void triggerDevnetShock(
                    selectedMarket?.spotYes != null && selectedMarket.spotYes > 0.65
                      ? "dump_yes"
                      : "pump_yes",
                  )
                }
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#B91C1C]/40 bg-white px-3 text-[12px] font-semibold text-[#B91C1C] transition-colors hover:bg-[#FEF2F2] disabled:opacity-50"
              >
                <Zap className="h-3.5 w-3.5" />
                {shockBusy
                  ? "Shocking..."
                  : selectedMarket?.spotYes != null && selectedMarket.spotYes > 0.65
                    ? "Simulate Breaking News Shock (Crash)"
                    : "Simulate Breaking News Shock"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* 2. Non-Blocking Pause Banner */}
      {capabilities.isPaused ? (
        <div className="border-b border-[#B91C1C]/20 bg-[#FEF2F2]">
          <div className="mx-auto flex max-w-7xl items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium text-[#B91C1C] md:px-6 lg:px-8">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <p>
              New entries are temporarily paused. Your exits, exercises, and ask cancellations
              remain 100% live.
            </p>
          </div>
        </div>
      ) : null}

      {/* 3. Stale Quote / RPC Freshness Indicator (>15s) */}
      {isQuoteStale ? (
        <div className="border-b border-[#E7E5E0] bg-[#FAF9F6]">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-2 text-[12px] text-[#B45309] md:px-6 lg:px-8">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              Refreshing live quote... (last update{" "}
              <span className="font-mono tabular-nums">{Math.floor(quoteAgeMs / 1000)}s</span> ago —
              execution blocked until fresh)
            </span>
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="rounded-full border border-[#B45309]/30 bg-white px-2.5 py-0.5 text-[12px] font-semibold text-[#B45309] hover:bg-[#FFFBEB]"
            >
              Refresh now
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
