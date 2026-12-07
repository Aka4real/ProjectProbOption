"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAccount } from "../../features/account/AccountContext";
import {
  CheckCircle2,
  HelpCircle,
  KeyRound,
  Link2,
  Loader2,
  Send,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { useRoomsAuth } from "../../features/rooms/RoomsAuthContext";
import type { PostType, RoomPostRecord } from "../../lib/rooms/types";
import { Badge } from "../ui/Primitives";

const POST_TYPES: Array<{ id: PostType; label: string; icon: typeof TrendingUp }> = [
  { id: "bull", label: "Bull", icon: TrendingUp },
  { id: "bear", label: "Bear", icon: TrendingDown },
  { id: "evidence", label: "Evidence", icon: Link2 },
  { id: "question", label: "Question", icon: HelpCircle },
  { id: "update", label: "Update", icon: CheckCircle2 },
];

export function RoomComposer({
  roomSlug,
  marketPda,
  roomLocked,
  replyTo,
  prefill,
  onClearReply,
  onClearPrefill,
  onPostCreated,
}: {
  roomSlug: string;
  marketPda: string | null;
  roomLocked: boolean;
  replyTo: RoomPostRecord | null;
  prefill: { postType: PostType; body: string } | null;
  onClearReply: () => void;
  onClearPrefill: () => void;
  onPostCreated: (post: RoomPostRecord) => void;
}) {
  const { activePubkey, activeWalletKind, setWalletModalOpen, pushToast } = useApp();
  const { sessionUser, signingIn, isSessionSyncedWithWallet, signInWithSolana } = useRoomsAuth();
  const { configured: accountsEnabled, loading: accountLoading, user: accountUser } = useAccount();

  const [postType, setPostType] = useState<PostType>("bull");
  const [body, setBody] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (prefill) {
      setPostType(prefill.postType);
      setBody(prefill.body);
      onClearPrefill();
    }
  }, [onClearPrefill, prefill]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = body.trim();
    if (trimmed.length < 3) {
      setError("Write at least 3 characters to post.");
      return;
    }

    const evidenceUrls: string[] = [];
    if (sourceUrl.trim()) {
      try {
        const parsed = new URL(sourceUrl.trim());
        if (parsed.protocol !== "https:") {
          setError("Source link must start with https://");
          return;
        }
        evidenceUrls.push(parsed.toString());
      } catch {
        setError("Enter a valid https:// URL or leave the source field blank.");
        return;
      }
    }

    setSubmitting(true);
    try {
      // Auto-trigger 1-click gasless SIWS verification if wallet is connected but not yet signed in
      if (!isSessionSyncedWithWallet) {
        await signInWithSolana();
      }

      const res = await fetch(`/api/rooms/${encodeURIComponent(roomSlug)}/posts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          postType,
          body: trimmed,
          evidenceUrls,
          marketPda,
          parentPostId: replyTo?.id ?? null,
        }),
      });
      const data = (await res.json()) as { post?: RoomPostRecord; error?: string };
      if (!res.ok || !data.post) {
        throw new Error(data.error ?? "Failed to publish post");
      }

      setBody("");
      setSourceUrl("");
      onClearReply();
      onPostCreated(data.post);
      pushToast({ tone: "brand", title: "Posted to Room" });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (roomLocked) {
    return (
      <div className="rounded-2xl border border-border bg-surface-muted/60 p-4 text-center text-[13px] text-ink-secondary">
        This room is temporarily locked by a moderator. Live trading remains available.
      </div>
    );
  }

  // Guests (no account, no wallet session) can read rooms but need an account to post.
  if (accountsEnabled && !accountLoading && !accountUser && !sessionUser && !activePubkey) {
    return (
      <div className="editorial-card flex flex-col items-start gap-3 rounded-2xl p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[14px] font-semibold text-ink">Join the conversation</p>
          <p className="mt-0.5 text-[13px] text-ink-secondary">Create a free account to post in this room. You can read everything without one.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Link href="/login?next=/rooms" className="inline-flex h-10 items-center rounded-xl border border-border px-4 text-[13px] font-semibold text-ink hover:border-border-strong">Log in</Link>
          <Link href="/signup?next=/rooms" className="btn-electric inline-flex h-10 items-center rounded-xl px-4 text-[13px] font-semibold">Sign up</Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="editorial-card space-y-3 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Post type">
          {POST_TYPES.map((t) => {
            const Icon = t.icon;
            const active = postType === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setPostType(t.id)}
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold transition-all ${
                  active
                    ? t.id === "bull"
                      ? "bg-call text-white"
                      : t.id === "bear"
                        ? "bg-put text-white"
                        : "bg-accent text-white"
                    : "border border-border bg-surface-muted/70 text-ink-secondary hover:text-ink"
                }`}
              >
                <Icon className="h-3 w-3" />
                {t.label}
              </button>
            );
          })}
        </div>

        {sessionUser && isSessionSyncedWithWallet ? (
          <Badge tone={sessionUser.isSandbox ? "warning" : "brand"}>
            {sessionUser.isSandbox ? "Verified Sandbox" : "Verified Wallet"}
          </Badge>
        ) : null}
      </div>

      {replyTo ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-accent-border bg-accent-soft/60 px-3 py-1.5 text-[11.5px] text-accent-text">
          <span className="truncate">
            Replying to <strong>{replyTo.authorHandle ? `@${replyTo.authorHandle}` : replyTo.authorWallet.slice(0, 6)}</strong>:{" "}
            {replyTo.body.slice(0, 70)}…
          </span>
          <button type="button" onClick={onClearReply} aria-label="Cancel reply">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      <textarea
        id="room-post-body"
        rows={3}
        maxLength={1200}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Share your Bull/Bear reasoning, catalyst timing, or resolution check. Your live Solana position badge is attached automatically…"
        className="editorial-well w-full resize-none rounded-xl border border-border px-3.5 py-2.5 text-[13.5px] leading-5 text-ink placeholder:text-ink-muted focus:border-accent focus:bg-surface-elevated focus:outline-none"
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="editorial-well flex flex-1 items-center gap-2 rounded-xl border border-border px-3 py-1.5 focus-within:border-accent">
          <Link2 className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <input
            type="url"
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.target.value)}
            placeholder="Optional https:// source link (Fed, Pyth, official release...)"
            className="w-full bg-transparent text-[12px] text-ink placeholder:text-ink-muted focus:outline-none"
          />
        </div>

        {!activePubkey ? (
          <button
            type="button"
            onClick={() => setWalletModalOpen(true)}
            className="btn-electric inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-[12.5px] font-semibold"
          >
            <KeyRound className="h-3.5 w-3.5" />
            Connect Wallet to Post
          </button>
        ) : !isSessionSyncedWithWallet ? (
          <button
            type="submit"
            disabled={signingIn || submitting || body.trim().length < 3}
            className="btn-electric inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-[12.5px] font-semibold disabled:opacity-45"
          >
            {signingIn || submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <KeyRound className="h-3.5 w-3.5" />
            )}
            {activeWalletKind === "burner" ? "Verify & Post (Sandbox)" : "Sign In & Post"}
          </button>
        ) : (
          <button
            type="submit"
            id="room-post-submit"
            disabled={submitting || body.trim().length < 3}
            className="btn-electric inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-[12.5px] font-semibold disabled:opacity-45"
          >
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Publish
          </button>
        )}
      </div>

      {error ? (
        <p className="text-[12px] font-medium text-put" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
