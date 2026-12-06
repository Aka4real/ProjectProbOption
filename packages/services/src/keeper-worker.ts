import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import Fastify, { type FastifyInstance } from "fastify";
import {
  getAccount,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  VersionedTransaction,
} from "@solana/web3.js";
import type { MarketAccount } from "@pm-amm/sdk";
import {
  callCeiling,
  computeAlpha,
  priceCall,
  pricePut,
  putCeiling,
} from "@prob-option/math";
import {
  BPS_DENOM,
  ceilMulDiv,
  createRpcFailoverFromEnv,
  type DecodedOptionSeries,
  DEVNET_USDC_MINT,
  estimateExecutableIntrinsicUsdc,
  floorMulDiv,
  MAINNET_USDC_MINT,
  marketState,
  type OptionSideCode,
  PRICE_SCALE,
  PROB_OPTION_PROGRAM_ID,
  PROB_PERPS_PROGRAM_ID,
  ProbOptionClient,
  ProbPerpsClient,
  type RpcFailoverManager,
  SIDE_CALL,
} from "@prob-option/sdk";
import { runPerpKeeperAndDeltaHedgeOnce } from "./perp-delta-hedger.js";
import { compileSimulatedV0Tx, sendAndConfirmStakedV0 } from "./tx-builder.js";

export const MAX_QUOTE_AGE_MS = 15_000;
export const DEFAULT_MIN_PREMIUM_FLOOR_RAW = 10_000n; // $0.01 minimum ask floor
export const DEFAULT_ASK_SPREAD_BPS = 250; // 2.5% over BVN fair / executable intrinsic
export const DEFAULT_BID_SPREAD_BPS = 300; // 3.0% early take-profit spread under BVN fair

export class StaleMarketStateError extends Error {
  constructor(ageMs: number) {
    super(`Market state quote is stale (${ageMs}ms > ${MAX_QUOTE_AGE_MS}ms limit)`);
    this.name = "StaleMarketStateError";
  }
}

export interface KeeperQuoteInput {
  market: MarketAccount;
  side: OptionSideCode;
  strikeBps: number;
  optionExpiryTs: number;
  eventExpiryTs: number;
  /** Timestamp (ms) when `market` was fetched from RPC. Quotes > 15s old are rejected. */
  marketFetchedAtMs: number;
  nowMs?: number;
  minPremiumFloorRaw?: bigint;
  askSpreadBps?: number;
  bidSpreadBps?: number;
  slippageBps?: number;
}

export interface KeeperQuoteResult {
  spotPrice: number;
  alpha: number;
  bvnFairRaw: bigint;
  executableIntrinsicPerUnitRaw: bigint;
  boundedCeilingRaw: bigint;
  /** Safe ask price: >= max(minPremiumFloor, executableIntrinsic + spread) and <= bounded ceiling. */
  askPricePerUnitRaw: bigint;
  /** Max early take-profit buyback bid per unit: floor(bvnFair * (1 - bidSpread)). */
  earlyTakeProfitBidPerUnitRaw: bigint;
  quotedAtMs: number;
  expiresAtMs: number;
}

/**
 * BVN Quoter with Live Freshness Gate (< 15s) & Executable Intrinsic-Value Floor.
 * Never quotes an ask below `max(minPremiumFloor, executableIntrinsic + spread)`
 * or above the bounded-outcome superhedging ceiling (`P0*(1-K)` / `K*(1-P0)`).
 */
