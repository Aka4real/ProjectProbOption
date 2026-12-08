"use client";

import { useEffect, useMemo, useState } from "react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { useWallet, type Wallet as AdapterWallet } from "@solana/wallet-adapter-react";
import {
  Check,
  Copy,
  ExternalLink,
  Flame,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Wallet,
} from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { formatUsdc, truncatePubkey } from "../../lib/format";
import { Badge, BottomSheet } from "../ui/Primitives";
import { SavedNetworkWallets } from "./SavedNetworkWallets";

function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function getMobileWalletDeepLink(walletName: string): string | null {
  if (typeof window === "undefined") return null;
  const href = encodeURIComponent(window.location.href);
  const origin = encodeURIComponent(window.location.origin);
  const lower = walletName.toLowerCase();
  if (lower.includes("solflare")) {
    return `https://solflare.com/ul/v1/browse/${href}?ref=${origin}`;
  }
  if (lower.includes("phantom")) {
    return `https://phantom.app/ul/browse/${href}?ref=${origin}`;
  }
  if (lower.includes("backpack")) {
    return `https://backpack.app`;
  }
  return null;
}

export function WalletConnectSheet() {
  const {
    network,
    capabilities,
    walletModalOpen,
    setWalletModalOpen,
    activePubkey,
    activeWalletKind,
    activeWalletName,
    balances,
    burnerStatus,
    burnerError,
    activateBurnerWallet,
    fundActiveWallet,
    resetBurnerWallet,
    disconnectActiveWallet,
    markWalletConnectIntent,
    saveNetworkWallet,
    pushToast,
  } = useApp();

  const { wallets, wallet, connected, connecting, select, connect } = useWallet();
  const [connectErr, setConnectErr] = useState<string | null>(null);
  const [pendingName, setPendingName] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);

  const mobile = useMemo(() => isMobileBrowser(), []);

  useEffect(() => {
    if (connected && pendingName) {
      setPendingName(null);
      setConnectErr(null);
      setWalletModalOpen(false);
    }
  }, [connected, pendingName, setWalletModalOpen]);

  useEffect(() => {
    if (!pendingName || connected || connecting) return;
    if (wallet?.adapter.name !== pendingName) return;
    const ready =
      wallet.readyState === WalletReadyState.Installed ||
      wallet.readyState === WalletReadyState.Loadable;
    if (!ready) return;

    const timer = setTimeout(() => {
      if (!wallet.adapter.connected && !wallet.adapter.connecting) {
        void connect().catch((err) => {
          const msg = err instanceof Error ? err.message : "Connection rejected or timed out.";
          setConnectErr(msg);
          setPendingName(null);
        });
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [connect, connected, connecting, pendingName, wallet]);

  const orderedWallets = useMemo(() => {
    const seen = new Set<string>();
    const unique: AdapterWallet[] = [];
    for (const w of wallets) {
      if (seen.has(w.adapter.name)) continue;
      seen.add(w.adapter.name);
      unique.push(w);
    }

    const rank = (w: AdapterWallet) => {
      const n = w.adapter.name.toLowerCase();
      const ready =
        w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable;
      if (mobile && n.includes("mobile wallet adapter") && ready) return -1;
      if (n.includes("solflare")) return 0;
      if (n.includes("phantom")) return 1;
      if (n.includes("backpack")) return 2;
      if (ready) return 3;
      return 4;
    };

    return unique.sort((a, b) => rank(a) - rank(b));
  }, [mobile, wallets]);

  const handleWalletClick = async (w: AdapterWallet) => {
    setConnectErr(null);
    const ready =
      w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable;

    if (!ready) {
      const deepLink = mobile ? getMobileWalletDeepLink(w.adapter.name) : null;
      if (deepLink) {
        window.location.href = deepLink;
        return;
      }
      if (w.adapter.url) {
        window.open(w.adapter.url, "_blank", "noopener,noreferrer");
        pushToast({
          tone: "info",
          title: `Install ${w.adapter.name}`,
          description: `Opened ${w.adapter.name}. Refresh this page after installing the extension.`,
        });
        return;
      }
      setConnectErr(`${w.adapter.name} was not detected in this browser.`);
      return;
    }

    if (activeWalletKind === "burner") {
      await disconnectActiveWallet();
    }

    markWalletConnectIntent(w.adapter.name);

    if (connected && wallet?.adapter.name === w.adapter.name && wallet.adapter.publicKey) {
      try {
        await saveNetworkWallet(
          network,
          wallet.adapter.publicKey.toBase58(),
          w.adapter.name,
        );
        setWalletModalOpen(false);
      } catch (err) {
        setConnectErr(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    setPendingName(w.adapter.name);

    if (wallet?.adapter.name === w.adapter.name) {
      try {
        await connect();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setConnectErr(msg);
        setPendingName(null);
      }
      return;
    }

    select(w.adapter.name);
  };

  const handleCopyAddress = async () => {
    if (!activePubkey) return;
    try {
      await navigator.clipboard.writeText(activePubkey.toBase58());
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <BottomSheet
      open={walletModalOpen}
      onClose={() => {
        setPendingName(null);
        setConnectErr(null);
        setWalletModalOpen(false);
      }}
      title={activePubkey ? "Wallet & Network" : "Connect Wallet"}
      subtitle={
        capabilities.isDevnetSandbox
          ? "Testnet · Free play funds"
          : "Mainnet · $25 max per trade"
      }
    >
      <div className="space-y-4">
        {activePubkey ? (
          <div className="space-y-3 rounded-2xl border border-border bg-surface-muted p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-accent-text" />
                <span className="text-[14px] font-semibold text-ink">{activeWalletName}</span>
              </div>
              <Badge
                tone={
                  activeWalletKind === "burner"
                    ? "warning"
                    : activeWalletKind === "saved"
                      ? "muted"
                      : "brand"
                }
              >
                {activeWalletKind === "burner"
                  ? "PRACTICE WALLET"
                  : activeWalletKind === "saved"
                    ? "SAVED · VIEW-ONLY"
                    : "CONNECTED"}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[13px] tabular-nums text-ink-secondary">
                {truncatePubkey(activePubkey.toBase58(), 8)}
              </p>
              <button
                type="button"
                onClick={() => void handleCopyAddress()}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-border bg-surface-elevated px-2.5 text-[11px] font-medium text-ink-secondary hover:text-ink"
              >
                {copiedAddr ? <Check className="h-3.5 w-3.5 text-call" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedAddr ? "Copied" : "Copy"}
              </button>
            </div>
            {activeWalletKind === "saved" ? (
              <p className="rounded-xl border border-border bg-surface/80 px-3 py-2 text-[12px] leading-4 text-ink-secondary">
                Synced from your account. Connect a Solana wallet below when you&apos;re ready to
                sign a trade on this device.
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="rounded-xl border border-border bg-surface p-2.5">
                <p className="text-[11px] font-medium text-ink-muted">
                  {capabilities.isDevnetSandbox ? "Play Balance" : "USDC Balance"}
                </p>
                <p
                  className={`mt-0.5 font-mono text-[15px] font-semibold tabular-nums ${
                    capabilities.isDevnetSandbox && balances && balances.usdc < 1
                      ? "text-put"
                      : "text-ink"
                  }`}
                >
                  {balances ? formatUsdc(balances.usdc) : "--"}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface p-2.5">
                <p className="text-[11px] font-medium text-ink-muted">SOL (Network Fees)</p>
                <p
                  className={`mt-0.5 font-mono text-[15px] font-semibold tabular-nums ${
                    balances && balances.sol < 0.002 ? "text-put" : "text-ink"
                  }`}
                >
                  {balances ? `${balances.sol.toFixed(4)} SOL` : "--"}
                </p>
              </div>
            </div>
            {capabilities.isDevnetSandbox ? (
              <div className="space-y-2">
                <button
                  id="wallet-sheet-fund-devnet"
                  type="button"
                  disabled={burnerStatus === "funding"}
                  onClick={() => void fundActiveWallet()}
                  className="btn-electric flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px] font-semibold disabled:opacity-60"
                >
                  {burnerStatus === "funding"
                    ? "Adding play funds..."
                    : "Get $1,000 Play Funds"}
                </button>
                {burnerError ? (
                  <p className="rounded-xl border border-put-border bg-put-soft px-3 py-2 text-[12px] leading-4 text-put">
                    {burnerError}
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="flex gap-2">
              {capabilities.isDevnetSandbox && activeWalletKind === "burner" ? (
                <button
                  type="button"
                  onClick={resetBurnerWallet}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 text-[13px] font-medium text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
                >
                  <RotateCcw className="h-4 w-4" />
                  Reset Demo
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  void disconnectActiveWallet();
                  setWalletModalOpen(false);
                }}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-put-border bg-surface px-4 text-[14px] font-medium text-put transition-colors hover:bg-put-soft"
              >
                <LogOut className="h-4 w-4" />
                {activeWalletKind === "saved" ? "Remove Saved" : "Disconnect"}
              </button>
            </div>
          </div>
        ) : null}

        <SavedNetworkWallets onCloseSheet={() => setWalletModalOpen(false)} showSignInHint />

        {capabilities.isDevnetSandbox && activeWalletKind !== "burner" ? (
          <div className="space-y-2.5 rounded-2xl border border-notice-border bg-notice-bg p-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-ink">
                <Flame className="h-4 w-4 text-accent-text" />
                Instant Practice Wallet
              </span>
              <Badge tone="brand">TESTNET</Badge>
            </div>
            <p className="text-[12px] leading-4 text-ink-secondary">
              Creates a temporary browser wallet loaded with free play funds so you can try trading
              immediately.
            </p>
            <button
              id="wallet-activate-burner"
              type="button"
              disabled={burnerStatus === "funding"}
              onClick={() => void activateBurnerWallet()}
              className="btn-electric flex h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px] font-semibold disabled:opacity-60"
            >
              {burnerStatus === "funding"
                ? "Setting up practice wallet..."
                : activeWalletKind === "adapter"
                  ? "Switch to Practice Wallet"
                  : "Try with $1,000 Play Funds"}
            </button>
          </div>
        ) : null}

        {connectErr ? (
          <div className="rounded-xl border border-put-border bg-put-soft px-3.5 py-2.5 text-[12px] text-put">
            {connectErr}
          </div>
        ) : null}

        <div className="space-y-2">
          <p className="text-[12px] font-semibold uppercase tracking-[0.04em] text-ink-muted">
            Solana Wallets
          </p>
          {orderedWallets.map((w) => {
            const lower = w.adapter.name.toLowerCase();
            const isMwa = lower.includes("mobile wallet adapter");
            const isSolflare = lower.includes("solflare");
            const ready =
              w.readyState === WalletReadyState.Installed ||
              w.readyState === WalletReadyState.Loadable;
            const isDeepLinkMobile = !ready && mobile && Boolean(getMobileWalletDeepLink(w.adapter.name));
            const isBusyThis = pendingName === w.adapter.name && (connecting || !connected);

            return (
              <button
                key={w.adapter.name}
                id={`wallet-option-${lower.replace(/[^a-z0-9]+/g, "-")}`}
                type="button"
                disabled={Boolean(pendingName) && !isBusyThis}
                onClick={() => void handleWalletClick(w)}
                className="editorial-card editorial-card-interactive flex min-h-[54px] w-full items-center justify-between gap-2 rounded-xl px-4 py-2.5 text-left disabled:opacity-50"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {isMwa ? (
                    <Smartphone className="h-5 w-5 shrink-0 text-accent-text" />
                  ) : (
                    <ShieldCheck className="h-5 w-5 shrink-0 text-accent-text" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-semibold text-ink">
                      {isMwa ? "Mobile Wallet (Phantom / Solflare)" : w.adapter.name}
                    </p>
                    <p className="truncate text-[12px] text-ink-muted">
                      {isBusyThis
                        ? "Approve in wallet..."
                        : isMwa
                          ? "Connect installed Android wallet app"
                          : ready
                            ? "Detected · Tap to connect"
                            : isDeepLinkMobile
                              ? `Open inside ${w.adapter.name} mobile browser`
                              : "Install extension"}
                    </p>
                  </div>
                </div>
                <div className="shrink-0">
                  {isMwa ? (
                    <Badge tone="brand">Android</Badge>
                  ) : isSolflare ? (
                    <Badge tone="brand">Recommended</Badge>
                  ) : isDeepLinkMobile || !ready ? (
                    <ExternalLink className="h-4 w-4 text-ink-muted" />
                  ) : (
                    <Badge tone="muted">Ready</Badge>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </BottomSheet>
  );
}
