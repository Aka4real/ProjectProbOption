"use client";

import { useMemo, useState } from "react";
import { Check, Clock, Search } from "lucide-react";
import type { MarketView } from "../../features/capabilities/types";
import { formatCountdown, formatProbPct } from "../../lib/format";
import { Badge, BottomSheet } from "../ui/Primitives";

const CATEGORIES = ["All", "Crypto", "Macro", "Tech", "Sports"] as const;

export function MarketSelectorSheet({
  open,
  onClose,
  markets,
  selectedMarketId,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  markets: MarketView[];
  selectedMarketId: string | null;
  onSelect: (marketId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return markets.filter((m) => {
      if (category !== "All" && m.category !== category) return false;
      if (q && !m.question.toLowerCase().includes(q) && !m.resolutionSource.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [category, markets, query]);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Select Prediction Market"
      subtitle="Live on-chain probabilities · Choose an event to trade or hedge"
    >
      <div className="space-y-4">
        {/* Search Input */}
        <div className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3 focus-within:border-[#0F766E] focus-within:bg-white">
          <Search className="h-4 w-4 text-[#8A8680]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search markets or oracle sources..."
            aria-label="Search markets"
            className="w-full bg-transparent py-2 text-[14px] text-[#141413] placeholder:text-[#8A8680] focus:outline-none"
          />
        </div>

        {/* Category Filter Pills */}
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`min-h-[36px] shrink-0 rounded-full px-3.5 text-[12px] font-medium transition-colors ${
                category === cat
                  ? "bg-[#141413] text-white"
                  : "border border-[#E7E5E0] bg-white text-[#57534E] hover:text-[#141413]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Market Cards */}
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#E7E5E0] bg-[#FAF9F6] p-6 text-center">
            <p className="text-[14px] font-medium text-[#141413]">No matching markets</p>
            <p className="mt-1 text-[12px] text-[#57534E]">
              Try clearing your filter or switching between Devnet Sandbox and Mainnet Beta.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((m) => {
              const selected = m.id === selectedMarketId;
              const nextExpiry = m.series.reduce(
                (min, s) => (min === 0 ? s.optionExpiryTs : Math.min(min, s.optionExpiryTs)),
                0,
              );
              const sourceLabel =
                m.source === "predict-pm-amm" ? "PREDICT · pm-AMM" : "DFlow · Kalshi";

              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onSelect(m.id);
                    onClose();
                  }}
                  className={`w-full rounded-2xl border p-4 text-left transition-colors ${
                    selected
                      ? "border-[#0F766E] bg-[#F0FDFA]/50"
                      : "border-[#E7E5E0] bg-white hover:border-[#0F766E]/60 hover:bg-[#FAF9F6]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="info">{sourceLabel}</Badge>
                      <Badge tone="muted">{m.category}</Badge>
                      {nextExpiry > 0 ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-[#8A8680]">
                          <Clock className="h-3 w-3" />
                          {formatCountdown(nextExpiry)}
                        </span>
                      ) : null}
                    </div>
                    {selected ? (
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F766E] text-white">
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    ) : null}
                  </div>

                  <p className="mt-2 text-[15px] font-semibold leading-5 text-[#141413]">
                    {m.question}
                  </p>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#E7E5E0]/80 pt-2.5">
                    <div className="flex items-center gap-4">
                      <div>
                        <span className="text-[11px] font-medium text-[#8A8680]">YES</span>
                        <p className="font-mono text-[15px] font-semibold tabular-nums text-[#0F766E]">
                          {m.spotYes != null ? formatProbPct(m.spotYes) : "--%"}
                        </p>
                      </div>
                      <div>
                        <span className="text-[11px] font-medium text-[#8A8680]">NO</span>
                        <p className="font-mono text-[15px] font-semibold tabular-nums text-[#425F9B]">
                          {m.spotNo != null ? formatProbPct(m.spotNo) : "--%"}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-[12px] tabular-nums text-[#57534E]">
                      {m.series.length} {m.series.length === 1 ? "series" : "series"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
