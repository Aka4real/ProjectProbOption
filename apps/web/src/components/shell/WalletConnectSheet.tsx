"use client";

import { useMemo } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { Flame, LogOut, ShieldCheck, Wallet } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import { formatUsdc, truncatePubkey } from "../../lib/format";
import { Badge, BottomSheet } from "../ui/Primitives";

/**
 * Solflare-First Wallet Connection Sheet (Section 5.1 of Master_Design_Specification.md).
 * Lists Solflare FIRST with Recommended badge, followed by Phantom and Backpack.
 * On Devnet ONLY, exposes an explicit 1-tap Devnet Browser Burner Wallet option.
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

  const { wallets, select, connect } = useWallet();

  // Order strictly: Solflare first, Phantom second, Backpack third, then any other Wallet Standard adapters
  const orderedWallets = useMemo(() => {
    const rank = (name: string) => {
      const n = name.toLowerCase();
      if (n.includes("solflare")) return 0;
      if (n.includes("phantom")) return 1;
      if (n.includes("backpack")) return 2;
      return 3;
    };
    return [...wallets].sort((a, b) => rank(a.adapter.name) - rank(b.adapter.name));
  }, [wallets]);

  const handleSelectWallet = async (walletName: (typeof wallets)[number]["adapter"]["name"]) => {
    try {
      select(walletName);
      setTimeout(() => {
        void connect().catch((err) => {
          pushToast({
            tone: "warning",
            title: `Could not connect ${walletName}`,
            description:
              err instanceof Error ? err.message : "Install the wallet extension or open inside its mobile browser.",
          });
        });
      }, 60);
      setWalletModalOpen(false);
    } catch (err) {
      pushToast({
        tone: "danger",
        title: "Wallet Connection Failed",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  return (
    <BottomSheet
      open={walletModalOpen}
      onClose={() => setWalletModalOpen(false)}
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
            <p className="font-mono text-[13px] tabular-nums text-[#57534E]">
              {truncatePubkey(activePubkey.toBase58(), 8)}
            </p>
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
                <p className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-[#141413]">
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
              Creates a browser keypair funded via the Spark $PREDICT faucet (1,000 devUSDC + test
              SOL). Zero wallet popups. Never used on Mainnet.
            </p>
            <button
              type="button"
              disabled={burnerStatus === "funding"}
              onClick={() => void activateBurnerWallet()}
              className="flex h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#0D5E58] disabled:opacity-60"
            >
              {burnerStatus === "funding"
                ? "Funding Burner via $PREDICT Faucet..."
                : "Use Browser Burner Wallet"}
            </button>
          </div>
        ) : null}

        <div className="space-y-2">
          <p className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#8A8680]">
            Solana Wallets
          </p>
          {orderedWallets.map((w) => {
            const isSolflare = w.adapter.name.toLowerCase().includes("solflare");
            const ready = w.readyState === "Installed" || w.readyState === "Loadable";
            return (
              <button
                key={w.adapter.name}
                type="button"
                onClick={() => void handleSelectWallet(w.adapter.name)}
                className="flex min-h-[52px] w-full items-center justify-between rounded-xl border border-[#E7E5E0] bg-white px-4 py-2.5 text-left transition-colors hover:border-[#0F766E] hover:bg-[#FAF9F6]"
              >
                <div className="flex items-center gap-3">
                  <ShieldCheck className="h-5 w-5 text-[#0F766E]" />
                  <div>
                    <p className="text-[14px] font-semibold text-[#141413]">{w.adapter.name}</p>
                    <p className="text-[12px] text-[#8A8680]">
                      {ready ? "Detected" : "Extension / Mobile App"}
                    </p>
                  </div>
                </div>
                {isSolflare ? <Badge tone="brand">Recommended</Badge> : null}
              </button>
            );
          })}
        </div>
      </div>
    </BottomSheet>
  );
}