export function computeKeeperQuote(input: KeeperQuoteInput): KeeperQuoteResult {
  const nowMs = input.nowMs ?? Date.now();
  const ageMs = nowMs - input.marketFetchedAtMs;
  if (ageMs > MAX_QUOTE_AGE_MS || ageMs < -5_000) {
    throw new StaleMarketStateError(ageMs);
  }

  const nowSec = Math.floor(nowMs / 1000);
  const state = marketState(input.market, nowSec);
  if (state.resolved || state.expired || nowSec >= input.optionExpiryTs) {
    throw new Error("Market or option series is expired/resolved");
  }

  const strike = input.strikeBps / 10_000;
  const p0 = Math.min(0.9999, Math.max(0.0001, state.price));
  const alpha = computeAlpha(nowSec, input.optionExpiryTs, input.eventExpiryTs);

  const bvnFairFloat =
    input.side === SIDE_CALL ? priceCall(p0, strike, alpha) : pricePut(p0, strike, alpha);
  const ceilingFloat =
    input.side === SIDE_CALL ? callCeiling(p0, strike) : putCeiling(p0, strike);
  const maxPayoutRaw =
    input.side === SIDE_CALL
      ? BigInt(10_000 - input.strikeBps) * 100n
      : BigInt(input.strikeBps) * 100n;

  const bvnFairRaw = BigInt(Math.round(bvnFairFloat * 1_000_000));
  const boundedCeilingRaw = BigInt(Math.floor(ceilingFloat * 1_000_000));
  const hardMaxAskRaw =
    (boundedCeilingRaw < maxPayoutRaw ? boundedCeilingRaw : maxPayoutRaw) - 1n;

  const slippageBps = input.slippageBps ?? 100;
  const askSpreadBps = input.askSpreadBps ?? DEFAULT_ASK_SPREAD_BPS;
  const bidSpreadBps = input.bidSpreadBps ?? DEFAULT_BID_SPREAD_BPS;
  const minFloor = input.minPremiumFloorRaw ?? DEFAULT_MIN_PREMIUM_FLOOR_RAW;

  const intrQuote = estimateExecutableIntrinsicUsdc(
    input.market,
    input.side,
    input.strikeBps,
    PRICE_SCALE, // 1 whole contract (1_000_000 raw units)
    slippageBps,
    nowSec,
  );
  const execIntrPerUnit = intrQuote.executableIntrinsicUsdcRaw;

  // Spread buffer added above executable intrinsic so keeper is never arbed via atomic exercise
  const intrinsicSpreadBuffer = ceilMulDiv(
    execIntrPerUnit > 0n ? execIntrPerUnit : PRICE_SCALE / 100n,
    BigInt(askSpreadBps),
    BPS_DENOM,
  );
  const intrinsicFloor = execIntrPerUnit + intrinsicSpreadBuffer;
  const askFloor = minFloor > intrinsicFloor ? minFloor : intrinsicFloor;

  const bvnWithSpread = ceilMulDiv(bvnFairRaw, BPS_DENOM + BigInt(askSpreadBps), BPS_DENOM);
  let askPricePerUnitRaw = bvnWithSpread > askFloor ? bvnWithSpread : askFloor;
  if (askPricePerUnitRaw > hardMaxAskRaw && hardMaxAskRaw > 0n) {
    askPricePerUnitRaw = hardMaxAskRaw;
  }

  // Early take-profit bid strictly floored at <= floor(bvnFair * (1 - bidSpread)) and <= ceiling
  const rawBid = floorMulDiv(bvnFairRaw, BPS_DENOM - BigInt(bidSpreadBps), BPS_DENOM);
  const earlyTakeProfitBidPerUnitRaw = rawBid <= boundedCeilingRaw ? rawBid : boundedCeilingRaw;

  return {
    spotPrice: state.price,
    alpha,
    bvnFairRaw,
    executableIntrinsicPerUnitRaw: execIntrPerUnit,
    boundedCeilingRaw,
    askPricePerUnitRaw,
    earlyTakeProfitBidPerUnitRaw,
    quotedAtMs: nowMs,
    expiresAtMs: input.marketFetchedAtMs + MAX_QUOTE_AGE_MS,
  };
}

export interface EarlyTakeProfitValidationInput {
  transaction: VersionedTransaction;
  keeperPubkey: PublicKey;
  quoteMint: PublicKey;
  activeSeries: DecodedOptionSeries;
  market: MarketAccount;
  marketFetchedAtMs: number;
  maxNotionalPerTxRaw: bigint;
  keeperUsdcBalanceRaw: bigint;
  minKeeperUsdcBufferRaw?: bigint;
  bidSpreadBps?: number;
  nowMs?: number;
}

export interface EarlyTakeProfitValidationResult {
  ok: true;
  optionQtyRaw: bigint;
  usdcPayoutRaw: bigint;
  maxAllowedPayoutRaw: bigint;
  userPubkey: PublicKey;
  quote: KeeperQuoteResult;
}

interface DecodedSplTransfer {
  kind: "transfer" | "transferChecked";
  source: PublicKey;
  destination: PublicKey;
  authority: PublicKey;
  mint?: PublicKey;
  amount: bigint;
}

