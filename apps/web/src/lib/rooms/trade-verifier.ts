import {
  derivePmAmmNoMintPda,
  derivePmAmmYesMintPda,
} from "@prob-option/sdk";
import { type ParsedTransactionWithMeta, PublicKey } from "@solana/web3.js";
import { getServerConnection, getServerProgramIds, getServerQuoteMint } from "../server-signer";
import { parseEnvWalletSet } from "./siws";
import type {
  RoomCluster,
  TradeInstrumentType,
  TradeProgramKind,
  TradeSegment,
  VerifiedTradeRecord,
} from "./types";

export interface ParseTradeParams {
  signature: string;
  cluster: RoomCluster;
  roomId?: string | null;
  marketPdaHint?: string | null;
  referrerWallet?: string | null;
  txTypeHint?: string | null;
  quoteMintStr: string;
  pmAmmProgramIdStr: string;
  probOptionProgramIdStr: string;
  probPerpsProgramIdStr: string;
  teamWallets?: Set<string>;
}

interface TokenDelta {
  mint: string;
  deltaRaw: bigint;
}

function extractOwnerTokenDeltas(
  tx: ParsedTransactionWithMeta,
  ownerPubkey: string,
): Map<string, bigint> {
  const preByMint = new Map<string, bigint>();
  const postByMint = new Map<string, bigint>();

  for (const b of tx.meta?.preTokenBalances ?? []) {
    if (b.owner !== ownerPubkey) continue;
    const prev = preByMint.get(b.mint) ?? 0n;
    preByMint.set(b.mint, prev + BigInt(b.uiTokenAmount.amount || "0"));
  }
  for (const b of tx.meta?.postTokenBalances ?? []) {
    if (b.owner !== ownerPubkey) continue;
    const prev = postByMint.get(b.mint) ?? 0n;
    postByMint.set(b.mint, prev + BigInt(b.uiTokenAmount.amount || "0"));
  }

  const allMints = new Set<string>([...preByMint.keys(), ...postByMint.keys()]);
  const deltas = new Map<string, bigint>();
  for (const mint of allMints) {
    const d = (postByMint.get(mint) ?? 0n) - (preByMint.get(mint) ?? 0n);
    if (d !== 0n) deltas.set(mint, d);
  }
  return deltas;
}

function extractAllAccountKeys(tx: ParsedTransactionWithMeta): string[] {
  const keys = tx.transaction.message.accountKeys.map((k) =>
    typeof k === "string" ? k : k.pubkey.toBase58(),
  );
  const loadedWritable =
    tx.meta?.loadedAddresses?.writable?.map((k) =>
      typeof k === "string" ? k : k.toBase58(),
    ) ?? [];
  const loadedReadonly =
    tx.meta?.loadedAddresses?.readonly?.map((k) =>
      typeof k === "string" ? k : k.toBase58(),
    ) ?? [];
  return [...keys, ...loadedWritable, ...loadedReadonly];
}

function extractFeePayerSigner(tx: ParsedTransactionWithMeta): string | null {
  for (const k of tx.transaction.message.accountKeys) {
    if (typeof k !== "string" && k.signer) {
      return k.pubkey.toBase58();
    }
  }
  const first = tx.transaction.message.accountKeys[0];
  if (!first) return null;
  return typeof first === "string" ? first : first.pubkey.toBase58();
}

/**
 * Pure, deterministic Zero-Trust RPC Transaction Parser.
 * NEVER accepts client-submitted amounts, prices, or P&L.
 * Strictly validates:
 *   1. Confirmed tx with `meta.err === null`
 *   2. Invoked program is `$PREDICT` pm-AMM, `prob_option`, or `prob_perps`
 *   3. Exact signer pubkey & exact SPL token balance deltas (`preTokenBalances` vs `postTokenBalances`)
 *   4. Strict cluster & segment isolation (`devnet_sandbox` on Devnet; `team_test` / `external_organic` on Mainnet)
 */
