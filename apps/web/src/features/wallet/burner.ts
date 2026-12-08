/**
 * Devnet practice wallet helpers for ProbOption.
 *
 * Uses confirmed batched RPC reads (`getMultipleAccountsInfo`) so fresh faucet
 * deposits appear immediately without waiting for finalized commitment, and
 * routes funding through `/api/devnet/faucet` (which confirms over HTTP and
 * automatically falls back to server treasury reserves if the public faucet
 * hits its rate limit).
 */
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { AccountLayout, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import bs58 from "bs58";

export const DEVNET = {
  rpc: "https://api.devnet.solana.com",
  programId: new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"),
  usdcMint: new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"),
  faucetUrl: "https://pm-amm-devnet.vercel.app/api/faucet",
};

const DEFAULT_KEY = "pm-amm-burner";

// ---- storage -------------------------------------------------------------

export function loadBurnerIfExists(storageKey = DEFAULT_KEY): Keypair | null {
  try {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return null;
    return Keypair.fromSecretKey(bs58.decode(saved));
  } catch {
    return null;
  }
}

export function loadOrCreateBurner(storageKey = DEFAULT_KEY): Keypair {
  const saved = localStorage.getItem(storageKey);
  if (saved) {
    try {
      return Keypair.fromSecretKey(bs58.decode(saved));
    } catch {
      // corrupted entry: fall through and replace it
    }
  }
  const kp = Keypair.generate();
  localStorage.setItem(storageKey, bs58.encode(kp.secretKey));
  return kp;
}

export function exportBurner(storageKey = DEFAULT_KEY): string | null {
  return localStorage.getItem(storageKey);
}

export function importBurner(secretBase58: string, storageKey = DEFAULT_KEY): Keypair {
  const kp = Keypair.fromSecretKey(bs58.decode(secretBase58.trim()));
  localStorage.setItem(storageKey, bs58.encode(kp.secretKey));
  return kp;
}

export function resetBurner(storageKey = DEFAULT_KEY): void {
  localStorage.removeItem(storageKey);
}

// ---- balances & funding ---------------------------------------------------

export interface Balances {
  sol: number;
  usdc: number;
}

/**
 * Reads live confirmed SOL and quote token balances in a single atomic RPC call.
 * Throws on RPC network/429 failure so callers preserve previous state instead of
 * falsely resetting the user's displayed balance to $0.00.
 */
export async function getBalances(
  connection: Connection,
  owner: PublicKey,
  quoteMint: PublicKey = DEVNET.usdcMint,
): Promise<Balances> {
  const ata = getAssociatedTokenAddressSync(quoteMint, owner, true, TOKEN_PROGRAM_ID);
  const [ownerInfo, ataInfo] = await connection.getMultipleAccountsInfo([owner, ata], "confirmed");
  const sol = (ownerInfo?.lamports ?? 0) / LAMPORTS_PER_SOL;

  let usdcRaw = 0n;
  if (ataInfo && ataInfo.data.length >= AccountLayout.span) {
    try {
      usdcRaw = AccountLayout.decode(ataInfo.data).amount;
    } catch {
      usdcRaw = 0n;
    }
  }

  // Fallback scan if user holds quote tokens in a non-ATA account
  if (usdcRaw === 0n) {
    const owned = await connection
      .getTokenAccountsByOwner(owner, { mint: quoteMint }, "confirmed")
      .catch(() => null);
    if (owned) {
      for (const acc of owned.value) {
        if (acc.account.data.length >= AccountLayout.span) {
          try {
            usdcRaw += AccountLayout.decode(acc.account.data).amount;
          } catch {
            // skip
          }
        }
      }
    }
  }

  return { sol, usdc: Number(usdcRaw) / 1_000_000 };
}

export type FundResult = {
  funded: boolean;
  usdcFunded: boolean;
  solFunded: boolean;
  alreadyFunded?: boolean;
  balances?: Balances;
  signature?: string;
  usdcSignature?: string;
  solSignature?: string;
  usdcError?: string;
  solError?: string;
  reason?: string;
  retryAfterSecs?: number;
};

/**
 * Requests Devnet play funds (mUSDC + SOL gas) via our unified `/api/devnet/faucet` route.
 * Works for BOTH Practice Wallets and real connected Devnet wallets.
 */
export async function requestDevnetTestFunds(
  owner: PublicKey,
  opts?: { forceTopUp?: boolean },
): Promise<FundResult> {
  try {
    const res = await fetch("/api/devnet/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        wallet: owner.toBase58(),
        forceTopUp: Boolean(opts?.forceTopUp),
      }),
    });
    const rawText = await res.text();
    let body: (FundResult & { error?: string }) | null = null;
    try {
      body = JSON.parse(rawText) as FundResult & { error?: string };
    } catch {
      body = null;
    }
    if (!res.ok || !body) {
      return {
        funded: false,
        usdcFunded: false,
        solFunded: false,
        reason:
          body?.reason ??
          body?.error ??
          `Testnet faucet temporarily unavailable (HTTP ${res.status}). Please tap Retry Top Up.`,
        retryAfterSecs: body?.retryAfterSecs,
      };
    }
    return body;
  } catch {
    return {
      funded: false,
      usdcFunded: false,
      solFunded: false,
      reason: "Unable to reach testnet faucet right now. Please tap Retry Top Up shortly.",
    };
  }
}

export async function fundBurner(connection: Connection, owner: PublicKey): Promise<FundResult> {
  const res = await requestDevnetTestFunds(owner, { forceTopUp: true });
  if (!res.balances) {
    const live = await getBalances(connection, owner).catch(() => undefined);
    if (live) res.balances = live;
  }
  return res;
}

export const LOW = { sol: 0.005, usdc: 25 };

export async function ensureFunded(connection: Connection, owner: PublicKey) {
  const before = await getBalances(connection, owner).catch(() => ({ sol: 0, usdc: 0 }));
  if (before.sol >= LOW.sol && before.usdc >= LOW.usdc) {
    return { balances: before, fund: null };
  }
  const fund = await requestDevnetTestFunds(owner, { forceTopUp: before.usdc < LOW.usdc });
  const after =
    fund.balances ?? (await getBalances(connection, owner).catch(() => before));
  return { balances: after, fund };
}

// ---- signing client -------------------------------------------------------

export function keypairWallet(kp: Keypair) {
  const sign = <T extends Transaction | VersionedTransaction>(tx: T): T => {
    if (tx instanceof VersionedTransaction) tx.sign([kp]);
    else tx.partialSign(kp);
    return tx;
  };
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => sign(tx),
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) =>
      txs.map(sign),
  };
}

export function createBurnerClient(connection: Connection, kp: Keypair): PmAmmClient {
  const provider = new AnchorProvider(connection, keypairWallet(kp), { commitment: "confirmed" });
  return PmAmmClient.fromProvider(provider, DEVNET.programId, DEVNET.usdcMint);
}
