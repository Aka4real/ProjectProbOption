"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Flame, ShieldCheck, TrendingUp } from "lucide-react";
import type { MarketView, PerpMarketView } from "../../features/capabilities/types";
import { formatCents, formatStrikeCents } from "../../lib/format";

export type ActiveInstrumentMode = "protected-bet" | "options" | "perps";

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

  const bestPutFloor = market?.series
    .filter((s) => s.side === "put" && s.asks.length > 0)
    .sort((a, b) => b.strikeBps - a.strikeBps)[0];

  const cheapestOptionAsk = market?.series
    .map((s) => (s.bestAskPriceRaw ? Number(s.bestAskPriceRaw) / 1_000_000 : null))
    .filter((v): v is number => v != null && v > 0)
    .sort((a, b) => a - b)[0];

  const maxLevLabel = perpMarket ? `Up to ${perpMarket.maxLeverage.toFixed(1)}x` : "Leveraged";

  const activate = (target: ActiveInstrumentMode) => {
    if (target === "perps") {
      if (active !== "perps") router.push("/perps");
      return;
    }
    if (active === "perps") {
      router.push(target === "options" ? "/trade?mode=options" : "/trade?mode=protected-bet");
      return;
    }
    onSelectTradeMode?.(target);
  };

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
    shortTitle: string;
    icon: typeof ShieldCheck;
  }> = [
    {
      id: "protected-bet",
      hotkey: "1",
      title: "Protected Bet",
      shortTitle: "Protected",
      icon: ShieldCheck,
    },
    {
      id: "options",
      hotkey: "2",
      title: "10x Options",
      shortTitle: "Options",
      icon: TrendingUp,
    },
    {
      id: "perps",
      hotkey: "3",
      title: "Event Perps",
      shortTitle: "Perps",
      icon: Flame,
    },
  ];

  const hintText =
    active === "protected-bet"
      ? bestPutFloor
        ? `${formatStrikeCents(bestPutFloor.strikeBps)} floor`
        : "Guaranteed floor"
      : active === "options"
        ? cheapestOptionAsk != null
          ? `From ${formatCents(cheapestOptionAsk, 1)}`
          : "Calls & Puts"
        : maxLevLabel;

  return (
    <div
      id="unified-strategy-strip"
      className="inline-grid w-full grid-cols-3 gap-1 rounded-full border border-border bg-surface p-1 shadow-[var(--shadow-card)] sm:w-auto"
      role="tablist"
      aria-label={`Trade instrument mode (${hintText})`}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = active === item.id;
        return (
          <button
            key={item.id}
            id={`strategy-switch-${item.id}`}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => activate(item.id)}
            className={`group flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-center transition-all sm:px-4 ${
              isActive
                ? "bg-contrast text-contrast-ink shadow-2xs"
                : "text-ink-secondary hover:bg-surface-elevated/70 hover:text-ink"
            }`}
          >
            <Icon
              className={`h-3.5 w-3.5 shrink-0 ${
                isActive ? "text-contrast-ink" : "text-ink-muted group-hover:text-accent-text"
              }`}
            />
            <span className="text-[12.5px] font-bold tracking-[-0.01em] sm:hidden">
              {item.shortTitle}
            </span>
            <span className="hidden text-[13px] font-bold tracking-[-0.01em] sm:inline">
              {item.title}
            </span>
          </button>
        );
      })}
    </div>
  );
}
