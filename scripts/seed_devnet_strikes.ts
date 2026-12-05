#!/usr/bin/env tsx
/**
 * ProbOption V3.1 — Devnet 4-Category Multi-Strike Chain Seeder (`35¢`, `50¢`, `65¢`).
 *
 * Idempotently upgrades Devnet `$PREDICT` markets across ALL 4 Market Selector categories
 * (`Crypto`, `Macro`, `Tech`, `Sports`) so every category pill is alive with a full 3-strike
 * Call & Put chain (`3500`, `5000`, `6500` bps), live BVN-priced asks (floored above executable
 * intrinsic value), funded Devnet keeper mUSDC, and pre-created keeper `positionMint` ATAs.
 *
 * Usage:
 *   # Execute against live Devnet (auto-falls back to dry-run inspection if keypair is absent)
 *   npx tsx --import ./packages/services/src/pm-amm-node-hook.mjs scripts/seed_devnet_strikes.ts
 *
 *   # Optionally create fresh custom Tech/Sports/Macro/Crypto $PREDICT markets first:
 *   npx tsx --import ./packages/services/src/pm-amm-node-hook.mjs scripts/seed_devnet_strikes.ts --create-fresh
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
  type MarketCategory,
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

interface DevnetCategoryTarget {
  id: string;
  category: MarketCategory;
  existingMarketPda: string;
  fallbackCreateSpec: {
    name: string;
    durationSecs: number;
    initialPriceBps: number;
    depositUsdc: number;
  };
}

/**
 * Curated real live `$PREDICT` Devnet markets spanning all 4 Market Selector categories:
 * Crypto (BTC > $120k, SOL > $200, ETH > $4,000), Macro (Fed Dec FOMC), Tech, and Sports.
 */
const CATEGORY_TARGETS: DevnetCategoryTarget[] = [
  {
    id: "devnet-btc-120k",
    category: "Crypto",
    existingMarketPda: "9Sq3xbJtbywrZSkCvSm4T9XFHSVQ2YUAqmu7K3dpfkbE",
    fallbackCreateSpec: {
      name: "Will BTC trade above $120k before Dec 15, 2026?",
      durationSecs: 13 * 86_400,
      initialPriceBps: 5200,
      depositUsdc: 120,
    },
  },
  {
    id: "devnet-sol-200",
    category: "Crypto",
    existingMarketPda: "GLkCR2fchLd9rarjxUB3wiM14s42QCWDhj2CMQoKV56D",
    fallbackCreateSpec: {
      name: "Will SOL close above $200 before Hackathon Judging Ends?",
      durationSecs: 13 * 86_400,
      initialPriceBps: 5400,
      depositUsdc: 120,
    },
  },
  {
    id: "devnet-eth-4000",
    category: "Crypto",
    existingMarketPda: "BnL3uNdGcbcXaCngomtChbfTntK76F7CUFkQqPnZ3T5k",
    fallbackCreateSpec: {
      name: "Will ETH trade above $4,000 before Dec 15, 2026?",
      durationSecs: 13 * 86_400,
      initialPriceBps: 5600,
      depositUsdc: 100,
    },
  },
  {
    id: "devnet-macro-fomc",
    category: "Macro",
    existingMarketPda: "AjNF6Ta7M2gVBJSST5RFpR3LPrZepzgFLwQ7fdkQ75oa",
    fallbackCreateSpec: {
      name: "Will the Fed cut rates at the December FOMC meeting?",
      durationSecs: 14 * 86_400,
      initialPriceBps: 4800,
      depositUsdc: 100,
    },
  },
  {
    id: "devnet-tech-ai",
    category: "Tech",
    existingMarketPda: "58Bnid8insFVAQrNZe2AAzE44wf7WjjfdcvkxEjg22RB",
    fallbackCreateSpec: {
      name: "Will OpenAI or Google ship a flagship AI model by Dec 15?",
      durationSecs: 12 * 86_400,
      initialPriceBps: 5000,
      depositUsdc: 100,
    },
  },
  {
    id: "devnet-sports-epl",
    category: "Sports",
    existingMarketPda: "Gz4fv2TjFDzBrATjYA4PuFN871jyMurbNiJ77beGBeVG",
    fallbackCreateSpec: {
      name: "Will Arsenal top the Premier League table on Dec 15?",
      durationSecs: 12 * 86_400,
      initialPriceBps: 5500,
      depositUsdc: 100,
    },
  },
];

