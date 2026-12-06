"use client";

import { useMemo, useState } from "react";
import { ArrowUpRight, Briefcase, Clock, ExternalLink, Sparkles } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import type { ActivityItem, PositionView, TxLifecycleState } from "../../features/capabilities/types";
import { API_BASE_URL, QUOTE_STALE_MS, solscanTxUrl } from "../../lib/constants";
import {
  formatCountdown,
  formatRawQty,
  formatRawUsdc,
  formatRelativeTime,
  formatStrikeCents,
} from "../../lib/format";
import { Badge, BottomSheet } from "../ui/Primitives";
import { PerpPositionsPanel } from "../perps/PerpPositionsPanel";
import { HonestExerciseDrawer } from "./HonestExerciseDrawer";

const TX_TYPE_LABELS: Record<string, { label: string; category: "trading" | "underwriting" }> = {
  protected_bet: { label: "Protected Bet Opened", category: "trading" },
  buy_option: { label: "Option Bought", category: "trading" },
  early_take_profit: { label: "Instant Take-Profit", category: "trading" },
  exercise_atomic: { label: "Atomic Exercise", category: "trading" },
  exercise_physical: { label: "Physical Exercise", category: "trading" },
  earn_covered_call: { label: "Covered Call Written", category: "underwriting" },
  earn_cash_secured_put: { label: "Cash-Secured Put Written", category: "underwriting" },
  perp_open: { label: "Event Perp Opened", category: "trading" },
  perp_close: { label: "Event Perp Closed", category: "trading" },
  perp_add_margin: { label: "Perp Margin Top-Up", category: "trading" },
  perp_liquidate_or_settle: { label: "Perp Settled / Liquidated", category: "trading" },
  perp_lp_deposit: { label: "Perp LP Deposited", category: "underwriting" },
  perp_lp_withdraw: { label: "Perp LP Withdrawn", category: "underwriting" },
  perp_create_market: { label: "Event Perp Market Deployed", category: "underwriting" },
  post_ask: { label: "Ask Posted", category: "underwriting" },
  cancel_ask: { label: "Ask Cancelled", category: "underwriting" },
  settle_writer: { label: "Writer Settled", category: "underwriting" },
  create_series: { label: "Option Chain Deployed", category: "underwriting" },
  create_market: { label: "$PREDICT Market Created", category: "underwriting" },
  devnet_shock: { label: "Devnet News Shock", category: "trading" },
};

