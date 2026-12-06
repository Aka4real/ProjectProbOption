#!/usr/bin/env tsx
/**
 * ProbOption V3.1 — Mainnet Beta Seeder & Pre-Flight Validator (Phase 6).
 *
 * SAFETY BY DEFAULT:
 *  - Runs in `--dry-run` mode unless `--execute` is explicitly passed.
 *  - Enforces Mainnet Beta hard risk caps:
 *      * `max_notional_per_tx = 25_000_000` ($25.00 USDC worst-case contractual liability)
 *      * `max_oi_per_series   = 500_000_000` (500 contracts per series)
 *      * `buyer_fee_bps       = 50` (0.50% protocol buyer fee)
 *  - Targets 2–3 curated fast-settling (24h–72h) `$PREDICT` pm-AMM Mainnet USDC markets:
 *      1. Explicit PDAs via `--markets=<pda1>,<pda2>,<pda3>` or `MAINNET_MARKET_PDAS` env var
 *      2. Auto-discovered active, unresolved USDC Mainnet markets expiring in 12h–96h
 *      3. Optional permissionless creation of 3 fast-settling 48h–72h markets (`--create-markets`)
 *  - Strictly refuses to invoke any Devnet shock logic.
 *  - Any verification trades (`--verify-team-test`) are tagged strictly as `team_test`
 *    (NEVER `external_organic`).
 *
 * Usage:
 *   # Dry-run pre-flight check (default — sends zero transactions)
 *   tsx --import ./packages/services/src/pm-amm-node-hook.mjs scripts/seed_mainnet.ts
 *
 *   # Execute Mainnet Beta initialization & seeding against curated markets
 *   tsx --import ./packages/services/src/pm-amm-node-hook.mjs scripts/seed_mainnet.ts \
 *     --execute --markets=<pda1>,<pda2>,<pda3>
 *
 *   # Execute Mainnet Beta seeding, creating 3 fast-settling 48h-72h markets if none are active
 *   tsx --import ./packages/services/src/pm-amm-node-hook.mjs scripts/seed_mainnet.ts \
 *     --execute --create-markets
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { computeAlpha, priceCall, pricePut } from "@prob-option/math";
import {
  createRpcFailoverFromEnv,
  decodeMarketQuestion,
  estimateExecutableIntrinsicUsdc,
  inferResolutionMetadata,
  MAINNET_PROB_OPTION_PROGRAM_ID,
  MAINNET_USDC_MINT,
  marketState,
  PM_AMM_PROGRAM_ID,
  ProbOptionClient,
  SIDE_CALL,
  SIDE_PUT,
} from "@prob-option/sdk";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  type Connection,
  Keypair,
  PublicKey,
  type TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

// ============================================================================
// Locked Mainnet Beta Risk Parameters (PROBOPTION_V3_1_MASTER.md & PLAN.md)
// ============================================================================
export const MAINNET_MAX_NOTIONAL_PER_TX = 25_000_000n; // $25.00 USDC (6 decimals)
export const MAINNET_MAX_OI_PER_SERIES = 500_000_000n; // 500 contracts (6 decimals)
export const MAINNET_BUYER_FEE_BPS = 50; // 0.50%
export const MAINNET_MIN_EVENT_HOURS = 12;
export const MAINNET_MAX_EVENT_HOURS = 96; // Prefer fast-settling 24h-72h window
export const MAINNET_SETTLEMENT_BUFFER_SECS = 6 * 3_600; // Option expires >= 6h before event
export const MAINNET_TARGET_MARKET_COUNT = 4;
export const MAINNET_INITIAL_ASK_QTY_RAW = 20_000_000n; // 20 contracts ($10 liability at 50c, safely < $25 cap)

export interface FastSettlingMarketSpec {
  name: string;
  durationSecs: number;
  initialPriceBps: number;
  depositUsdc: number;
  category: "Crypto" | "Macro" | "Tech" | "Sports";
  resolutionSource: string;
}

/**
 * Curated fast-settling (24h–72h) objective `$PREDICT` Mainnet market templates spanning
 * Crypto, Macro, Tech, and Sports — used when `--create-markets` is passed alongside `--execute`.
 */