const TARGET_STRIKES_BPS = [3500, 5000, 6500];
const CALL_ASK_QTY_RAW = 15_000_000n; // 15 contracts
const PUT_ASK_QTY_RAW = 25_000_000n; // 25 contracts

function loadKeypairIfPresent(filePath: string): Keypair | null {
  const resolved = filePath.replace(/^~/, homedir());
  if (!existsSync(resolved)) return null;
  return Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync(resolved, "utf8")) as number[]),
  );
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

async function ensureSparkDevnetUsdc(conn: Connection, wallet: PublicKey, minUsdc = 300) {
  const ata = getAssociatedTokenAddressSync(DEVNET_USDC_MINT, wallet, true, TOKEN_PROGRAM_ID);
  const current = await conn
    .getTokenAccountBalance(ata)
    .then((b) => Number(b.value.uiAmount ?? 0))
    .catch(() => 0);

  if (current >= minUsdc) {
    console.log(`Wallet ${wallet.toBase58()} already holds ${current.toFixed(2)} mUSDC.`);
    return;
  }
  console.log(`Requesting Spark Devnet mUSDC faucet top-up for ${wallet.toBase58()}...`);
  const fRes = await fetch("https://pm-amm-devnet.vercel.app/api/faucet", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: wallet.toBase58(), role: "creator" }),
  });
  const fJson = (await fRes.json()) as { ok?: boolean; signature?: string; amount?: number; error?: string };
  console.log("  Spark faucet response:", fRes.status, JSON.stringify(fJson));
  if (fJson.signature) {
    await conn.confirmTransaction(fJson.signature, "confirmed");
  }
}