function decodeStrictSplTransfer(
  data: Uint8Array,
  accountKeys: PublicKey[],
  accountIndices: number[],
): DecodedSplTransfer {
  if (data.length === 0) {
    throw new Error("Empty SPL Token instruction data");
  }
  const disc = data[0];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);

  // SPL Token Transfer (opcode = 3): [source, dest, authority], data = [3, amount: u64 LE]
  if (disc === 3) {
    if (data.length !== 9 || accountIndices.length !== 3) {
      throw new Error("Malformed SPL Transfer instruction");
    }
    return {
      kind: "transfer",
      source: accountKeys[accountIndices[0]],
      destination: accountKeys[accountIndices[1]],
      authority: accountKeys[accountIndices[2]],
      amount: view.getBigUint64(1, true),
    };
  }

  // SPL Token TransferChecked (opcode = 12): [source, mint, dest, authority], data = [12, amount: u64 LE, decimals: u8]
  if (disc === 12) {
    if (data.length !== 10 || accountIndices.length !== 4) {
      throw new Error("Malformed SPL TransferChecked instruction");
    }
    return {
      kind: "transferChecked",
      source: accountKeys[accountIndices[0]],
      mint: accountKeys[accountIndices[1]],
      destination: accountKeys[accountIndices[2]],
      authority: accountKeys[accountIndices[3]],
      amount: view.getBigUint64(1, true),
    };
  }

  throw new Error(`Disallowed SPL Token instruction opcode: ${disc}`);
}

/**
 * Strict Instruction-Allowlist Validator for Atomic Early Take-Profit Co-Signing
 * (Section 7 #2 of `PROBOPTION_V3_1_MASTER.md`):
 *   (a) ONLY ComputeBudget (SetComputeUnitLimit / SetComputeUnitPrice) + EXACTLY 2 SPL Token transfers
 *   (b) Incoming transfer moves active `OptionSeries.position_mint` into keeper's canonical position ATA
 *   (c) Keeper USDC payout <= floor(qty * BVN_fair_bid * (1 - spread)) from a FRESH (< 15s) quote
 *   (d) Payout <= `max_notional_per_tx` when non-zero ($25 on Mainnet)
 *   (e) Sufficient keeper USDC buffer remaining after payout
 *   (f) Rejects address table lookups and ensures keeper is NEVER the fee payer
 */
