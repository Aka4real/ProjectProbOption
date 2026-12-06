"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Award, ChevronDown, ChevronUp, ExternalLink, Info, RefreshCw, Trophy } from "lucide-react";
import { solscanTxUrl } from "../../lib/constants";
import { formatRawUsdc, formatSignedUsdc, truncatePubkey } from "../../lib/format";
import type { DualLeaderboardView } from "../../lib/rooms/types";
import { Badge } from "../ui/Primitives";

export function RoomLeaderboardPanel({
  roomSlug,
  refreshKey,
}: {
  roomSlug: string;
  refreshKey?: number;
}) {
  const [period, setPeriod] = useState<"7d" | "30d" | "all">("30d");
  const [tab, setTab] = useState<"realized_pnl" | "active_conviction">("realized_pnl");
  const [data, setData] = useState<DualLeaderboardView | null>(null);
  const [loading, setLoading] = useState(true);
  const [showMethod, setShowMethod] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/rooms/${encodeURIComponent(roomSlug)}/leaderboard?period=${period}`,
        { cache: "no-store" },
      );
      if (res.ok) {
        const j = (await res.json()) as { leaderboard: DualLeaderboardView };
        setData(j.leaderboard);
        // Smart default: if no closed realized P&L trades yet in window, highlight Active Conviction
        if (
          j.leaderboard.realizedPnl.length === 0 &&
          j.leaderboard.activeConviction.length > 0
        ) {
          setTab("active_conviction");
        }
      }
    } catch {
      // ignore transient errors
    } finally {
      setLoading(false);
    }
  }, [period, roomSlug]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const rows =
    tab === "realized_pnl" ? (data?.realizedPnl ?? []) : (data?.activeConviction ?? []);
  const netMode = data?.cluster === "mainnet-beta" ? "mainnet" : "devnet";

  return (
    <div className="space-y-4">
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="editorial-well inline-flex rounded-xl border border-border p-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "realized_pnl"}
            onClick={() => setTab("realized_pnl")}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold transition-all ${
              tab === "realized_pnl"
                ? "bg-surface-elevated text-ink shadow-2xs"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            <Trophy className="h-3.5 w-3.5 text-accent-text" />
            Realized P&amp;L
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "active_conviction"}
            onClick={() => setTab("active_conviction")}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold transition-all ${
              tab === "active_conviction"
                ? "bg-surface-elevated text-ink shadow-2xs"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            <Award className="h-3.5 w-3.5 text-accent-text" />
            Active Conviction
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {(["7d", "30d", "all"] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`min-h-[30px] rounded-full px-2.5 font-mono text-[11px] font-semibold uppercase transition-colors ${
                period === p
                  ? "bg-contrast text-contrast-ink"
                  : "border border-border bg-surface text-ink-secondary hover:text-ink"
              }`}
            >
              {p}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-full border border-border bg-surface text-ink-secondary hover:text-ink"
            title="Refresh leaderboard"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Transparent Tab Classification Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-muted/60 px-3.5 py-2.5 text-[11.5px]">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={tab === "realized_pnl" ? "brand" : "warning"}>
            {tab === "realized_pnl"
              ? "Performance Ranking · Min 2 Trades"
              : "Participation & Exposure · Not a Skill Ranking"}
          </Badge>
          <span className="font-mono text-[11px] text-ink-muted">
            Scoring {data?.scoringVersion ?? "v1.0"} ·{" "}
            {data?.cluster === "mainnet-beta" ? "Mainnet Only (Sandbox Excluded)" : "Testnet Sandbox"}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowMethod((v) => !v)}
          className="inline-flex items-center gap-1 font-semibold text-accent-text hover:underline"
        >
          <Info className="h-3.5 w-3.5" />
          Methodology
          {showMethod ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>

      {showMethod && data ? (
        <div className="space-y-1.5 rounded-xl border border-border bg-surface-elevated p-3.5 text-[12px] leading-5 text-ink-secondary">
          <p>
            <strong className="text-ink">Realized P&amp;L ({data.scoringVersion}):</strong>{" "}
            {data.methodology.realizedPnl}
          </p>
          <p>
            <strong className="text-ink">Active Conviction:</strong>{" "}
            {data.methodology.activeConviction}
          </p>
          <p className="text-[11px] text-ink-muted">{data.methodology.caveat}</p>
        </div>
      ) : null}

      {/* Table / Empty State */}
      {loading && !data ? (
        <div className="h-44 animate-pulse rounded-2xl border border-border bg-surface" />
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface-muted/40 p-6 text-center">
          <p className="text-[14px] font-semibold text-ink">
            {tab === "realized_pnl"
              ? "No Qualified Realized P&L Entries Yet"
              : "No Verified Room Trades Yet"}
          </p>
          <p className="mt-1 text-[12px] leading-5 text-ink-secondary">
            {tab === "realized_pnl"
              ? "Realized P&L ranks traders with at least 2 RPC-verified trades including 1 closed, exercised, or settled leg. Switch to Active Conviction to see live open positions."
              : "Execute a Spot YES/NO, Protected Bet, Option, or Perp trade in this room to appear here with a Solscan receipt."}
          </p>
        </div>
      ) : (
        <div className="editorial-card overflow-x-auto rounded-2xl">
          <table className="w-full min-w-[520px] text-left text-[12.5px]">
            <thead className="border-b border-border bg-surface-muted/60 text-[11px] uppercase tracking-[0.04em] text-ink-muted">
              <tr>
                <th className="px-4 py-2.5">#</th>
                <th className="px-4 py-2.5">Trader</th>
                <th className="px-4 py-2.5 text-right">Trades</th>
                <th className="px-4 py-2.5 text-right">Realized P&amp;L</th>
                <th className="px-4 py-2.5 text-right">Open Exposure</th>
                <th className="px-4 py-2.5 text-right">Proof</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono tabular-nums">
              {rows.map((row) => {
                const pnlUsdc = Number(row.realizedPnlUsdcRaw) / 1_000_000;
                return (
                  <tr key={row.walletPubkey} className="hover:bg-surface-muted/35">
                    <td className="px-4 py-3 font-bold text-ink-muted">{row.rank}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 font-sans">
                        <Link
                          href={`/traders/${row.walletPubkey}`}
                          className="font-mono font-semibold text-ink hover:text-accent-text hover:underline"
                        >
                          {row.handle ? `@${row.handle}` : truncatePubkey(row.walletPubkey, 4)}
                        </Link>
                        {row.isSandbox ? <Badge tone="warning">Sandbox</Badge> : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right text-ink">{row.tradeCount}</td>
                    <td
                      className={`px-4 py-3 text-right font-semibold ${
                        pnlUsdc > 0 ? "text-call" : pnlUsdc < 0 ? "text-put" : "text-ink-secondary"
                      }`}
                    >
                      {row.closedLegCount > 0 ? formatSignedUsdc(pnlUsdc) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right text-ink">
                      {formatRawUsdc(row.openExposureUsdcRaw)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {row.latestSignature ? (
                        <a
                          href={solscanTxUrl(row.latestSignature, netMode)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent-text hover:underline"
                        >
                          Solscan <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
