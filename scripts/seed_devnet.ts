#!/usr/bin/env tsx
/**
 * ProbOption V3.1 — Devnet Seeder & Exit Gate 3 Live Verification Script.
 *
 * Performs:
 *  1. Initializes ProtocolConfig on Devnet (if not yet initialized; max_notional_per_tx = 0 uncapped).
 *  2. Creates 2 active `$PREDICT` pm-AMM Devnet markets with mUSDC liquidity.
 *  3. Creates Call & Put OptionSeries on both markets (strike = 5000 bps / $0.50).
 *  4. Posts initial asks (Covered Call + Cash-Secured Put) priced via `@prob-option/math` BVN pricer
 *     floored above executable intrinsic value.
 *  5. Executes and prints clickable Solscan Devnet confirmation URLs for all 3 Exit Gate 3 flows:
 *       (a) `$PREDICT` swap via `pm-amm.ts`
 *       (b) 1-Click Protected Bet (atomic v0 tx: `$PREDICT` swap + `buy_option(Put)`)
 *       (c) Self-Funded Atomic Exercise (atomic v0 tx: `exercise_physical` + `$PREDICT` swap)
 *  6. Writes `data/devnet-seed.json` manifest for off-chain services & web frontend.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { computeAlpha, priceCall, pricePut } from "@prob-option/math";
import {
  createRpcFailoverFromEnv,
  decodeMarketQuestion,
  DEVNET_USDC_MINT,
  estimateExecutableIntrinsicUsdc,
  fetchLiveCryptoSpotPrices,
  marketState,
  PM_AMM_PROGRAM_ID,
  PROB_OPTION_PROGRAM_ID,
  ProbOptionClient,
  SIDE_CALL,
  SIDE_PUT,
} from "@prob-option/sdk";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

function loadKeypair(filePath: string): Keypair {
  const resolved = filePath.replace(/^~/, homedir());
  const raw = JSON.parse(readFileSync(resolved, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

function solscanTx(sig: string): string {
  return `https://solscan.io/tx/${sig}?cluster=devnet`;
}

async function sendV0(
  connection: ReturnType<ReturnType<typeof createRpcFailoverFromEnv>["getSendConnection"]>,
  payer: Keypair,
  instructions: import("@solana/web3.js").TransactionInstruction[],
  cuLimit = 1_200_000,
  extraSigners: Keypair[] = [],
): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const allIxs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: cuLimit }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1_000 }),
    ...instructions,
  ];
  const msg = new TransactionMessage({
    payerKey: payer.publicKey,
    recentBlockhash: blockhash,
    instructions: allIxs,
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign([payer, ...extraSigners]);
  const sig = await connection.sendRawTransaction(tx.serialize(), {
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
  const verifyOnly = process.argv.includes("--verify-only");
  const walletPath = process.env.ANCHOR_WALLET ?? "~/.config/solana/id.json";
  const deployer = loadKeypair(walletPath);
  const programId = process.env.PROB_OPTION_PROGRAM_ID
    ? new PublicKey(process.env.PROB_OPTION_PROGRAM_ID)
    : PROB_OPTION_PROGRAM_ID;

  const rpc = createRpcFailoverFromEnv(process.env, "devnet");
  const conn = rpc.getSendConnection();
  const provider = new AnchorProvider(conn, new Wallet(deployer), {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  const sdk = new ProbOptionClient({
    connection: conn,
    quoteMint: DEVNET_USDC_MINT,
    programId,
    pmAmmProgramId: PM_AMM_PROGRAM_ID,
    provider,
  });

  const balanceLamports = await conn.getBalance(deployer.publicKey, "confirmed");
  console.log(`Deployer: ${deployer.publicKey.toBase58()} (${(balanceLamports / 1e9).toFixed(4)} SOL)`);
  console.log(`Program : ${programId.toBase58()}`);

  if (balanceLamports < 100_000_000) {
    throw new Error(
      `Deployer needs at least 0.1 SOL on Devnet (current: ${(balanceLamports / 1e9).toFixed(4)} SOL).`,
    );
  }

  // 1. Ensure ProtocolConfig is initialized on Devnet (uncapped notional, 50 bps fee)
  let config = await sdk.fetchProtocolConfig();
  if (!config) {
    console.log("Initializing ProtocolConfig on Devnet...");
    const initIx = await sdk.buildInitializeProtocolIx({
      admin: deployer.publicKey,
      feeRecipient: deployer.publicKey,
      buyerFeeBps: 50,
      maxNotionalPerTx: 0n,
      maxOiPerSeries: 0n,
    });
    const initSig = await sendV0(conn, deployer, [initIx], 200_000);
    console.log(`  initialize_protocol: ${solscanTx(initSig)}`);
    config = (await sdk.fetchProtocolConfig())!;
  } else {
    console.log("ProtocolConfig already initialized on Devnet.");
  }

  const seededMarkets: Array<{
    name: string;
    marketId: number;
    marketPda: string;
    yesMint: string;
    callSeriesPda: string;
    putSeriesPda: string;
    strikeBps: number;
    optionExpiryTs: number;
    eventExpiryTs: number;
  }> = [];

  if (verifyOnly) {
    console.log("Reusing existing deployed Devnet OptionSeries (--verify-only)...");
    const allSeries = await sdk.fetchAllSeries();
    const byMarket = new Map<string, { call?: (typeof allSeries)[number]; put?: (typeof allSeries)[number] }>();
    for (const s of allSeries) {
      const key = s.pmAmmMarket.toBase58();
      const entry = byMarket.get(key) ?? {};
      if (s.side === SIDE_CALL) entry.call = s;
      else entry.put = s;
      byMarket.set(key, entry);
    }
    for (const [mKey, pair] of byMarket.entries()) {
      if (!pair.call || !pair.put) continue;
      const mPda = new PublicKey(mKey);
      const mAcc = await sdk.pmAmm.fetchMarket(mPda);
      if (!mAcc) continue;
      const name = Buffer.from(mAcc.name).toString("utf8").replace(/\0+$/, "");
      seededMarkets.push({
        name,
        marketId: mAcc.marketId.toNumber(),
        marketPda: mKey,
        yesMint: mAcc.yesMint.toBase58(),
        callSeriesPda: pair.call.address.toBase58(),
        putSeriesPda: pair.put.address.toBase58(),
        strikeBps: pair.call.strikeBps,
        optionExpiryTs: pair.call.optionExpiryTs,
        eventExpiryTs: pair.call.eventExpiryTs,
      });
    }
    if (seededMarkets.length === 0) {
      throw new Error("No existing Devnet series found for --verify-only");
    }
    console.log(`Found ${seededMarkets.length} seeded Devnet market(s).`);
  } else {
    // 2. Discover 2 active, spot-calibrated live $PREDICT Devnet markets (zero stale static specs)
    const nowSec = Math.floor(Date.now() / 1000);
    const spotPrices = await fetchLiveCryptoSpotPrices();
    const liveTargets = await sdk.pmAmm.fetchActiveMarketsSummary({
      now: nowSec,
      minSecondsLeft: 24 * 3_600,
      maxStaleAccrualSecs: 12 * 3_600,
      minLiquidityUsdc: 300,
      limit: 2,
      excludeSyntheticFeeds: true,
      spotPrices,
      excludeUncalibratedAuthorities: true,
    });
    if (liveTargets.length === 0) {
      throw new Error("No live spot-calibrated $PREDICT Devnet markets found to seed.");
    }

    for (const target of liveTargets) {
      const marketPda = target.marketPda;
      const mAcc = (await sdk.pmAmm.fetchMarket(marketPda))!;
      const name = decodeMarketQuestion(mAcc.name);
      console.log(`Seeding options on live $PREDICT Devnet market: "${name}" (${marketPda.toBase58()})...`);

      const now = Math.floor(Date.now() / 1000);
      const eventExpiryTs = mAcc.endTs.toNumber();
      const optionExpiryTs = Math.max(
        now + 12 * 3_600,
        Math.min(now + 7 * 86_400, eventExpiryTs - 6 * 3_600),
      );
      const strikeBps = 5000;

      // 3. Create Call & Put OptionSeries
      const callBuild = await sdk.buildCreateSeriesIx({
        payer: deployer.publicKey,
        pmAmmMarket: marketPda,
        side: SIDE_CALL,
        strikeBps,
        optionExpiryTs,
        yesMint: mAcc.yesMint,
      });
      const putBuild = await sdk.buildCreateSeriesIx({
        payer: deployer.publicKey,
        pmAmmMarket: marketPda,
        side: SIDE_PUT,
        strikeBps,
        optionExpiryTs,
        yesMint: mAcc.yesMint,
      });

      const callSeriesSig = await sendV0(conn, deployer, [callBuild.instruction], 300_000);
      const putSeriesSig = await sendV0(conn, deployer, [putBuild.instruction], 300_000);
      console.log(`  Call series: ${callBuild.pdas.series.toBase58()} (${solscanTx(callSeriesSig)})`);
      console.log(`  Put  series: ${putBuild.pdas.series.toBase58()} (${solscanTx(putSeriesSig)})`);

      // 4. Price asks via BVN pricer + executable intrinsic floor + 2% spread
      const st = marketState(mAcc, now);
      const alpha = computeAlpha(now, optionExpiryTs, eventExpiryTs);
      const bvnCall = priceCall(st.price, strikeBps / 10_000, alpha);
      const bvnPut = pricePut(st.price, strikeBps / 10_000, alpha);

      const callIntr = estimateExecutableIntrinsicUsdc(mAcc, SIDE_CALL, strikeBps, 1_000_000n, 100, now);
      const putIntr = estimateExecutableIntrinsicUsdc(mAcc, SIDE_PUT, strikeBps, 1_000_000n, 100, now);

      const callAskPrice = BigInt(
        Math.max(
          Math.ceil(bvnCall * 1_000_000 * 1.02),
          Number(callIntr.executableIntrinsicUsdcRaw) + 10_000,
          20_000,
        ),
      );
      const putAskPrice = BigInt(
        Math.max(
          Math.ceil(bvnPut * 1_000_000 * 1.02),
          Number(putIntr.executableIntrinsicUsdcRaw) + 10_000,
          20_000,
        ),
      );

      const callSeries = (await sdk.fetchSeries(callBuild.pdas.series))!;
      const putSeries = (await sdk.fetchSeries(putBuild.pdas.series))!;

      const ccWrite = await sdk.buildCoveredCallWriteIxs({
        maker: deployer.publicKey,
        marketPda,
        marketAccount: mAcc,
        callSeries,
        qtyRaw: 25_000_000n,
        pricePerUnitRaw: callAskPrice,
        now,
      });
      const ccSig = await sendV0(conn, deployer, ccWrite.instructions, 1_400_000);
      console.log(`  Posted Covered Call ask (25 contracts @ $${Number(callAskPrice) / 1e6}): ${solscanTx(ccSig)}`);

      const cspIxs = await sdk.buildCashSecuredPutWriteIxs({
        maker: deployer.publicKey,
        putSeries,
        qtyRaw: 50_000_000n,
        pricePerUnitRaw: putAskPrice,
      });
      const cspSig = await sendV0(conn, deployer, cspIxs, 400_000);
      console.log(`  Posted Cash-Secured Put ask (50 contracts @ $${Number(putAskPrice) / 1e6}): ${solscanTx(cspSig)}`);

      seededMarkets.push({
        name,
        marketId: target.marketId,
        marketPda: marketPda.toBase58(),
        yesMint: mAcc.yesMint.toBase58(),
        callSeriesPda: callBuild.pdas.series.toBase58(),
        putSeriesPda: putBuild.pdas.series.toBase58(),
        strikeBps,
        optionExpiryTs,
        eventExpiryTs,
      });
    }
  }

  // 5. Execute Exit Gate 3 Live Devnet Verification Transactions using a distinct testBuyer wallet
  const primary = seededMarkets[0];
  const primaryMarketPda = new PublicKey(primary.marketPda);
  const primaryCallPda = new PublicKey(primary.callSeriesPda);
  const primaryPutPda = new PublicKey(primary.putSeriesPda);

  const testBuyer = Keypair.generate();
  const deployerUsdcAta = getAssociatedTokenAddressSync(
    DEVNET_USDC_MINT,
    deployer.publicKey,
    true,
    TOKEN_PROGRAM_ID,
  );
  const buyerUsdcAta = getAssociatedTokenAddressSync(
    DEVNET_USDC_MINT,
    testBuyer.publicKey,
    true,
    TOKEN_PROGRAM_ID,
  );

  console.log(`\nFunding ephemeral Devnet verification buyer: ${testBuyer.publicKey.toBase58()}...`);
  const fundSig = await sendV0(
    conn,
    deployer,
    [
      SystemProgram.transfer({
        fromPubkey: deployer.publicKey,
        toPubkey: testBuyer.publicKey,
        lamports: 60_000_000, // 0.06 SOL for ATA rents & tx fees
      }),
      createAssociatedTokenAccountIdempotentInstruction(
        deployer.publicKey,
        buyerUsdcAta,
        testBuyer.publicKey,
        DEVNET_USDC_MINT,
        TOKEN_PROGRAM_ID,
      ),
      createTransferInstruction(
        deployerUsdcAta,
        buyerUsdcAta,
        deployer.publicKey,
        30_000_000, // 30 mUSDC
        [],
        TOKEN_PROGRAM_ID,
      ),
    ],
    200_000,
  );
  console.log(`  Funded testBuyer (0.06 SOL + 30 mUSDC): ${solscanTx(fundSig)}`);

  // (a) Direct $PREDICT swap via pm-amm.ts
  console.log("\n=== Exit Gate 3 Live Devnet Verification ===");
  let liveMarket = (await sdk.pmAmm.fetchMarket(primaryMarketPda))!;
  const swapRes = await sdk.pmAmm.buildSwapIxs({
    signer: testBuyer.publicKey,
    marketPda: primaryMarketPda,
    marketAccount: liveMarket,
    direction: "usdcToYes",
    amountInRaw: 5_000_000, // 5 mUSDC
    slippageBps: 150,
  });
  const swapSig = await sendV0(conn, testBuyer, swapRes.instructions, 1_400_000);
  console.log(`(a) $PREDICT swap via pm-amm.ts : ${solscanTx(swapSig)}`);

  // (b) 1-Click Protected Bet (atomic v0 tx: $PREDICT swap + buy_option(Put))
  liveMarket = (await sdk.pmAmm.fetchMarket(primaryMarketPda))!;
  const livePutSeries = (await sdk.fetchSeries(primaryPutPda))!;
  const pbRes = await sdk.buildProtectedBetIxs({
    buyer: testBuyer.publicKey,
    marketPda: primaryMarketPda,
    marketAccount: liveMarket,
    putSeries: livePutSeries,
    config,
    budgetUsdcRaw: 10_000_000n, // 10 mUSDC protected bet
    maxPutPricePerUnitRaw: 450_000n,
    slippageBps: 150,
  });
  const pbSig = await sendV0(conn, testBuyer, pbRes.instructions, 1_400_000);
  console.log(`(b) 1-Click Protected Bet       : ${solscanTx(pbSig)}`);

  // (c) Self-Funded Atomic Exercise (buy 2 Calls then atomically exercise Call -> $PREDICT yesToUsdc)
  const liveCallSeries = (await sdk.fetchSeries(primaryCallPda))!;
  const buyCallRes = await sdk.buildBuyOptionIxs({
    buyer: testBuyer.publicKey,
    series: liveCallSeries,
    config,
    qtyRaw: 2_000_000n,
    maxPricePerUnitRaw: 450_000n,
  });
  const buyCallSig = await sendV0(conn, testBuyer, buyCallRes.instructions, 600_000);
  console.log(`    Bought 2 Calls for exercise : ${solscanTx(buyCallSig)}`);

  liveMarket = (await sdk.pmAmm.fetchMarket(primaryMarketPda))!;
  const callSeriesAfterBuy = (await sdk.fetchSeries(primaryCallPda))!;
  const atomicExRes = await sdk.buildAtomicExerciseIxs({
    exerciser: testBuyer.publicKey,
    marketPda: primaryMarketPda,
    marketAccount: liveMarket,
    series: callSeriesAfterBuy,
    qtyRaw: 2_000_000n,
    slippageBps: 200,
  });
  const atomicExSig = await sendV0(conn, testBuyer, atomicExRes.instructions, 1_400_000);
  console.log(`(c) Self-Funded Atomic Exercise : ${solscanTx(atomicExSig)}`);

  // Verify 4-check asset-specific solvency on both series
  const [callSolvency, putSolvency] = await Promise.all([
    sdk.fetchSeriesSolvency(primaryCallPda),
    sdk.fetchSeriesSolvency(primaryPutPda),
  ]);
  console.log(`Solvency checks: Call=${callSolvency.allSolvent}, Put=${putSolvency.allSolvent}`);

  // 6. Save local manifest
  const outDir = path.resolve(process.cwd(), "data");
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
  const manifest = {
    cluster: "devnet",
    programId: programId.toBase58(),
    pmAmmProgramId: PM_AMM_PROGRAM_ID.toBase58(),
    usdcMint: DEVNET_USDC_MINT.toBase58(),
    seededAt: new Date().toISOString(),
    markets: seededMarkets,
    exitGate3Txs: {
      pmAmmSwap: { signature: swapSig, solscan: solscanTx(swapSig) },
      protectedBet: { signature: pbSig, solscan: solscanTx(pbSig) },
      atomicExercise: { signature: atomicExSig, solscan: solscanTx(atomicExSig) },
    },
  };
  writeFileSync(path.join(outDir, "devnet-seed.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log("\nSaved Devnet manifest to data/devnet-seed.json");
}

main().catch((err) => {
  console.error("seed_devnet failed:", err);
  process.exit(1);
});