export function validateEarlyTakeProfitTx(
  input: EarlyTakeProfitValidationInput,
): EarlyTakeProfitValidationResult {
  const msg = input.transaction.message;

  // Reject unresolved ALT lookups to guarantee every static account key is verified explicitly
  if ("addressTableLookups" in msg && msg.addressTableLookups.length > 0) {
    throw new Error("Early Take-Profit allowlist rejects address lookup tables");
  }

  const staticKeys = msg.staticAccountKeys;
  if (staticKeys.length === 0) {
    throw new Error("Empty transaction account keys");
  }

  // Keeper MUST NEVER be the transaction fee payer (index 0)
  const feePayer = staticKeys[0];
  if (feePayer.equals(input.keeperPubkey)) {
    throw new Error("Keeper cannot be the fee payer on an Early Take-Profit transaction");
  }

  // Verify series is active & unexpired
  const nowMs = input.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  if (nowSec > input.activeSeries.optionExpiryTs) {
    throw new Error("Option series is expired; Early Take-Profit disabled");
  }

  const compiledIxs = msg.compiledInstructions;
  const splTransfers: DecodedSplTransfer[] = [];

  for (const ix of compiledIxs) {
    const programId = staticKeys[ix.programIdIndex];
    if (programId.equals(ComputeBudgetProgram.programId)) {
      // Allow ONLY SetComputeUnitLimit (2) or SetComputeUnitPrice (3)
      const cbOp = ix.data[0];
      if (cbOp !== 2 && cbOp !== 3) {
        throw new Error(`Disallowed ComputeBudget instruction opcode: ${cbOp}`);
      }
      continue;
    }

    if (programId.equals(TOKEN_PROGRAM_ID)) {
      splTransfers.push(decodeStrictSplTransfer(ix.data, staticKeys, ix.accountKeyIndexes));
      continue;
    }

    throw new Error(`Non-allowlisted program in Early Take-Profit tx: ${programId.toBase58()}`);
  }

  // (a) Must contain EXACTLY 2 SPL Token transfers
  if (splTransfers.length !== 2) {
    throw new Error(
      `Early Take-Profit tx must contain exactly 2 SPL transfers, found ${splTransfers.length}`,
    );
  }

  const expectedKeeperPosAta = getAssociatedTokenAddressSync(
    input.activeSeries.positionMint,
    input.keeperPubkey,
    true,
    TOKEN_PROGRAM_ID,
  );
  const expectedKeeperQuoteAta = getAssociatedTokenAddressSync(
    input.quoteMint,
    input.keeperPubkey,
    true,
    TOKEN_PROGRAM_ID,
  );

  // Identify incoming option transfer (user -> keeperPosAta) and outgoing USDC transfer (keeperQuoteAta -> user)
  const incoming = splTransfers.find((t) => t.destination.equals(expectedKeeperPosAta));
  const outgoing = splTransfers.find((t) => t.source.equals(expectedKeeperQuoteAta));

  if (!incoming || !outgoing || incoming === outgoing) {
    throw new Error(
      "Early Take-Profit tx must pair user->keeper position transfer with keeper->user USDC transfer",
    );
  }

  // (b) Incoming option transfer checks
  if (incoming.authority.equals(input.keeperPubkey)) {
    throw new Error("Keeper cannot authorize incoming option leg");
  }
  if (incoming.mint && !incoming.mint.equals(input.activeSeries.positionMint)) {
    throw new Error("Incoming transfer mint does not match active OptionSeries.position_mint");
  }
  const expectedUserPosAta = getAssociatedTokenAddressSync(
    input.activeSeries.positionMint,
    incoming.authority,
    true,
    TOKEN_PROGRAM_ID,
  );
  if (!incoming.source.equals(expectedUserPosAta)) {
    throw new Error("Incoming option transfer source must be user's canonical position ATA");
  }
  if (incoming.amount <= 0n) {
    throw new Error("Incoming option transfer qty must be > 0");
  }

  // Outgoing keeper USDC leg checks
  if (!outgoing.authority.equals(input.keeperPubkey)) {
    throw new Error("Outgoing USDC transfer authority must be keeper");
  }
  if (outgoing.mint && !outgoing.mint.equals(input.quoteMint)) {
    throw new Error("Outgoing transfer mint does not match quoteMint");
  }
  const expectedUserQuoteAta = getAssociatedTokenAddressSync(
    input.quoteMint,
    incoming.authority,
    true,
    TOKEN_PROGRAM_ID,
  );
  if (!outgoing.destination.equals(expectedUserQuoteAta)) {
    throw new Error("Outgoing USDC destination must be user's canonical quote ATA");
  }
  if (outgoing.amount <= 0n) {
    throw new Error("Outgoing USDC payout must be > 0");
  }

  // (c) Quote freshness (< 15s) & BVN fair bid cap
  const quote = computeKeeperQuote({
    market: input.market,
    side: input.activeSeries.side,
    strikeBps: input.activeSeries.strikeBps,
    optionExpiryTs: input.activeSeries.optionExpiryTs,
    eventExpiryTs: input.activeSeries.eventExpiryTs,
    marketFetchedAtMs: input.marketFetchedAtMs,
    nowMs,
    bidSpreadBps: input.bidSpreadBps,
  });

  const maxAllowedPayoutRaw = floorMulDiv(
    incoming.amount,
    quote.earlyTakeProfitBidPerUnitRaw,
    PRICE_SCALE,
  );
  if (outgoing.amount > maxAllowedPayoutRaw) {
    throw new Error(
      `Overpriced Early Take-Profit payout: requested ${outgoing.amount} > max fair bid ${maxAllowedPayoutRaw}`,
    );
  }

  // (d) Notional cap check ($25 on Mainnet when maxNotionalPerTxRaw > 0)
  if (input.maxNotionalPerTxRaw > 0n && outgoing.amount > input.maxNotionalPerTxRaw) {
    throw new Error(
      `Early Take-Profit payout ${outgoing.amount} exceeds max_notional_per_tx (${input.maxNotionalPerTxRaw})`,
    );
  }

  // (e) Sufficient keeper USDC buffer check
  const minBuffer = input.minKeeperUsdcBufferRaw ?? 1_000_000n; // keep >= 1 USDC buffer
  if (input.keeperUsdcBalanceRaw < outgoing.amount + minBuffer) {
    throw new Error(
      `Insufficient keeper USDC buffer: balance=${input.keeperUsdcBalanceRaw}, payout=${outgoing.amount}, buffer=${minBuffer}`,
    );
  }

  return {
    ok: true,
    optionQtyRaw: incoming.amount,
    usdcPayoutRaw: outgoing.amount,
    maxAllowedPayoutRaw,
    userPubkey: incoming.authority,
    quote,
  };
}

