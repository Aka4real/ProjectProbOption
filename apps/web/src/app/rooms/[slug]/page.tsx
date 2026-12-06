"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Info,
  Lock,
  MessagesSquare,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  Trophy,
  Unlock,
  UserPlus,
} from "lucide-react";
import { RoomComposer } from "../../../components/rooms/RoomComposer";
import { RoomDigestPanel } from "../../../components/rooms/RoomDigestPanel";
import { RoomLeaderboardPanel } from "../../../components/rooms/RoomLeaderboardPanel";
import { RoomPostCard } from "../../../components/rooms/RoomPostCard";
import { RoomTradeTicket } from "../../../components/rooms/RoomTradeTicket";
import { AnimatedNumber } from "../../../components/ui/AnimatedNumber";
import { Badge, ProbabilityMeter } from "../../../components/ui/Primitives";
import { useApp } from "../../../features/capabilities/AppContext";
import { useRoomsAuth } from "../../../features/rooms/RoomsAuthContext";
import { solscanAccountUrl, solscanTxUrl } from "../../../lib/constants";
import { formatRawUsdc, formatRelativeTime, truncatePubkey } from "../../../lib/format";
import { flagshipSlugForCategory } from "../../../lib/rooms/flagship-seed";
import type {
  PostType,
  RoomCapitalSplit,
  RoomPostRecord,
  RoomRecord,
  VerifiedTradeRecord,
} from "../../../lib/rooms/types";

interface RoomDetailPayload {
  room: RoomRecord;
  activeMarketPda: string | null;
  spotYes: number | null;
  isMember: boolean;
  canModerate: boolean;
  storageMode: "postgres" | "ephemeral_dev";
  capitalSplit: RoomCapitalSplit;
  posts: RoomPostRecord[];
  verifiedTrades: VerifiedTradeRecord[];
}

const INSTRUMENT_LABELS: Record<string, string> = {
  spot_yes: "Bought Spot YES",
  spot_no: "Bought Spot NO",
  spot_sell_yes: "Sold Spot YES",
  spot_sell_no: "Sold Spot NO",
  protected_bet: "Protected Bet",
  buy_call: "Bought Call",
  buy_put: "Bought Put",
  exercise_atomic: "Atomic Exercise",
  exercise_physical: "Physical Exercise",
  early_take_profit: "Instant Sell",
  earn_write: "Underwrote Option",
  perp_open: "Opened Perp",
  perp_close: "Closed Perp",
  perp_liquidate_or_settle: "Settled Perp",
};

