"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CircleHelp, LogOut, Route, UserRound, Wallet } from "lucide-react";
import { useAccount } from "../../features/account/AccountContext";
import { useApp } from "../../features/capabilities/AppContext";

function initials(name: string | null, email: string | null): string {
  const src = (name || email || "?").trim();
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

/** Desktop header: help (replay tour) + login/signup or account dropdown. */
export function AccountMenu() {
  const { configured, loading, user, profile, signOut, startTour } = useAccount();
  const { setWalletModalOpen } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={startTour}
        title="Take the app tour"
        aria-label="Take the app tour"
        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface text-ink-muted transition-colors hover:border-border-strong hover:text-ink"
      >
        <CircleHelp className="h-4 w-4" />
      </button>

      {!configured || loading ? null : !user ? (
        <>
          <Link href="/login" className="hidden h-9 items-center rounded-full px-3 text-[13px] font-semibold text-ink-secondary transition-colors hover:text-ink xl:inline-flex">
            Log in
          </Link>
          <Link href="/signup" className="inline-flex h-9 items-center rounded-full border border-border bg-surface px-3.5 text-[13px] font-semibold text-ink transition-colors hover:border-border-strong">
            Sign up
          </Link>
        </>
      ) : (
        <div ref={ref} className="relative">
          <button
            type="button"
            id="header-account-button"
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-contrast text-[12px] font-bold text-contrast-ink"
          >
            {initials(profile?.displayName ?? profile?.handle ?? null, user.email ?? null)}
          </button>
          {open ? (
            <div role="menu" className="absolute right-0 top-11 z-40 w-64 rounded-2xl border border-border-strong bg-surface-elevated p-1.5 shadow-[var(--shadow-sheet)]">
              <div className="border-b border-border px-3 pb-2.5 pt-2">
                <p className="truncate text-[13.5px] font-semibold">{profile?.displayName || (profile?.handle ? `@${profile.handle}` : "Your account")}</p>
                <p className="truncate text-[12px] text-ink-muted">{user.email}</p>
              </div>
              {profile && !profile.onboardingCompleted ? (
                <MenuLink href="/onboarding" onClick={() => setOpen(false)} icon={<UserRound className="h-4 w-4" />}>Finish account setup</MenuLink>
              ) : null}
              <MenuButton icon={<Wallet className="h-4 w-4" />} onClick={() => { setOpen(false); setWalletModalOpen(true); }}>Saved wallets</MenuButton>
              <MenuButton icon={<Route className="h-4 w-4" />} onClick={() => { setOpen(false); startTour(); }}>Replay app tour</MenuButton>
              <MenuButton icon={<LogOut className="h-4 w-4" />} onClick={() => { setOpen(false); void signOut(); }}>Log out</MenuButton>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

const ITEM = "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink";

function MenuLink({ href, icon, children, onClick }: { href: string; icon: React.ReactNode; children: React.ReactNode; onClick: () => void }) {
  return (
    <Link href={href} role="menuitem" onClick={onClick} className={ITEM}>
      {icon}
      {children}
    </Link>
  );
}

function MenuButton({ icon, children, onClick }: { icon: React.ReactNode; children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className={ITEM}>
      {icon}
      {children}
    </button>
  );
}

/** Mobile/side drawer account block. */
export function AccountPanel({ onNavigate }: { onNavigate: () => void }) {
  const { configured, loading, user, profile, signOut, startTour } = useAccount();
  const { setWalletModalOpen } = useApp();
  if (!configured || loading) return null;

  return (
    <section aria-label="Account" className="rounded-2xl border border-border bg-surface p-3.5">
      {user ? (
        <>
          <p className="truncate text-[13.5px] font-semibold">{profile?.displayName || (profile?.handle ? `@${profile.handle}` : "Your account")}</p>
          <p className="truncate text-[12px] text-ink-muted">{user.email}</p>
          {profile && !profile.onboardingCompleted ? (
            <Link href="/onboarding" onClick={onNavigate} className="mt-3 flex h-9 items-center justify-center rounded-xl bg-accent-soft text-[13px] font-semibold text-accent-text">
              Finish account setup
            </Link>
          ) : null}
          <button
            type="button"
            onClick={() => {
              onNavigate();
              setWalletModalOpen(true);
            }}
            className="mt-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-border text-[12.5px] font-semibold text-ink hover:border-border-strong"
          >
            <Wallet className="h-3.5 w-3.5 text-accent-text" />
            Saved wallets
          </button>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => { onNavigate(); startTour(); }} className="h-9 rounded-xl border border-border text-[12.5px] font-semibold text-ink-secondary hover:text-ink">App tour</button>
            <button type="button" onClick={() => { onNavigate(); void signOut(); }} className="h-9 rounded-xl border border-border text-[12.5px] font-semibold text-ink-secondary hover:text-ink">Log out</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-[13px] font-semibold">Join ProbOption</p>
          <p className="mt-0.5 text-[12px] text-ink-muted">Save your profile and post in Market Rooms.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Link href="/login" onClick={onNavigate} className="flex h-9 items-center justify-center rounded-xl border border-border text-[13px] font-semibold text-ink hover:border-border-strong">Log in</Link>
            <Link href="/signup" onClick={onNavigate} className="btn-electric flex h-9 items-center justify-center rounded-xl text-[13px] font-semibold">Sign up</Link>
          </div>
          <button type="button" onClick={() => { onNavigate(); startTour(); }} className="mt-2 h-8 w-full text-[12.5px] font-semibold text-ink-secondary hover:text-ink">Take the app tour</button>
        </>
      )}
    </section>
  );
}