/**
 * Permissionless settlement crank: scans all series, settles eligible writers
 * (`now > optionExpiryTs || writer.entryEpoch < series.assignmentEpoch`),
 * and closes empty expired series to reclaim rent.
 */
export async function runSettlementCrankOnce(params: {
  sdk: ProbOptionClient;
  rpc: RpcFailoverManager;
  cranker: Keypair;
}): Promise<{ writersSettled: number; seriesClosed: number; signatures: string[] }> {
  const [config, allSeries] = await Promise.all([
    params.sdk.fetchProtocolConfig(),
    params.sdk.fetchAllSeries(),
  ]);
  if (!config) return { writersSettled: 0, seriesClosed: 0, signatures: [] };

  const nowSec = Math.floor(Date.now() / 1000);
  const signatures: string[] = [];
  let writersSettled = 0;
  let seriesClosed = 0;

  for (const s of allSeries) {
    const isExpired = nowSec > s.optionExpiryTs;
    const activeWriters = s.writers.filter((w) => w.active);
    const activeAsks = s.asks.filter((a) => a.active);

    for (const w of activeWriters) {
      if (isExpired || w.entryEpoch < s.assignmentEpoch) {
        const ixs = await params.sdk.buildSettleWriterIxs({
          cranker: params.cranker.publicKey,
          writer: w.writer,
          series: s,
        });
        const compiled = await compileSimulatedV0Tx({
          rpc: params.rpc,
          payer: params.cranker.publicKey,
          instructions: ixs,
        });
        const sig = await sendAndConfirmStakedV0({
          rpc: params.rpc,
          compiled,
          signers: [params.cranker],
        });
        signatures.push(sig);
        writersSettled += 1;
      }
    }

    if (isExpired && activeAsks.length === 0 && activeWriters.length === 0) {
      const ixs = await params.sdk.buildCloseSeriesIxs({
        closer: params.cranker.publicKey,
        series: s,
        config,
      });
      const compiled = await compileSimulatedV0Tx({
        rpc: params.rpc,
        payer: params.cranker.publicKey,
        instructions: ixs,
      });
      const sig = await sendAndConfirmStakedV0({
        rpc: params.rpc,
        compiled,
        signers: [params.cranker],
      });
      signatures.push(sig);
      seriesClosed += 1;
    }
  }

  return { writersSettled, seriesClosed, signatures };
}

export interface KeeperAppConfig {
  keeperKeypair: Keypair;
  sdk: ProbOptionClient;
  rpc: RpcFailoverManager;
  quoteMint: PublicKey;
  minKeeperUsdcBufferRaw?: bigint;
  bidSpreadBps?: number;
}

/**
 * Internal localhost-only Fastify service for `keeper-worker` (Process 2):
 * NEVER bind to `0.0.0.0` — strictly `127.0.0.1` so only local `api-indexer` can request co-signs.
 */