export default function RoomDetailPage() {
  const router = useRouter();
  const params = useParams<{ slug: string }>();
  const searchParams = useSearchParams();
  const slug = params?.slug ?? "";
  const queryMarket = searchParams.get("market");
  const queryRef = searchParams.get("ref");

  const {
    network,
    setNetwork,
    markets,
    perpMarkets,
    activePubkey,
    quoteAgeMs,
    setActiveRoomAttribution,
    pushToast,
  } = useApp();
  const { isSessionSyncedWithWallet, isTelegramWebApp, signInWithSolana } = useRoomsAuth();

  const [payload, setPayload] = useState<RoomDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [activeTab, setActiveTab] = useState<"discussion" | "trades" | "leaderboard" | "digest">(
    "discussion",
  );
  const [postFilter, setPostFilter] = useState<"all" | "bull" | "bear" | "evidence" | "holders">(
    "all",
  );
  const [selectedMarketPda, setSelectedMarketPda] = useState<string | null>(queryMarket);
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const [replyTo, setReplyTo] = useState<RoomPostRecord | null>(null);
  const [composerPrefill, setComposerPrefill] = useState<{
    postType: PostType;
    body: string;
  } | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [joining, setJoining] = useState(false);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const alignedSlugRef = useRef<string | null>(null);
  const networkRef = useRef(network);
  networkRef.current = network;

  const loadRoom = useCallback(async () => {
    if (!slug) return;
    try {
      const qs = selectedMarketPda ? `?marketPda=${encodeURIComponent(selectedMarketPda)}` : "";
      const res = await fetch(`/api/rooms/${encodeURIComponent(slug)}${qs}`, {
        cache: "no-store",
      });
      if (res.status === 404) {
        setNotFound(true);
        setPayload(null);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as RoomDetailPayload;
      setNotFound(false);
      setPayload(data);
      // Align network switcher once on initial deep-link arrival for this slug
      if (alignedSlugRef.current !== slug) {
        alignedSlugRef.current = slug;
        const roomNet = data.room.cluster === "mainnet-beta" ? "mainnet" : "devnet";
        if (roomNet !== networkRef.current) {
          setNetwork(roomNet);
        }
      }
      if (!selectedMarketPda && data.activeMarketPda) {
        setSelectedMarketPda(data.activeMarketPda);
      }
    } catch {
      // keep last loaded payload
    } finally {
      setLoading(false);
    }
  }, [selectedMarketPda, setNetwork, slug]);

  // If user manually switches Testnet <-> Mainnet while inside a room, navigate to the target cluster's matching room
  useEffect(() => {
    if (!payload?.room || alignedSlugRef.current !== slug) return;
    const roomNet = payload.room.cluster === "mainnet-beta" ? "mainnet" : "devnet";
    if (roomNet !== network) {
      const targetCluster = network === "mainnet" ? "mainnet-beta" : "devnet";
      if (payload.room.isFlagship) {
        router.replace(`/rooms/${flagshipSlugForCategory(targetCluster, payload.room.category)}`);
      } else {
        router.replace("/rooms");
      }
    }
  }, [network, payload?.room, router, slug]);

  useEffect(() => {
    setLoading(true);
    void loadRoom();
  }, [loadRoom]);

  // Register room attribution in AppContext so ALL confirmed trades in this room are verified & attributed
  useEffect(() => {
    if (!payload?.room) return;
    setActiveRoomAttribution({
      roomId: payload.room.id,
      roomSlug: payload.room.slug,
      referrerWallet: queryRef,
    });
    return () => setActiveRoomAttribution(null);
  }, [payload?.room, queryRef, setActiveRoomAttribution]);

  // Listen for zero-trust trade verification events to immediately refresh tape, badges & leaderboard
  useEffect(() => {
    const onVerified = () => {
      setRefreshCounter((c) => c + 1);
      void loadRoom();
    };
    window.addEventListener("proboption:trade-verified", onVerified);
    return () => window.removeEventListener("proboption:trade-verified", onVerified);
  }, [loadRoom]);

  // Resolve active MarketView from live AppContext markets matching pinned PDAs or room category
  const roomMarkets = useMemo(() => {
    if (!payload) return [];
    const pinnedSet = new Set(payload.room.pinnedMarketPdas);
    if (payload.room.primaryMarketPda) pinnedSet.add(payload.room.primaryMarketPda);
    if (queryMarket) pinnedSet.add(queryMarket);

    const exact = markets.filter((m) => pinnedSet.has(m.marketPda));
    if (exact.length > 0) return exact;
    const byCat = markets.filter((m) => m.category === payload.room.category);
    return byCat.length > 0 ? byCat.slice(0, 4) : markets.slice(0, 3);
  }, [markets, payload, queryMarket]);

  const activeMarket = useMemo(() => {
    if (roomMarkets.length === 0) return null;
    if (selectedMarketPda) {
      const found = roomMarkets.find((m) => m.marketPda === selectedMarketPda);
      if (found) return found;
    }
    return roomMarkets[0]!;
  }, [roomMarkets, selectedMarketPda]);

  const matchingPerpMarket = useMemo(() => {
    if (!activeMarket) return null;
    return perpMarkets.find((p) => p.pmAmmMarketPda === activeMarket.marketPda) ?? null;
  }, [activeMarket, perpMarkets]);

  const filteredPosts = useMemo(() => {
    const list = payload?.posts ?? [];
    if (postFilter === "all") return list;
    if (postFilter === "holders") {
      return list.filter((p) => {
        const b = p.liveBadge ?? p.positionSnapshot;
        return Boolean(b && b.kind !== "observer" && b.kind !== "past_trader");
      });
    }
    return list.filter((p) => p.postType === postFilter);
  }, [payload?.posts, postFilter]);

  const handleJoinRoom = async () => {
    if (!payload) return;
    setJoining(true);
    try {
      if (!isSessionSyncedWithWallet) {
        await signInWithSolana();
      }
      const res = await fetch(`/api/rooms/${encodeURIComponent(payload.room.slug)}/join`, {
        method: "POST",
      });
      if (res.ok) {
        setPayload((prev) => (prev ? { ...prev, isMember: true } : prev));
        pushToast({ tone: "brand", title: `Joined ${payload.room.title}` });
      }
    } finally {
      setJoining(false);
    }
  };

  const handleShareInvite = async () => {
    if (!payload || typeof window === "undefined") return;
    const url = new URL(`${window.location.origin}/rooms/${payload.room.slug}`);
    if (activeMarket) url.searchParams.set("market", activeMarket.marketPda);
    if (activePubkey) url.searchParams.set("ref", activePubkey.toBase58());
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
      pushToast({
        tone: "brand",
        title: "Room Invite Link Copied",
        description: "Share in Telegram, X, or Discord with a live preview card.",
      });
    } catch {
      // ignore clipboard error
    }
  };

  const handleShareToTelegram = () => {
    if (!payload || typeof window === "undefined") return;
    const url = new URL(`${window.location.origin}/rooms/${payload.room.slug}`);
    if (activeMarket) url.searchParams.set("market", activeMarket.marketPda);
    if (activePubkey) url.searchParams.set("ref", activePubkey.toBase58());
    const text = `Join ${payload.room.title} on ProbOption — debate live $PREDICT odds and trade together on Solana`;
    window.open(
      `https://t.me/share/url?url=${encodeURIComponent(url.toString())}&text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  const handleReportPost = async (postId: string, reason: string) => {
    if (!payload) return;
    const res = await fetch(
      `/api/rooms/${encodeURIComponent(payload.room.slug)}/posts/${encodeURIComponent(postId)}/report`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason }),
      },
    );
    if (res.ok) {
      pushToast({ tone: "info", title: "Report Submitted", description: "Moderators will review this post." });
    }
  };

  const handleModerate = async (
    action: "hide_post" | "restore_post" | "lock_room" | "unlock_room",
    postId?: string,
  ) => {
    if (!payload) return;
    const res = await fetch(`/api/rooms/${encodeURIComponent(payload.room.slug)}/moderate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, postId }),
    });
    if (res.ok) {
      pushToast({ tone: "brand", title: "Moderation Action Applied" });
      void loadRoom();
    }
  };

  if (loading && !payload) {
    return (
      <div className="space-y-5">
        <div className="h-32 animate-pulse rounded-2xl border border-border bg-surface" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="h-[520px] animate-pulse rounded-2xl border border-border bg-surface lg:col-span-7" />
          <div className="h-[480px] animate-pulse rounded-2xl border border-border bg-surface lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (notFound || !payload) {
    return (
      <div className="editorial-card mx-auto max-w-lg space-y-4 rounded-2xl p-6 text-center">
        <h1 className="font-serif text-[28px] text-ink">Room Not Found</h1>
        <p className="text-[13.5px] text-ink-secondary">
          This Market Room does not exist or belongs to another cluster.
        </p>
        <Link
          href="/rooms"
          className="btn-electric inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-5 text-[13px] font-semibold"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Market Rooms
        </Link>
      </div>
    );
  }

  const { room } = payload;
  const clusterNet = room.cluster === "mainnet-beta" ? "mainnet" : "devnet";

  return (
    <div className="space-y-5">
      {/* Telegram WebApp Browser Handoff Banner (avoids iOS WebView wallet signing traps) */}
      {isTelegramWebApp ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent-border bg-accent-soft px-4 py-2.5 text-[12px]">
          <span className="font-medium text-ink">
            Viewing inside Telegram. If your Solana wallet does not prompt inside WebView, open
            this room in your mobile browser to sign safely.
          </span>
          <a
            href={typeof window !== "undefined" ? window.location.href.replace(/[?&]tg=1/, "") : "#"}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-accent-text underline"
          >
            Open in Browser <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      ) : null}

      {/* Back & Room Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/rooms"
          className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-secondary hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          All Market Rooms
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {!payload.isMember ? (
            <button
              type="button"
              disabled={joining}
              onClick={() => void handleJoinRoom()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-accent-border bg-accent-soft px-3.5 text-[12px] font-semibold text-accent-text hover:bg-accent hover:text-white disabled:opacity-50"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {joining ? "Joining..." : "Join Room"}
            </button>
          ) : (
            <Badge tone="call">
              <CheckCircle2 className="h-3 w-3" /> Joined
            </Badge>
          )}

          <button
            type="button"
            onClick={() => void handleShareInvite()}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-border bg-surface-elevated px-3 text-[12px] font-semibold text-ink hover:border-accent hover:text-accent-text"
          >
            {copiedInvite ? <Check className="h-3.5 w-3.5 text-call" /> : <Share2 className="h-3.5 w-3.5" />}
            {copiedInvite ? "Link Copied" : "Share Invite"}
          </button>

          <button
            type="button"
            onClick={handleShareToTelegram}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-border bg-surface-elevated px-3 text-[12px] font-semibold text-ink hover:border-accent hover:text-accent-text"
          >
            <Send className="h-3.5 w-3.5 text-accent-text" />
            Telegram
          </button>

          {payload.canModerate ? (
            <button
              type="button"
              onClick={() => void handleModerate(room.locked ? "unlock_room" : "lock_room")}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-put-border bg-put-soft px-3 text-[12px] font-semibold text-put"
            >
              {room.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
              {room.locked ? "Unlock Room" : "Lock Room"}
            </button>
          ) : null}
        </div>
      </div>

      {/* 12-Col Asymmetric Workspace: 7 Left (Context + Discussion + Leaderboard) / 5 Right (Sticky Unified Trade Ticket) */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:gap-6">
        {/* LEFT COLUMN (7 cols) */}
        <div className="space-y-5 lg:col-span-7">
          {/* Room Hero + Live Market Context */}
          <section className="editorial-card space-y-4 rounded-2xl p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="brand">{room.category}</Badge>
                <Badge tone={room.cluster === "mainnet-beta" ? "call" : "warning"}>
                  {room.cluster === "mainnet-beta" ? "MAINNET BETA" : "TESTNET SANDBOX"}
                </Badge>
                {room.locked ? <Badge tone="danger">LOCKED</Badge> : null}
              </div>
              <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                Updated {Math.floor(quoteAgeMs / 1000)}s ago
              </span>
            </div>

            <div>
              <h1 className="text-[22px] font-bold leading-7 tracking-[-0.025em] text-ink md:text-[26px]">
                {room.title}
              </h1>
              <p className="mt-1 text-[13.5px] leading-5 text-ink-secondary">{room.description}</p>
            </div>

            {/* Pinned Market Switcher */}
            {roomMarkets.length > 1 ? (
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
                {roomMarkets.map((m) => {
                  const selected = activeMarket?.marketPda === m.marketPda;
                  return (
                    <button
                      key={m.marketPda}
                      type="button"
                      onClick={() => setSelectedMarketPda(m.marketPda)}
                      className={`min-w-[190px] max-w-[235px] shrink-0 rounded-xl border px-3 py-2 text-left transition-all ${
                        selected
                          ? "border-accent bg-accent-soft"
                          : "border-border bg-surface-muted/60 hover:border-border-strong"
                      }`}
                    >
                      <p className="line-clamp-1 text-[12px] font-bold text-ink">{m.question}</p>
                      <p className="mt-0.5 font-mono text-[11px] tabular-nums">
                        <span className="font-semibold text-call">
                          YES {m.spotYes != null ? `${(m.spotYes * 100).toFixed(1)}%` : "--%"}
                        </span>
                        <span className="mx-1.5 text-ink-muted">·</span>
                        <span className="text-put">
                          NO {m.spotNo != null ? `${(m.spotNo * 100).toFixed(1)}%` : "--%"}
                        </span>
                      </p>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {/* Active Featured Market Live Bar */}
            {activeMarket ? (
              <div className="space-y-2.5 rounded-xl border border-border bg-surface-muted/75 p-3.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[14px] font-bold leading-5 text-ink">{activeMarket.question}</p>
                  <div className="flex items-baseline gap-2 font-mono text-[13px] tabular-nums">
                    <AnimatedNumber
                      value={activeMarket.spotYes != null ? activeMarket.spotYes * 100 : null}
                      format={(n) => `YES ${n.toFixed(1)}¢`}
                      className="font-bold text-call"
                    />
                    <span className="text-ink-muted">·</span>
                    <AnimatedNumber
                      value={activeMarket.spotNo != null ? activeMarket.spotNo * 100 : null}
                      format={(n) => `NO ${n.toFixed(1)}¢`}
                      className="font-bold text-put"
                    />
                  </div>
                </div>
                <ProbabilityMeter spotYes={activeMarket.spotYes} hideLabels />
              </div>
            ) : null}

            {/* Expandable Room Rules & Official Resolution Authority */}
            <div className="rounded-xl border border-border bg-surface-muted/55">
              <button
                type="button"
                onClick={() => setRulesExpanded((v) => !v)}
                className="flex min-h-[40px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12px]"
              >
                <span className="inline-flex min-w-0 items-center gap-1.5 text-ink-secondary">
                  <Info className="h-3.5 w-3.5 shrink-0 text-accent-text" />
                  <span className="truncate font-semibold text-ink">
                    Room Rules &amp; Official Resolution Terms
                  </span>
                </span>
                {rulesExpanded ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-ink-secondary" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-ink-secondary" />
                )}
              </button>
              {rulesExpanded ? (
                <div className="space-y-2 border-t border-border px-3 py-2.5 text-[12px] leading-5 text-ink-secondary">
                  <p>
                    <strong className="text-ink">Room Rules:</strong> {room.rules}
                  </p>
                  {activeMarket ? (
                    <div className="space-y-1 border-t border-border/70 pt-2">
                      <p>
                        <strong className="text-ink">Resolution Authority:</strong>{" "}
                        {activeMarket.resolutionAuthorityLabel} · {activeMarket.resolutionSource}
                      </p>
                      <p>{activeMarket.resolutionDisclosure}</p>
                      <a
                        href={solscanAccountUrl(activeMarket.marketPda, clusterNet)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-accent-text underline"
                      >
                        Verify Market PDA on Solscan <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </section>

          {/* Primary Room Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="editorial-well inline-flex flex-wrap rounded-xl border border-border p-1"
              role="tablist"
            >
              {[
                {
                  id: "discussion" as const,
                  label: `Discussion (${payload.posts.length})`,
                  icon: MessagesSquare,
                },
                {
                  id: "trades" as const,
                  label: `Verified Trades (${payload.verifiedTrades.length})`,
                  icon: CheckCircle2,
                },
                { id: "leaderboard" as const, label: "Leaderboard", icon: Trophy },
                { id: "digest" as const, label: "Digest", icon: Sparkles },
              ].map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    id={`room-tab-${t.id}`}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(t.id)}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold transition-all ${
                      active
                        ? "bg-surface-elevated text-ink shadow-2xs"
                        : "text-ink-secondary hover:text-ink"
                    }`}
                  >
                    <Icon className={`h-3.5 w-3.5 ${active ? "text-accent-text" : "text-ink-muted"}`} />
                    {t.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => void loadRoom()}
              className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-xl border border-border bg-surface text-ink-secondary hover:text-ink"
              title="Refresh room"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* TAB 1: DISCUSSION */}
          {activeTab === "discussion" ? (
            <div className="space-y-4">
              <RoomComposer
                roomSlug={room.slug}
                marketPda={activeMarket?.marketPda ?? room.primaryMarketPda}
                roomLocked={room.locked}
                replyTo={replyTo}
                prefill={composerPrefill}
                onClearReply={() => setReplyTo(null)}
                onClearPrefill={() => setComposerPrefill(null)}
                onPostCreated={(newPost) => {
                  setPayload((prev) =>
                    prev ? { ...prev, posts: [newPost, ...prev.posts], isMember: true } : prev,
                  );
                }}
              />

              {/* Post Filter Chips */}
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {[
                  { id: "all" as const, label: "All Posts" },
                  { id: "bull" as const, label: "Bull Case" },
                  { id: "bear" as const, label: "Bear Case" },
                  { id: "evidence" as const, label: "Evidence" },
                  { id: "holders" as const, label: "Verified Holders Only" },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setPostFilter(f.id)}
                    className={`min-h-[30px] shrink-0 rounded-full px-3 text-[11.5px] font-semibold transition-colors ${
                      postFilter === f.id
                        ? "bg-contrast text-contrast-ink"
                        : "border border-border bg-surface text-ink-secondary hover:text-ink"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {filteredPosts.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-surface-muted/40 p-6 text-center text-[13px] text-ink-secondary">
                  No posts matching this filter yet. Start the discussion above!
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredPosts.map((post) => (
                    <RoomPostCard
                      key={post.id}
                      post={post}
                      canModerate={payload.canModerate}
                      isAuthenticated={isSessionSyncedWithWallet}
                      onReply={(p) => setReplyTo(p)}
                      onReport={handleReportPost}
                      onModerate={(postId, action) => handleModerate(action, postId)}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {/* TAB 2: VERIFIED ON-CHAIN TRADE TAPE */}
          {activeTab === "trades" ? (
            payload.verifiedTrades.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-surface-muted/40 p-6 text-center">
                <p className="text-[14px] font-semibold text-ink">No Verified Room Trades Yet</p>
                <p className="mt-1 text-[12px] text-ink-secondary">
                  Every Spot YES/NO, Protected Bet, Option, or Event Perp executed in this room is
                  verified directly against Solana RPC and appears here with a Solscan proof link.
                </p>
              </div>
            ) : (
              <div className="editorial-card divide-y divide-border overflow-hidden rounded-2xl">
                {payload.verifiedTrades.map((t) => (
                  <div
                    key={t.signature}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href={`/traders/${t.walletPubkey}`}
                          className="font-mono text-[12.5px] font-bold text-ink hover:text-accent-text hover:underline"
                        >
                          {t.walletHandle ? `@${t.walletHandle}` : truncatePubkey(t.walletPubkey, 4)}
                        </Link>
                        <Badge
                          tone={
                            t.instrumentType.includes("yes") || t.instrumentType === "protected_bet"
                              ? "call"
                              : t.instrumentType.includes("no")
                                ? "put"
                                : "brand"
                          }
                        >
                          {INSTRUMENT_LABELS[t.instrumentType] ?? t.instrumentType}
                        </Badge>
                        {t.segment === "devnet_sandbox" ? <Badge tone="warning">Sandbox</Badge> : null}
                      </div>
                      <p className="font-mono text-[11px] tabular-nums text-ink-muted">
                        Notional {formatRawUsdc(t.notionalUsdcRaw)} · {formatRelativeTime(t.blockTime)}
                      </p>
                    </div>

                    <a
                      href={solscanTxUrl(t.signature, clusterNet)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-border px-2.5 font-mono text-[11px] font-semibold text-accent-text hover:border-accent"
                    >
                      Solscan <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                ))}
              </div>
            )
          ) : null}

          {/* TAB 3: LEADERBOARD v1.0 */}
          {activeTab === "leaderboard" ? (
            <RoomLeaderboardPanel roomSlug={room.slug} refreshKey={refreshCounter} />
          ) : null}

          {/* TAB 4: BOUNDED ROOM DIGEST */}
          {activeTab === "digest" ? (
            <RoomDigestPanel
              roomSlug={room.slug}
              onJumpToPost={(postId) => {
                setActiveTab("discussion");
                setPostFilter("all");
                setTimeout(() => {
                  document.getElementById(`post-${postId}`)?.scrollIntoView({
                    behavior: "smooth",
                    block: "center",
                  });
                }, 80);
              }}
            />
          ) : null}
        </div>

        {/* RIGHT COLUMN (5 cols): Sticky Unified 4-Mode Room Trade Ticket */}
        <aside className="space-y-4 lg:sticky lg:top-[84px] lg:col-span-5">
          {activeMarket ? (
            <RoomTradeTicket
              market={activeMarket}
              perpMarket={matchingPerpMarket}
              onShareThesis={(prefill) => {
                setActiveTab("discussion");
                setComposerPrefill(prefill);
                document.getElementById("room-post-body")?.scrollIntoView({
                  behavior: "smooth",
                  block: "center",
                });
              }}
              onTradeConfirmed={() => {
                setRefreshCounter((c) => c + 1);
                setTimeout(() => void loadRoom(), 1800);
              }}
            />
          ) : (
            <div className="editorial-card space-y-3 rounded-2xl p-5 text-center">
              <p className="text-[15px] font-bold text-ink">No Active Market Pinned Yet</p>
              <p className="text-[12.5px] leading-5 text-ink-secondary">
                {network === "mainnet"
                  ? "Mainnet markets for this room are opening soon. Switch to Testnet to trade with $1,000 play funds right now."
                  : "Loading live $PREDICT markets for this room..."}
              </p>
              {network === "mainnet" ? (
                <button
                  type="button"
                  onClick={() => setNetwork("devnet")}
                  className="btn-electric inline-flex min-h-[40px] items-center rounded-xl px-4 text-[13px] font-semibold"
                >
                  Switch to Testnet Sandbox
                </button>
              ) : null}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
