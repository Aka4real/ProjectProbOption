"use client";

import { useMemo, type ReactNode } from "react";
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
 * Solflare is configured first-class (listed first with Recommended badge in WalletConnectSheet),
 * followed by Phantom and Standard Wallet adapters (Backpack auto-registers via Wallet Standard).
 */
export function SolanaWalletProvider({
  network,
  children,
}: {
  network: NetworkMode;
  children: ReactNode;
}) {
  const endpoint = network === "mainnet" ? MAINNET_PUBLIC_RPC_URL : DEVNET_PUBLIC_RPC_URL;

  const wallets = useMemo(
    () => [new SolflareWalletAdapter(), new PhantomWalletAdapter()],
    [],
  );

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect={false}>
        {children}
      </WalletProvider>
    </ConnectionProvider>
  );
}
