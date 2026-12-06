export type NetworkMode = "devnet" | "mainnet";

export const PROB_OPTION_PROGRAM_ID_STR =
  process.env.NEXT_PUBLIC_PROB_OPTION_PROGRAM_ID ||
  "8PyY684WKrUJnx4mztLt1a8PVvP23TyoCk9sbfrm65qQ";

export const MAINNET_PROB_OPTION_PROGRAM_ID_STR =
  process.env.NEXT_PUBLIC_MAINNET_PROB_OPTION_PROGRAM_ID ||
  "6Th6AdL8k5tYSwtwJiRXB7EZD11A9ddZk4tE4s75UKhU";

export const PROB_PERPS_PROGRAM_ID_STR =
  process.env.NEXT_PUBLIC_PROB_PERPS_PROGRAM_ID ||
  "6paXWo4nqNMYYfQC8v7nZ9h2coE6voAsLvQxXyybuLHj";

export const MAINNET_PROB_PERPS_PROGRAM_ID_STR =
  process.env.NEXT_PUBLIC_MAINNET_PROB_PERPS_PROGRAM_ID ||
  PROB_PERPS_PROGRAM_ID_STR;

export function resolveProbOptionProgramId(network: NetworkMode): string {
  return network === "mainnet" ? MAINNET_PROB_OPTION_PROGRAM_ID_STR : PROB_OPTION_PROGRAM_ID_STR;
}

export function resolveProbPerpsProgramId(network: NetworkMode): string {
  return network === "mainnet" ? MAINNET_PROB_PERPS_PROGRAM_ID_STR : PROB_PERPS_PROGRAM_ID_STR;
}

export const PM_AMM_PROGRAM_ID_STR =
  process.env.NEXT_PUBLIC_PM_AMM_PROGRAM_ID ||
  "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";

export const DEVNET_USDC_MINT_STR = "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
export const MAINNET_USDC_MINT_STR = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export const CONFIGURED_API_URL = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");

/**
 * Returns the optional backend `api-indexer` base URL only when explicitly configured via
 * `NEXT_PUBLIC_API_URL`. Otherwise the web app reads directly via Next.js `/api/rpc` and `/api/*`.
 */
export function resolveApiBaseUrl(): string | null {
  return CONFIGURED_API_URL || null;
}

/** Backwards-compatible constant for components calling API endpoints when `apiOnline === true`. */
export const API_BASE_URL = CONFIGURED_API_URL || "http://localhost:8787";

export const DEVNET_PUBLIC_RPC_URL =
  process.env.NEXT_PUBLIC_PUBLIC_RPC_URL || "https://api.devnet.solana.com";

export const MAINNET_PUBLIC_RPC_URL =
  process.env.NEXT_PUBLIC_MAINNET_RPC_URL || "https://api.mainnet-beta.solana.com";

export function resolveBrowserRpcUrl(network: NetworkMode): string {
  if (typeof window !== "undefined") {
    return `${window.location.origin}/api/rpc?cluster=${network}`;
  }
  return network === "mainnet" ? MAINNET_PUBLIC_RPC_URL : DEVNET_PUBLIC_RPC_URL;
}

export function resolvePublicWsUrl(network: NetworkMode): string {
  return network === "mainnet"
    ? "wss://api.mainnet-beta.solana.com"
    : "wss://api.devnet.solana.com";
}

export const PM_AMM_SWAP_FEE_BPS = 200; // 2.00% on USDC leg
export const PROTOCOL_BUYER_FEE_BPS = 50; // 0.50% default
export const MAINNET_MAX_NOTIONAL_USDC = 25;
export const QUOTE_STALE_MS = 15_000;

export const GITHUB_REPO_URL = "https://github.com/Aka4real/ProjectProbOption";

export function solscanTxUrl(signature: string, network: NetworkMode): string {
  return network === "devnet"
    ? `https://solscan.io/tx/${signature}?cluster=devnet`
    : `https://solscan.io/tx/${signature}`;
}

export function solscanAccountUrl(address: string, network: NetworkMode): string {
  return network === "devnet"
    ? `https://solscan.io/account/${address}?cluster=devnet`
    : `https://solscan.io/account/${address}`;
}
