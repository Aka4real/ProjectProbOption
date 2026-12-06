"use client";

import { useEffect, type ReactNode } from "react";
import { ExternalLink, X } from "lucide-react";
import { solscanTxUrl } from "../../lib/constants";
import type { ToastMessage } from "../../features/capabilities/types";
import { formatProbPct } from "../../lib/format";

export type BadgeTone =
  | "brand"
  | "call"
  | "put"
  | "danger"
  | "warning"
  | "info"
  | "muted"
  | "ink";

const BADGE_CLASSES: Record<BadgeTone, string> = {
  brand: "bg-accent-soft text-accent-text border border-accent-border",
  call: "bg-call-soft text-call border border-call-border",
  put: "bg-put-soft text-put border border-put-border",
  danger: "bg-put-soft text-put border border-put-border",
  warning: "bg-notice-bg text-notice-text border border-notice-border",
  info: "bg-accent-soft text-accent-text border border-accent-border",
  muted: "bg-surface-muted text-ink-secondary border border-border",
  ink: "bg-contrast text-contrast-ink border border-contrast",
};

export function Badge({
  tone = "muted",
  children,
  className = "",
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.02em] leading-4 ${BADGE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

/**
 * Dual-outcome probability bar (YES / Call Emerald vs NO / Put Crimson) with tabular precision.
 */
export function ProbabilityMeter({
  spotYes,
  compact = false,
  hideLabels = false,
}: {
  spotYes: number | null;
  compact?: boolean;
  hideLabels?: boolean;
}) {
  const yesPct = spotYes != null ? Math.min(99, Math.max(1, spotYes * 100)) : 50;
  const noPct = 100 - yesPct;

  return (
    <div className="space-y-1.5">
      {!hideLabels ? (
        <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-call">
              YES
            </span>
            <span
              className={`${
                compact ? "text-[14px]" : "text-[18px]"
              } font-semibold text-call`}
            >
              {spotYes != null ? formatProbPct(spotYes, 1) : "--%"}
            </span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span
              className={`${
                compact ? "text-[14px]" : "text-[18px]"
              } font-semibold text-put`}
            >
              {spotYes != null ? formatProbPct(1 - spotYes, 1) : "--%"}
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-put">
              NO
            </span>
          </div>
        </div>
      ) : null}

      <div
        className={`flex w-full overflow-hidden rounded-full bg-surface-muted ${
          compact ? "h-1.5" : "h-2.5"
        }`}
        role="img"
        aria-label={
          spotYes != null
            ? `Implied probability ${yesPct.toFixed(1)}% YES versus ${noPct.toFixed(1)}% NO`
            : "Implied probability unavailable"
        }
      >
        <div
          className="h-full rounded-l-full bg-call transition-all duration-300"
          style={{ width: `${yesPct}%` }}
        />
        <div className="h-full w-[2px] shrink-0 bg-surface" />
        <div className="h-full flex-1 rounded-r-full bg-put/80 transition-all duration-300" />
      </div>
    </div>
  );
}

export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  variant = "modal",
  size = "md",
  headerRight,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  variant?: "modal" | "drawer";
  size?: "md" | "lg" | "xl";
  headerRight?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const modalMaxW =
    size === "xl" ? "md:max-w-3xl" : size === "lg" ? "md:max-w-2xl" : "md:max-w-lg";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-overlay backdrop-blur-[4px] md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        style={{ boxShadow: "var(--shadow-sheet)" }}
        className={
          variant === "drawer"
            ? "flex max-h-[92dvh] w-full flex-col rounded-t-2xl border border-border bg-surface-elevated pb-[env(safe-area-inset-bottom)] md:fixed md:right-0 md:top-0 md:bottom-0 md:max-h-[100dvh] md:w-[480px] md:rounded-none md:rounded-l-2xl"
            : `flex max-h-[92dvh] w-full flex-col rounded-t-2xl border border-border bg-surface-elevated pb-[env(safe-area-inset-bottom)] md:max-h-[88dvh] ${modalMaxW} md:rounded-2xl`
        }
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-border-strong md:hidden" />

        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-[18px] font-bold leading-6 tracking-[-0.015em] text-ink">
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 text-[12px] leading-4 text-ink-secondary">{subtitle}</p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {headerRight}
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close ${title}`}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

export function NumericInput({
  id,
  label,
  value,
  onChange,
  suffix,
  helper,
  error,
  placeholder = "0.00",
  chips,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (val: string) => void;
  suffix?: string;
  helper?: string;
  error?: string | null;
  placeholder?: string;
  chips?: Array<{ label: string; value: string }>;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-semibold text-ink-secondary">
          {label}
        </label>
        {helper ? (
          <span className="font-mono text-[12px] tabular-nums text-ink-muted">{helper}</span>
        ) : null}
      </div>
      <div
        className={`editorial-well flex min-h-[50px] items-center rounded-xl border px-3.5 transition-all focus-within:bg-surface-elevated focus-within:shadow-none ${
          error
            ? "border-put"
            : "border-border focus-within:border-accent"
        }`}
      >
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          onChange={(e) => {
            const cleaned = e.target.value.replace(/[^0-9.]/g, "");
            if ((cleaned.match(/\./g) ?? []).length <= 1) {
              onChange(cleaned);
            }
          }}
          className="w-full bg-transparent py-2.5 font-mono text-[20px] font-semibold leading-[26px] tabular-nums text-ink placeholder:text-ink-muted focus:outline-none"
        />
        {suffix ? (
          <span className="ml-2 shrink-0 rounded-md border border-border bg-surface px-2 py-0.5 font-mono text-[11px] font-semibold tracking-[0.02em] text-ink-secondary">
            {suffix}
          </span>
        ) : null}
      </div>
      {chips && chips.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {chips.map((c) => {
            const active = value === c.value;
            return (
              <button
                key={c.label}
                type="button"
                onClick={() => onChange(c.value)}
                className={`min-h-[34px] rounded-full border px-3 py-1 font-mono text-[12px] font-semibold tabular-nums transition-colors ${
                  active
                    ? "border-accent bg-accent-soft text-accent-text"
                    : "border-border bg-surface text-ink hover:border-accent hover:text-accent-text"
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      ) : null}
      {error ? (
        <p className="text-[12px] font-medium text-put" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 flex flex-col gap-2 md:inset-x-auto md:right-5 md:bottom-5 md:w-[390px]"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const borderTone =
          t.tone === "brand"
            ? "border-accent-border bg-surface-elevated"
            : t.tone === "danger"
              ? "border-put-border bg-surface-elevated"
              : t.tone === "warning"
                ? "border-notice-border bg-notice-bg"
                : "border-border bg-surface-elevated";
        return (
          <div
            key={t.id}
            style={{ boxShadow: "var(--shadow-card-hover)" }}
            className={`pointer-events-auto flex items-start justify-between gap-3 rounded-2xl border p-3.5 ${borderTone}`}
          >
            <div className="min-w-0 space-y-1">
              <p className="text-[14px] font-semibold text-ink">{t.title}</p>
              {t.description ? (
                <p className="text-[12px] leading-4 text-ink-secondary">{t.description}</p>
              ) : null}
              {t.signature && t.network ? (
                <a
                  href={solscanTxUrl(t.signature, t.network)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[12px] font-semibold text-accent-text underline underline-offset-2"
                >
                  Verify on Solscan
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-surface-muted hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