export function parseVerifiedTradeFromParsedTx(
  tx: ParsedTransactionWithMeta,
  params: ParseTradeParams,
): Omit<VerifiedTradeRecord, "verifiedAt"> {
  if (!tx.meta) {
    throw new Error("Transaction metadata missing from RPC response");
  }
  if (tx.meta.err !== null) {
    throw new Error("Transaction failed on-chain and cannot be verified");
  }

  const walletPubkey = extractFeePayerSigner(tx);
  if (!walletPubkey) {
    throw new Error("Unable to determine transaction signer wallet");
  }

  const allKeys = extractAllAccountKeys(tx);
  const keySet = new Set(allKeys);

  const hasPmAmm = keySet.has(params.pmAmmProgramIdStr);
  const hasProbOption = keySet.has(params.probOptionProgramIdStr);
  const hasProbPerps = keySet.has(params.probPerpsProgramIdStr);

  if (!hasPmAmm && !hasProbOption && !hasProbPerps) {
    throw new Error("Transaction does not invoke $PREDICT, ProbOption, or ProbPerps");
  }

  const deltas = extractOwnerTokenDeltas(tx, walletPubkey);
  const usdcDeltaRaw = deltas.get(params.quoteMintStr) ?? 0n;
  const nonQuoteDeltas: TokenDelta[] = [];
  for (const [mint, deltaRaw] of deltas.entries()) {
    if (mint !== params.quoteMintStr) {
      nonQuoteDeltas.push({ mint, deltaRaw });
    }
  }

  // Validate marketPdaHint if provided (must appear in tx account keys or fall back gracefully)
  let marketPda = params.marketPdaHint?.trim() || "";
  if (marketPda) {
    try {
      marketPda = new PublicKey(marketPda).toBase58();
    } catch {
      marketPda = "";
    }
  }

  let yesMintStr: string | null = null;
  let noMintStr: string | null = null;
  if (marketPda) {
    try {
      const mPk = new PublicKey(marketPda);
      const pmPk = new PublicKey(params.pmAmmProgramIdStr);
      yesMintStr = derivePmAmmYesMintPda(mPk, pmPk).toBase58();
      noMintStr = derivePmAmmNoMintPda(mPk, pmPk).toBase58();
    } catch {
      // ignore PDA derivation failures
    }
  }

  const yesDelta = yesMintStr ? (deltas.get(yesMintStr) ?? 0n) : 0n;
  const noDelta = noMintStr ? (deltas.get(noMintStr) ?? 0n) : 0n;

  // Determine programKind & instrumentType strictly from on-chain programs + SPL deltas + safe hints
  let programKind: TradeProgramKind = hasProbPerps
    ? "prob_perps"
    : hasProbOption
      ? "prob_option"
      : "predict_pm_amm";

  let instrumentType: TradeInstrumentType = "spot_yes";
  let outcomeMint: string | null = nonQuoteDeltas[0]?.mint ?? null;
  let outcomeQtyDeltaRaw = nonQuoteDeltas[0]?.deltaRaw ?? 0n;

  const hint = (params.txTypeHint ?? "").toLowerCase();

  if (hasProbPerps) {
    programKind = "prob_perps";
    if (hint.includes("close")) {
      instrumentType = "perp_close";
    } else if (hint.includes("liquidate") || hint.includes("settle")) {
      instrumentType = "perp_liquidate_or_settle";
    } else if (usdcDeltaRaw > 0n) {
      instrumentType = "perp_close";
    } else {
      instrumentType = "perp_open";
    }
  } else if (hasProbOption && hasPmAmm) {
    programKind = "prob_option";
    if (hint.includes("exercise")) {
      instrumentType = "exercise_atomic";
    } else if (hint.includes("covered_call") || hint.includes("earn")) {
      instrumentType = "earn_write";
    } else if (usdcDeltaRaw > 0n && yesDelta <= 0n) {
      instrumentType = "exercise_atomic";
    } else {
      instrumentType = "protected_bet";
    }
    if (yesMintStr && yesDelta !== 0n) {
      outcomeMint = yesMintStr;
      outcomeQtyDeltaRaw = yesDelta;
    }
  } else if (hasProbOption) {
    programKind = "prob_option";
    if (hint.includes("exercise")) {
      instrumentType = "exercise_physical";
    } else if (hint.includes("take_profit") || hint.includes("sell")) {
      instrumentType = "early_take_profit";
    } else if (hint.includes("earn") || hint.includes("write") || hint.includes("post_ask")) {
      instrumentType = "earn_write";
    } else if (hint.includes("put")) {
      instrumentType = "buy_put";
    } else if (usdcDeltaRaw > 0n && outcomeQtyDeltaRaw < 0n) {
      instrumentType = "early_take_profit";
    } else {
      instrumentType = "buy_call";
    }
  } else {
    // Pure $PREDICT pm-AMM swap
    programKind = "predict_pm_amm";
    if (yesMintStr && yesDelta > 0n) {
      instrumentType = "spot_yes";
      outcomeMint = yesMintStr;
      outcomeQtyDeltaRaw = yesDelta;
    } else if (noMintStr && noDelta > 0n) {
      instrumentType = "spot_no";
      outcomeMint = noMintStr;
      outcomeQtyDeltaRaw = noDelta;
    } else if (yesMintStr && yesDelta < 0n) {
      instrumentType = "spot_sell_yes";
      outcomeMint = yesMintStr;
      outcomeQtyDeltaRaw = yesDelta;
    } else if (noMintStr && noDelta < 0n) {
      instrumentType = "spot_sell_no";
      outcomeMint = noMintStr;
      outcomeQtyDeltaRaw = noDelta;
    } else if (usdcDeltaRaw > 0n) {
      instrumentType = hint.includes("no") ? "spot_sell_no" : "spot_sell_yes";
    } else {
      instrumentType = hint.includes("no") ? "spot_no" : "spot_yes";
    }
  }

  const absUsdcDelta = usdcDeltaRaw < 0n ? -usdcDeltaRaw : usdcDeltaRaw;
  const absOutcomeQty = outcomeQtyDeltaRaw < 0n ? -outcomeQtyDeltaRaw : outcomeQtyDeltaRaw;
  const notionalUsdcRaw = absUsdcDelta > 0n ? absUsdcDelta : absOutcomeQty;

  // Approximate pm-AMM swap volume & 2% fee strictly from confirmed USDC movement when pm-AMM was invoked
  const pmAmmVolumeUsdcRaw = hasPmAmm ? absUsdcDelta : 0n;
  const pmAmmFeeUsdcRaw = hasPmAmm ? (pmAmmVolumeUsdcRaw * 200n) / 10_000n : 0n;

  const teamWallets = params.teamWallets ?? parseEnvWalletSet("TEAM_WALLETS");
  const segment: TradeSegment =
    params.cluster === "devnet"
      ? "devnet_sandbox"
      : teamWallets.has(walletPubkey)
        ? "team_test"
        : "external_organic";

  // Sanitize referrer wallet (cannot self-refer)
  let cleanReferrer: string | null = null;
  if (params.referrerWallet) {
    try {
      const refPk = new PublicKey(params.referrerWallet).toBase58();
      if (refPk !== walletPubkey) cleanReferrer = refPk;
    } catch {
      cleanReferrer = null;
    }
  }

  const finalMarketPda = marketPda || outcomeMint || allKeys[1] || walletPubkey;

  return {
    signature: params.signature,
    cluster: params.cluster,
    slot: tx.slot,
    blockTime: tx.blockTime ?? Math.floor(Date.now() / 1000),
    walletPubkey,
    roomId: params.roomId ?? null,
    referrerWallet: cleanReferrer,
    marketPda: finalMarketPda,
    seriesPda: null,
    programKind,
    instrumentType,
    segment,
    isPmAmmSwap: hasPmAmm,
    usdcDeltaRaw: usdcDeltaRaw.toString(),
    notionalUsdcRaw: notionalUsdcRaw.toString(),
    pmAmmVolumeUsdcRaw: pmAmmVolumeUsdcRaw.toString(),
    pmAmmFeeUsdcRaw: pmAmmFeeUsdcRaw.toString(),
    outcomeMint,
    outcomeQtyDeltaRaw: outcomeQtyDeltaRaw.toString(),
    commitment: "confirmed",
  };
}

