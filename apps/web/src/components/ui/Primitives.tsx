"use client";

import { useEffect, type ReactNode } from "react";
import { ExternalLink, X } from "lucide-react";
import { solscanTxUrl } from "../../lib/constants";
import type { ToastMessage } from "../../features/capabilities/types";

export type BadgeTone = "brand" | "danger" | "warning" | "info" | "muted";

const BADGE_CLASSES: Record<BadgeTone, string> = {
  brand: "bg-[#F0FDFA] text-[#0F766E] border border-[#0F766E]/20",
  danger: "bg-[#FEF2F2] text-[#B91C1C] border border-[#B91C1C]/20",
  warning: "bg-[#FFFBEB] text-[#B45309] border border-[#B45309]/25",
  info: "bg-[#EAF0FA] text-[#425F9B] border border-[#425F9B]/20",
  muted: "bg-[#F3F2EE] text-[#57534E] border border-[#E7E5E0]",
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
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-medium leading-4 ${BADGE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  variant = "modal",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  variant?: "modal" | "drawer";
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#141413]/35 backdrop-blur-[1px] md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className={
          variant === "drawer"
            ? "flex max-h-[90dvh] w-full flex-col rounded-t-2xl border border-[#E7E5E0] bg-white shadow-sm pb-[env(safe-area-inset-bottom)] md:fixed md:right-0 md:top-0 md:bottom-0 md:max-h-[100dvh] md:w-[460px] md:rounded-none md:rounded-l-2xl"
            : "flex max-h-[90dvh] w-full flex-col rounded-t-2xl border border-[#E7E5E0] bg-white shadow-sm pb-[env(safe-area-inset-bottom)] md:max-h-[85dvh] md:max-w-lg md:rounded-2xl"
        }
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E7E5E0] px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-[18px] font-semibold leading-6 tracking-[-0.01em] text-[#141413]">
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 text-[12px] text-[#57534E]">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#57534E] transition-colors hover:bg-[#F3F2EE] hover:text-[#141413]"
          >
            <X className="h-5 w-5" />
          </button>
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
        <label htmlFor={id} className="text-[13px] font-medium text-[#57534E]">
          {label}
        </label>
        {helper ? (
          <span className="font-mono text-[12px] tabular-nums text-[#8A8680]">{helper}</span>
        ) : null}
      </div>
      <div
        className={`flex min-h-[48px] items-center rounded-xl border bg-[#F3F2EE]/60 px-3.5 transition-colors focus-within:bg-white ${
          error
            ? "border-[#B91C1C]"
            : "border-[#E7E5E0] focus-within:border-[#0F766E]"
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
          className="w-full bg-transparent py-2.5 font-mono text-[20px] font-semibold leading-[26px] tabular-nums text-[#141413] placeholder:text-[#8A8680] focus:outline-none"
        />
        {suffix ? (
          <span className="ml-2 shrink-0 font-mono text-[13px] font-medium text-[#57534E]">
            {suffix}
          </span>
        ) : null}
      </div>
      {chips && chips.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {chips.map((c) => (
            <button
              key={c.label}
              type="button"
              onClick={() => onChange(c.value)}
              className="min-h-[36px] rounded-full border border-[#E7E5E0] bg-white px-3 py-1 font-mono text-[12px] font-medium tabular-nums text-[#141413] transition-colors hover:border-[#0F766E] hover:text-[#0F766E]"
            >
              {c.label}
            </button>
          ))}
        </div>
      ) : null}
      {error ? (
        <p className="text-[12px] font-medium text-[#B91C1C]" role="alert">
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
      className="pointer-events-none fixed inset-x-4 bottom-20 z-50 flex flex-col gap-2 md:inset-x-auto md:right-5 md:bottom-5 md:w-[380px]"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const borderTone =
          t.tone === "brand"
            ? "border-[#0F766E]/30 bg-white"
            : t.tone === "danger"
              ? "border-[#B91C1C]/30 bg-[#FEF2F2]"
              : t.tone === "warning"
                ? "border-[#B45309]/30 bg-[#FFFBEB]"
                : "border-[#E7E5E0] bg-white";
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start justify-between gap-3 rounded-2xl border p-3.5 shadow-sm ${borderTone}`}
          >
            <div className="min-w-0 space-y-1">
              <p className="text-[14px] font-semibold text-[#141413]">{t.title}</p>
              {t.description ? (
                <p className="text-[12px] leading-4 text-[#57534E]">{t.description}</p>
              ) : null}
              {t.signature && t.network ? (
                <a
                  href={solscanTxUrl(t.signature, t.network)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[12px] font-medium text-[#0F766E] underline underline-offset-2"
                >
                  Check on Solscan
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#57534E] hover:bg-[#F3F2EE]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
