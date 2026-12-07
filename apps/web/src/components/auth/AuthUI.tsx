"use client";

import Link from "next/link";
import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { AlertCircle, Check, CheckCircle2, Eye, EyeOff, Loader2, Wallet } from "lucide-react";
import { BrandMark } from "../brand/BrandMark";
import { GaussianContourArt } from "../ui/MarketVisuals";
import { checkPassword } from "../../lib/auth/account";

export const INPUT_CLS =
  "h-11 w-full rounded-xl border border-border bg-surface-elevated px-3.5 text-[14px] text-ink outline-none transition-colors placeholder:text-ink-muted hover:border-border-strong focus:border-accent focus:ring-2 focus:ring-[var(--color-accent-soft)] disabled:opacity-60";

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="grid min-h-[100dvh] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <BrandMark />
          <Link href="/markets" className="text-[13px] font-semibold text-ink-secondary hover:text-ink">
            Browse markets →
          </Link>
        </div>
        <main className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center py-10">
          <h1 className="font-serif text-[38px] leading-[1.05] tracking-[-0.02em] text-ink">{title}</h1>
          {subtitle ? <p className="mt-3 text-[14.5px] leading-6 text-ink-secondary">{subtitle}</p> : null}
          <div className="mt-8">{children}</div>
          {footer ? <div className="mt-8 text-center text-[13.5px] text-ink-secondary">{footer}</div> : null}
        </main>
        <p className="text-center text-[11.5px] leading-5 text-ink-muted lg:text-left">
          Trading involves risk. You can lose your entire premium or margin.
        </p>
      </div>

      <aside className="relative hidden overflow-hidden border-l border-border bg-surface-sand/60 lg:block">
        <GaussianContourArt className="absolute -right-16 -top-10 h-[130%] w-[130%] text-accent" />
        <div className="relative flex h-full flex-col justify-end p-14">
          <div className="editorial-card max-w-md rounded-3xl p-6">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">Protected bet</p>
            <p className="mt-2 text-[17px] font-semibold leading-snug tracking-[-0.01em] text-ink">
              Back YES at 62¢ with a 50¢ floor and a 1¢ premium.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3 text-[12px]">
              <div className="rounded-2xl bg-call-soft p-3">
                <p className="font-mono text-[20px] font-semibold tabular-nums text-call">+$60</p>
                <p className="mt-0.5 text-ink-secondary">if YES resolves</p>
              </div>
              <div className="rounded-2xl bg-put-soft p-3">
                <p className="font-mono text-[20px] font-semibold tabular-nums text-put">−$21</p>
                <p className="mt-0.5 text-ink-secondary">worst case, defined upfront</p>
              </div>
            </div>
            <p className="mt-4 text-[11.5px] text-ink-muted">Illustrative on a $100 stake. Not a live quote.</p>
          </div>
          <p className="mt-8 max-w-md font-serif text-[26px] leading-tight tracking-[-0.01em] text-ink">
            Trade the odds, not the noise — with every payout backed on-chain.
          </p>
        </div>
      </aside>
    </div>
  );
}

export function TextField({
  label,
  error,
  hint,
  right,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string | null; hint?: string; right?: ReactNode }) {
  const id = useId();
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <label htmlFor={id} className="text-[12.5px] font-semibold text-ink">
          {label}
        </label>
        {right}
      </div>
      <input
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
        className={`${INPUT_CLS} ${error ? "border-put focus:border-put" : ""}`}
        {...props}
      />
      {error ? (
        <p id={`${id}-err`} className="mt-1.5 text-[12px] text-put">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-[12px] text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function PasswordField({
  label = "Password",
  value,
  onChange,
  showRules = false,
  autoComplete,
  right,
  error,
}: {
  label?: string;
  value: string;
  onChange: (v: string) => void;
  showRules?: boolean;
  autoComplete: string;
  right?: ReactNode;
  error?: string | null;
}) {
  const [shown, setShown] = useState(false);
  const check = checkPassword(value);
  const id = useId();
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <label htmlFor={id} className="text-[12.5px] font-semibold text-ink">
          {label}
        </label>
        {right}
      </div>
      <div className="relative">
        <input
          id={id}
          type={shown ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          aria-invalid={Boolean(error)}
          className={`${INPUT_CLS} pr-11 ${error ? "border-put" : ""}`}
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={shown ? "Hide password" : "Show password"}
          className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:text-ink"
        >
          {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {error ? <p className="mt-1.5 text-[12px] text-put">{error}</p> : null}
      {showRules && value.length > 0 ? (
        <div className="mt-2.5">
          <div className="flex gap-1" aria-hidden="true">
            {[1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className={`h-1 flex-1 rounded-full transition-colors ${
                  check.score >= i ? (check.score === 4 ? "bg-call" : "bg-accent") : "bg-surface-muted"
                }`}
              />
            ))}
          </div>
          <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
            {check.rules.map((r) => (
              <li key={r.label} className={`flex items-center gap-1.5 text-[11.5px] ${r.met ? "text-call" : "text-ink-muted"}`}>
                <Check className={`h-3 w-3 ${r.met ? "opacity-100" : "opacity-30"}`} />
                {r.label}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function PrimaryButton({
  loading,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className={`btn-electric inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[14px] font-semibold disabled:cursor-not-allowed disabled:opacity-55 ${props.className ?? ""}`}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {children}
    </button>
  );
}

const SECONDARY_BTN =
  "inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-border bg-surface-elevated text-[14px] font-semibold text-ink transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-60";

export function GoogleButton({ onClick, loading }: { onClick: () => void; loading?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={loading} className={SECONDARY_BTN}>
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden="true">
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z" />
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z" />
          <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z" />
          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z" />
        </svg>
      )}
      Continue with Google
    </button>
  );
}

export function WalletAuthButton({ onClick, loading, label = "Continue with Solana wallet" }: { onClick: () => void; loading?: boolean; label?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={loading} className={SECONDARY_BTN}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wallet className="h-[18px] w-[18px] text-accent-text" />}
      {label}
    </button>
  );
}

export function OrDivider({ children = "or" }: { children?: ReactNode }) {
  return (
    <div className="my-5 flex items-center gap-3 text-[11.5px] font-medium uppercase tracking-[0.08em] text-ink-muted">
      <span className="h-px flex-1 bg-border" />
      {children}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

export function FormAlert({ tone = "error", children }: { tone?: "error" | "success" | "info"; children: ReactNode }) {
  const cls =
    tone === "error"
      ? "border-put-border bg-put-soft text-put"
      : tone === "success"
        ? "border-call-border bg-call-soft text-call"
        : "border-accent-border bg-accent-soft text-accent-text";
  const Icon = tone === "success" ? CheckCircle2 : AlertCircle;
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex items-start gap-2 rounded-xl border px-3.5 py-3 text-[13px] leading-5 ${cls}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

export function NotConfiguredNotice() {
  return (
    <FormAlert tone="info">
      Accounts aren&apos;t configured on this deployment yet (missing Supabase environment variables). You can still browse
      markets and connect a wallet.
    </FormAlert>
  );
}
