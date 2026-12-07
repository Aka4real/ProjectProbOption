"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  Check,
  Flame,
  Globe,
  Home,
  Layers,
  LogOut,
  MessagesSquare,
  Monitor,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sun,
  TrendingUp,
  Vault,
  Wallet,
  X,
} from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { AccountPanel } from "./AccountMenu";
import {
  type AccentTone,
  type DarkSurfaceMode,
  type ThemePreference,
  useTheme,
} from "../../features/theme/ThemeContext";
import { formatUsdc, truncatePubkey } from "../../lib/format";

const ACCENT_SWATCHES: Array<{ id: AccentTone; label: string; color: string }> = [
  { id: "blue", label: "Electric Blue", color: "#2F6BFF" },
  { id: "emerald", label: "Signal Emerald", color: "#16B981" },
  { id: "amber", label: "Warm Amber", color: "#D99B26" },
  { id: "crimson", label: "Crimson Flare", color: "#E5484D" },
];

export function SideNavDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    theme,
    preference,
    surface,
    accent,
    setPreference,
    setSurface,
    setAccent,
  } = useTheme();
  const {
    network,
    setNetwork,
    activePubkey,
    activeWalletKind,
    balances,
    markets,
    kalshiMarkets,
    positions,
    perpPositions,
    refreshAll,
    openMarketSelector,
    setWalletModalOpen,
    disconnectActiveWallet,
  } = useApp();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const totalOpenPositions = positions.length + perpPositions.length;

  const appearanceLabel =
    preference === "auto"
      ? `AUTO · ${theme.toUpperCase()}`
      : preference.toUpperCase();

  const navItems: Array<{
    id: string;
    href?: string;
    label: string;
    icon: typeof Home;
    badge?: string;
    badgeTone?: "muted" | "accent" | "call";
    activeMatch?: boolean;
    onClick?: () => void;
  }> = [
    {
      id: "drawer-home",
      href: "/home",
      label: "Overview & Live",
      icon: Home,
      activeMatch: pathname === "/home",
    },
    {
      id: "drawer-markets",
      href: "/markets",
      label: "Live Markets",
      icon: BarChart3,
      badge: String(markets.length),
      badgeTone: "muted",
      activeMatch: pathname === "/markets",
    },
    {
      id: "drawer-protected",
      href: "/trade?mode=protected-bet",
      label: "Protected Bets",
      icon: ShieldCheck,
      badge: "FLOOR",
      badgeTone: "accent",
      activeMatch: pathname === "/trade",
    },
    {
      id: "drawer-options",
      href: "/trade?mode=options",
      label: "10x Options",
      icon: TrendingUp,
      badge: "10x",
      badgeTone: "call",
    },
    {
      id: "drawer-perps",
      href: "/perps",
      label: "Event Perps",
      icon: Flame,
      badge: "PERPS",
      badgeTone: "muted",
      activeMatch: pathname === "/perps",
    },
    {
      id: "drawer-rooms",
      href: "/rooms",
      label: "Market Rooms",
      icon: MessagesSquare,
      badge: "LIVE",
      badgeTone: "call",
      activeMatch: pathname === "/rooms" || pathname.startsWith("/rooms/"),
    },
    {
      id: "drawer-kalshi",
      href: "/markets?venue=kalshi",
      label: "Kalshi Live Feed",
      icon: Globe,
      badge: kalshiMarkets.length > 0 ? String(kalshiMarkets.length) : undefined,
      badgeTone: "muted",
    },
    {
      id: "drawer-earn",
      href: "/earn",
      label: "Earn & LP Pools",
      icon: Layers,
      badge: "LP",
      badgeTone: "muted",
      activeMatch: pathname === "/earn",
    },
    {
      id: "drawer-vault",
      href: "/vault",
      label: "Vault & Risk Desk",
      icon: Vault,
      badge: totalOpenPositions > 0 ? String(totalOpenPositions) : undefined,
      badgeTone: "accent",
      activeMatch: pathname === "/vault" || pathname === "/portfolio",
    },
    {
      id: "drawer-reserves",
      href: "/proof",
      label: "Reserves & Solvency",
      icon: Activity,
      badge: "100%",
      badgeTone: "call",
      activeMatch: pathname === "/proof",
    },
    {
      id: "drawer-add-market",
      label: "Add / Import Pool",
      icon: Plus,
      onClick: () => {
        onClose();
        openMarketSelector("list");
      },
    },
  ];

  const badgeStyles = {
    muted: "border border-border bg-surface-elevated text-ink-secondary",
    accent: "border border-accent-border bg-accent-soft text-accent-text",
    call: "border border-call-border bg-call-soft text-call",
  };

  return (
    <div
      className="fixed inset-0 z-50 flex bg-overlay backdrop-blur-[5px]"
      role="dialog"
      aria-modal="true"
      aria-label="ProbOption Navigation & Appearance"
      onClick={onClose}
    >
      <aside
        className="flex h-[100dvh] w-[312px] max-w-[86vw] flex-col border-r border-border bg-canvas-subtle shadow-[var(--shadow-sheet)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Drawer Identity Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent text-white shadow-[var(--shadow-accent)]">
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
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-bold tracking-[0.04em] text-ink">
                PROBOPTION
              </p>
              <p className="truncate font-mono text-[11px] tabular-nums text-ink-muted">
                {activePubkey
                  ? `${activeWalletKind === "burner" ? "Demo" : truncatePubkey(activePubkey.toBase58(), 3)} · ${balances ? formatUsdc(balances.usdc) : "--"}`
                  : `${network === "mainnet" ? "Solana Mainnet" : "Solana Testnet"} · ${markets.length} pools`}
              </p>
            </div>
          </div>

          <button
            type="button"
            id="side-drawer-close-btn"
            onClick={onClose}
            aria-label="Close navigation drawer"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body: Navigation + Appearance Controls */}
        <div className="flex-1 space-y-5 overflow-y-auto px-3 py-3.5">
          <AccountPanel onNavigate={onClose} />
          {/* Primary & Strategy Navigation */}
          <nav aria-label="All tools and views" className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = Boolean(item.activeMatch);
              const rowClass = `flex w-full items-center justify-between gap-2.5 rounded-2xl px-3 py-2.5 text-[13.5px] font-semibold transition-all ${
                isActive
                  ? "bg-contrast text-contrast-ink shadow-2xs"
                  : "text-ink-secondary hover:bg-surface hover:text-ink"
              }`;

              const inner = (
                <>
                  <span className="flex min-w-0 items-center gap-3">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? "text-contrast-ink" : "text-ink-muted"
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge ? (
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                        isActive
                          ? "bg-contrast-ink/15 text-contrast-ink"
                          : badgeStyles[item.badgeTone ?? "muted"]
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </>
              );

              if (item.onClick) {
                return (
                  <button
                    key={item.id}
                    id={item.id}
                    type="button"
                    onClick={item.onClick}
                    className={rowClass}
                  >
                    {inner}
                  </button>
                );
              }

              return (
                <Link
                  key={item.id}
                  id={item.id}
                  href={item.href!}
                  onClick={onClose}
                  className={rowClass}
                >
                  {inner}
                </Link>
              );
            })}
          </nav>

          {/* APPEARANCE PANEL (Auto / Light / Dark + Graphite / OLED Black + Accent Swatches) */}
          <section
            aria-label="Appearance settings"
            className="space-y-3 rounded-2xl border border-border bg-surface p-3.5"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-bold tracking-[0.06em] text-ink-muted">
                <Palette className="h-3.5 w-3.5 text-accent-text" />
                APPEARANCE
              </span>
              <span className="font-mono text-[10.5px] font-semibold tracking-[0.04em] text-ink-secondary">
                {appearanceLabel}
              </span>
            </div>

            {/* 3-Way Auto / Light / Dark Segmented Control */}
            <div
              className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-surface-muted p-1"
              role="group"
              aria-label="Color theme mode"
            >
              {(
                [
                  { id: "auto", label: "Auto", icon: Monitor },
                  { id: "light", label: "Light", icon: Sun },
                  { id: "dark", label: "Dark", icon: Moon },
                ] as Array<{ id: ThemePreference; label: string; icon: typeof Sun }>
              ).map((opt) => {
                const Icon = opt.icon;
                const active = preference === opt.id;
                return (
                  <button
                    key={opt.id}
                    id={`appearance-mode-${opt.id}`}
                    type="button"
                    onClick={() => setPreference(opt.id)}
                    className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg text-[12px] font-semibold transition-all ${
                      active
                        ? "bg-contrast text-contrast-ink shadow-2xs"
                        : "text-ink-secondary hover:text-ink"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Dark Surface Toggle: Graphite vs OLED Black */}
            {theme === "dark" ? (
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-semibold tracking-[0.05em] text-ink-muted">
                  SURFACE
                </span>
                <div
                  className="grid flex-1 grid-cols-2 gap-1 rounded-xl border border-border bg-surface-muted p-1"
                  role="group"
                  aria-label="Dark surface tone"
                >
                  {(
                    [
                      { id: "graphite", label: "Graphite" },
                      { id: "oled", label: "OLED Black" },
                    ] as Array<{ id: DarkSurfaceMode; label: string }>
                  ).map((s) => (
                    <button
                      key={s.id}
                      id={`appearance-surface-${s.id}`}
                      type="button"
                      onClick={() => setSurface(s.id)}
                      className={`h-7 rounded-lg text-[11.5px] font-semibold transition-all ${
                        surface === s.id
                          ? "bg-contrast text-contrast-ink shadow-2xs"
                          : "text-ink-secondary hover:text-ink"
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Accent Swatches */}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="font-mono text-[10.5px] font-semibold tracking-[0.05em] text-ink-muted">
                ACCENT
              </span>
              <div className="flex items-center gap-2">
                {ACCENT_SWATCHES.map((sw) => {
                  const active = accent === sw.id;
                  return (
                    <button
                      key={sw.id}
                      id={`appearance-accent-${sw.id}`}
                      type="button"
                      aria-label={`Set accent color to ${sw.label}`}
                      title={sw.label}
                      onClick={() => setAccent(sw.id)}
                      className={`flex h-7 w-7 items-center justify-center rounded-full transition-transform active:scale-90 ${
                        active ? "ring-2 ring-ink ring-offset-2 ring-offset-surface" : ""
                      }`}
                      style={{ backgroundColor: sw.color }}
                    >
                      {active ? <Check className="h-3.5 w-3.5 text-white" strokeWidth={3} /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        {/* Footer: Active Cluster Status + Cluster Switch + Wallet Controls */}
        <div className="space-y-2.5 border-t border-border bg-surface/60 p-3.5 pb-[calc(0.9rem+env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between rounded-xl border border-border bg-surface-muted/80 px-3 py-2.5">
            <div>
              <p className="font-mono text-[10px] font-semibold tracking-[0.05em] text-ink-muted">
                ACTIVE CLUSTER
              </p>
              <p className="mt-0.5 text-[12.5px] font-bold text-ink">
                {network === "mainnet" ? "Solana Mainnet" : "Solana Testnet"}
              </p>
            </div>
            <span className="font-mono text-[11px] font-semibold text-call">100% Backed</span>
          </div>

          <button
            type="button"
            id="drawer-switch-network-btn"
            onClick={() => {
              setNetwork(network === "devnet" ? "mainnet" : "devnet");
            }}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-accent-border bg-accent-soft text-[12.5px] font-semibold text-accent-text transition-colors hover:bg-accent hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Switch to {network === "devnet" ? "Solana Mainnet" : "Solana Testnet"}
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                if (activePubkey) {
                  router.push("/vault");
                } else {
                  setWalletModalOpen(true);
                }
              }}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface text-[12px] font-semibold text-ink transition-colors hover:border-border-strong"
            >
              <Wallet className="h-3.5 w-3.5 text-ink-secondary" />
              {activePubkey ? "Open Vault" : "Connect"}
            </button>

            {activePubkey ? (
              <button
                type="button"
                onClick={() => {
                  void disconnectActiveWallet();
                  onClose();
                }}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-put-border bg-put-soft text-[12px] font-semibold text-put transition-colors hover:bg-put hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                Disconnect
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  void refreshAll();
                  onClose();
                }}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface text-[12px] font-semibold text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync Pools
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