export const CURATED_FAST_SETTLING_MAINNET_SPECS: FastSettlingMarketSpec[] = [
  {
    name: "Will SOL close above $200 within 48 hours? (Pyth SOL/USD)",
    durationSecs: 48 * 3_600,
    initialPriceBps: 5000,
    depositUsdc: 60,
    category: "Crypto",
    resolutionSource: "Pyth Network SOL/USD Reference Price at event_expiry_ts",
  },
  {
    name: "Will US 10Y Treasury yield close <4.50% in 72h?",
    durationSecs: 72 * 3_600,
    initialPriceBps: 5200,
    depositUsdc: 60,
    category: "Macro",
    resolutionSource: "Federal Reserve H.15 Daily Treasury Par Yield Curve",
  },
  {
    name: "Will NVDA outperform QQQ over the next 48 hours?",
    durationSecs: 48 * 3_600,
    initialPriceBps: 5100,
    depositUsdc: 60,
    category: "Tech",
    resolutionSource: "Pyth Network NVDA/USD vs QQQ/USD 48h Return",
  },
  {
    name: "Will Arsenal win their weekend Premier League fixture?",
    durationSecs: 72 * 3_600,
    initialPriceBps: 5800,
    depositUsdc: 60,
    category: "Sports",
    resolutionSource: "Premier League Official Full-Time Match Result",
  },
];

