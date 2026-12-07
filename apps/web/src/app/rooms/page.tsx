"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  MessagesSquare,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";
import { Badge, ProbabilityMeter } from "../../components/ui/Primitives";
import { useApp } from "../../features/capabilities/AppContext";
import { formatRawUsdc, truncatePubkey } from "../../lib/format";
import { marketAutoRoomSlug } from "../../lib/rooms/flagship-seed";
import type { RoomSummaryView } from "../../lib/rooms/types";

const CATEGORIES = ["All", "Crypto", "Macro", "Tech", "Sports"] as const;

export default function RoomsHubPage() {
  const { network, markets, activePubkey } = useApp();
  const cluster = network === "mainnet" ? "mainnet-beta" : "devnet";

  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All");
  const [rooms, setRooms] = useState<RoomSummaryView[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/rooms?cluster=${cluster}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { rooms?: RoomSummaryView[] } | null) => {
        if (active && Array.isArray(j?.rooms)) {
          setRooms(j.rooms);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [cluster]);

  const marketByPda = useMemo(() => {
    const map = new Map(markets.map((m) => [m.marketPda, m]));
    return map;
  }, [markets]);

  const flagshipRooms = useMemo(() => {
    const base = rooms.filter((r) => r.isFlagship);
    if (category === "All") return base;
    return base.filter((r) => r.category === category);
  }, [category, rooms]);

  const liveMarketRooms = useMemo(() => {
    const filtered =
      category === "All" ? markets : markets.filter((m) => m.category === category);
    return filtered.slice(0, 12);
  }, [category, markets]);

  return (
    <div className="space-y-8">
      {/* Hero */}
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-serif text-[32px] leading-[1.08] tracking-[-0.015em] text-ink md:text-[40px]">
              Market <span className="italic text-ink-sand">Rooms</span>
            </h1>
            <Badge tone={network === "mainnet" ? "brand" : "warning"}>
              {network === "mainnet" ? "MAINNET BETA" : "TESTNET SANDBOX"}
            </Badge>
          </div>
          <p className="max-w-2xl text-[14px] leading-6 text-ink-secondary">
            Follow live events with your community, verify who actually has skin in the game
            on-chain, and execute Spot YES/NO, Protected Bets, 10x Options, or Event Perps directly
            on Solana.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activePubkey ? (
            <Link
              href={`/traders/${activePubkey.toBase58()}`}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3.5 text-[12.5px] font-semibold text-ink transition-colors hover:border-accent hover:text-accent-text"
            >
              <CheckCircle2 className="h-4 w-4 text-accent-text" />
              My Trader Profile
            </Link>
          ) : null}
          <Link
            href="/home"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 text-[12.5px] font-semibold text-ink-secondary hover:border-border-strong hover:text-ink"
          >
            <ShieldCheck className="h-4 w-4 text-accent-text" />
            Trade Terminal
          </Link>
        </div>
      </section>

      {/* Category Filter Pills */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {CATEGORIES.map((cat) => {
          const active = category === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`min-h-[34px] shrink-0 rounded-full px-4 text-[12px] font-semibold transition-all ${
                active
                  ? "bg-contrast text-contrast-ink shadow-2xs"
                  : "border border-border bg-surface text-ink-secondary hover:border-border-strong hover:text-ink"
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {/* 1. Curated Flagship Community Rooms */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[18px] font-bold tracking-[-0.02em] text-ink">
              Flagship Community Rooms
            </h2>
            <p className="text-[12.5px] text-ink-secondary">
              Curated rooms anchored to active $PREDICT markets with live verified trade tapes and
              leaderboards.
            </p>
          </div>
        </div>

        {loading && flagshipRooms.length === 0 ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-56 animate-pulse rounded-2xl border border-border bg-surface"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {flagshipRooms.map((room) => {
              const linkedMarket =
                (room.primaryMarketPda ? marketByPda.get(room.primaryMarketPda) : null) ??
                markets.find((m) => m.category === room.category) ??
                null;
              return (
                <Link
                  key={room.id}
                  id={`flagship-room-${room.slug}`}
                  href={`/rooms/${room.slug}`}
                  className="editorial-card editorial-card-interactive group flex flex-col justify-between gap-4 rounded-2xl p-5"
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Badge tone="brand">{room.category}</Badge>
                        <Badge tone="muted">Flagship</Badge>
                      </div>
                      <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums text-ink-muted">
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3 w-3" /> {room.memberCount}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MessagesSquare className="h-3 w-3" /> {room.postCount}
                        </span>
                        {room.verifiedTradeCount > 0 ? (
                          <span className="font-semibold text-accent-text">
                            {room.verifiedTradeCount} trades · {formatRawUsdc(room.verifiedVolumeUsdcRaw, 0)}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div>
                      <h3 className="text-[19px] font-bold tracking-[-0.02em] text-ink transition-colors group-hover:text-accent-text">
                        {room.title}
                      </h3>
                      <p className="mt-1 text-[13px] leading-5 text-ink-secondary">
                        {room.description}
                      </p>
                    </div>

                    {linkedMarket ? (
                      <div className="space-y-2 rounded-xl border border-border bg-surface-muted/65 p-3">
                        <p className="line-clamp-1 text-[12px] font-semibold text-ink">
                          Featured: {linkedMarket.question}
                        </p>
                        <ProbabilityMeter spotYes={linkedMarket.spotYes} compact />
                      </div>
                    ) : null}

                    {room.latestPostPreview ? (
                      <div className="rounded-xl border border-border/70 bg-surface-elevated/60 px-3 py-2 text-[12px]">
                        <span className="font-mono font-semibold text-ink">
                          {room.latestPostPreview.authorHandle
                            ? `@${room.latestPostPreview.authorHandle}`
                            : truncatePubkey(room.latestPostPreview.authorWallet, 4)}
                          :{" "}
                        </span>
                        <span className="line-clamp-1 text-ink-secondary">
                          {room.latestPostPreview.body}
                        </span>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between border-t border-border pt-3 text-[12px]">
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="inline-flex items-center gap-1 font-semibold text-call">
                        <TrendingUp className="h-3 w-3" /> {room.bullCount} Bull
                      </span>
                      <span className="text-ink-muted">·</span>
                      <span className="inline-flex items-center gap-1 font-semibold text-put">
                        <TrendingDown className="h-3 w-3" /> {room.bearCount} Bear
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 font-semibold text-accent-text group-hover:translate-x-0.5 transition-transform">
                      Enter Room <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Live Market Conviction Rooms (Auto-Provisioned per Active $PREDICT Market) */}
      <section className="space-y-3.5">
        <div>
          <h2 className="text-[18px] font-bold tracking-[-0.02em] text-ink">
            Active Market Rooms ({liveMarketRooms.length})
          </h2>
          <p className="text-[12.5px] text-ink-secondary">
            Every live $PREDICT market has an instant room with Spot YES/NO execution, resolution
            rules, and verified holder badges.
          </p>
        </div>

        {liveMarketRooms.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface-muted/40 p-6 text-center text-[13px] text-ink-secondary">
            No live markets loaded in this category yet. Switch to Testnet or select All categories.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {liveMarketRooms.map((m) => {
              const slug = marketAutoRoomSlug(cluster, m.marketPda);
              return (
                <Link
                  key={m.marketPda}
                  href={`/rooms/${slug}`}
                  className="editorial-card editorial-card-interactive flex flex-col justify-between gap-3 rounded-2xl p-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone="muted">{m.category}</Badge>
                      <span className="font-mono text-[10.5px] font-semibold text-accent-text">
                        {m.series.length > 0 ? `Spot + ${m.series.length} Options` : "Spot YES/NO"}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-[14px] font-bold leading-5 text-ink">
                      {m.question}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <ProbabilityMeter spotYes={m.spotYes} compact />
                    <div className="flex items-center justify-between text-[11.5px] font-semibold text-accent-text">
                      <span className="truncate text-ink-muted">{m.resolutionSource}</span>
                      <span className="inline-flex shrink-0 items-center gap-1">
                        Discuss &amp; Trade <ArrowRight className="h-3 w-3" />
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
