"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Flame, ShieldCheck, TrendingUp } from "lucide-react";
import type { MarketView, PerpMarketView } from "../../features/capabilities/types";
import { formatCents, formatStrikeCents } from "../../lib/format";

export type ActiveInstrumentMode = "protected-bet" | "options" | "perps";

/**
 * Unified 3-Instrument Decision Strip (`Protected Bet` · `10x Options` · `Event Perps`).
 *
 * Bridges consumer clarity ("What can I do on this event?") with pro-terminal velocity
 * (1-click switching + desktop `1`/`2`/`3` hotkeys while preserving the active `$PREDICT` market).
 */
export function UnifiedStrategyStrip({
  active,
  market,
  perpMarket,
  onSelectTradeMode,
}: {
  active: ActiveInstrumentMode;
  market: MarketView | null;
  perpMarket: PerpMarketView | null;
  onSelectTradeMode?: (mode: "protected-bet" | "options") => void;
}) {
  const router = useRouter();

  // Compute live, truthful per-instrument edge summaries from on-chain state
  const bestPutFloor = market?.series
    .filter((s) => s.side === "put" && s.asks.length > 0)
    .sort((a, b) => b.strikeBps - a.strikeBps)[0];

  const cheapestOptionAsk = market?.series
    .map((s) => (s.bestAskPriceRaw ? Number(s.bestAskPriceRaw) / 1_000_000 : null))
    .filter((v): v is number => v != null && v > 0)
    .sort((a, b) => a - b)[0];

  const maxLevLabel = perpMarket ? `Up to ${perpMarket.maxLeverage.toFixed(1)}x` : "Up to 5.0x";

  const activate = (target: ActiveInstrumentMode) => {
    if (target === "perps") {
      if (active !== "perps") router.push("/perps");
      return;
    }
    if (active === "perps") {
      router.push(target === "options" ? "/?mode=options" : "/");
      return;
    }
    onSelectTradeMode?.(target);
  };

  // Pro desktop hotkeys: 1 = Protected Bet, 2 = 10x Options, 3 = Event Perps
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (e.key === "1") activate("protected-bet");
      else if (e.key === "2") activate("options");
      else if (e.key === "3") activate("perps");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const items: Array<{
    id: ActiveInstrumentMode;
    hotkey: string;
    title: string;
    edge: string;
    sub: string;
    icon: typeof ShieldCheck;
  }> = [
    {
      id: "protected-bet",
      hotkey: "1",
      title: "Protected Bet",
      edge: bestPutFloor ? `${formatStrikeCents(bestPutFloor.strikeBps)} Floor · No Liq` : "Guaranteed Floor",
      sub: "YES bet with built-in floor",
      icon: ShieldCheck,
    },
    {
      id: "options",
      hotkey: "2",
      title: "10x Options",
      edge: cheapestOptionAsk != null ? `From ${formatCents(cheapestOptionAsk, 1)} · Capped` : "Calls & Puts · Capped",
      sub: "Fixed cost · No liquidation",
      icon: TrendingUp,
    },
    {
      id: "perps",
      hotkey: "3",
      title: "Event Perps",
      edge: `${maxLevLabel} · Isolated`,
      sub: "Long or Short · Hourly funding",
      icon: Flame,
    },
  ];

  return (
    <div
      id="unified-strategy-strip"
      className="grid grid-cols-1 gap-2 sm:grid-cols-3"
      role="navigation"
      aria-label="Unified derivatives instrument switcher"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = active === item.id;
        return (
          <button
            key={item.id}
            id={`strategy-switch-${item.id}`}
            type="button"
            onClick={() => activate(item.id)}
            aria-current={isActive ? "page" : undefined}
            className={`group flex items-start justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-all ${
              isActive
                ? "border-[#0F766E] bg-[#F0FDFA] shadow-2xs"
                : "border-[#E7E5E0] bg-white hover:border-[#0F766E]/55 hover:bg-[#FAF9F6]"
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isActive ? "text-[#0F766E]" : "text-[#57534E] group-hover:text-[#0F766E]"
                  }`}
                />
                <span
                  className={`text-[12.5px] font-bold tracking-[-0.01em] ${
                    isActive ? "text-[#0F766E]" : "text-[#141413]"
                  }`}
                >
                  {item.title}
                </span>
              </div>
              <p className="mt-1 truncate font-mono text-[11px] font-semibold tabular-nums text-[#141413]">
                {item.edge}
              </p>
              <p className="truncate text-[10.5px] text-[#8A8680]">{item.sub}</p>
            </div>
            <kbd
              className={`hidden shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold md:inline-block ${
                isActive
                  ? "border-[#0F766E]/30 bg-white text-[#0F766E]"
                  : "border-[#E7E5E0] bg-[#FAF9F6] text-[#8A8680]"
              }`}
            >
              {item.hotkey}
            </kbd>
          </button>
        );
      })}
    </div>
  );
}