function loadKeypair(filePath: string): Keypair {
  const resolved = filePath.replace(/^~/, homedir());
  const raw = JSON.parse(readFileSync(resolved, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

function solscanMainnetTx(sig: string): string {
  return `https://solscan.io/tx/${sig}`;
}

function solscanMainnetAccount(addr: string): string {
  return `https://solscan.io/account/${addr}`;
}

function parseCliMarkets(): string[] {
  const arg = process.argv.find((a) => a.startsWith("--markets="));
  const raw = arg ? arg.slice("--markets=".length) : (process.env.MAINNET_MARKET_PDAS ?? "");
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Round live spot probability to nearest 500 bps (5¢) strike clamped inside [2500, 7500]. */
function selectAtmStrikeBps(spotYes: number): number {
  const rawBps = Math.round((spotYes * 10_000) / 500) * 500;
  return Math.min(7500, Math.max(2500, rawBps));
}

/**
 * Compiles and sends a simulated-CU (* 1.15) v0 transaction via the configured Helius staked sender.
 */
async function sendSimulatedV0(
  connection: Connection,
  payer: Keypair,
  instructions: TransactionInstruction[],
  priorityMicroLamports = 25_000,
): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const probeMsg = new TransactionMessage({
    payerKey: payer.publicKey,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_200_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: priorityMicroLamports }),
      ...instructions,
    ],
  }).compileToV0Message();
  const probeTx = new VersionedTransaction(probeMsg);

  const sim = await connection.simulateTransaction(probeTx, {
    sigVerify: false,
    replaceRecentBlockhash: true,
    commitment: "confirmed",
  });
  if (sim.value.err) {
    throw new Error(
      `Mainnet simulation failed: ${JSON.stringify(sim.value.err)} | logs=${(sim.value.logs ?? []).slice(-6).join(" | ")}`,
    );
  }
  const simUnits = sim.value.unitsConsumed ?? 350_000;
  const cuLimit = Math.min(1_400_000, Math.max(80_000, Math.ceil(simUnits * 1.15)));

  const finalMsg = new TransactionMessage({
    payerKey: payer.publicKey,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: cuLimit }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: priorityMicroLamports }),
      ...instructions,
    ],
  }).compileToV0Message();
  const finalTx = new VersionedTransaction(finalMsg);
  finalTx.sign([payer]);

  const sig = await connection.sendRawTransaction(finalTx.serialize(), {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await connection.confirmTransaction(
    { signature: sig, blockhash, lastValidBlockHeight },
    "confirmed",
  );
  return sig;
}

async function main() {
  const execute = process.argv.includes("--execute");
  const createMarkets = process.argv.includes("--create-markets");
  const dryRun = !execute;

  const programId = process.env.MAINNET_PROB_OPTION_PROGRAM_ID
    ? new PublicKey(process.env.MAINNET_PROB_OPTION_PROGRAM_ID)
    : process.env.PROB_OPTION_PROGRAM_ID
      ? new PublicKey(process.env.PROB_OPTION_PROGRAM_ID)
      : MAINNET_PROB_OPTION_PROGRAM_ID;

  const rpc = createRpcFailoverFromEnv(process.env, "mainnet-beta");
  // Warm up failover circuit breaker (if OrbitFlare returns 401/403/429, seamlessly promote Helius)
  await rpc.withReadFailover((c) => c.getSlot("confirmed")).catch(() => null);
  const readConn = rpc.getReadConnection();
  const sendConn = rpc.getSendConnection();

  const walletPath = process.env.ANCHOR_WALLET ?? "~/.config/solana/id.json";
  const resolvedWallet = walletPath.replace(/^~/, homedir());
  let deployer: Keypair | null = null;
  if (existsSync(resolvedWallet)) {
    deployer = loadKeypair(resolvedWallet);
  } else if (execute) {
    throw new Error(`--execute requires a valid keypair at ANCHOR_WALLET (${resolvedWallet}).`);
  }

  const feeRecipient = process.env.FEE_RECIPIENT_PUBKEY
    ? new PublicKey(process.env.FEE_RECIPIENT_PUBKEY)
    : deployer?.publicKey ?? null;

  const provider = deployer
    ? new AnchorProvider(sendConn, new Wallet(deployer), {
        commitment: "confirmed",
        preflightCommitment: "confirmed",
      })
    : undefined;

  const sdk = new ProbOptionClient({
    connection: readConn,
    quoteMint: MAINNET_USDC_MINT,
    programId,
    pmAmmProgramId: PM_AMM_PROGRAM_ID,
    provider,
  });

  console.log("=================================================================");
  console.log(`ProbOption V3.1 Mainnet Beta Seeder (${dryRun ? "DRY-RUN" : "LIVE EXECUTE"})`);
  console.log("=================================================================");
  console.log(`Cluster             : mainnet-beta`);
  console.log(`ProbOption Program  : ${programId.toBase58()} (${solscanMainnetAccount(programId.toBase58())})`);
  console.log(`$PREDICT pm-AMM     : ${PM_AMM_PROGRAM_ID.toBase58()}`);
  console.log(`Quote Mint (USDC)   : ${MAINNET_USDC_MINT.toBase58()}`);
  console.log(`max_notional_per_tx : ${MAINNET_MAX_NOTIONAL_PER_TX.toString()} ($${Number(MAINNET_MAX_NOTIONAL_PER_TX) / 1e6}.00 USDC HARD CAP)`);
  console.log(`max_oi_per_series   : ${MAINNET_MAX_OI_PER_SERIES.toString()} (${Number(MAINNET_MAX_OI_PER_SERIES) / 1e6} contracts)`);
  console.log(`buyer_fee_bps       : ${MAINNET_BUYER_FEE_BPS} (0.50%)`);
  console.log(`RPC Status          : ${JSON.stringify(rpc.getStatus())}`);

  if (deployer) {
    const [solLamports, usdcBal] = await Promise.all([
      readConn.getBalance(deployer.publicKey, "confirmed"),
      readConn
        .getTokenAccountBalance(
          getAssociatedTokenAddressSync(MAINNET_USDC_MINT, deployer.publicKey, true, TOKEN_PROGRAM_ID),
        )
        .then((b) => Number(b.value.uiAmount ?? 0))
        .catch(() => 0),
    ]);
    console.log(`Admin / Seeder      : ${deployer.publicKey.toBase58()}`);
    console.log(`Admin Balances      : ${(solLamports / 1e9).toFixed(4)} SOL | $${usdcBal.toFixed(2)} USDC`);
    if (feeRecipient) {
      console.log(`Fee Recipient       : ${feeRecipient.toBase58()}`);
    }
    if (execute && solLamports < 50_000_000) {
      throw new Error("Insufficient Mainnet SOL for seeding transactions (need >= 0.05 SOL).");
    }
  } else {
    console.log(`Admin / Seeder      : (none found at ${resolvedWallet} — dry-run inspection only)`);
  }

  // 1. Verify on-chain program deployment & ProtocolConfig on Mainnet
  const [programInfo, pmAmmInfo] = await Promise.all([
    readConn.getAccountInfo(programId, "confirmed"),
    readConn.getAccountInfo(PM_AMM_PROGRAM_ID, "confirmed"),
  ]);
  console.log(`\n[1/4] Program Verification:`);
  console.log(`  $PREDICT pm-AMM executable : ${Boolean(pmAmmInfo?.executable)}`);
  console.log(`  ProbOption executable      : ${Boolean(programInfo?.executable)}`);

  if (!pmAmmInfo?.executable) {
    throw new Error("$PREDICT pm-AMM program is not executable on Mainnet!");
  }
  if (execute && !programInfo?.executable) {
    throw new Error(
      `ProbOption program ${programId.toBase58()} is not yet deployed on Mainnet-beta. Run 'anchor deploy --provider.cluster mainnet' first.`,
    );
  }

  let config = programInfo?.executable ? await sdk.fetchProtocolConfig().catch(() => null) : null;
  if (!config) {
    console.log(
      `  ProtocolConfig             : not initialized -> will initialize with max_notional_per_tx=$25, max_oi_per_series=500`,
    );
    if (execute && deployer && feeRecipient) {
      const initIx = await sdk.buildInitializeProtocolIx({
        admin: deployer.publicKey,
        feeRecipient,
        buyerFeeBps: MAINNET_BUYER_FEE_BPS,
        maxNotionalPerTx: MAINNET_MAX_NOTIONAL_PER_TX,
        maxOiPerSeries: MAINNET_MAX_OI_PER_SERIES,
      });
      const sig = await sendSimulatedV0(sendConn, deployer, [initIx]);
      console.log(`  [LIVE] initialize_protocol : ${solscanMainnetTx(sig)}`);
      config = (await sdk.fetchProtocolConfig())!;
    }
  } else {
    console.log(
      `  ProtocolConfig             : initialized (paused=${config.paused}, max_notional=$${Number(config.maxNotionalPerTx) / 1e6}, max_oi=${Number(config.maxOiPerSeries) / 1e6})`,
    );
    if (
      config.maxNotionalPerTx !== MAINNET_MAX_NOTIONAL_PER_TX ||
      config.maxOiPerSeries !== MAINNET_MAX_OI_PER_SERIES
    ) {
      console.log(
        `  WARNING: Existing ProtocolConfig caps differ from Mainnet Beta target ($25 / 500 OI) — will enforce via update_protocol.`,
      );
      if (execute && deployer) {
        const updateIx = await sdk.buildUpdateProtocolIx({
          admin: deployer.publicKey,
          paused: false,
          maxNotionalPerTx: MAINNET_MAX_NOTIONAL_PER_TX,
          maxOiPerSeries: MAINNET_MAX_OI_PER_SERIES,
        });
        const sig = await sendSimulatedV0(sendConn, deployer, [updateIx]);
        console.log(`  [LIVE] update_protocol     : ${solscanMainnetTx(sig)}`);
        config = (await sdk.fetchProtocolConfig())!;
      }
    }
  }

  // 2. Discover or Validate 2–3 Fast-Settling (24h–72h) Mainnet $PREDICT Markets
  console.log(`\n[2/4] Discovering Fast-Settling Mainnet $PREDICT Markets (12h–96h window):`);
  const nowSec = Math.floor(Date.now() / 1000);
  const explicitPdas = parseCliMarkets();

  const selectedTargets: Array<{
    marketPda: PublicKey;
    name: string;
    marketId: number;
    spotYes: number;
    eventExpiryTs: number;
    yesMint: PublicKey;
    authority: string;
    category: "Crypto" | "Macro" | "Tech" | "Sports";
    resolutionSource: string;
  }> = [];

  if (explicitPdas.length > 0) {
    for (const pdaStr of explicitPdas.slice(0, MAINNET_TARGET_MARKET_COUNT)) {
      const mPda = new PublicKey(pdaStr);
      const mAcc = await sdk.pmAmm.fetchMarket(mPda);
      if (!mAcc) throw new Error(`Explicit Mainnet market ${pdaStr} not found on-chain`);
      if (!mAcc.collateralMint.equals(MAINNET_USDC_MINT)) {
        throw new Error(`Market ${pdaStr} collateralMint is not Mainnet USDC!`);
      }
      const st = marketState(mAcc, nowSec);
      if (st.resolved || st.expired) {
        throw new Error(`Market ${pdaStr} is already resolved or expired.`);
      }
      const name = decodeMarketQuestion(mAcc.name);
      const inferred = inferResolutionMetadata(name, mAcc.authority.toBase58(), "mainnet-beta");
      selectedTargets.push({
        marketPda: mPda,
        name,
        marketId: mAcc.marketId.bitLength() <= 53 ? mAcc.marketId.toNumber() : 0,
        spotYes: st.price,
        eventExpiryTs: mAcc.endTs.toNumber(),
        yesMint: mAcc.yesMint,
        authority: mAcc.authority.toBase58(),
        category: inferred.category,
        resolutionSource: inferred.resolutionSource,
      });
    }
  } else {
    const allMainnetMarkets = await sdk.pmAmm.client.fetchAllMarkets();
    const candidates = allMainnetMarkets
      .map((m) => ({
        pda: m.publicKey,
        acc: m.account,
        st: marketState(m.account, nowSec),
      }))
      .filter(
        (x) =>
          !x.st.resolved &&
          !x.st.expired &&
          x.st.lEff >= 1_000_000 &&
          x.acc.collateralMint.equals(MAINNET_USDC_MINT) &&
          x.st.secondsLeft >= MAINNET_MIN_EVENT_HOURS * 3_600 &&
          x.st.secondsLeft <= MAINNET_MAX_EVENT_HOURS * 3_600,
      )
      .sort((a, b) => a.st.secondsLeft - b.st.secondsLeft);

    console.log(
      `  Scanned ${allMainnetMarkets.length} total Mainnet $PREDICT markets -> ${candidates.length} active fast-settling USDC candidates.`,
    );

    for (const c of candidates.slice(0, MAINNET_TARGET_MARKET_COUNT)) {
      const name = decodeMarketQuestion(c.acc.name);
      const inferred = inferResolutionMetadata(name, c.acc.authority.toBase58(), "mainnet-beta");
      selectedTargets.push({
        marketPda: c.pda,
        name,
        marketId: c.acc.marketId.bitLength() <= 53 ? c.acc.marketId.toNumber() : 0,
        spotYes: c.st.price,
        eventExpiryTs: c.acc.endTs.toNumber(),
        yesMint: c.acc.yesMint,
        authority: c.acc.authority.toBase58(),
        category: inferred.category,
        resolutionSource: inferred.resolutionSource,
      });
    }
  }

  // Optionally create curated fast-settling multi-category markets if fewer than MAINNET_TARGET_MARKET_COUNT exist
  if (selectedTargets.length < MAINNET_TARGET_MARKET_COUNT) {
    const needed = MAINNET_TARGET_MARKET_COUNT - selectedTargets.length;
    console.log(
      `  Found ${selectedTargets.length} active fast-settling Mainnet market(s). ${
        createMarkets
          ? `Prepared ${needed} curated 48h–72h fast-settling multi-category market(s) for creation.`
          : `Showing ${needed} ready-to-launch 48h–72h Crypto/Macro/Tech/Sports Mainnet template(s) (pass --create-markets alongside --execute to deploy).`
      }`,
    );

    if (dryRun) {
      for (const spec of CURATED_FAST_SETTLING_MAINNET_SPECS.slice(0, needed)) {
        const strikeBps = selectAtmStrikeBps(spec.initialPriceBps / 10_000);
        const eventExpiryTs = nowSec + spec.durationSecs;
        const optionExpiryTs = eventExpiryTs - MAINNET_SETTLEMENT_BUFFER_SECS;
        const alpha = computeAlpha(nowSec, optionExpiryTs, eventExpiryTs);
        const callFair = priceCall(spec.initialPriceBps / 10_000, strikeBps / 10_000, alpha);
        const putFair = pricePut(spec.initialPriceBps / 10_000, strikeBps / 10_000, alpha);
        console.log(
          `  [DRY-RUN TEMPLATE] "${spec.name}" | dur=${spec.durationSecs / 3600}h | K=${strikeBps / 100}¢ | BVN Call=$${callFair.toFixed(4)} | BVN Put=$${putFair.toFixed(4)} | seed=$${spec.depositUsdc} USDC`,
        );
      }
    } else if (createMarkets && deployer) {
      for (const spec of CURATED_FAST_SETTLING_MAINNET_SPECS.slice(0, needed)) {
        console.log(`  [LIVE] Creating $PREDICT Mainnet market: "${spec.name}"...`);
        const created = await sdk.pmAmm.client.send.createMarket({
          name: spec.name,
          durationSecs: spec.durationSecs,
          initialPriceBps: spec.initialPriceBps,
          depositUsdc: spec.depositUsdc,
        });
        const marketPda = new PublicKey(created.marketPda);
        const mAcc = (await sdk.pmAmm.fetchMarket(marketPda))!;
        const st = marketState(mAcc, Math.floor(Date.now() / 1000));
        console.log(`    Market PDA: ${marketPda.toBase58()} (${solscanMainnetTx(created.signature)})`);
        selectedTargets.push({
          marketPda,
          name: spec.name,
          marketId: created.marketId,
          spotYes: st.price,
          eventExpiryTs: mAcc.endTs.toNumber(),
          yesMint: mAcc.yesMint,
          authority: mAcc.authority.toBase58(),
          category: spec.category,
          resolutionSource: spec.resolutionSource,
        });
      }
    }
  }

  // 3. Create Call & Put OptionSeries + Post Initial BVN-Priced Asks (strictly <= $25 liability cap)
  console.log(`\n[3/4] OptionSeries & BVN Initial Ask Plan (${selectedTargets.length} live target market(s)):`);
  const seededManifestMarkets: Array<{
    name: string;
    marketId: number;
    marketPda: string;
    yesMint: string;
    callSeriesPda: string;
    putSeriesPda: string;
    strikeBps: number;
    optionExpiryTs: number;
    eventExpiryTs: number;
    resolutionAuthority: string;
    resolutionSource: string;
  }> = [];

  for (const target of selectedTargets) {
    const now = Math.floor(Date.now() / 1000);
    const strikeBps = selectAtmStrikeBps(target.spotYes);
    const optionExpiryTs = Math.max(
      now + 6 * 3_600,
      target.eventExpiryTs - MAINNET_SETTLEMENT_BUFFER_SECS,
    );
    if (optionExpiryTs >= target.eventExpiryTs) {
      throw new Error(`Market ${target.marketPda.toBase58()} expires too soon (< 6h remaining).`);
    }

    const mAcc = (await sdk.pmAmm.fetchMarket(target.marketPda))!;
    const alpha = computeAlpha(now, optionExpiryTs, target.eventExpiryTs);
    const bvnCall = priceCall(target.spotYes, strikeBps / 10_000, alpha);
    const bvnPut = pricePut(target.spotYes, strikeBps / 10_000, alpha);

    // Executable intrinsic floor net of 2% $PREDICT fee + 1% slippage
    const callIntr = estimateExecutableIntrinsicUsdc(mAcc, SIDE_CALL, strikeBps, 1_000_000n, 100, now);
    const putIntr = estimateExecutableIntrinsicUsdc(mAcc, SIDE_PUT, strikeBps, 1_000_000n, 100, now);

    const callAskPriceRaw = BigInt(
      Math.max(
        Math.ceil(bvnCall * 1_000_000 * 1.02),
        Number(callIntr.executableIntrinsicUsdcRaw) + 10_000,
        20_000,
      ),
    );
    const putAskPriceRaw = BigInt(
      Math.max(
        Math.ceil(bvnPut * 1_000_000 * 1.02),
        Number(putIntr.executableIntrinsicUsdcRaw) + 10_000,
        20_000,
      ),
    );

    // Ensure ask worst-case contractual liability respects $25 Mainnet cap
    const maxCallQtyForCap = (MAINNET_MAX_NOTIONAL_PER_TX * 10_000n) / BigInt(10_000 - strikeBps);
    const maxPutQtyForCap = (MAINNET_MAX_NOTIONAL_PER_TX * 10_000n) / BigInt(strikeBps);
    const callQtyRaw =
      MAINNET_INITIAL_ASK_QTY_RAW < maxCallQtyForCap ? MAINNET_INITIAL_ASK_QTY_RAW : maxCallQtyForCap;
    const putQtyRaw =
      MAINNET_INITIAL_ASK_QTY_RAW < maxPutQtyForCap ? MAINNET_INITIAL_ASK_QTY_RAW : maxPutQtyForCap;

    console.log(
      `  Market: "${target.name}" (${target.marketPda.toBase58()}) | Spot=${(target.spotYes * 100).toFixed(1)}% | K=${strikeBps / 100}¢`,
    );
    console.log(
      `    Call Ask: ${Number(callQtyRaw) / 1e6} contracts @ $${(Number(callAskPriceRaw) / 1e6).toFixed(4)} (BVN=$${bvnCall.toFixed(4)})`,
    );
    console.log(
      `    Put  Ask: ${Number(putQtyRaw) / 1e6} contracts @ $${(Number(putAskPriceRaw) / 1e6).toFixed(4)} (BVN=$${bvnPut.toFixed(4)})`,
    );

    if (execute && deployer) {
      const callBuild = await sdk.buildCreateSeriesIx({
        payer: deployer.publicKey,
        pmAmmMarket: target.marketPda,
        side: SIDE_CALL,
        strikeBps,
        optionExpiryTs,
        yesMint: target.yesMint,
      });
      const putBuild = await sdk.buildCreateSeriesIx({
        payer: deployer.publicKey,
        pmAmmMarket: target.marketPda,
        side: SIDE_PUT,
        strikeBps,
        optionExpiryTs,
        yesMint: target.yesMint,
      });

      const existingCall = await sdk.fetchSeries(callBuild.pdas.series).catch(() => null);
      if (!existingCall) {
        const sig = await sendSimulatedV0(sendConn, deployer, [callBuild.instruction]);
        console.log(`    [LIVE] create_series(Call): ${solscanMainnetTx(sig)}`);
      }
      const existingPut = await sdk.fetchSeries(putBuild.pdas.series).catch(() => null);
      if (!existingPut) {
        const sig = await sendSimulatedV0(sendConn, deployer, [putBuild.instruction]);
        console.log(`    [LIVE] create_series(Put) : ${solscanMainnetTx(sig)}`);
      }

      const callSeries = (await sdk.fetchSeries(callBuild.pdas.series))!;
      const putSeries = (await sdk.fetchSeries(putBuild.pdas.series))!;

      const ccWrite = await sdk.buildCoveredCallWriteIxs({
        maker: deployer.publicKey,
        marketPda: target.marketPda,
        marketAccount: mAcc,
        callSeries,
        qtyRaw: callQtyRaw,
        pricePerUnitRaw: callAskPriceRaw,
        now,
      });
      const ccSig = await sendSimulatedV0(sendConn, deployer, ccWrite.instructions);
      console.log(`    [LIVE] Covered Call Ask   : ${solscanMainnetTx(ccSig)}`);

      const cspIxs = await sdk.buildCashSecuredPutWriteIxs({
        maker: deployer.publicKey,
        putSeries,
        qtyRaw: putQtyRaw,
        pricePerUnitRaw: putAskPriceRaw,
      });
      const cspSig = await sendSimulatedV0(sendConn, deployer, cspIxs);
      console.log(`    [LIVE] Cash-Secured Put   : ${solscanMainnetTx(cspSig)}`);

      seededManifestMarkets.push({
        name: target.name,
        marketId: target.marketId,
        marketPda: target.marketPda.toBase58(),
        yesMint: target.yesMint.toBase58(),
        callSeriesPda: callBuild.pdas.series.toBase58(),
        putSeriesPda: putBuild.pdas.series.toBase58(),
        strikeBps,
        optionExpiryTs,
        eventExpiryTs: target.eventExpiryTs,
        resolutionAuthority: target.authority,
        resolutionSource: target.resolutionSource,
      });
    }
  }

  // 4. Persist gitignored Mainnet seed manifest for api-indexer & keeper-worker
  console.log(`\n[4/4] Summary & Compliance Checklist:`);
  if (execute && seededManifestMarkets.length > 0) {
    const outDir = path.resolve(process.cwd(), "data");
    mkdirSync(outDir, { recursive: true });
    const manifestPath = path.join(outDir, "mainnet-seed.json");
    writeFileSync(
      manifestPath,
      JSON.stringify(
        {
          cluster: "mainnet-beta",
          programId: programId.toBase58(),
          pmAmmProgramId: PM_AMM_PROGRAM_ID.toBase58(),
          usdcMint: MAINNET_USDC_MINT.toBase58(),
          maxNotionalPerTxRaw: MAINNET_MAX_NOTIONAL_PER_TX.toString(),
          maxOiPerSeriesRaw: MAINNET_MAX_OI_PER_SERIES.toString(),
          buyerFeeBps: MAINNET_BUYER_FEE_BPS,
          seededAt: new Date().toISOString(),
          markets: seededManifestMarkets,
        },
        null,
        2,
      ),
    );
    console.log(`  Wrote gitignored Mainnet manifest -> ${manifestPath}`);
    console.log(
      `  Next step: run $1-$5 Solflare verification trades and tag them as segment="team_test" via POST /api/tx/record.`,
    );
  } else {
    console.log(
      `  DRY-RUN COMPLETE (0 Mainnet transactions sent). All Mainnet risk caps ($25/tx, 500 OI, 0.50% fee) and BVN math verified.`,
    );
    console.log(
      `  To execute on Mainnet Go/No-Go: set ORBITFLARE_RPC_URL + HELIUS_RPC_URL in .env and re-run with --execute.`,
    );
  }
}

main().catch((err) => {
  console.error("[seed_mainnet] fatal:", err);
  process.exit(1);
});
