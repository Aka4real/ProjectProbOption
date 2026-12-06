"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ExternalLink,
  HelpCircle,
  Link2,
  RefreshCw,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { formatUsdc } from "../../lib/format";
import type { RoomDigestRecord } from "../../lib/rooms/types";
import { Badge } from "../ui/Primitives";

export function RoomDigestPanel({
  roomSlug,
  onJumpToPost,
}: {
  roomSlug: string;
  onJumpToPost?: (postId: string) => void;
}) {
  const [digest, setDigest] = useState<RoomDigestRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (force = false) => {
      if (force) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(roomSlug)}/digest`, {
          method: force ? "POST" : "GET",
          cache: "no-store",
        });
        if (res.ok) {
          const j = (await res.json()) as { digest: RoomDigestRecord };
          setDigest(j.digest);
        }
      } catch {
        // ignore
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [roomSlug],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  if (loading && !digest) {
    return <div className="h-56 animate-pulse rounded-2xl border border-border bg-surface" />;
  }

  if (!digest) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-surface-muted/40 p-6 text-center">
        <p className="text-[14px] font-semibold text-ink">Room Digest Unavailable</p>
        <button
          type="button"
          onClick={() => void load(true)}
          className="btn-electric mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-[12.5px] font-semibold"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Generate Sourced Digest
        </button>
      </div>
    );
  }

  const s = digest.summary;
  const totalExp = s.capitalSplit.totalTrackedExposureUsdc;

  return (
    <div className="space-y-4">
      {/* Header & Grounding Mode */}
      <div className="editorial-card space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="brand">
              <Sparkles className="h-3 w-3" />
              {digest.mode === "llm_grounded"
                ? "AI Synthesis · Citation-Grounded"
                : "Structured Room Synthesis"}
            </Badge>
            <span className="font-mono text-[11px] text-ink-muted">
              {digest.sourcePostIds.length} source post(s)
            </span>
          </div>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void load(true)}
            className="inline-flex min-h-[30px] items-center gap-1.5 rounded-full border border-border bg-surface-elevated px-3 text-[11.5px] font-semibold text-ink hover:border-accent hover:text-accent-text disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
            Refresh Digest
          </button>
        </div>

        <h3 className="text-[16px] font-bold leading-6 text-ink">{s.headline}</h3>
        <p className="text-[12.5px] leading-5 text-ink-secondary">{s.marketContext}</p>

        {/* Verified On-Chain Capital Split */}
        {totalExp > 0 ? (
          <div className="space-y-2 rounded-xl border border-border bg-surface-muted/65 p-3">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="font-semibold text-ink">Verified Room Capital Split</span>
              <span className="font-mono font-semibold tabular-nums text-ink-secondary">
                {formatUsdc(totalExp)} across {s.capitalSplit.verifiedHolderCount} holder(s)
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums sm:grid-cols-4">
              <div className="rounded-lg border border-border bg-surface px-2.5 py-1.5">
                <span className="block text-ink-muted">Spot YES</span>
                <span className="font-bold text-call">
                  {formatUsdc(s.capitalSplit.yesExposureUsdc)}
                </span>
              </div>
              <div className="rounded-lg border border-border bg-surface px-2.5 py-1.5">
                <span className="block text-ink-muted">Spot NO</span>
                <span className="font-bold text-put">
                  {formatUsdc(s.capitalSplit.noExposureUsdc)}
                </span>
              </div>
              <div className="rounded-lg border border-border bg-surface px-2.5 py-1.5">
                <span className="block text-ink-muted">Protected YES</span>
                <span className="font-bold text-accent-text">
                  {formatUsdc(s.capitalSplit.protectedExposureUsdc)}
                </span>
              </div>
              <div className="rounded-lg border border-border bg-surface px-2.5 py-1.5">
                <span className="block text-ink-muted">Event Perps</span>
                <span className="font-bold text-ink">
                  {formatUsdc(s.capitalSplit.perpExposureUsdc)}
                </span>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Bull vs Bear Grid */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        <div className="editorial-card space-y-2.5 rounded-2xl p-4">
          <div className="flex items-center gap-1.5 text-[13px] font-bold text-call">
            <TrendingUp className="h-4 w-4" />
            Bull Case Themes
          </div>
          {s.bullCase.length === 0 ? (
            <p className="text-[12px] text-ink-muted">No Bull posts published yet.</p>
          ) : (
            <ul className="space-y-2 text-[12.5px] leading-5 text-ink">
              {s.bullCase.map((item, idx) => (
                <li key={idx} className="rounded-xl border border-border bg-surface-muted/50 p-2.5">
                  <p>{item.summary}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {item.citedPostIds.map((pid) => (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => onJumpToPost?.(pid)}
                        className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-semibold text-accent-text hover:border-accent"
                      >
                        Post #{pid.slice(0, 6)}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="editorial-card space-y-2.5 rounded-2xl p-4">
          <div className="flex items-center gap-1.5 text-[13px] font-bold text-put">
            <TrendingDown className="h-4 w-4" />
            Bear Case Themes
          </div>
          {s.bearCase.length === 0 ? (
            <p className="text-[12px] text-ink-muted">No Bear posts published yet.</p>
          ) : (
            <ul className="space-y-2 text-[12.5px] leading-5 text-ink">
              {s.bearCase.map((item, idx) => (
                <li key={idx} className="rounded-xl border border-border bg-surface-muted/50 p-2.5">
                  <p>{item.summary}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {item.citedPostIds.map((pid) => (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => onJumpToPost?.(pid)}
                        className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-semibold text-accent-text hover:border-accent"
                      >
                        Post #{pid.slice(0, 6)}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Unanswered Questions & Cited External Sources */}
      {s.unansweredQuestions.length > 0 || s.citedSources.length > 0 ? (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {s.unansweredQuestions.length > 0 ? (
            <div className="editorial-card space-y-2 rounded-2xl p-4">
              <p className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-ink">
                <HelpCircle className="h-3.5 w-3.5 text-accent-text" />
                Open Questions in Room
              </p>
              <ul className="space-y-1.5 text-[12px] leading-5 text-ink-secondary">
                {s.unansweredQuestions.map((q, i) => (
                  <li key={i} className="rounded-lg bg-surface-muted/50 px-2.5 py-1.5">
                    {q.question}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {s.citedSources.length > 0 ? (
            <div className="editorial-card space-y-2 rounded-2xl p-4">
              <p className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-ink">
                <Link2 className="h-3.5 w-3.5 text-accent-text" />
                Externally Cited Sources
              </p>
              <div className="flex flex-wrap gap-1.5">
                {s.citedSources.map((src) => {
                  let label = src.url;
                  try {
                    label = new URL(src.url).hostname.replace(/^www\./, "");
                  } catch {
                    // keep
                  }
                  return (
                    <a
                      key={src.url}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-muted px-2.5 py-1 text-[11px] font-semibold text-accent-text hover:border-accent"
                    >
                      {label}
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Mandatory Bounded AI Disclaimer */}
      <div className="flex items-start gap-2 rounded-xl border border-notice-border bg-notice-bg px-3.5 py-2.5 text-[11.5px] leading-4 text-notice-text">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <p>{s.disclaimer}</p>
      </div>
    </div>
  );
}
