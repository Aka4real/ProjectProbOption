"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Home,
  MessagesSquare,
  Moon,
  Search,
  Sun,
  User,
  Wallet,
} from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { useTheme } from "../../features/theme/ThemeContext";
import { formatUsdc, truncatePubkey } from "../../lib/format";

const DESKTOP_NAV_ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/markets", label: "Markets", icon: BarChart3 },
  { href: "/trade", label: "Trade", icon: ArrowLeftRight },
  { href: "/rooms", label: "Rooms", icon: MessagesSquare },
  { href: "/earn", label: "Earn", icon: Activity },
  { href: "/portfolio", label: "Assets", icon: Wallet },
];

export function TopHeader() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const {
    network,
    setNetwork,
    activePubkey,
    activeWalletKind,
    balances,
    markets,
    positions,
    perpPositions,
    setWalletModalOpen,
    openMarketSelector,
  } = useApp();

  const totalOpenPositions = positions.length + perpPositions.length;

  return (
    <header className="sticky top-0 z-30 border-b border-border/70 bg-canvas/88 backdrop-blur-xl">
      <div className="mx-auto flex h-[58px] max-w-7xl items-center justify-between gap-2.5 px-3.5 sm:px-4 md:h-[64px] md:px-6 lg:px-8">
        {/* MOBILE HEADER: Clean Brand Mark + Full Pill Search + Theme + Wallet */}
        <div className="flex w-full items-center gap-2 md:hidden">
          <Link
            href="/"
            aria-label="ProbOption Home"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-ink transition-colors hover:border-border-strong"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent text-white">
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M4 18h6l5-12h5" />
                <circle cx="15" cy="6" r="1.7" fill="#D8CBB3" stroke="none" />
              </svg>
            </span>
          </Link>

          <button
            type="button"
            id="mobile-global-search-btn"
            onClick={() => openMarketSelector("browse")}
            className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full border border-border bg-surface/95 px-3.5 text-left text-[13px] text-ink-muted transition-colors hover:border-border-strong hover:text-ink-secondary"
          >
            <Search className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            <span className="truncate">Search markets, BTC, Kalshi…</span>
          </button>

          <button
            type="button"
            id="mobile-theme-toggle-button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            id="mobile-header-wallet-button"
            onClick={() => setWalletModalOpen(true)}
            aria-label={activePubkey ? "Manage wallet" : "Connect wallet"}
            className={`relative inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full transition-all ${
              activePubkey
                ? "border border-border bg-surface px-2.5 text-[12px] font-semibold text-ink"
                : "w-9 border border-accent-border bg-accent-soft text-accent-text"
            }`}
          >
            {activePubkey ? (
              <>
                <span className="h-2 w-2 rounded-full bg-call" />
                <span className="font-mono text-[11.5px] font-semibold tabular-nums">
                  {balances ? formatUsdc(balances.usdc, 0) : "Demo"}
                </span>
              </>
            ) : (
              <User className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* DESKTOP HEADER: Brand + Primary Pill Nav (incl. Rooms) + Search + Network + Theme + Wallet */}
        <div className="hidden min-w-0 items-center gap-5 md:flex">
          <Link
            href="/"
            className="group flex shrink-0 items-center gap-2.5 text-[17px] font-bold tracking-[-0.025em] text-ink"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent text-white shadow-[0_6px_16px_-4px_rgba(47,107,255,0.65)] transition-transform group-hover:scale-[1.04]">
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M4 18h6l5-12h5" />
                <circle cx="15" cy="6" r="1.7" fill="#D8CBB3" stroke="none" />
              </svg>
            </span>
            <span className="tracking-[-0.03em]">ProbOption</span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-1 rounded-full border border-border bg-surface/90 p-1"
          >
            {DESKTOP_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : item.href === "/trade"
                    ? pathname === "/trade" || pathname === "/perps"
                    : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`relative inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold transition-all ${
                    active
                      ? "bg-surface-elevated text-ink shadow-2xs"
                      : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${active ? "text-accent-text" : "text-ink-muted"}`}
                  />
                  <span>{item.label}</span>
                  {item.href === "/portfolio" && totalOpenPositions > 0 ? (
                    <span className="rounded-full bg-accent-soft px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-accent-text">
                      {totalOpenPositions}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="hidden shrink-0 items-center gap-2 md:flex">
          <button
            type="button"
            onClick={() => openMarketSelector("browse")}
            className="hidden min-h-[36px] items-center gap-2 rounded-full border border-border bg-surface px-3 text-[12px] font-medium text-ink-secondary transition-colors hover:border-border-strong hover:text-ink xl:inline-flex"
            title="Search or Add Markets (⌘K)"
          >
            <Search className="h-3.5 w-3.5 text-ink-muted" />
            <span>Search {markets.length} pools</span>
            <kbd className="rounded-md border border-border bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-muted">
              ⌘K
            </kbd>
          </button>

          {/* Network Switcher */}
          <div
            className="inline-flex shrink-0 rounded-full border border-border bg-surface p-0.5"
            role="group"
            aria-label="Network selector"
          >
            <button
              type="button"
              onClick={() => setNetwork("devnet")}
              className={`min-h-[30px] whitespace-nowrap rounded-full px-3 text-[12px] font-semibold transition-all ${
                network === "devnet"
                  ? "bg-surface-elevated text-ink shadow-2xs"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Testnet
            </button>
            <button
              type="button"
              onClick={() => setNetwork("mainnet")}
              className={`min-h-[30px] whitespace-nowrap rounded-full px-3 text-[12px] font-semibold transition-all ${
                network === "mainnet"
                  ? "bg-surface-elevated text-accent-text shadow-2xs"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Mainnet
            </button>
          </div>

          {/* Light / Dark Mode Switcher */}
          <button
            type="button"
            id="theme-toggle-button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Switch to Light Mode (Sand)" : "Switch to Dark Mode (Obsidian)"}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {/* Wallet Button */}
          <button
            type="button"
            id="header-wallet-button"
            onClick={() => setWalletModalOpen(true)}
            className={`inline-flex min-h-[36px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[13px] font-semibold transition-all ${
              activePubkey
                ? "border border-border bg-surface-elevated text-ink hover:border-accent"
                : "btn-electric"
            }`}
          >
            <Wallet className="h-3.5 w-3.5 shrink-0" />
            {activePubkey ? (
              <span className="flex items-center gap-1.5 font-mono text-[12px] tabular-nums">
                <span className="font-semibold text-accent-text">
                  {balances ? formatUsdc(balances.usdc) : "--"}
                </span>
                <span className="text-ink-muted">·</span>
                <span>
                  {activeWalletKind === "burner"
                    ? "Demo"
                    : truncatePubkey(activePubkey.toBase58(), 3)}
                </span>
              </span>
            ) : (
              <span>Connect</span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
