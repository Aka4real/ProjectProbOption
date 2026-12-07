"use client";

import { useEffect, useState } from "react";
import { Flame, Plus, ShieldCheck } from "lucide-react";
import { ActiveAsksAndWriters } from "../../components/earn/ActiveAsksAndWriters";
import { PerpLpPoolPanel } from "../../components/earn/PerpLpPoolPanel";
import { UnderwritingTicket } from "../../components/earn/UnderwritingTicket";
import { GaussianContourArt } from "../../components/ui/MarketVisuals";
import { Badge } from "../../components/ui/Primitives";
import { useApp } from "../../features/capabilities/AppContext";

export default function EarnPage() {
  const { capabilities, markets, openMarketSelector } = useApp();
  const [earnTab, setEarnTab] = useState<"options" | "plp">("options");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "plp") {
      setEarnTab("plp");
    }
  }, []);

  return (
    <div className="space-y-6">
      {/* Architectural Hero Card */}
      <section className="hero-surface relative overflow-hidden rounded-[26px] p-5 sm:p-6">
        <GaussianContourArt className="absolute -top-4 -right-6 h-[200px] w-[280px] opacity-85" />

        <div className="relative z-10 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="brand">100% BACKED</Badge>
              {capabilities.maxNotionalUsdc != null ? (
                <Badge tone="warning" className="font-mono tabular-nums">
                  Mainnet Limit: ${capabilities.maxNotionalUsdc} / trade
                </Badge>
              ) : null}
            </div>
            <h1 className="font-serif text-[32px] leading-[1.08] tracking-[-0.015em] text-ink md:text-[38px]">
              Earn Premiums &amp; <span className="italic text-ink-sand">Pool Fees</span>
            </h1>
            <p className="max-w-xl text-[13.5px] leading-5 text-ink-secondary">
              Sell fully backed Call and Put options across{" "}
              <span className="font-mono font-semibold text-ink">{markets.length}</span> live
              pools to earn upfront USDC, or supply USDC to perpetual LP vaults.
            </p>
          </div>

          <button
            type="button"
            onClick={() => openMarketSelector("list")}
            className="btn-electric inline-flex min-h-[42px] items-center gap-1.5 rounded-full px-5 text-[13px] font-semibold"
          >
            <Plus className="h-4 w-4" />
            Add Market
          </button>
        </div>
      </section>

      {/* Rounded-Full Mode Switcher: Sell Options vs Liquidity Pools */}
      <div
        className="grid w-full max-w-md grid-cols-2 gap-1 rounded-full border border-border bg-surface p-1"
        role="tablist"
        aria-label="Earn mode selector"
      >
        <button
          id="earn-tab-options"
          type="button"
          role="tab"
          aria-selected={earnTab === "options"}
          onClick={() => setEarnTab("options")}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-bold transition-all ${
            earnTab === "options"
              ? "bg-contrast text-contrast-ink shadow-2xs"
              : "text-ink-secondary hover:text-ink"
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          Sell Options
        </button>
        <button
          id="earn-tab-plp"
          type="button"
          role="tab"
          aria-selected={earnTab === "plp"}
          onClick={() => setEarnTab("plp")}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-bold transition-all ${
            earnTab === "plp"
              ? "bg-contrast text-contrast-ink shadow-2xs"
              : "text-ink-secondary hover:text-ink"
          }`}
        >
          <Flame className="h-4 w-4" />
          Liquidity Pools
        </button>
      </div>

      {earnTab === "options" ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="editorial-card rounded-[22px] p-4">
              <p className="font-mono text-[10.5px] font-bold uppercase tracking-[0.04em] text-accent-text">
                01 · Fully Backed
              </p>
              <p className="mt-1 text-[13.5px] font-bold text-ink">No Margin Calls</p>
              <p className="mt-0.5 text-[12px] leading-5 text-ink-secondary">
                Calls lock YES shares; Puts lock USDC. Worst-case liability is fixed upfront.
              </p>
            </div>
            <div className="editorial-card rounded-[22px] p-4">
              <p className="font-mono text-[10.5px] font-bold uppercase tracking-[0.04em] text-accent-text">
                02 · Instant Premium
              </p>
              <p className="mt-1 text-[13.5px] font-bold text-ink">Paid Directly to Wallet</p>
              <p className="mt-0.5 text-[12px] leading-5 text-ink-secondary">
                When a buyer fills your offer, full USDC premium settles straight to your wallet.
              </p>
            </div>
            <div className="editorial-card rounded-[22px] p-4">
              <p className="font-mono text-[10.5px] font-bold uppercase tracking-[0.04em] text-accent-text">
                03 · Always Open
              </p>
              <p className="mt-1 text-[13.5px] font-bold text-ink">Cancel or Claim Anytime</p>
              <p className="mt-0.5 text-[12px] leading-5 text-ink-secondary">
                Unlock unfilled collateral anytime or claim settlement proceeds after expiry.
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
