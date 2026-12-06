"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  MessagesSquare,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { MarketCategory } from "../../features/markets/venueAdapters";
import { truncatePubkey } from "../../lib/format";
import { flagshipSlugForCategory, marketAutoRoomSlug } from "../../lib/rooms/flagship-seed";
import type { RoomCluster, RoomPostRecord } from "../../lib/rooms/types";
import { Badge } from "../ui/Primitives";

interface PreviewResponse {
  room: { slug: string; title: string };
  posts: RoomPostRecord[];
  verifiedTrades: Array<{ signature: string }>;
}

export function MarketRoomPreviewCard({
  cluster,
  marketPda,
  category,
}: {
  cluster: RoomCluster;
  marketPda: string;
  category: MarketCategory;
}) {
  const flagshipSlug = flagshipSlugForCategory(cluster, category);
  const autoSlug = marketAutoRoomSlug(cluster, marketPda);
  const [data, setData] = useState<PreviewResponse | null>(null);
  const [resolvedSlug, setResolvedSlug] = useState<string>(flagshipSlug);

  useEffect(() => {
    let active = true;
    const load = async () => {
      // Check flagship room matching this category first (richest seeded debate), falling back to auto-room
      try {
        const res = await fetch(
          `/api/rooms/${encodeURIComponent(flagshipSlug)}?marketPda=${encodeURIComponent(marketPda)}`,
          { cache: "no-store" },
        );
        if (res.ok && active) {
          const j = (await res.json()) as PreviewResponse;
          setData(j);
          setResolvedSlug(j.room.slug);
          return;
        }
      } catch {
        // fallback below
      }
      if (active) setResolvedSlug(autoSlug);
    };
    void load();
    return () => {
      active = false;
    };
  }, [autoSlug, flagshipSlug, marketPda]);

  const posts = (data?.posts ?? []).filter((p) => p.status === "visible").slice(0, 2);
  const bullCount = (data?.posts ?? []).filter((p) => p.postType === "bull").length;
  const bearCount = (data?.posts ?? []).filter((p) => p.postType === "bear").length;
  const tradeCount = data?.verifiedTrades?.length ?? 0;

  return (
    <section
      aria-label="Community market room"
      className="editorial-card space-y-3.5 rounded-2xl p-4 md:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
            <MessagesSquare className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-[15px] font-bold tracking-[-0.015em] text-ink">
              {data?.room.title ?? `${category} Conviction Room`}
            </h2>
            <p className="text-[11.5px] text-ink-secondary">
              Debate odds with live on-chain Skin-in-the-Game badges
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-1.5 font-mono text-[11px] sm:flex">
            <Badge tone="call">
              <TrendingUp className="h-3 w-3" /> {bullCount} Bull
            </Badge>
            <Badge tone="put">
              <TrendingDown className="h-3 w-3" /> {bearCount} Bear
            </Badge>
            {tradeCount > 0 ? <Badge tone="brand">{tradeCount} Verified</Badge> : null}
          </div>
          <Link
            href={`/rooms/${resolvedSlug}?market=${encodeURIComponent(marketPda)}`}
            className="btn-electric inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold"
          >
            Open Room
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {posts.length > 0 ? (
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {posts.map((p) => {
            const badge = p.liveBadge ?? p.positionSnapshot;
            return (
              <div
                key={p.id}
                className="space-y-1.5 rounded-xl border border-border bg-surface-muted/55 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-mono text-[11.5px] font-bold text-ink">
                    {p.authorHandle ? `@${p.authorHandle}` : truncatePubkey(p.authorWallet, 4)}
                  </span>
                  <div className="flex items-center gap-1">
                    {badge && badge.kind !== "observer" ? (
                      <Badge tone={badge.tone} className="font-mono text-[10px]">
                        <CheckCircle2 className="h-2.5 w-2.5" />
                        {badge.label}
                      </Badge>
                    ) : null}
                    <Badge tone={p.postType === "bull" ? "call" : p.postType === "bear" ? "put" : "muted"}>
                      {p.postType}
                    </Badge>
                  </div>
                </div>
                <p className="line-clamp-2 text-[12.5px] leading-5 text-ink-secondary">{p.body}</p>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-border bg-surface-muted/40 px-3.5 py-3 text-[12px] text-ink-secondary">
          Be the first to post a Bull or Bear thesis for this market — your live Solana position
          badge attaches automatically.
        </p>
      )}
    </section>
  );
}
