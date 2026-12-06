"use client";

import Link from "next/link";
import { useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Flag,
  HelpCircle,
  Link2,
  MessageSquareReply,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { formatRelativeTime, truncatePubkey } from "../../lib/format";
import type { PostType, RoomPostRecord } from "../../lib/rooms/types";
import { Badge, type BadgeTone } from "../ui/Primitives";

const POST_TYPE_META: Record<
  PostType,
  { label: string; tone: BadgeTone; icon: typeof TrendingUp }
> = {
  bull: { label: "Bull Case", tone: "call", icon: TrendingUp },
  bear: { label: "Bear Case", tone: "put", icon: TrendingDown },
  evidence: { label: "Evidence", tone: "brand", icon: Link2 },
  question: { label: "Question", tone: "warning", icon: HelpCircle },
  update: { label: "Update", tone: "muted", icon: CheckCircle2 },
};

export function RoomPostCard({
  post,
  canModerate,
  isAuthenticated,
  onReply,
  onReport,
  onModerate,
}: {
  post: RoomPostRecord;
  canModerate: boolean;
  isAuthenticated: boolean;
  onReply?: (post: RoomPostRecord) => void;
  onReport?: (postId: string, reason: string) => Promise<void>;
  onModerate?: (postId: string, action: "hide_post" | "restore_post") => Promise<void>;
}) {
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const [modBusy, setModBusy] = useState(false);

  const typeMeta = POST_TYPE_META[post.postType] ?? POST_TYPE_META.update;
  const TypeIcon = typeMeta.icon;
  const badge = post.liveBadge ?? post.positionSnapshot;
  const unixSec = Math.floor(Date.parse(post.createdAt) / 1000);
  const authorLabel = post.authorHandle ? `@${post.authorHandle}` : truncatePubkey(post.authorWallet, 4);

  const handleQuickReport = async () => {
    if (!onReport || reporting || reported) return;
    setReporting(true);
    try {
      await onReport(post.id, "Reported by room member for spam or misleading claims");
      setReported(true);
    } finally {
      setReporting(false);
    }
  };

  const handleModerate = async (action: "hide_post" | "restore_post") => {
    if (!onModerate || modBusy) return;
    setModBusy(true);
    try {
      await onModerate(post.id, action);
    } finally {
      setModBusy(false);
    }
  };

  return (
    <article
      id={`post-${post.id}`}
      className={`editorial-card space-y-2.5 rounded-2xl p-4 transition-all ${
        post.status === "hidden" ? "opacity-60 border-dashed" : ""
      }`}
    >
      {/* Header: Author + Verified Skin-in-the-Game Badge + Post Type */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Link
            href={`/traders/${post.authorWallet}`}
            className="font-mono text-[12.5px] font-bold text-ink hover:text-accent-text hover:underline"
          >
            {authorLabel}
          </Link>

          {post.authorIsSandbox ? <Badge tone="warning">Sandbox</Badge> : null}

          {badge ? (
            <Badge
              tone={badge.tone}
              className="font-mono text-[10.5px] tabular-nums"
            >
              {badge.kind !== "observer" && badge.kind !== "past_trader" ? (
                <CheckCircle2 className="h-3 w-3 shrink-0" />
              ) : null}
              {badge.label}
            </Badge>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <Badge tone={typeMeta.tone}>
            <TypeIcon className="h-3 w-3" />
            {typeMeta.label}
          </Badge>
          <span className="font-mono text-[11px] tabular-nums text-ink-muted">
            {formatRelativeTime(unixSec)}
          </span>
        </div>
      </div>

      {post.status === "hidden" ? (
        <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-put">
          <ShieldAlert className="h-3.5 w-3.5" />
          Hidden by moderator {post.moderationReason ? `— ${post.moderationReason}` : ""}
        </div>
      ) : null}

      {/* Body */}
      <p className="whitespace-pre-wrap text-[13.5px] leading-[1.55] text-ink">{post.body}</p>

      {/* Cited External Sources */}
      {post.evidenceUrls.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {post.evidenceUrls.map((url) => {
            let host = url;
            try {
              host = new URL(url).hostname.replace(/^www\./, "");
            } catch {
              // keep raw
            }
            return (
              <a
                key={url}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex max-w-full items-center gap-1 rounded-lg border border-border bg-surface-muted/80 px-2.5 py-1 text-[11px] font-medium text-accent-text transition-colors hover:border-accent"
              >
                <Link2 className="h-3 w-3 shrink-0" />
                <span className="truncate">{host}</span>
                <ExternalLink className="h-2.5 w-2.5 shrink-0" />
              </a>
            );
          })}
        </div>
      ) : null}

      {/* Actions Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2 text-[11.5px] text-ink-muted">
        <div className="flex items-center gap-3">
          {onReply ? (
            <button
              type="button"
              onClick={() => onReply(post)}
              className="inline-flex items-center gap-1 font-medium text-ink-secondary hover:text-accent-text"
            >
              <MessageSquareReply className="h-3.5 w-3.5" />
              Reply
            </button>
          ) : null}

          {isAuthenticated && onReport ? (
            <button
              type="button"
              disabled={reporting || reported}
              onClick={() => void handleQuickReport()}
              className="inline-flex items-center gap-1 font-medium text-ink-muted hover:text-put disabled:opacity-60"
            >
              <Flag className="h-3 w-3" />
              {reported ? "Reported" : "Report"}
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {post.reportCount > 0 && canModerate ? (
            <Badge tone="danger">{post.reportCount} report(s)</Badge>
          ) : null}

          {canModerate && onModerate ? (
            post.status === "hidden" ? (
              <button
                type="button"
                disabled={modBusy}
                onClick={() => void handleModerate("restore_post")}
                className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-0.5 text-[11px] font-semibold text-call hover:border-call"
              >
                <Eye className="h-3 w-3" /> Restore
              </button>
            ) : (
              <button
                type="button"
                disabled={modBusy}
                onClick={() => void handleModerate("hide_post")}
                className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-0.5 text-[11px] font-semibold text-put hover:border-put"
              >
                <EyeOff className="h-3 w-3" /> Hide
              </button>
            )
          ) : null}
        </div>
      </div>
    </article>
  );
}
