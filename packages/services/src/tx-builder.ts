import {
  type AddressLookupTableAccount,
  ComputeBudgetProgram,
  type Keypair,
  type PublicKey,
  type TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import type { RpcFailoverManager } from "@prob-option/sdk";

export const DEFAULT_MIN_CU = 50_000;
export const DEFAULT_MAX_CU = 1_400_000;
export const DEFAULT_SIMULATION_CU = 1_400_000;
export const DEFAULT_CU_BUFFER_MULTIPLIER = 1.15;

export interface CompileV0Params {
  rpc: RpcFailoverManager;
  payer: PublicKey;
  instructions: TransactionInstruction[];
  lookupTableAccounts?: AddressLookupTableAccount[];
  priorityFeeMicroLamports?: number;
  /** Optional override skipping simulation (used in tests or fixed-CU paths). */
  overrideComputeUnits?: number;
  minComputeUnits?: number;
  maxComputeUnits?: number;
  cuMultiplier?: number;
}

export interface CompiledV0TxResult {
  transaction: VersionedTransaction;
  serializedBase64: string;
  blockhash: string;
  lastValidBlockHeight: number;
  simulatedUnits: number;
  computeUnitLimit: number;
  priorityFeeMicroLamports: number;
}

/**
 * Fetches Address Lookup Tables via `RpcFailoverManager.withReadFailover`.
 */
export async function fetchLookupTables(
  rpc: RpcFailoverManager,
  addresses: PublicKey[],
): Promise<AddressLookupTableAccount[]> {
  if (addresses.length === 0) return [];
  const results = await Promise.all(
    addresses.map((addr) =>
      rpc.withReadFailover(async (conn) => {
        const res = await conn.getAddressLookupTable(addr);
        return res.value;
      }),
    ),
  );
  return results.filter((alt): alt is AddressLookupTableAccount => alt !== null);
}

/**
 * Simulated-CU (+15%) v0 Transaction Compiler:
 *  1. Simulates the unsigned v0 tx with `sigVerify: false` to measure exact CU usage.
 *  2. Applies `Math.ceil(unitsConsumed * 1.15)` clamped to `[minCU, 1_400_000]`.
 *  3. Prepends `ComputeBudgetProgram.setComputeUnitLimit` & `setComputeUnitPrice` and
 *     compiles the final v0 `VersionedTransaction` (with optional ALTs).
 */
export async function compileSimulatedV0Tx(params: CompileV0Params): Promise<CompiledV0TxResult> {
  const minCu = params.minComputeUnits ?? DEFAULT_MIN_CU;
  const maxCu = params.maxComputeUnits ?? DEFAULT_MAX_CU;
  const multiplier = params.cuMultiplier ?? DEFAULT_CU_BUFFER_MULTIPLIER;
  const priorityFeeMicroLamports = params.priorityFeeMicroLamports ?? 2_000;
  const alts = params.lookupTableAccounts ?? [];

  const { blockhash, lastValidBlockHeight } = await params.rpc.withReadFailover((conn) =>
    conn.getLatestBlockhash("confirmed"),
  );

  let simulatedUnits = params.overrideComputeUnits ?? 0;
  let computeUnitLimit: number;

  if (params.overrideComputeUnits != null) {
    computeUnitLimit = Math.min(maxCu, Math.max(minCu, Math.ceil(params.overrideComputeUnits)));
  } else {
    const simIxs: TransactionInstruction[] = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: DEFAULT_SIMULATION_CU }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: priorityFeeMicroLamports }),
      ...params.instructions,
    ];
    const simMsg = new TransactionMessage({
      payerKey: params.payer,
      recentBlockhash: blockhash,
      instructions: simIxs,
    }).compileToV0Message(alts);
    const simTx = new VersionedTransaction(simMsg);

    const simRes = await params.rpc.withReadFailover((conn) =>
      conn.simulateTransaction(simTx, {
        sigVerify: false,
        replaceRecentBlockhash: true,
        commitment: "confirmed",
      }),
    );

    if (simRes.value.err) {
      const logs = simRes.value.logs?.slice(-8).join(" | ") ?? "no logs";
      throw new Error(
        `Transaction simulation failed: ${JSON.stringify(simRes.value.err)} (${logs})`,
      );
    }

    simulatedUnits = simRes.value.unitsConsumed ?? 300_000;
    computeUnitLimit = Math.min(maxCu, Math.max(minCu, Math.ceil(simulatedUnits * multiplier)));
  }

  const finalIxs: TransactionInstruction[] = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: computeUnitLimit }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: priorityFeeMicroLamports }),
    ...params.instructions,
  ];
  const finalMsg = new TransactionMessage({
    payerKey: params.payer,
    recentBlockhash: blockhash,
    instructions: finalIxs,
  }).compileToV0Message(alts);
  const transaction = new VersionedTransaction(finalMsg);
  const serializedBase64 = Buffer.from(transaction.serialize()).toString("base64");

  return {
    transaction,
    serializedBase64,
    blockhash,
    lastValidBlockHeight,
    simulatedUnits,
    computeUnitLimit,
    priorityFeeMicroLamports,
  };
}

/**
 * Signs a compiled v0 transaction and submits it through the Helius staked sender,
 * confirming against the transaction's blockhash & lastValidBlockHeight.
 */
export async function sendAndConfirmStakedV0(params: {
  rpc: RpcFailoverManager;
  compiled: CompiledV0TxResult;
  signers: Keypair[];
}): Promise<string> {
  params.compiled.transaction.sign(params.signers);
  const raw = params.compiled.transaction.serialize();
  const signature = await params.rpc.sendRawTransactionStaked(raw, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });

  const confirmConn = params.rpc.getSendConnection();
  await confirmConn.confirmTransaction(
    {
      signature,
      blockhash: params.compiled.blockhash,
      lastValidBlockHeight: params.compiled.lastValidBlockHeight,
    },
    "confirmed",
  );
  return signature;
}
