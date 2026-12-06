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
  ShieldCheck,
  Smartphone,
  Wallet,
} from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { formatUsdc, truncatePubkey } from "../../lib/format";
import { Badge, BottomSheet } from "../ui/Primitives";

function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/**
 * Official Universal Links so mobile Chrome/Safari users without injected extensions
 * can open ProbOption directly inside Solflare or Phantom's in-app wallet browser.
 */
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

/**
 * Solflare-First Wallet Connection Sheet (Section 5.1 of Master_Design_Specification.md).
 * - Desktop & In-App Browsers: Solflare first (`Recommended`), Phantom, Backpack, Wallet Standard.
 * - Android Mobile Chrome: Surfaces native `Mobile Wallet Adapter` (connects installed Phantom,
 *   Solflare, Backpack apps directly from Chrome) + 1-tap Solflare/Phantom in-app deep links.
 * - Devnet ONLY: Explicit 1-tap Browser Burner Wallet option.
 */
export function WalletConnectSheet() {
  const {
    capabilities,
    walletModalOpen,
    setWalletModalOpen,
    activePubkey,
    activeWalletKind,
    activeWalletName,
    balances,
    burnerStatus,
    activateBurnerWallet,
    disconnectActiveWallet,
    pushToast,
  } = useApp();

  const { wallets, wallet, connected, connecting, select, connect } = useWallet();
  const [connectErr, setConnectErr] = useState<string | null>(null);
  const [pendingName, setPendingName] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);

  const mobile = useMemo(() => isMobileBrowser(), []);

  // Close sheet automatically when browser wallet successfully connects
  useEffect(() => {
    if (connected && pendingName) {
      setPendingName(null);
      setConnectErr(null);
      setWalletModalOpen(false);
    }
  }, [connected, pendingName, setWalletModalOpen]);

  // If the user taps a wallet that is ALREADY selected in WalletProvider (e.g. after a previous cancel),
  // trigger fresh `connect()` once React state reflects the selected wallet.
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

  // Deduplicate by adapter name & order strictly:
  // On mobile Chrome: Mobile Wallet Adapter first if ready -> Solflare -> Phantom -> Backpack -> others.
  // On desktop / in-app browser: Solflare first (`Recommended`) -> Phantom -> Backpack -> others.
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

    // On Mobile Chrome/Safari when extension isn't injected, deep-link directly into the wallet's in-app browser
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

    // Clear active Devnet burner if user is switching to a real Solana wallet
    if (activeWalletKind === "burner") {
      await disconnectActiveWallet();
    }

    setPendingName(w.adapter.name);

    // If already selected, call connect() synchronously inside click handler (preserves user gesture!)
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

    // Select wallet -> WalletProvider's autoConnect immediately calls adapter.connect() with fresh state
    select(w.adapter.name);
  };

  const handleCopyAddress = async () => {
    if (!activePubkey) return;
    try {
      await navigator.clipboard.writeText(activePubkey.toBase58());
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      // ignore clipboard errors on restricted contexts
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
          ? "Devnet Sandbox · Play mUSDC only"
          : "Mainnet Beta · $25 max notional per transaction"
      }
    >
      <div className="space-y-4">
        {activePubkey ? (
          <div className="rounded-2xl border border-[#E7E5E0] bg-[#FAF9F6] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-[#0F766E]" />
                <span className="text-[14px] font-semibold text-[#141413]">{activeWalletName}</span>
              </div>
              <Badge tone={activeWalletKind === "burner" ? "warning" : "brand"}>
                {activeWalletKind === "burner" ? "DEVNET BURNER" : "CONNECTED"}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[13px] tabular-nums text-[#57534E]">
                {truncatePubkey(activePubkey.toBase58(), 8)}
              </p>
              <button
                type="button"
                onClick={() => void handleCopyAddress()}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E7E5E0] bg-white px-2.5 text-[11px] font-medium text-[#57534E] hover:text-[#141413]"
              >
                {copiedAddr ? <Check className="h-3.5 w-3.5 text-[#0F766E]" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedAddr ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="rounded-xl border border-[#E7E5E0] bg-white p-2.5">
                <p className="text-[11px] font-medium text-[#8A8680]">
                  {capabilities.isDevnetSandbox ? "devUSDC Balance" : "USDC Balance"}
                </p>
                <p className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-[#141413]">
                  {balances ? formatUsdc(balances.usdc) : "--"}
                </p>
              </div>
              <div className="rounded-xl border border-[#E7E5E0] bg-white p-2.5">
                <p className="text-[11px] font-medium text-[#8A8680]">SOL (Fees)</p>
                <p
                  className={`mt-0.5 font-mono text-[15px] font-semibold tabular-nums ${
                    balances && balances.sol < 0.002 ? "text-[#B91C1C]" : "text-[#141413]"
                  }`}
                >
                  {balances ? `${balances.sol.toFixed(4)} SOL` : "--"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                void disconnectActiveWallet();
                setWalletModalOpen(false);
              }}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#E7E5E0] bg-white px-4 text-[14px] font-medium text-[#B91C1C] transition-colors hover:bg-[#FEF2F2]"
            >
              <LogOut className="h-4 w-4" />
              Disconnect Wallet
            </button>
          </div>
        ) : null}

        {connectErr ? (
          <div className="rounded-xl border border-[#B91C1C]/25 bg-[#FEF2F2] px-3.5 py-2.5 text-[12px] text-[#B91C1C]">
            {connectErr}
          </div>
        ) : null}

        <div className="space-y-2">
          <p className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#8A8680]">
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
                <div className="flex items-center gap-3 min-w-0">
                  {isMwa ? (
                    <Smartphone className="h-5 w-5 shrink-0 text-[#0F766E]" />
                  ) : (
                    <ShieldCheck className="h-5 w-5 shrink-0 text-[#0F766E]" />
                  )}
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#141413] truncate">
                      {isMwa ? "Mobile Wallet (Phantom / Solflare)" : w.adapter.name}
                    </p>
                    <p className="text-[12px] text-[#8A8680] truncate">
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
                    <ExternalLink className="h-4 w-4 text-[#8A8680]" />
                  ) : (
                    <Badge tone="muted">Ready</Badge>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {capabilities.isDevnetSandbox ? (
          <div className="rounded-2xl border border-[#B45309]/25 bg-[#FFFBEB] p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#141413]">
                <Flame className="h-4 w-4 text-[#B45309]" />
                1-Tap Devnet Judge Sandbox
              </span>
              <Badge tone="warning">DEVNET ONLY</Badge>
            </div>
            <p className="text-[12px] leading-4 text-[#57534E]">
              Creates a browser keypair funded with devUSDC + test SOL for instant Devnet testing.
              Never used on Mainnet.
            </p>
            <button
              id="wallet-activate-burner"
              type="button"
              disabled={burnerStatus === "funding"}
              onClick={() => void activateBurnerWallet()}
              className="flex h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#0D5E58] disabled:opacity-60"
            >
              {burnerStatus === "funding"
                ? "Funding Burner..."
                : "Use Browser Burner Wallet"}
            </button>
          </div>
        ) : null}
      </div>
    </BottomSheet>
  );
}
