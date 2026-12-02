"use client";

import { useCallback, useMemo, type ReactNode } from "react";
import { WalletAdapterNetwork, type WalletError } from "@solana/wallet-adapter-base";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import {
  PhantomWalletAdapter,
  SolflareWalletAdapter,
} from "@solana/wallet-adapter-wallets";
import {
  DEVNET_PUBLIC_RPC_URL,
  MAINNET_PUBLIC_RPC_URL,
  type NetworkMode,
} from "../../lib/constants";

/**
 * Solana Wallet Adapter Provider:
 * - Passes cluster-matched endpoint so SolanaMobileWalletAdapter (auto-injected on Android Chrome)
 *   infers the exact cluster ("devnet" vs "mainnet-beta").
 * - Configures Solflare first-class + Phantom + Wallet Standard (Backpack, etc.).
 * - Enables `autoConnect` so selecting a wallet in WalletConnectSheet triggers the official
 *   adapter.connect() lifecycle with zero stale-closure races.
 */
export function SolanaWalletProvider({
  network,
  children,
}: {
  network: NetworkMode;
  children: ReactNode;
}) {
  const endpoint = network === "mainnet" ? MAINNET_PUBLIC_RPC_URL : DEVNET_PUBLIC_RPC_URL;
  const adapterNetwork =
    network === "mainnet" ? WalletAdapterNetwork.Mainnet : WalletAdapterNetwork.Devnet;

  const wallets = useMemo(
    () => [
      new SolflareWalletAdapter({ network: adapterNetwork }),
      new PhantomWalletAdapter(),
    ],
    [adapterNetwork],
  );

  const handleWalletError = useCallback((error: WalletError) => {
    // WalletConnectSheet surfaces user-facing connection errors cleanly via toast/inline notice
    if (error.name === "WalletNotSelectedError") return;
    console.warn("[wallet]", error.name, error.message);
  }, []);

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect onError={handleWalletError}>
        {children}
      </WalletProvider>
    </ConnectionProvider>
  );
}
