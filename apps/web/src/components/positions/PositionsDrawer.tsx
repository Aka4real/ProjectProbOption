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
  spot_yes: { label: "Bought Spot YES", category: "trading" },
  spot_no: { label: "Bought Spot NO", category: "trading" },
  spot_sell_yes: { label: "Sold Spot YES", category: "trading" },
  spot_sell_no: { label: "Sold Spot NO", category: "trading" },
  protected_bet: { label: "Protected Bet Opened", category: "trading" },
  buy_option: { label: "Option Bought", category: "trading" },
  early_take_profit: { label: "Instant Sell", category: "trading" },
  exercise_atomic: { label: "Exercised to USDC", category: "trading" },
  exercise_physical: { label: "Exercised to YES", category: "trading" },
  earn_covered_call: { label: "Covered Call Listed", category: "underwriting" },
  earn_cash_secured_put: { label: "Cash-Secured Put Listed", category: "underwriting" },
  perp_open: { label: "Perpetual Opened", category: "trading" },
  perp_close: { label: "Perpetual Closed", category: "trading" },
  perp_add_margin: { label: "Margin Added", category: "trading" },
  perp_liquidate_or_settle: { label: "Perpetual Settled", category: "trading" },
  perp_lp_deposit: { label: "Pool Deposit", category: "underwriting" },
  perp_lp_withdraw: { label: "Pool Withdrawal", category: "underwriting" },
  perp_create_market: { label: "Perpetual Market Activated", category: "underwriting" },
  post_ask: { label: "Offer Posted", category: "underwriting" },
  cancel_ask: { label: "Offer Cancelled", category: "underwriting" },
  settle_writer: { label: "Proceeds Claimed", category: "underwriting" },
  create_series: { label: "Options Enabled", category: "underwriting" },
  create_market: { label: "Market Created", category: "underwriting" },
  devnet_shock: { label: "Market Trade", category: "trading" },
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
  const { isQuoteStale } = useApp();
  const isCall = position.side === "call";
  const strikeLabel = formatStrikeCents(position.strikeBps);
  const nowSec = Math.floor(Date.now() / 1000);
  const isExpired = nowSec >= position.optionExpiryTs;
  const hasTakeProfitBid = BigInt(position.earlyTakeProfitUsdcRaw) > 0n && !isExpired;
  const forfeited = BigInt(position.forfeitedTimeValueUsdcRaw);

  return (
    <div className="editorial-card space-y-3 rounded-2xl p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={isCall ? "call" : "put"}>
              {isCall ? `CALL ${strikeLabel}` : `PUT ${strikeLabel}`}
            </Badge>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-ink-muted">
              <Clock className="h-3 w-3" />
              {formatCountdown(position.optionExpiryTs)}
            </span>
          </div>
          <p className="line-clamp-2 text-[14px] font-semibold leading-5 text-ink">
            {marketQuestion}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[11px] font-medium text-ink-muted">Est. Value</p>
          <p className="font-mono text-[16px] font-semibold tabular-nums text-accent-text">
            {formatRawUsdc(position.bvnValueUsdcRaw)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-surface-muted/75 p-2.5 text-[12px]">
        <div>
          <p className="text-ink-muted">Contracts</p>
          <p className="mt-0.5 font-mono font-medium tabular-nums text-ink">
            {formatRawQty(position.qtyRaw)}
          </p>
        </div>
        <div>
          <p className="text-ink-muted">Instant Sell</p>
          <p className="mt-0.5 font-mono font-medium tabular-nums text-call">
            {formatRawUsdc(position.earlyTakeProfitUsdcRaw)}
          </p>
        </div>
        <div>
          <p className="text-ink-muted">Exercise Value</p>
          <p className="mt-0.5 font-mono font-medium tabular-nums text-ink">
            {formatRawUsdc(position.executableIntrinsicUsdcRaw)}
          </p>
        </div>
      </div>

      {forfeited > 0n ? (
        <p className="text-[11px] leading-4 text-ink-secondary">
          Exercising early gives up{" "}
          <span className="font-mono font-semibold tabular-nums text-put">
            {formatRawUsdc(forfeited, 4)}
          </span>{" "}
          of time value. Use Instant Sell to keep it.
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-2 pt-0.5">
        <button
          type="button"
          disabled={!hasTakeProfitBid || isQuoteStale || tpBusy}
          onClick={() => onInstantTakeProfit(position)}
          title={
            isQuoteStale
              ? "Updating live prices..."
              : "Sell your option early at current market value"
          }
          className="btn-electric inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{tpBusy && tpLabel ? tpLabel : "Instant Sell"}</span>
        </button>

        <button
          type="button"
          disabled={isExpired}
          onClick={() => onOpenExercise(position)}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 text-[13px] font-semibold text-ink transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-45"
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
                ? "bg-contrast text-contrast-ink"
                : "border border-border bg-surface text-ink-secondary hover:text-ink"
            }`}
          >
            {f === "underwriting" ? "Earn" : f}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface-muted/50 p-6 text-center">
          <p className="text-[14px] font-medium text-ink">No activity yet</p>
          <p className="mt-1 text-[12px] text-ink-secondary">
            Your confirmed trades, exercises, and pool activity will appear here with Solscan
            receipts.
          </p>
        </div>
      ) : (
        <div className="editorial-card divide-y divide-border overflow-hidden rounded-2xl">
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
                    <span className="text-[13px] font-semibold text-ink">{meta.label}</span>
                    {item.isPmAmmSwap ? <Badge tone="brand">Market Swap</Badge> : null}
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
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
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-border px-2.5 font-mono text-[11px] font-medium text-accent-text transition-colors hover:border-accent"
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

export function useTakeProfitAction() {
  const { activePubkey, apiOnline, network, ensureSignerWallet, executeSignedV0Base64, pushToast } =
    useApp();
  const [busySeriesPda, setBusySeriesPda] = useState<string | null>(null);
  const [lifecycle, setLifecycle] = useState<TxLifecycleState>({ phase: "idle", label: "" });

  const executeTakeProfit = async (pos: PositionView) => {
    if (!ensureSignerWallet() || !activePubkey) return;

    setBusySeriesPda(pos.seriesPda);
    setLifecycle({ phase: "requesting_quote", label: "Preparing sale..." });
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
      if (!res.ok) throw new Error(data.error ?? "Unable to prepare instant sale");

      await executeSignedV0Base64({
        label: "Instant Sell",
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
          title: "Instant Sell Failed",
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
        subtitle="Non-custodial positions · Close or withdraw anytime"
        variant="drawer"
      >
        <div className="space-y-4">
          {/* Tabs */}
          <div className="editorial-well grid grid-cols-3 gap-1 rounded-xl border border-border p-1">
            <button
              type="button"
              onClick={() => setTab("positions")}
              className={`min-h-[40px] rounded-lg text-[12px] font-semibold transition-colors ${
                tab === "positions"
                  ? "bg-surface-elevated text-ink shadow-2xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              Options <span className="font-mono tabular-nums">({positions.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("perps")}
              className={`min-h-[40px] rounded-lg text-[12px] font-semibold transition-colors ${
                tab === "perps"
                  ? "bg-surface-elevated text-ink shadow-2xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              Perps <span className="font-mono tabular-nums">({perpPositions.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("activity")}
              className={`min-h-[40px] rounded-lg text-[12px] font-semibold transition-colors ${
                tab === "activity"
                  ? "bg-surface-elevated text-ink shadow-2xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              Activity <span className="font-mono tabular-nums">({activity.length})</span>
            </button>
          </div>

          {!activePubkey ? (
            <div className="space-y-3 rounded-2xl border border-border bg-surface-muted/60 p-6 text-center">
              <Briefcase className="mx-auto h-7 w-7 text-ink-muted" />
              <div>
                <p className="text-[14px] font-semibold text-ink">
                  Connect wallet to view positions
                </p>
                <p className="mt-1 text-[12px] text-ink-secondary">
                  Your options and perpetual positions are held directly in your Solana wallet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPositionsOpen(false);
                  setWalletModalOpen(true);
                }}
                className="btn-electric inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 text-[13px] font-semibold"
              >
                Connect Wallet
              </button>
            </div>
          ) : tab === "positions" ? (
            positions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-surface-muted/50 p-6 text-center">
                <p className="text-[14px] font-semibold text-ink">No open option positions</p>
                <p className="mt-1 text-[12px] text-ink-secondary">
                  Open a Protected Bet or Call/Put option on the Trade screen to see live values and
                  early exit controls here.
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
    <section className="editorial-card hidden rounded-2xl p-5 lg:block">
      <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <h2 className="text-[16px] font-semibold text-ink">Your Open Positions</h2>
          <Badge tone={positions.length > 0 ? "brand" : "muted"} className="font-mono tabular-nums">
            {positions.length}
          </Badge>
        </div>
        <button
          type="button"
          onClick={() => setPositionsOpen(true)}
          className="inline-flex items-center gap-1 text-[12px] font-semibold text-accent-text hover:underline"
        >
          View Activity <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="pt-4">
        {!activePubkey ? (
          <p className="text-[13px] text-ink-secondary">
            Connect a Solana wallet or try the Practice Wallet to track live option values and
            Instant Sell prices.
          </p>
        ) : positions.length === 0 ? (
          <p className="text-[13px] text-ink-secondary">
            No open option positions yet. Open a Protected Bet or Option on the right to get
            started.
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