export function createKeeperInternalApp(cfg: KeeperAppConfig): FastifyInstance {
  const app = Fastify({ logger: false });

  app.get("/internal/health", async () => ({
    status: "ok",
    keeper: cfg.keeperKeypair.publicKey.toBase58(),
    rpc: cfg.rpc.getStatus(),
  }));

  app.post<{
    Body: { seriesPda: string; transactionBase64: string };
  }>("/internal/cosign-take-profit", async (req, reply) => {
    try {
      const { seriesPda, transactionBase64 } = req.body;
      if (!seriesPda || !transactionBase64) {
        return reply.code(400).send({ error: "seriesPda and transactionBase64 are required" });
      }

      const seriesKey = new PublicKey(seriesPda);
      const [config, series] = await Promise.all([
        cfg.sdk.fetchProtocolConfig(),
        cfg.sdk.fetchSeries(seriesKey),
      ]);
      if (!config || !series) {
        return reply.code(404).send({ error: "ProtocolConfig or OptionSeries not found" });
      }

      const fetchedAtMs = Date.now();
      const market = await cfg.sdk.pmAmm.fetchMarket(series.pmAmmMarket);
      if (!market) {
        return reply.code(404).send({ error: "Underlying $PREDICT pm-AMM market not found" });
      }

      const keeperQuoteAta = getAssociatedTokenAddressSync(
        cfg.quoteMint,
        cfg.keeperKeypair.publicKey,
        true,
        TOKEN_PROGRAM_ID,
      );
      const keeperQuoteAcc = await cfg.rpc.withReadFailover((conn) =>
        getAccount(conn, keeperQuoteAta, "confirmed", TOKEN_PROGRAM_ID),
      );

      const tx = VersionedTransaction.deserialize(Buffer.from(transactionBase64, "base64"));
      const validation = validateEarlyTakeProfitTx({
        transaction: tx,
        keeperPubkey: cfg.keeperKeypair.publicKey,
        quoteMint: cfg.quoteMint,
        activeSeries: series,
        market,
        marketFetchedAtMs: fetchedAtMs,
        maxNotionalPerTxRaw: config.maxNotionalPerTx,
        keeperUsdcBalanceRaw: keeperQuoteAcc.amount,
        minKeeperUsdcBufferRaw: cfg.minKeeperUsdcBufferRaw,
        bidSpreadBps: cfg.bidSpreadBps,
      });

      // Co-sign the validated Atomic Early Take-Profit transaction with the restricted keeper key
      tx.sign([cfg.keeperKeypair]);

      return reply.send({
        ok: true,
        cosignedTransactionBase64: Buffer.from(tx.serialize()).toString("base64"),
        optionQtyRaw: validation.optionQtyRaw.toString(),
        usdcPayoutRaw: validation.usdcPayoutRaw.toString(),
        maxAllowedPayoutRaw: validation.maxAllowedPayoutRaw.toString(),
        expiresAtMs: validation.quote.expiresAtMs,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return reply.code(400).send({ ok: false, error: message });
    }
  });

  return app;
}

function loadKeypair(filePath: string): Keypair {
  const resolved = filePath.replace(/^~/, homedir());
  const raw = JSON.parse(readFileSync(resolved, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

async function runCli(): Promise<void> {
  const cluster = (process.env.CLUSTER as "devnet" | "mainnet-beta") ?? "devnet";
  const quoteMint = cluster === "mainnet-beta" ? MAINNET_USDC_MINT : DEVNET_USDC_MINT;
  const programId = process.env.PROB_OPTION_PROGRAM_ID
    ? new PublicKey(process.env.PROB_OPTION_PROGRAM_ID)
    : PROB_OPTION_PROGRAM_ID;
  const perpsProgramId = process.env.PROB_PERPS_PROGRAM_ID
    ? new PublicKey(process.env.PROB_PERPS_PROGRAM_ID)
    : PROB_PERPS_PROGRAM_ID;
  const keypairPath = process.env.KEEPER_KEYPAIR_PATH || "~/.config/solana/id.json";
  const keeperKeypair = loadKeypair(keypairPath);
  const port = Number(process.env.KEEPER_INTERNAL_PORT ?? 8788);

  const rpc = createRpcFailoverFromEnv(process.env, cluster);
  const sdk = new ProbOptionClient({
    connection: rpc.getReadConnection(),
    quoteMint,
    programId,
  });
  const perpsSdk = new ProbPerpsClient({
    connection: rpc.getReadConnection(),
    quoteMint,
    programId: perpsProgramId,
  });

  const app = createKeeperInternalApp({
    keeperKeypair,
    sdk,
    rpc,
    quoteMint,
  });

  // Strictly bind to 127.0.0.1 (internal localhost only!)
  await app.listen({ host: "127.0.0.1", port });
  console.log(
    `[keeper-worker] Listening on http://127.0.0.1:${port} (cluster=${cluster}, keeper=${keeperKeypair.publicKey.toBase58()})`,
  );

  // Periodic permissionless Options settlement crank + Event Perps funding/cutoff/delta-hedger every 60s
  setInterval(() => {
    void runSettlementCrankOnce({ sdk, rpc, cranker: keeperKeypair }).catch((err) => {
      console.error("[keeper-worker] settlement crank error:", err);
    });
    void runPerpKeeperAndDeltaHedgeOnce({ perpsSdk, rpc, keeper: keeperKeypair }).catch((err) => {
      console.error("[keeper-worker] event-perp crank/delta-hedge error:", err);
    });
  }, 60_000);
}

const isDirectEntry =
  process.argv[1] &&
  (process.argv[1].endsWith("keeper-worker.ts") || process.argv[1].endsWith("keeper-worker.js"));
if (isDirectEntry) {
  runCli().catch((err) => {
    console.error("[keeper-worker] fatal:", err);
    process.exit(1);
  });
}