export function PositionCard({
  position,
  marketQuestion,
  onOpenExercise,
  onInstantTakeProfit,
  tpBusy,
  tpLabel,
}: {
  position: PositionView;
  marketQuestion: string;
  onOpenExercise: (pos: PositionView) => void;
  onInstantTakeProfit: (pos: PositionView) => void;
  tpBusy: boolean;
  tpLabel?: string;
}) {
  const { apiOnline, isQuoteStale } = useApp();
  const isCall = position.side === "call";
  const strikeLabel = formatStrikeCents(position.strikeBps);
  const nowSec = Math.floor(Date.now() / 1000);
  const isExpired = nowSec >= position.optionExpiryTs;
  const hasTakeProfitBid = BigInt(position.earlyTakeProfitUsdcRaw) > 0n && !isExpired;
  const forfeited = BigInt(position.forfeitedTimeValueUsdcRaw);

  return (
    <div className="editorial-card rounded-2xl p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={isCall ? "brand" : "danger"}>
              {isCall ? `CALL ${strikeLabel}` : `PUT ${strikeLabel}`}
            </Badge>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-[#8A8680]">
              <Clock className="h-3 w-3" />
              {formatCountdown(position.optionExpiryTs)}
            </span>
          </div>
          <p className="text-[14px] font-semibold leading-5 text-[#141413] line-clamp-2">
            {marketQuestion}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-[11px] font-medium text-[#8A8680]">Live BVN Value</p>
          <p className="font-mono text-[16px] font-semibold tabular-nums text-[#0F766E]">
            {formatRawUsdc(position.bvnValueUsdcRaw)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#FAF9F6] p-2.5 text-[12px]">
        <div>
          <p className="text-[#8A8680]">Qty</p>
          <p className="mt-0.5 font-mono font-medium tabular-nums text-[#141413]">
            {formatRawQty(position.qtyRaw)}
          </p>
        </div>
        <div>
          <p className="text-[#8A8680]">Take-Profit Bid</p>
          <p className="mt-0.5 font-mono font-medium tabular-nums text-[#0F766E]">
            {formatRawUsdc(position.earlyTakeProfitUsdcRaw)}
          </p>
        </div>
        <div>
          <p className="text-[#8A8680]">Net Intrinsic</p>
          <p className="mt-0.5 font-mono font-medium tabular-nums text-[#141413]">
            {formatRawUsdc(position.executableIntrinsicUsdcRaw)}
          </p>
        </div>
      </div>

      {forfeited > 0n ? (
        <p className="text-[11px] leading-4 text-[#57534E]">
          Early exercise forfeits{" "}
          <span className="font-mono font-semibold tabular-nums text-[#B91C1C]">
            {formatRawUsdc(forfeited, 4)}
          </span>{" "}
          of remaining time value. Use Instant Take-Profit to preserve it.
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-2 pt-0.5">
        <button
          type="button"
          disabled={!hasTakeProfitBid || isQuoteStale || tpBusy}
          onClick={() => onInstantTakeProfit(position)}
          title={
            isQuoteStale
              ? "Refreshing live quote..."
              : "Co-signed atomic keeper buyback preserving time value"
          }
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#0D5E58] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{tpBusy && tpLabel ? tpLabel : "Instant Take-Profit"}</span>
        </button>

        <button
          type="button"
          disabled={isExpired}
          onClick={() => onOpenExercise(position)}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E7E5E0] bg-white px-3 text-[13px] font-semibold text-[#141413] transition-colors hover:border-[#141413] hover:bg-[#FAF9F6] disabled:cursor-not-allowed disabled:opacity-45"
        >
          Exercise
        </button>
      </div>
    </div>
  );
}

export function ActivityList({ items }: { items: ActivityItem[] }) {
  const { network } = useApp();
  const [filter, setFilter] = useState<"all" | "trading" | "underwriting">("all");

  const filtered = useMemo(() => {
    if (filter === "all") return items;
    return items.filter((item) => {
      const meta = TX_TYPE_LABELS[item.txType];
      return meta ? meta.category === filter : filter === "trading";
    });
  }, [filter, items]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5" role="group" aria-label="Activity filter">
        {(["all", "trading", "underwriting"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`min-h-[34px] rounded-full px-3 text-[12px] font-medium capitalize transition-colors ${
              filter === f
                ? "bg-[#141413] text-white"
                : "border border-[#E7E5E0] bg-white text-[#57534E] hover:text-[#141413]"
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#E7E5E0] bg-[#FAF9F6] p-6 text-center">
          <p className="text-[14px] font-medium text-[#141413]">No transactions recorded yet</p>
          <p className="mt-1 text-[12px] text-[#57534E]">
            Confirmed trades, take-profits, exercises, and underwriting actions appear here with
            direct Solscan proofs.
          </p>
        </div>
      ) : (
        <div className="editorial-card rounded-2xl divide-y divide-[#E7E5E0] overflow-hidden">
          {filtered.map((item) => {
            const meta = TX_TYPE_LABELS[item.txType] ?? {
              label: item.txType,
              category: "trading" as const,
            };
            const clusterMode = item.cluster === "devnet" ? "devnet" : "mainnet";
            return (
              <div
                key={item.signature}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-[#141413]">{meta.label}</span>
                    {item.isPmAmmSwap ? <Badge tone="info">$PREDICT Swap</Badge> : null}
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8A8680]">
                    {formatRelativeTime(item.blockTime)}
                    {item.notionalUsdcRaw && item.notionalUsdcRaw !== "0"
                      ? ` · ${formatRawUsdc(item.notionalUsdcRaw)}`
                      : ""}
                  </p>
                </div>
                <a
                  href={solscanTxUrl(item.signature, clusterMode ?? network)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-[#E7E5E0] px-2.5 font-mono text-[11px] font-medium text-[#0F766E] transition-colors hover:border-[#0F766E]"
                >
                  Solscan
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function useTakeProfitAction() {
  const { activePubkey, apiOnline, network, executeSignedV0Base64, pushToast } = useApp();
  const [busySeriesPda, setBusySeriesPda] = useState<string | null>(null);
  const [lifecycle, setLifecycle] = useState<TxLifecycleState>({ phase: "idle", label: "" });

  const executeTakeProfit = async (pos: PositionView) => {
    if (!activePubkey) return;

    setBusySeriesPda(pos.seriesPda);
    setLifecycle({ phase: "requesting_quote", label: "Requesting buyback..." });
    const endpoint = apiOnline ? `${API_BASE_URL}/api/tx/sell-position` : "/api/tx/sell-position";
    let handled = false;
    const track = (s: TxLifecycleState) => {
      setLifecycle(s);
      if (s.phase === "wallet_rejected" || s.phase === "tx_failed" || s.phase === "quote_expired") {
        handled = true;
      }
    };
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          seller: activePubkey.toBase58(),
          seriesPda: pos.seriesPda,
          qtyRaw: pos.qtyRaw,
          cluster: network,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Keeper rejected buyback quote");

      await executeSignedV0Base64({
        label: "Instant Take-Profit",
        txBase64: data.transactionBase64,
        blockhash: data.blockhash,
        lastValidBlockHeight: data.lastValidBlockHeight,
        quoteExpiresAtMs: data.expiresAtMs ?? Date.now() + QUOTE_STALE_MS,
        txType: "early_take_profit",
        notionalUsdcRaw: data.usdcPayoutRaw ?? pos.earlyTakeProfitUsdcRaw,
        seriesPda: pos.seriesPda,
        marketPda: pos.marketPda,
        onLifecycle: track,
      });
    } catch (err) {
      if (!handled) {
        pushToast({
          tone: "danger",
          title: "Instant Take-Profit Failed",
          description: err instanceof Error ? err.message : String(err),
        });
      }
    } finally {
      setBusySeriesPda(null);
      setLifecycle({ phase: "idle", label: "" });
    }
  };

  return { busySeriesPda, lifecycle, executeTakeProfit };
}

export function PositionsDrawer() {
  const {
    positionsOpen,
    setPositionsOpen,
    activePubkey,
    setWalletModalOpen,
    markets,
    positions,
    perpPositions,
    activity,
  } = useApp();

  const [tab, setTab] = useState<"positions" | "perps" | "activity">("positions");
  const [exerciseTarget, setExerciseTarget] = useState<PositionView | null>(null);
  const { busySeriesPda, lifecycle, executeTakeProfit } = useTakeProfitAction();

  const marketTitleByPda = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of markets) map.set(m.marketPda, m.question);
    return map;
  }, [markets]);

  return (
    <>
      <BottomSheet
        open={positionsOpen}
        onClose={() => setPositionsOpen(false)}
        title="Positions & Activity"
        subtitle="Non-custodial Options & Event Perps · Exits remain 100% live"
        variant="drawer"
      >
        <div className="space-y-4">
          {/* Tabs */}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#F3F2EE] p-1">
            <button
              type="button"
              onClick={() => setTab("positions")}
              className={`min-h-[40px] rounded-lg text-[12px] font-semibold transition-colors ${
                tab === "positions"
                  ? "bg-white text-[#141413] shadow-2xs"
                  : "text-[#57534E] hover:text-[#141413]"
              }`}
            >
              Options <span className="font-mono tabular-nums">({positions.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("perps")}
              className={`min-h-[40px] rounded-lg text-[12px] font-semibold transition-colors ${
                tab === "perps"
                  ? "bg-white text-[#141413] shadow-2xs"
                  : "text-[#57534E] hover:text-[#141413]"
              }`}
            >
              Perps <span className="font-mono tabular-nums">({perpPositions.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("activity")}
              className={`min-h-[40px] rounded-lg text-[12px] font-semibold transition-colors ${
                tab === "activity"
                  ? "bg-white text-[#141413] shadow-2xs"
                  : "text-[#57534E] hover:text-[#141413]"
              }`}
            >
              Activity <span className="font-mono tabular-nums">({activity.length})</span>
            </button>
          </div>

          {!activePubkey ? (
            <div className="rounded-2xl border border-[#E7E5E0] bg-[#FAF9F6] p-6 text-center space-y-3">
              <Briefcase className="mx-auto h-7 w-7 text-[#8A8680]" />
              <div>
                <p className="text-[14px] font-semibold text-[#141413]">Connect wallet to view positions</p>
                <p className="mt-1 text-[12px] text-[#57534E]">
                  Your Call/Put SPL option holdings and isolated Event Perp positions live directly on Solana.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPositionsOpen(false);
                  setWalletModalOpen(true);
                }}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#0F766E] px-4 text-[13px] font-semibold text-white hover:bg-[#0D5E58]"
              >
                Connect Wallet
              </button>
            </div>
          ) : tab === "positions" ? (
            positions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#E7E5E0] bg-[#FAF9F6] p-6 text-center">
                <p className="text-[14px] font-semibold text-[#141413]">No open option positions</p>
                <p className="mt-1 text-[12px] text-[#57534E]">
                  Open a 1-Click Protected Bet or Call/Put option on the Trade screen to see live BVN
                  valuations and instant exit controls here.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {positions.map((pos) => (
                  <PositionCard
                    key={pos.seriesPda}
                    position={pos}
                    marketQuestion={marketTitleByPda.get(pos.marketPda) ?? pos.marketPda}
                    onOpenExercise={setExerciseTarget}
                    onInstantTakeProfit={(p) => void executeTakeProfit(p)}
                    tpBusy={busySeriesPda === pos.seriesPda}
                    tpLabel={lifecycle.label}
                  />
                ))}
              </div>
            )
          ) : tab === "perps" ? (
            <PerpPositionsPanel compact />
          ) : (
            <ActivityList items={activity} />
          )}
        </div>
      </BottomSheet>

      <HonestExerciseDrawer
        position={exerciseTarget}
        marketQuestion={
          exerciseTarget
            ? marketTitleByPda.get(exerciseTarget.marketPda) ?? exerciseTarget.marketPda
            : ""
        }
        onClose={() => setExerciseTarget(null)}
        onSwitchToTakeProfit={(pos) => void executeTakeProfit(pos)}
      />
    </>
  );
}

/**
 * Desktop inline Open Positions section rendered directly beneath the Trade Payoff Chart.
 */
export function InlinePositionsPanel() {
  const { activePubkey, markets, positions, setPositionsOpen } = useApp();
  const [exerciseTarget, setExerciseTarget] = useState<PositionView | null>(null);
  const { busySeriesPda, lifecycle, executeTakeProfit } = useTakeProfitAction();

  const marketTitleByPda = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of markets) map.set(m.marketPda, m.question);
    return map;
  }, [markets]);

  return (
    <section className="editorial-card rounded-2xl hidden p-5 lg:block">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E7E5E0]">
        <div className="flex items-center gap-2">
          <h2 className="text-[16px] font-semibold text-[#141413]">Your Open Positions</h2>
          <Badge tone={positions.length > 0 ? "brand" : "muted"} className="font-mono tabular-nums">
            {positions.length}
          </Badge>
        </div>
        <button
          type="button"
          onClick={() => setPositionsOpen(true)}
          className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#0F766E] hover:underline"
        >
          View Activity <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="pt-4">
        {!activePubkey ? (
          <p className="text-[13px] text-[#57534E]">
            Connect Solflare, Phantom, Backpack, or the 1-tap Devnet Burner to track live BVN option
            valuations and Instant Take-Profit bids.
          </p>
        ) : positions.length === 0 ? (
          <p className="text-[13px] text-[#57534E]">
            No active option holdings yet. Execute a Protected Bet or 10x Option on the right to
            open a non-custodial position.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {positions.map((pos) => (
              <PositionCard
                key={pos.seriesPda}
                position={pos}
                marketQuestion={marketTitleByPda.get(pos.marketPda) ?? pos.marketPda}
                onOpenExercise={setExerciseTarget}
                onInstantTakeProfit={(p) => void executeTakeProfit(p)}
                tpBusy={busySeriesPda === pos.seriesPda}
                tpLabel={lifecycle.label}
              />
            ))}
          </div>
        )}
      </div>

      <HonestExerciseDrawer
        position={exerciseTarget}
        marketQuestion={
          exerciseTarget
            ? marketTitleByPda.get(exerciseTarget.marketPda) ?? exerciseTarget.marketPda
            : ""
        }
        onClose={() => setExerciseTarget(null)}
        onSwitchToTakeProfit={(pos) => void executeTakeProfit(pos)}
      />
    </section>
  );
}
