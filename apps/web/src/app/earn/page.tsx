"use client";

import { useState } from "react";
import { Flame, Plus, ShieldCheck } from "lucide-react";
import { ActiveAsksAndWriters } from "../../components/earn/ActiveAsksAndWriters";
import { PerpLpPoolPanel } from "../../components/earn/PerpLpPoolPanel";
import { UnderwritingTicket } from "../../components/earn/UnderwritingTicket";
import { Badge } from "../../components/ui/Primitives";
import { useApp } from "../../features/capabilities/AppContext";

export default function EarnPage() {
  const { capabilities, openMarketSelector } = useApp();
  const [earnTab, setEarnTab] = useState<"options" | "plp">("options");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-serif text-[32px] leading-[1.08] tracking-[-0.015em] text-ink md:text-[38px]">
              Earn Premiums &amp; <span className="italic text-ink-sand">Pool Fees</span>
            </h1>
            <Badge tone="brand">100% BACKED</Badge>
          </div>
          <p className="max-w-2xl text-[14px] leading-5 text-ink-secondary">
            Sell fully backed Call and Put options to earn upfront USDC, or supply USDC to
            perpetual liquidity pools to earn a share of trading fees.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {capabilities.maxNotionalUsdc != null ? (
            <Badge tone="warning" className="font-mono tabular-nums">
              Mainnet Limit: ${capabilities.maxNotionalUsdc} / trade
            </Badge>
          ) : null}
          <button
            type="button"
            onClick={() => openMarketSelector("list")}
            className="btn-electric inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-[12px] font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            Add New Market
          </button>
        </div>
      </div>

      {/* Mode Switcher: Sell Options vs Liquidity Pools */}
      <div
        className="editorial-well inline-grid w-full max-w-lg grid-cols-2 gap-1 rounded-xl border border-border p-1"
        role="tablist"
        aria-label="Earn mode selector"
      >
        <button
          id="earn-tab-options"
          type="button"
          role="tab"
          aria-selected={earnTab === "options"}
          onClick={() => setEarnTab("options")}
          className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-bold transition-all ${
            earnTab === "options"
              ? "bg-surface-elevated text-ink shadow-2xs"
              : "text-ink-secondary hover:text-ink"
          }`}
        >
          <ShieldCheck className="h-4 w-4 text-accent-text" />
          Sell Options
        </button>
        <button
          id="earn-tab-plp"
          type="button"
          role="tab"
          aria-selected={earnTab === "plp"}
          onClick={() => setEarnTab("plp")}
          className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-bold transition-all ${
            earnTab === "plp"
              ? "bg-surface-elevated text-ink shadow-2xs"
              : "text-ink-secondary hover:text-ink"
          }`}
        >
          <Flame className="h-4 w-4 text-accent-text" />
          Liquidity Pools
        </button>
      </div>

      {earnTab === "options" ? (
        <>
          {/* 3-Step How It Works Strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="editorial-card rounded-2xl p-3.5">
              <p className="font-mono text-[11px] font-bold text-accent-text">STEP 1 · FULLY BACKED</p>
              <p className="mt-1 text-[13px] font-bold text-ink">
                No Leverage or Margin Calls
              </p>
              <p className="mt-0.5 text-[12px] text-ink-secondary">
                Calls are backed by YES shares and Puts are backed by USDC. Your worst-case cost is
                always fixed upfront.
              </p>
            </div>
            <div className="editorial-card rounded-2xl p-3.5">
              <p className="font-mono text-[11px] font-bold text-accent-text">
                STEP 2 · PAID UPFRONT
              </p>
              <p className="mt-1 text-[13px] font-bold text-ink">
                Instant Premium to Your Wallet
              </p>
              <p className="mt-0.5 text-[12px] text-ink-secondary">
                As soon as a buyer takes your offer, the full USDC premium goes straight to your
                wallet.
              </p>
            </div>
            <div className="editorial-card rounded-2xl p-3.5">
              <p className="font-mono text-[11px] font-bold text-accent-text">
                STEP 3 · FULL CONTROL
              </p>
              <p className="mt-1 text-[13px] font-bold text-ink">
                Cancel or Claim Anytime
              </p>
              <p className="mt-0.5 text-[12px] text-ink-secondary">
                Cancel unfilled offers anytime to unlock funds, or claim your proceeds after expiry
                or exercise.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-12">
            <div className="md:col-span-6">
              <UnderwritingTicket />
            </div>
            <div className="md:col-span-6">
              <ActiveAsksAndWriters />
            </div>
          </div>
        </>
      ) : (
        <PerpLpPoolPanel />
      )}
    </div>
  );
}
