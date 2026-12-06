"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Info,
  MessagesSquare,
  Save,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "../../../components/ui/Primitives";
import { useApp } from "../../../features/capabilities/AppContext";
import { useRoomsAuth } from "../../../features/rooms/RoomsAuthContext";
import { solscanAccountUrl, solscanTxUrl } from "../../../lib/constants";
import {
  formatRawUsdc,
  formatRelativeTime,
  formatSignedUsdc,
  truncatePubkey,
} from "../../../lib/format";
import { marketAutoRoomSlug } from "../../../lib/rooms/flagship-seed";
import type { TraderProfileView } from "../../../lib/rooms/types";

export default function TraderProfilePage() {
  const params = useParams<{ wallet: string }>();
  const wallet = params?.wallet ?? "";

  const { network, activePubkey } = useApp();
  const { isSessionSyncedWithWallet, signInWithSolana, updateProfile } = useRoomsAuth();
  const cluster = network === "mainnet" ? "mainnet-beta" : "devnet";

  const [profile, setProfile] = useState<TraderProfileView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [handleInput, setHandleInput] = useState("");
  const [bioInput, setBioInput] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!wallet) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/profiles/${encodeURIComponent(wallet)}?cluster=${cluster}`,
        { cache: "no-store" },
      );
      const j = (await res.json()) as { profile?: TraderProfileView; error?: string };
      if (!res.ok || !j.profile) {
        setError(j.error ?? "Profile not found");
        setProfile(null);
        return;
      }
      setProfile(j.profile);
      setHandleInput(j.profile.handle ?? "");
      setBioInput(j.profile.bio ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load profile");
    } finally {
      setLoading(false);
    }
  }, [cluster, wallet]);

  useEffect(() => {
    void load();
  }, [load]);

  const isOwnWallet = Boolean(activePubkey && activePubkey.toBase58() === wallet);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (!isSessionSyncedWithWallet) {
        await signInWithSolana();
      }
      await updateProfile({
        handle: handleInput.trim() || null,
        bio: bioInput.trim() || null,
      });
      setEditing(false);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save profile");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !profile) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-2xl border border-border bg-surface" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl border border-border bg-surface" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="editorial-card mx-auto max-w-lg space-y-4 rounded-2xl p-6 text-center">
        <h1 className="font-serif text-[26px] text-ink">Trader Profile Unavailable</h1>
        <p className="text-[13px] text-ink-secondary">{error ?? "Invalid wallet address."}</p>
        <Link
          href="/rooms"
          className="btn-electric inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-[13px] font-semibold"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Market Rooms
        </Link>
      </div>
    );
  }

  const realizedPnlUsdc = Number(profile.stats.realizedPnlUsdcRaw) / 1_000_000;

  return (
    <div className="space-y-6">
      <Link
        href="/rooms"
        className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-secondary hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Market Rooms
      </Link>

      {/* Profile Header */}
      <section className="editorial-card space-y-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-[22px] font-bold tracking-[-0.02em] text-ink md:text-[26px]">
                {profile.handle ? `@${profile.handle}` : truncatePubkey(profile.walletPubkey, 6)}
              </h1>
              <Badge tone={profile.isSandbox ? "warning" : "brand"}>
                <ShieldCheck className="h-3 w-3" />
                {profile.isSandbox ? "Testnet Sandbox Wallet" : "Verified Solana Wallet"}
              </Badge>
            </div>
            <p className="font-mono text-[12px] text-ink-muted">{profile.walletPubkey}</p>
            {profile.bio ? (
              <p className="max-w-xl pt-1 text-[13.5px] leading-5 text-ink-secondary">
                {profile.bio}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={solscanAccountUrl(profile.walletPubkey, network)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 text-[12px] font-semibold text-accent-text hover:border-accent"
            >
              Solscan Account <ExternalLink className="h-3.5 w-3.5" />
            </a>
            {isOwnWallet ? (
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 text-[12px] font-semibold text-ink hover:border-accent"
              >
                <Edit3 className="h-3.5 w-3.5" />
                {editing ? "Cancel" : "Edit Handle"}
              </button>
            ) : null}
          </div>
        </div>

        {editing ? (
          <form
            onSubmit={handleSaveProfile}
            className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-3"
          >
            <input
              type="text"
              value={handleInput}
              onChange={(e) => setHandleInput(e.target.value)}
              placeholder="Handle (3-24 chars, a-z 0-9 _)"
              className="editorial-well rounded-xl border border-border px-3 py-2 font-mono text-[13px] text-ink focus:border-accent focus:outline-none"
            />
            <input
              type="text"
              value={bioInput}
              maxLength={160}
              onChange={(e) => setBioInput(e.target.value)}
              placeholder="Short bio (optional, max 160 chars)"
              className="editorial-well rounded-xl border border-border px-3 py-2 text-[13px] text-ink focus:border-accent focus:outline-none"
            />
            <button
              type="submit"
              disabled={saving}
              className="btn-electric inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-4 text-[13px] font-semibold disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving..." : "Save Profile"}
            </button>
          </form>
        ) : null}
      </section>

      {/* Transparent Separated Performance Metrics (MarketRooms §5.4 & §11) */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="editorial-card rounded-2xl p-4">
          <p className="text-[11.5px] font-medium text-ink-muted">
            Realized P&amp;L ({profile.scoringVersion})
          </p>
          <p
            className={`mt-1 font-mono text-[22px] font-bold tabular-nums ${
              realizedPnlUsdc > 0
                ? "text-call"
                : realizedPnlUsdc < 0
                  ? "text-put"
                  : "text-ink"
            }`}
          >
            {profile.stats.closedLegCount > 0 ? formatSignedUsdc(realizedPnlUsdc) : "—"}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-muted">
            {profile.stats.closedLegCount} closed leg(s)
          </p>
        </div>

        <div className="editorial-card rounded-2xl p-4">
          <p className="text-[11.5px] font-medium text-ink-muted">Open Exposure (Unrealized)</p>
          <p className="mt-1 font-mono text-[22px] font-bold tabular-nums text-accent-text">
            {formatRawUsdc(profile.stats.openExposureUsdcRaw)}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-muted">Separated from realized P&amp;L</p>
        </div>

        <div className="editorial-card rounded-2xl p-4">
          <p className="text-[11.5px] font-medium text-ink-muted">Verified Trades</p>
          <p className="mt-1 font-mono text-[22px] font-bold tabular-nums text-ink">
            {profile.stats.tradeCount}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-muted">
            Vol: {formatRawUsdc(profile.stats.verifiedVolumeUsdcRaw)}
          </p>
        </div>

        <div className="editorial-card rounded-2xl p-4">
          <p className="text-[11.5px] font-medium text-ink-muted">Community Activity</p>
          <p className="mt-1 font-mono text-[22px] font-bold tabular-nums text-ink">
            {profile.stats.postCount} posts
          </p>
          <p className="mt-0.5 text-[11px] text-ink-muted">
            {profile.stats.roomsJoinedCount} room(s) joined
          </p>
        </div>
      </section>

      {/* Methodology Note */}
      <div className="flex items-start gap-2 rounded-xl border border-border bg-surface-muted/60 px-3.5 py-2.5 text-[11.5px] leading-5 text-ink-secondary">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent-text" />
        <p>{profile.methodologyNote}</p>
      </div>

      {/* Live Open Holdings */}
      {profile.openHoldings.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-[17px] font-bold tracking-[-0.015em] text-ink">
            Live Verified On-Chain Positions
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {profile.openHoldings.map((h) => (
              <Link
                key={h.marketPda}
                href={`/rooms/${marketAutoRoomSlug(cluster, h.marketPda)}`}
                className="editorial-card editorial-card-interactive flex items-center justify-between gap-3 rounded-2xl p-4"
              >
                <div className="min-w-0">
                  <p className="line-clamp-1 text-[13.5px] font-bold text-ink">{h.question}</p>
                  <p className="mt-1 font-mono text-[11px] text-ink-muted">
                    Est. Exposure: {formatRawUsdc(Math.round(h.badge.estimatedExposureUsdc * 1_000_000))}
                  </p>
                </div>
                <Badge tone={h.badge.tone} className="shrink-0 font-mono">
                  <CheckCircle2 className="h-3 w-3" />
                  {h.badge.label}
                </Badge>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* Verified Trades + Recent Posts Split */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="space-y-3 lg:col-span-7">
          <h2 className="text-[17px] font-bold tracking-[-0.015em] text-ink">
            Verified On-Chain Trade History ({profile.recentTrades.length})
          </h2>
          {profile.recentTrades.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface-muted/40 p-6 text-center text-[13px] text-ink-secondary">
              No verified trades indexed on {network === "mainnet" ? "Mainnet" : "Testnet"} yet.
            </div>
          ) : (
            <div className="editorial-card divide-y divide-border overflow-hidden rounded-2xl">
              {profile.recentTrades.map((t) => (
                <div
                  key={t.signature}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-[12.5px]"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={t.isPmAmmSwap ? "brand" : "muted"}>{t.instrumentType}</Badge>
                      <span className="font-mono font-semibold tabular-nums text-ink">
                        {formatRawUsdc(t.notionalUsdcRaw)}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-ink-muted">
                      {formatRelativeTime(t.blockTime)} · Market {truncatePubkey(t.marketPda, 4)}
                    </p>
                  </div>
                  <a
                    href={solscanTxUrl(t.signature, network)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-border px-2.5 font-mono text-[11px] font-semibold text-accent-text hover:border-accent"
                  >
                    Solscan <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3 lg:col-span-5">
          <h2 className="inline-flex items-center gap-1.5 text-[17px] font-bold tracking-[-0.015em] text-ink">
            <MessagesSquare className="h-4 w-4 text-accent-text" />
            Recent Room Arguments ({profile.recentPosts.length})
          </h2>
          {profile.recentPosts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface-muted/40 p-6 text-center text-[13px] text-ink-secondary">
              No public room posts yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {profile.recentPosts.map((p) => (
                <Link
                  key={p.id}
                  href={`/rooms/${p.roomSlug}`}
                  className="editorial-card editorial-card-interactive block space-y-1.5 rounded-2xl p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-bold text-accent-text">{p.roomTitle}</span>
                    <Badge tone={p.postType === "bull" ? "call" : p.postType === "bear" ? "put" : "muted"}>
                      {p.postType}
                    </Badge>
                  </div>
                  <p className="line-clamp-3 text-[12.5px] leading-5 text-ink-secondary">
                    {p.body}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
