#!/usr/bin/env tsx
/**
 * ProbOption — Devnet 4-Category Event Perps Seeder (`programs/prob_perps`).
 *
 * Idempotently:
 *  1. Initializes `PerpConfig` (`taker_fee_bps = 10`, `liq_bounty_bps = 500`, `max_notional_per_tx = 0` on Devnet).
 *  2. Calls permissionless `create_perp_market` across live `$PREDICT` markets spanning all 4 categories:
 *     Crypto (`BTC > $120k`, `SOL > $200`), Macro (`Fed Cut Rates Dec 2026`), Tech (`OpenAI Frontier Model`),
 *     and Sports (`Real Madrid UCL Top 8`).
 *  3. Seeds initial `pLP` USDC liquidity (`$150 devUSDC` per market) and cranks initial Gaussian funding.
 *
 * Automatically runs in safe dry-run preview mode if no keypair exists at `ANCHOR_WALLET`
 * or if `prob_perps` has not yet been deployed to Devnet.
 */

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { computeGaussianSkewMark, computeMaxLeverage } from "@prob-option/math";
import {
  createRpcFailoverFromEnv,
  decodeMarketQuestion,
  derivePmAmmYesMintPda,
  DEVNET_USDC_MINT,
  marketState,
  PROB_PERPS_PROGRAM_ID,
  ProbPerpsClient,
} from "@prob-option/sdk";
import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

const TARGET_MARKETS = [
  { category: "Crypto", pda: "9Sq3xbJtbywrZSkCvSm4T9XFHSVQ2YUAqmu7K3dpfkbE", lpUsdc: 150 },
  { category: "Crypto", pda: "GLkCR2fchLd9rarjxUB3wiM14s42QCWDhj2CMQoKV56D", lpUsdc: 150 },
  { category: "Macro", pda: "AjNF6Ta7M2gVBJSST5RFpR3LPrZepzgFLwQ7fdkQ75oa", lpUsdc: 150 },
  { category: "Tech", pda: "GKDNtp2iYtbxUxRhTHXMhgN4sZoPt24zMugEsEg1Ztrn", lpUsdc: 150 },
  { category: "Sports", pda: "Gz4fv2TjFDzBrATjYA4PuFN871jyMurbNiJ77beGBeVG", lpUsdc: 150 },
];

function loadOptionalKeypair(): Keypair | null {
  const walletPath = (process.env.ANCHOR_WALLET ?? "~/.config/solana/id.json").replace(
    /^~/,
    homedir(),
  );
  if (!existsSync(walletPath)) return null;
  const raw = JSON.parse(readFileSync(walletPath, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

async function main() {
  const rpc = createRpcFailoverFromEnv(process.env, "devnet");
  const conn = rpc.getReadConnection();
  const deployer = loadOptionalKeypair();
  const progInfo = await conn.getAccountInfo(PROB_PERPS_PROGRAM_ID, "confirmed").catch(() => null);
  const programLive = Boolean(progInfo?.executable);
  const dryRun = !deployer || !programLive || process.argv.includes("--dry-run");

  const provider = deployer
    ? new AnchorProvider(conn, new Wallet(deployer), { commitment: "confirmed" })
    : undefined;
  const sdk = new ProbPerpsClient({
    connection: conn,
    quoteMint: DEVNET_USDC_MINT,
    programId: PROB_PERPS_PROGRAM_ID,
    provider,
  });

  console.log("=================================================================");
  console.log(`ProbOption Event Perps Devnet Seeder (${dryRun ? "DRY-RUN PREVIEW" : "LIVE EXECUTE"})`);
  console.log(`prob_perps Program : ${PROB_PERPS_PROGRAM_ID.toBase58()} (executable=${programLive})`);
  console.log("=================================================================");

  if (!dryRun && deployer) {
    const existingCfg = await sdk.fetchPerpConfig().catch(() => null);
    if (!existingCfg) {
      const ix = await sdk.buildInitializeConfigIx({
        admin: deployer.publicKey,
        feeRecipient: deployer.publicKey,
        takerFeeBps: 10,
        liqBountyBps: 500,
        maxNotionalPerTxRaw: 0n, // Uncapped on Devnet; Mainnet uses 25_000_000n ($25 cap)
      });
      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
      const msg = new TransactionMessage({
        payerKey: deployer.publicKey,
        recentBlockhash: blockhash,
        instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }), ix],
      }).compileToV0Message();
      const tx = new VersionedTransaction(msg);
      tx.sign([deployer]);
      const sig = await conn.sendTransaction(tx);
      await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
      console.log(`Initialized PerpConfig: ${sig}`);
    }
  }

  const nowSec = Math.floor(Date.now() / 1000);
  for (const t of TARGET_MARKETS) {
    const pmAmmPda = new PublicKey(t.pda);
    const mAcc = await sdk.pmAmm.fetchMarket(pmAmmPda);
    if (!mAcc) {
      console.log(`[SKIP] ${t.pda} not found on Devnet`);
      continue;
    }
    const q = decodeMarketQuestion(mAcc.name);
    const st = marketState(mAcc, nowSec);
    const secsToCutoff = Math.max(0, st.secondsLeft - 7_200);
    const lev = computeMaxLeverage(st.price, secsToCutoff);
    const skew = computeGaussianSkewMark(st.price, 0, t.lpUsdc * 2);

    console.log(
      `[${t.category}] "${q}" | Index=${(st.price * 100).toFixed(1)}% | z=${skew.indexZ.toFixed(2)}σ | L_max=${lev.maxLeverage.toFixed(2)}x | pLP Seed=$${t.lpUsdc}`,
    );

    if (dryRun || !deployer) continue;

    const yesMint = derivePmAmmYesMintPda(pmAmmPda);
    const { instruction: createIx, perpMarketPda } = await sdk.buildCreatePerpMarketIx({
      payer: deployer.publicKey,
      pmAmmMarket: pmAmmPda,
      yesMint,
    });
    const existingMkt = await sdk.fetchPerpMarket(perpMarketPda).catch(() => null);
    const ixs = [];
    if (!existingMkt) {
      ixs.push(createIx);
    }
    if (!existingMkt || existingMkt.lpEquityUsdc < BigInt(t.lpUsdc) * 1_000_000n) {
      const depIxs = await sdk.buildDepositLpIxs({
        provider: deployer.publicKey,
        perpMarket: perpMarketPda,
        usdcAmountRaw: BigInt(t.lpUsdc) * 1_000_000n,
      });
      ixs.push(...depIxs);
    }
    if (ixs.length > 0) {
      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
      const msg = new TransactionMessage({
        payerKey: deployer.publicKey,
        recentBlockhash: blockhash,
        instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ...ixs],
      }).compileToV0Message();
      const tx = new VersionedTransaction(msg);
      tx.sign([deployer]);
      const sig = await conn.sendTransaction(tx);
      await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
      console.log(`  [LIVE] PerpMarket=${perpMarketPda.toBase58()} | tx=${sig}`);
    } else {
      console.log(`  [LIVE] PerpMarket=${perpMarketPda.toBase58()} already seeded.`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