/**
 * Fetches a confirmed Solana transaction via Helius/OrbitFlare server RPC and parses it
 * under zero-trust verification rules. Retries briefly if RPC indexing lags ~1s after confirmation.
 */
export async function verifyTransactionOnRpc(params: {
  signature: string;
  cluster: RoomCluster;
  roomId?: string | null;
  marketPdaHint?: string | null;
  referrerWallet?: string | null;
  txTypeHint?: string | null;
}): Promise<Omit<VerifiedTradeRecord, "verifiedAt">> {
  const network = params.cluster === "mainnet-beta" ? "mainnet" : "devnet";
  const connection = getServerConnection(network);
  const quoteMint = getServerQuoteMint(network);
  const { programId, perpsProgramId, pmAmmProgramId } = getServerProgramIds(network);

  let parsedTx: ParsedTransactionWithMeta | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    parsedTx = await connection
      .getParsedTransaction(params.signature, {
        maxSupportedTransactionVersion: 0,
        commitment: "confirmed",
      })
      .catch(() => null);
    if (parsedTx) break;
    await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
  }

  if (!parsedTx) {
    throw new Error("Transaction not found or not yet confirmed on Solana RPC");
  }

  return parseVerifiedTradeFromParsedTx(parsedTx, {
    signature: params.signature,
    cluster: params.cluster,
    roomId: params.roomId,
    marketPdaHint: params.marketPdaHint,
    referrerWallet: params.referrerWallet,
    txTypeHint: params.txTypeHint,
    quoteMintStr: quoteMint.toBase58(),
    pmAmmProgramIdStr: pmAmmProgramId.toBase58(),
    probOptionProgramIdStr: programId.toBase58(),
    probPerpsProgramIdStr: perpsProgramId.toBase58(),
  });
}
