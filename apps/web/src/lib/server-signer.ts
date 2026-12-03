import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import {
  DEVNET_USDC_MINT_STR,
  MAINNET_USDC_MINT_STR,
  type NetworkMode,
  PM_AMM_PROGRAM_ID_STR,
  PROB_OPTION_PROGRAM_ID_STR,
} from "./constants";

export function parseClusterParam(raw?: string | null): NetworkMode {
  return raw === "mainnet" || raw === "mainnet-beta" ? "mainnet" : "devnet";
}

export function getServerRpcUrl(network: NetworkMode): string {
  if (network === "mainnet") {
    return (
      process.env.HELIUS_RPC_URL ||
      process.env.NEXT_PUBLIC_MAINNET_RPC_URL ||
      "https://api.mainnet-beta.solana.com"
    );
  }
  return (
    process.env.HELIUS_DEVNET_RPC_URL ||
    process.env.NEXT_PUBLIC_PUBLIC_RPC_URL ||
    "https://api.devnet.solana.com"
  );
}

export function getServerConnection(network: NetworkMode): Connection {
  return new Connection(getServerRpcUrl(network), "confirmed");
}

export function getServerQuoteMint(network: NetworkMode): PublicKey {
  return new PublicKey(network === "mainnet" ? MAINNET_USDC_MINT_STR : DEVNET_USDC_MINT_STR);
}

export function getServerProgramIds() {
  return {
    programId: new PublicKey(
      process.env.PROB_OPTION_PROGRAM_ID || PROB_OPTION_PROGRAM_ID_STR,
    ),
    pmAmmProgramId: new PublicKey(
      process.env.PM_AMM_PROGRAM_ID || PM_AMM_PROGRAM_ID_STR,
    ),
  };
}

function parseKeypairSecret(raw?: string | null): Keypair | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    if (trimmed.startsWith("[")) {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(trimmed) as number[]));
    }
    return Keypair.fromSecretKey(bs58.decode(trimmed));
  } catch {
    return null;
  }
}

/**
 * Strictly cluster-isolated server-side keeper keypair loader:
 * - On Devnet: uses DEVNET_KEEPER_SECRET (falling back to throwaway DEVNET_SOL_DRIP_SECRET).
 * - On Mainnet: uses MAINNET_KEEPER_SECRET ONLY (never touches Devnet keys).
 */
export function getServerKeeperKeypair(network: NetworkMode): Keypair | null {
  if (network === "mainnet") {
    return parseKeypairSecret(process.env.MAINNET_KEEPER_SECRET);
  }
  return (
    parseKeypairSecret(process.env.DEVNET_KEEPER_SECRET) ??
    parseKeypairSecret(process.env.DEVNET_SOL_DRIP_SECRET)
  );
}
