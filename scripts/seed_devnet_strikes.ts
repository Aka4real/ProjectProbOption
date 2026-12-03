#!/usr/bin/env tsx
/**
 * ProbOption V3.1 — Devnet Multi-Strike Chain Seeder (`35¢`, `50¢`, `65¢`).
 *
 * Idempotently upgrades the 2 live Devnet `$PREDICT` markets so each market has
 * a full 3-strike Call & Put chain (`3500`, `5000`, `6500` bps) with live BVN-priced
 * asks (floored above executable intrinsic value), funds the throwaway Devnet
 * keeper/drip wallet with 1,000 mUSDC from Spark's faucet, and pre-creates the
 * keeper's positionMint ATAs for instant 1-tap Early Take-Profit buybacks.
 */

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { computeAlpha, priceCall, pricePut } from "@prob-option/math";
import {
  createRpcFailoverFromEnv,
  DEVNET_USDC_MINT,
  estimateExecutableIntrinsicUsdc,
  marketState,
  PM_AMM_PROGRAM_ID,
  PROB_OPTION_PROGRAM_ID,
  ProbOptionClient,
  SIDE_CALL,
  SIDE_PUT,
} from "@prob-option/sdk";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  type Connection,
  Keypair,
  PublicKey,
  type TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

const TARGET_MARKETS = [
  "9Sq3xbJtbywrZSkCvSm4T9XFHSVQ2YUAqmu7K3dpfkbE", // BTC > $120k
  "GLkCR2fchLd9rarjxUB3wiM14s42QCWDhj2CMQoKV56D", // SOL > $200
];

const TARGET_STRIKES_BPS = [3500, 5000, 6500];
const CALL_ASK_QTY_RAW = 20_000_000n; // 20 contracts
const PUT_ASK_QTY_RAW = 30_000_000n; // 30 contracts

function loadKeypair(filePath: string): Keypair {
  const resolved = filePath.replace(/^~/, homedir());
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(resolved, "utf8")) as number[]));
}