async function main() {
  const createFresh = process.argv.includes("--create-fresh");
  const forceDryRun = process.argv.includes("--dry-run");
  const deployer = loadKeypairIfPresent(process.env.ANCHOR_WALLET ?? "~/.config/solana/id.json");
  const dripPath = path.join(homedir(), ".config/solana/devnet-sol-drip.json");
  const keeper = loadKeypairIfPresent(dripPath) ?? deployer;

  const dryRun = forceDryRun || !deployer;
  const rpc = createRpcFailoverFromEnv(process.env, "devnet");
  const conn = rpc.getSendConnection();
  const provider = deployer
    ? new AnchorProvider(conn, new Wallet(deployer), {
        commitment: "confirmed",
        preflightCommitment: "confirmed",
      })
    : undefined;

  const sdk = new ProbOptionClient({
    connection: conn,
    quoteMint: DEVNET_USDC_MINT,
    programId: PROB_OPTION_PROGRAM_ID,
    pmAmmProgramId: PM_AMM_PROGRAM_ID,
    provider,
  });

  console.log("=================================================================");
  console.log(
    `ProbOption V3.1 Devnet 4-Category Multi-Strike Seeder (${dryRun ? "DRY-RUN PREVIEW" : "LIVE EXECUTE"})`,
  );
  console.log("=================================================================");

  if (!dryRun && deployer && keeper) {
    const solBal = (await conn.getBalance(deployer.publicKey, "confirmed")) / 1e9;
    console.log(`Deployer: ${deployer.publicKey.toBase58()} (${solBal.toFixed(4)} SOL)`);
    await ensureSparkDevnetUsdc(conn, deployer.publicKey, 400);
    if (!keeper.publicKey.equals(deployer.publicKey)) {
      await ensureSparkDevnetUsdc(conn, keeper.publicKey, 250);
    }
  } else {
    console.log("No local keypair found at ANCHOR_WALLET — verifying all 6 live Devnet markets & BVN chain quotes in dry-run mode.");
  }

  const existingSeries = await sdk.fetchAllSeries();
  const nowSec = Math.floor(Date.now() / 1000);
  const manifestMarkets: Array<{
    name: string;
    category: MarketCategory;
    marketId: number;
    marketPda: string;
    yesMint: string;
    seriesPdas: string[];
    optionExpiryTs: number;
    eventExpiryTs: number;
    resolutionAuthority: string;
  }> = [];

  for (const target of CATEGORY_TARGETS) {
    let marketPda = new PublicKey(target.existingMarketPda);
    let mAcc = await sdk.pmAmm.fetchMarket(marketPda);
    const stCheck = mAcc ? marketState(mAcc, nowSec) : null;
    const needsFreshMarket =
      (createFresh && target.id !== "devnet-btc-120k" && target.id !== "devnet-sol-200") ||
      !mAcc ||
      !stCheck ||
      stCheck.resolved ||
      stCheck.secondsLeft < 24 * 3_600;

    if (needsFreshMarket) {
      if (dryRun || !deployer) {
        console.log(
          `\n[${target.category}] Would create fresh $PREDICT market: "${target.fallbackCreateSpec.name}"`,
        );
        continue;
      }
      console.log(
        `\n[${target.category}] Creating fresh $PREDICT Devnet market: "${target.fallbackCreateSpec.name}"...`,
      );
      const created = await sdk.pmAmm.client.send.createMarket(target.fallbackCreateSpec);
      marketPda = new PublicKey(created.marketPda);
      mAcc = (await sdk.pmAmm.fetchMarket(marketPda))!;
      console.log(`  Created Market PDA: ${marketPda.toBase58()} (tx: ${created.signature.slice(0, 12)}...)`);
    }

    if (!mAcc) continue;
    const name = decodeMarketQuestion(mAcc.name);
    const eventExpiryTs = mAcc.endTs.toNumber();
    const st = marketState(mAcc, nowSec);

    const existingForMarket = existingSeries.filter((s) => s.pmAmmMarket.equals(marketPda));
    const defaultOptionExpiry = Math.max(
      nowSec + 12 * 3_600,
      Math.min(nowSec + 7 * 86_400, eventExpiryTs - 6 * 3_600),
    );
    const sharedOptionExpiryTs = existingForMarket[0]?.optionExpiryTs ?? defaultOptionExpiry;

    console.log(
      `\n=== [${target.category}] ${name} (${marketPda.toBase58()}) ===`,
    );
    console.log(
      `  Spot YES=${(st.price * 100).toFixed(1)}% | Time Left=${(st.secondsLeft / 86_400).toFixed(1)}d | optionExpiryTs=${sharedOptionExpiryTs}`,
    );

    const seriesPdasForMarket: string[] = [];

    for (const strikeBps of TARGET_STRIKES_BPS) {
      for (const side of [SIDE_CALL, SIDE_PUT] as const) {
        const sideName = side === SIDE_CALL ? "Call" : "Put";
        const already = existingForMarket.find(
          (s) => s.side === side && s.strikeBps === strikeBps,
        );

        const alpha = computeAlpha(nowSec, sharedOptionExpiryTs, eventExpiryTs);
        const k = strikeBps / 10_000;
        const bvnFair = side === SIDE_CALL ? priceCall(st.price, k, alpha) : pricePut(st.price, k, alpha);

        if (dryRun || !deployer) {
          console.log(
            `  [${already ? "LIVE  " : "PLAN  "}] ${sideName.padEnd(4)} ${strikeBps / 100}¢ | BVN Fair=$${bvnFair.toFixed(4)} ${
              already ? `-> ${already.address.toBase58()}` : "(ready for create_series)"
            }`,
          );
          if (already) seriesPdasForMarket.push(already.address.toBase58());
          continue;
        }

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
        seriesPdasForMarket.push(seriesPda.toBase58());

        // Check active asks on this series; post BVN ask if empty
        const liveSeries = (await sdk.fetchSeries(seriesPda))!;
        const hasActiveAsk = liveSeries.asks.some((a) => a.active && a.remainingQty > 0n);

        if (!hasActiveAsk) {
          mAcc = (await sdk.pmAmm.fetchMarket(marketPda))!;
          const now = Math.floor(Date.now() / 1000);
          const stNow = marketState(mAcc, now);
          const alphaNow = computeAlpha(now, liveSeries.optionExpiryTs, liveSeries.eventExpiryTs);
          const bvnNow =
            side === SIDE_CALL ? priceCall(stNow.price, k, alphaNow) : pricePut(stNow.price, k, alphaNow);
          const intr = estimateExecutableIntrinsicUsdc(mAcc, side, strikeBps, 1_000_000n, 100, now);

          const askPriceRaw = BigInt(
            Math.max(
              Math.ceil(bvnNow * 1_000_000 * 1.02),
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
              `    Posted Covered Call ask (${Number(CALL_ASK_QTY_RAW) / 1e6} @ $${(Number(askPriceRaw) / 1e6).toFixed(4)}): ${sig.slice(0, 10)}...`,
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
              `    Posted Cash-Secured Put ask (${Number(PUT_ASK_QTY_RAW) / 1e6} @ $${(Number(askPriceRaw) / 1e6).toFixed(4)}): ${sig.slice(0, 10)}...`,
            );
          }
        }
      }
    }

    manifestMarkets.push({
      name,
      category: target.category,
      marketId: mAcc.marketId.bitLength() <= 53 ? mAcc.marketId.toNumber() : 0,
      marketPda: marketPda.toBase58(),
      yesMint: mAcc.yesMint.toBase58(),
      seriesPdas: seriesPdasForMarket,
      optionExpiryTs: sharedOptionExpiryTs,
      eventExpiryTs,
      resolutionAuthority: mAcc.authority.toBase58(),
    });
  }

  if (dryRun || !deployer || !keeper) {
    console.log(
      `\nDRY-RUN COMPLETE: Verified ${manifestMarkets.length} live Devnet $PREDICT markets across Crypto, Macro, Tech, and Sports.`,
    );
    return;
  }

  // Pre-create Keeper positionMint ATAs for ALL Devnet series so Early Take-Profit is 2-ix minimal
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
    for (let i = 0; i < ataIxs.length; i += 6) {
      const chunk = ataIxs.slice(i, i + 6);
      const sig = await sendV0(conn, deployer, chunk, 400_000);
      console.log(`Pre-created ${chunk.length} keeper positionMint ATA(s): ${sig.slice(0, 10)}...`);
    }
  }

  // Save updated Devnet manifest
  const outDir = path.resolve(process.cwd(), "data");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    path.join(outDir, "devnet-seed.json"),
    JSON.stringify(
      {
        cluster: "devnet",
        programId: PROB_OPTION_PROGRAM_ID.toBase58(),
        pmAmmProgramId: PM_AMM_PROGRAM_ID.toBase58(),
        usdcMint: DEVNET_USDC_MINT.toBase58(),
        seededAt: new Date().toISOString(),
        markets: manifestMarkets,
      },
      null,
      2,
    ) + "\n",
  );

  // Verify 4-check solvency across ALL series
  console.log(`\n=== Final 4-Category Solvency Verification (${allSeriesAfter.length} series) ===`);
  let allSolvent = true;
  for (const s of allSeriesAfter) {
    const sol = await sdk.fetchSeriesSolvency(s.address);
    if (!sol.allSolvent) allSolvent = false;
    console.log(
      `  ${s.side === SIDE_CALL ? "CALL" : "PUT "} ${String(s.strikeBps / 100).padStart(2)}¢ | ${s.address.toBase58()} | asks=${s.asks.filter((a) => a.active).length} | solvent=${sol.allSolvent}`,
    );
  }
  if (!allSolvent) throw new Error("Solvency check failed on one or more series!");
  console.log(`ALL ${allSeriesAfter.length} DEVNET SERIES ACROSS CRYPTO/MACRO/TECH/SPORTS SEEDED & 100% SOLVENT!`);
}

main().catch((err) => {
  console.error("[seed_devnet_strikes] fatal:", err);
  process.exit(1);
});
