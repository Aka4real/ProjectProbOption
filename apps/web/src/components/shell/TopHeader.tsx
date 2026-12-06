"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Briefcase,
  Flame,
  MessagesSquare,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { useTheme } from "../../features/theme/ThemeContext";
import { formatUsdc, truncatePubkey } from "../../lib/format";
import { Badge } from "../ui/Primitives";

const NAV_ITEMS = [
  { href: "/", label: "Trade", icon: TrendingUp },
  { href: "/perps", label: "Perps", icon: Flame },
  { href: "/earn", label: "Earn", icon: Activity },
  { href: "/rooms", label: "Rooms", icon: MessagesSquare },
  { href: "/proof", label: "Reserves", icon: ShieldCheck },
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
    setPositionsOpen,
    setWalletModalOpen,
    openMarketSelector,
  } = useApp();

  const totalOpenPositions = positions.length + perpPositions.length;

  return (
    <header className="sticky top-0 z-30 h-[56px] border-b border-border/80 bg-surface/92 backdrop-blur-md md:h-[64px]">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-2 px-3.5 sm:px-4 md:px-6 lg:px-8">
        {/* Left: Brand Mark + Primary Nav */}
        <div className="flex min-w-0 items-center gap-3 sm:gap-5">
          <Link
            href="/"
            className="group flex shrink-0 items-center gap-2 text-[15px] font-bold tracking-[-0.025em] text-ink sm:gap-2.5 sm:text-[17px]"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-accent text-white shadow-[0_4px_14px_-4px_rgba(47,107,255,0.65)] transition-transform group-hover:scale-[1.04] sm:h-8 sm:w-8">
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5 sm:h-4 sm:w-4"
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
            className="editorial-well hidden items-center gap-0.5 rounded-xl border border-border p-1 md:flex"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-all ${
                    active
                      ? "bg-surface-elevated text-ink shadow-2xs"
                      : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${active ? "text-accent-text" : "text-ink-muted"}`}
                  />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Right: Markets, Network, Mobile Reserves, Theme, Positions, Wallet */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => openMarketSelector("browse")}
            className="hidden min-h-[38px] items-center gap-2 rounded-full border border-border bg-surface-muted/80 px-3 text-[12px] font-medium text-ink-secondary transition-colors hover:border-border-strong hover:bg-surface-elevated hover:text-ink xl:inline-flex"
            title="Browse or Add Markets (⌘K)"
          >
            <Search className="h-3.5 w-3.5 text-ink-muted" />
            <span>Markets ({markets.length})</span>
            <kbd className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-muted">
              ⌘K
            </kbd>
          </button>

          {/* Network Switcher */}
          <div
            className="inline-flex shrink-0 rounded-full border border-border/80 bg-surface-muted/75 p-0.5"
            role="group"
            aria-label="Network selector"
          >
            <button
              type="button"
              onClick={() => setNetwork("devnet")}
              className={`min-h-[28px] whitespace-nowrap rounded-full px-2 text-[11px] font-semibold transition-all sm:min-h-[32px] sm:px-3 sm:text-[12px] ${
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
              className={`min-h-[28px] whitespace-nowrap rounded-full px-2 text-[11px] font-semibold transition-all sm:min-h-[32px] sm:px-3 sm:text-[12px] ${
                network === "mainnet"
                  ? "bg-surface-elevated text-accent-text shadow-2xs"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Mainnet
            </button>
          </div>

          {/* Mobile Reserves Shortcut (since Mobile +1 pill elevates Rooms) */}
          <Link
            href="/proof"
            aria-label="Reserves & Security"
            title="Reserves & Security"
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors md:hidden ${
              pathname === "/proof"
                ? "bg-accent-soft text-accent-text"
                : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
          </Link>

          {/* Light / Dark Mode Switcher */}
          <button
            type="button"
            id="theme-toggle-button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Switch to Light Mode (Sand)" : "Switch to Dark Mode (Charcoal)"}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink sm:h-9 sm:w-9"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>

          {/* Desktop Positions Trigger */}
          <button
            type="button"
            onClick={() => setPositionsOpen(true)}
            className="hidden min-h-[38px] items-center gap-1.5 rounded-full border border-border bg-surface-elevated px-3.5 text-[13px] font-semibold text-ink transition-colors hover:border-border-strong md:inline-flex"
          >
            <Briefcase className="h-4 w-4 text-ink-secondary" />
            <span>Positions</span>
            <Badge tone={totalOpenPositions > 0 ? "brand" : "muted"} className="font-mono tabular-nums">
              {totalOpenPositions}
            </Badge>
          </button>

          {/* Wallet Button */}
          <button
            type="button"
            id="header-wallet-button"
            onClick={() => setWalletModalOpen(true)}
            className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[12px] font-semibold transition-all sm:min-h-[38px] sm:gap-2 sm:px-4 sm:text-[13px] ${
              activePubkey
                ? "border border-border bg-surface-elevated text-ink hover:border-accent"
                : "btn-electric"
            }`}
          >
            <Wallet className="hidden h-3.5 w-3.5 shrink-0 min-[420px]:block sm:h-4 sm:w-4" />
            {activePubkey ? (
              <span className="flex items-center gap-1.5 font-mono text-[12px] tabular-nums">
                <span className="hidden font-semibold text-accent-text sm:inline">
                  {balances ? formatUsdc(balances.usdc) : "--"}
                </span>
                <span className="hidden text-ink-muted sm:inline">·</span>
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