async function sendV0(
  conn: Connection,
  payer: Keypair,
  instructions: TransactionInstruction[],
  cuLimit = 1_200_000,
): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({
    payerKey: payer.publicKey,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: cuLimit }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1_000 }),
      ...instructions,
    ],
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign([payer]);
  const sig = await conn.sendRawTransaction(tx.serialize(), {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  return sig;
}

async function main() {
  const deployer = loadKeypair(process.env.ANCHOR_WALLET ?? "~/.config/solana/id.json");
  const dripPath = path.join(homedir(), ".config/solana/devnet-sol-drip.json");
  const keeper = loadKeypair(dripPath);

  const rpc = createRpcFailoverFromEnv(process.env, "devnet");
  const conn = rpc.getSendConnection();
  const provider = new AnchorProvider(conn, new Wallet(deployer), {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  const sdk = new ProbOptionClient({
    connection: conn,
    quoteMint: DEVNET_USDC_MINT,
    programId: PROB_OPTION_PROGRAM_ID,
    pmAmmProgramId: PM_AMM_PROGRAM_ID,
    provider,
  });

  // 1. Fund Devnet keeper/drip wallet with 1,000 mUSDC via Spark faucet if needed
  const keeperUsdcAta = getAssociatedTokenAddressSync(
    DEVNET_USDC_MINT,
    keeper.publicKey,
    true,
    TOKEN_PROGRAM_ID,
  );
  const keeperUsdc = await conn
    .getTokenAccountBalance(keeperUsdcAta)
    .then((b) => Number(b.value.uiAmount ?? 0))
    .catch(() => 0);

  if (keeperUsdc < 250) {
    console.log(`Funding Devnet keeper ${keeper.publicKey.toBase58()} via Spark mUSDC faucet...`);
    const fRes = await fetch("https://pm-amm-devnet.vercel.app/api/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: keeper.publicKey.toBase58(), role: "player" }),
    });
    const fJson = (await fRes.json()) as { ok?: boolean; signature?: string; amount?: number; error?: string };
    console.log("  Spark faucet response:", fRes.status, JSON.stringify(fJson));
    if (fJson.signature) {
      await conn.confirmTransaction(fJson.signature, "confirmed");
    }
  } else {
    console.log(`Devnet keeper already funded with ${keeperUsdc.toFixed(2)} mUSDC.`);
  }

  // 2. Seed missing strikes (3500, 5000, 6500 bps) for Call & Put on both markets
  const existingSeries = await sdk.fetchAllSeries();

  for (const marketStr of TARGET_MARKETS) {
    const marketPda = new PublicKey(marketStr);
    let mAcc = (await sdk.pmAmm.fetchMarket(marketPda))!;
    const name = Buffer.from(mAcc.name).toString("utf8").replace(/\0+$/, "");
    const eventExpiryTs = mAcc.endTs.toNumber();

    // Match optionExpiryTs of existing 5000 bps series on this market so all strikes share clean expiry
    const existingForMarket = existingSeries.filter((s) => s.pmAmmMarket.equals(marketPda));
    const sharedOptionExpiryTs =
      existingForMarket[0]?.optionExpiryTs ?? Math.floor(Date.now() / 1000) + 6 * 86_400;

    console.log(`\n=== Market: ${name} (${marketStr}) ===`);
    console.log(`  Shared optionExpiryTs=${sharedOptionExpiryTs} (eventExpiryTs=${eventExpiryTs})`);

    for (const strikeBps of TARGET_STRIKES_BPS) {
      for (const side of [SIDE_CALL, SIDE_PUT] as const) {
        const sideName = side === SIDE_CALL ? "Call" : "Put";
        const already = existingForMarket.find(
          (s) => s.side === side && s.strikeBps === strikeBps,
        );

        let seriesPda: PublicKey;
        if (already) {
          seriesPda = already.address;
          console.log(`  [EXISTS] ${sideName} ${strikeBps / 100}¢ -> ${seriesPda.toBase58()}`);
        } else {
          const built = await sdk.buildCreateSeriesIx({
            payer: deployer.publicKey,
            pmAmmMarket: marketPda,
            side,
            strikeBps,
            optionExpiryTs: sharedOptionExpiryTs,
            yesMint: mAcc.yesMint,
          });
          const sig = await sendV0(conn, deployer, [built.instruction], 300_000);
          seriesPda = built.pdas.series;
          console.log(
            `  [CREATED] ${sideName} ${strikeBps / 100}¢ -> ${seriesPda.toBase58()} (tx: ${sig.slice(0, 10)}...)`,
          );
        }

        // Check active asks on this series; post BVN ask if empty
        const liveSeries = (await sdk.fetchSeries(seriesPda))!;
        const hasActiveAsk = liveSeries.asks.some((a) => a.active && a.remainingQty > 0n);

        if (!hasActiveAsk) {
          mAcc = (await sdk.pmAmm.fetchMarket(marketPda))!;
          const now = Math.floor(Date.now() / 1000);
          const st = marketState(mAcc, now);
          const alpha = computeAlpha(now, liveSeries.optionExpiryTs, liveSeries.eventExpiryTs);
          const k = strikeBps / 10_000;
          const bvnFair = side === SIDE_CALL ? priceCall(st.price, k, alpha) : pricePut(st.price, k, alpha);
          const intr = estimateExecutableIntrinsicUsdc(mAcc, side, strikeBps, 1_000_000n, 100, now);

          const askPriceRaw = BigInt(
            Math.max(
              Math.ceil(bvnFair * 1_000_000 * 1.02),
              Number(intr.executableIntrinsicUsdcRaw) + 10_000,
              20_000,
            ),
          );

          if (side === SIDE_CALL) {
            const cc = await sdk.buildCoveredCallWriteIxs({
              maker: deployer.publicKey,
              marketPda,
              marketAccount: mAcc,
              callSeries: liveSeries,
              qtyRaw: CALL_ASK_QTY_RAW,
              pricePerUnitRaw: askPriceRaw,
              now,
            });
            const sig = await sendV0(conn, deployer, cc.instructions, 1_400_000);
            console.log(
              `    Posted Covered Call ask (20 @ $${(Number(askPriceRaw) / 1e6).toFixed(4)}): ${sig.slice(0, 10)}...`,
            );
          } else {
            const cspIxs = await sdk.buildCashSecuredPutWriteIxs({
              maker: deployer.publicKey,
              putSeries: liveSeries,
              qtyRaw: PUT_ASK_QTY_RAW,
              pricePerUnitRaw: askPriceRaw,
            });
            const sig = await sendV0(conn, deployer, cspIxs, 400_000);
            console.log(
              `    Posted Cash-Secured Put ask (30 @ $${(Number(askPriceRaw) / 1e6).toFixed(4)}): ${sig.slice(0, 10)}...`,
            );
          }
        }
      }
    }
  }

  // 3. Pre-create Keeper positionMint ATAs for ALL Devnet series so Early Take-Profit is 2-ix minimal
  const allSeriesAfter = await sdk.fetchAllSeries();
  const ataIxs: TransactionInstruction[] = [];
  for (const s of allSeriesAfter) {
    const ata = getAssociatedTokenAddressSync(s.positionMint, keeper.publicKey, true, TOKEN_PROGRAM_ID);
    const info = await conn.getAccountInfo(ata, "confirmed");
    if (!info) {
      ataIxs.push(
        createAssociatedTokenAccountIdempotentInstruction(
          deployer.publicKey,
          ata,
          keeper.publicKey,
          s.positionMint,
          TOKEN_PROGRAM_ID,
        ),
      );
    }
  }
  if (ataIxs.length > 0) {
    // Batch up to 6 ATAs per tx
    for (let i = 0; i < ataIxs.length; i += 6) {
      const chunk = ataIxs.slice(i, i + 6);
      const sig = await sendV0(conn, deployer, chunk, 400_000);
      console.log(`Pre-created ${chunk.length} keeper positionMint ATA(s): ${sig.slice(0, 10)}...`);
    }
  }

  // 4. Verify 4-check solvency across ALL series
  console.log(`\n=== Final Multi-Strike Solvency Verification (${allSeriesAfter.length} series) ===`);
  let allSolvent = true;
  for (const s of allSeriesAfter) {
    const sol = await sdk.fetchSeriesSolvency(s.address);
    if (!sol.allSolvent) allSolvent = false;
    console.log(
      `  ${s.side === SIDE_CALL ? "CALL" : "PUT "} ${String(s.strikeBps / 100).padStart(2)}¢ | ${s.address.toBase58()} | asks=${s.asks.filter((a) => a.active).length} | solvent=${sol.allSolvent}`,
    );
  }
  if (!allSolvent) throw new Error("Solvency check failed on one or more series!");
  console.log("ALL 12 DEVNET MULTI-STRIKE SERIES SEEDED & 100% SOLVENT!");
}

main().catch((err) => {
  console.error("[seed_devnet_strikes] fatal:", err);
  process.exit(1);
});
