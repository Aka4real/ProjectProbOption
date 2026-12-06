"use client";

import { useState } from "react";
import { Flame, ShieldCheck, Sparkles, TrendingUp } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import type { MarketView, PerpMarketView } from "../../features/capabilities/types";
import { PerpOrderTicket } from "../perps/PerpOrderTicket";
import { OptionsTicket } from "../trade/OptionsTicket";
import { ProtectedBetTicket } from "../trade/ProtectedBetTicket";
import { SpotSwapTicket } from "./SpotSwapTicket";

export type RoomTicketMode = "spot" | "protected" | "options" | "perps";

export function RoomTradeTicket({
  market,
  perpMarket,
  onShareThesis,
  onTradeConfirmed,
}: {
  market: MarketView;
  perpMarket: PerpMarketView | null;
  onShareThesis?: (prefill: { postType: "bull" | "bear"; body: string }) => void;
  onTradeConfirmed?: (signature: string) => void;
}) {
  const { openMarketSelector } = useApp();
  const [mode, setMode] = useState<RoomTicketMode>("spot");
  const [optionSide, setOptionSide] = useState<"call" | "put">("call");
  const [selectedSeriesPda, setSelectedSeriesPda] = useState<string | null>(null);

  const modes: Array<{
    id: RoomTicketMode;
    label: string;
    sub: string;
    icon: typeof Sparkles;
  }> = [
    { id: "spot", label: "Spot", sub: "YES / NO", icon: Sparkles },
    { id: "protected", label: "+ Floor", sub: "Protected", icon: ShieldCheck },
    { id: "options", label: "Options", sub: "10x Capped", icon: TrendingUp },
    { id: "perps", label: "Perps", sub: "Up to 5x", icon: Flame },
  ];

  return (
    <div className="editorial-card space-y-4 rounded-2xl p-4 md:p-5">
      <div className="space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
          Trade In Room · Non-Custodial
        </p>
        <p className="line-clamp-2 text-[14px] font-bold leading-5 text-ink">{market.question}</p>
      </div>

      {/* 4-Mode Unified Instrument Switcher */}
      <div
        className="editorial-well grid grid-cols-4 gap-1 rounded-xl border border-border p-1"
        role="tablist"
        aria-label="Room execution mode"
      >
        {modes.map((m) => {
          const Icon = m.icon;
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              id={`room-ticket-tab-${m.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setMode(m.id)}
              className={`flex min-h-[48px] flex-col items-center justify-center rounded-lg px-1 py-1.5 text-center transition-all ${
                active
                  ? "bg-surface-elevated text-ink shadow-2xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              <span className="inline-flex items-center gap-1 text-[11.5px] font-bold">
                <Icon className={`h-3 w-3 ${active ? "text-accent-text" : "text-ink-muted"}`} />
                {m.label}
              </span>
              <span className="text-[10px] font-medium text-ink-muted">{m.sub}</span>
            </button>
          );
        })}
      </div>

      {mode === "spot" ? (
        <SpotSwapTicket
          market={market}
          onUpgradeToProtected={() => setMode("protected")}
          onShareThesis={onShareThesis}
          onTradeConfirmed={onTradeConfirmed}
        />
      ) : mode === "protected" ? (
        <ProtectedBetTicket
          market={market}
          selectedSeriesPda={selectedSeriesPda}
          onSelectSeries={setSelectedSeriesPda}
          onPreviewChange={() => {}}
        />
      ) : mode === "options" ? (
        <OptionsTicket
          market={market}
          externalSide={optionSide}
          selectedSeriesPda={selectedSeriesPda}
          onSelectLeg={(side, pda) => {
            setOptionSide(side);
            setSelectedSeriesPda(pda);
          }}
          onPreviewChange={() => {}}
        />
      ) : perpMarket ? (
        <PerpOrderTicket market={perpMarket} />
      ) : (
        <div className="space-y-3 rounded-xl border border-dashed border-border bg-surface-muted/50 p-4 text-center">
          <p className="text-[13px] font-semibold text-ink">
            Event Perpetuals Not Yet Activated on This Market
          </p>
          <p className="text-[12px] leading-5 text-ink-secondary">
            Trade Spot YES/NO right now on Spark $PREDICT, or activate an isolated-margin Event
            Perp pool in one click.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => setMode("spot")}
              className="btn-electric inline-flex min-h-[38px] items-center rounded-xl px-4 text-[12px] font-semibold"
            >
              Trade Spot YES/NO
            </button>
            <button
              type="button"
              onClick={() => openMarketSelector("list")}
              className="inline-flex min-h-[38px] items-center rounded-xl border border-border bg-surface-elevated px-3 text-[12px] font-semibold text-ink hover:border-border-strong"
            >
              List / Deploy
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
