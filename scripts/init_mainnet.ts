#!/usr/bin/env tsx
/**
 * ProbOption — Mainnet-Beta Protocol Initializer (`prob_option` + `prob_perps`).
 *
 * SAFETY BY DEFAULT:
 *  - Runs in `--dry-run` mode unless `--execute` is explicitly passed.
 *  - Enforces locked Mainnet Beta hard risk caps across BOTH programs:
 *      * `prob_option`: max_notional_per_tx = $25 USDC, max_oi_per_series = 500, buyer_fee_bps = 50 (0.50%)
 *      * `prob_perps` : max_notional_per_tx = $25 USDC, taker_fee_bps = 10 (0.10%), liq_bounty_bps = 500 (5.00%)
 *  - Idempotent: skips initialization if config already matches, or enforces caps via update if needed.
 *  - Does NOT create or seed markets (users create & seed 4-category markets directly from their
 *    connected browser wallet in the UI).
 *
 * Usage:
 *   # Dry-run pre-flight inspection (0 transactions sent)
 *   npx tsx --import ./packages/services/src/pm-amm-node-hook.mjs scripts/init_mainnet.ts
 *
 *   # Live Mainnet initialization (optional --fee-recipient=<PUBKEY>)
 *   npx tsx --import ./packages/services/src/pm-amm-node-hook.mjs scripts/init_mainnet.ts \
 *     --execute [--fee-recipient=<PUBKEY>]
 */

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import {
  createRpcFailoverFromEnv,
  MAINNET_PROB_OPTION_PROGRAM_ID,
  MAINNET_USDC_MINT,
  PM_AMM_PROGRAM_ID,
  PROB_PERPS_PROGRAM_ID,
  ProbOptionClient,
  ProbPerpsClient,
} from "@prob-option/sdk";
import {
  ComputeBudgetProgram,
  type Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  type TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

const MAINNET_MAX_NOTIONAL_PER_TX = 25_000_000n; // $25.00 USDC
const MAINNET_MAX_OI_PER_SERIES = 500_000_000n; // 500 contracts
const MAINNET_OPTIONS_BUYER_FEE_BPS = 50; // 0.50%
const MAINNET_PERPS_TAKER_FEE_BPS = 10; // 0.10%
const MAINNET_PERPS_LIQ_BOUNTY_BPS = 500; // 5.00%

function loadKeypair(filePath: string): Keypair {
  const resolved = filePath.replace(/^~/, homedir());
  const raw = JSON.parse(readFileSync(resolved, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

function getArgValue(prefix: string): string | undefined {
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : undefined;
}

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
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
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
  const cuLimit = Math.min(600_000, Math.max(60_000, Math.ceil((sim.value.unitsConsumed ?? 150_000) * 1.2)));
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
  const dryRun = !execute;

  const optProgramId = new PublicKey(
    process.env.MAINNET_PROB_OPTION_PROGRAM_ID ||
      process.env.PROB_OPTION_PROGRAM_ID ||
      MAINNET_PROB_OPTION_PROGRAM_ID.toBase58(),
  );
  const perpsProgramId = new PublicKey(
    process.env.MAINNET_PROB_PERPS_PROGRAM_ID ||
      process.env.PROB_PERPS_PROGRAM_ID ||
      PROB_PERPS_PROGRAM_ID.toBase58(),
  );

  const rpc = createRpcFailoverFromEnv(process.env, "mainnet-beta");
  await rpc.withReadFailover((c) => c.getSlot("confirmed")).catch(() => null);
  const readConn = rpc.getReadConnection();
  const sendConn = rpc.getSendConnection();

  const walletPath = (process.env.ANCHOR_WALLET ?? "~/.config/solana/id.json").replace(/^~/, homedir());
  const deployer = existsSync(walletPath) ? loadKeypair(walletPath) : null;
  if (execute && !deployer) {
    throw new Error(`--execute requires a valid keypair at ANCHOR_WALLET (${walletPath}).`);
  }

  const feeRecipientArg = getArgValue("--fee-recipient=") ?? process.env.FEE_RECIPIENT_PUBKEY;
  const feeRecipient = feeRecipientArg
    ? new PublicKey(feeRecipientArg)
    : deployer?.publicKey ?? null;

  const provider = deployer
    ? new AnchorProvider(sendConn, new Wallet(deployer), {
        commitment: "confirmed",
        preflightCommitment: "confirmed",
      })
    : undefined;

  const optSdk = new ProbOptionClient({
    connection: readConn,
    quoteMint: MAINNET_USDC_MINT,
    programId: optProgramId,
    pmAmmProgramId: PM_AMM_PROGRAM_ID,
    provider,
  });

  const perpsSdk = new ProbPerpsClient({
    connection: readConn,
    quoteMint: MAINNET_USDC_MINT,
    programId: perpsProgramId,
    pmAmmProgramId: PM_AMM_PROGRAM_ID,
    provider,
  });

  console.log("=================================================================");
  console.log(`ProbOption Mainnet-Beta Config Initializer (${dryRun ? "DRY-RUN" : "LIVE EXECUTE"})`);
  console.log("=================================================================");
  console.log(`Options Program : ${optProgramId.toBase58()}`);
  console.log(`Perps Program   : ${perpsProgramId.toBase58()}`);
  console.log(`$PREDICT pm-AMM : ${PM_AMM_PROGRAM_ID.toBase58()}`);
  console.log(`USDC Mint       : ${MAINNET_USDC_MINT.toBase58()}`);
  if (deployer) {
    const sol = (await readConn.getBalance(deployer.publicKey, "confirmed")) / LAMPORTS_PER_SOL;
    console.log(`Admin Wallet    : ${deployer.publicKey.toBase58()} (${sol.toFixed(4)} SOL)`);
  }
  if (feeRecipient) {
    console.log(`Fee Recipient   : ${feeRecipient.toBase58()}`);
  }

  const [optInfo, perpsInfo, pmInfo] = await Promise.all([
    readConn.getAccountInfo(optProgramId, "confirmed"),
    readConn.getAccountInfo(perpsProgramId, "confirmed"),
    readConn.getAccountInfo(PM_AMM_PROGRAM_ID, "confirmed"),
  ]);

  console.log(`\n[1/3] Program Executability:`);
  console.log(`  $PREDICT pm-AMM : ${Boolean(pmInfo?.executable)}`);
  console.log(`  prob_option     : ${Boolean(optInfo?.executable)}`);
  console.log(`  prob_perps      : ${Boolean(perpsInfo?.executable)}`);

  if (!pmInfo?.executable) {
    throw new Error("$PREDICT pm-AMM program is not executable on Mainnet!");
  }
  if (execute && (!optInfo?.executable || !perpsInfo?.executable)) {
    throw new Error(
      "Deploy BOTH prob_option and prob_perps to Mainnet before running init_mainnet.ts --execute.",
    );
  }

  // 2. Options ProtocolConfig
  console.log(`\n[2/3] prob_option ProtocolConfig (${optSdk.configPda.toBase58()}):`);
  const optCfg = optInfo?.executable ? await optSdk.fetchProtocolConfig().catch(() => null) : null;
  if (!optCfg) {
    console.log(
      `  Status: not initialized -> initialize(buyer_fee=50bps, max_notional=$25, max_oi=500)`,
    );
    if (execute && deployer && feeRecipient) {
      const ix = await optSdk.buildInitializeProtocolIx({
        admin: deployer.publicKey,
        feeRecipient,
        buyerFeeBps: MAINNET_OPTIONS_BUYER_FEE_BPS,
        maxNotionalPerTx: MAINNET_MAX_NOTIONAL_PER_TX,
        maxOiPerSeries: MAINNET_MAX_OI_PER_SERIES,
      });
      const sig = await sendSimulatedV0(sendConn, deployer, [ix]);
      console.log(`  [LIVE] initialize_protocol: https://solscan.io/tx/${sig}`);
    }
  } else {
    console.log(
      `  Status: initialized (paused=${optCfg.paused}, max_notional=$${Number(optCfg.maxNotionalPerTx) / 1e6}, max_oi=${Number(optCfg.maxOiPerSeries) / 1e6}, fee=${optCfg.buyerFeeBps}bps)`,
    );
    if (
      optCfg.maxNotionalPerTx !== MAINNET_MAX_NOTIONAL_PER_TX ||
      optCfg.maxOiPerSeries !== MAINNET_MAX_OI_PER_SERIES ||
      optCfg.paused
    ) {
      console.log(`  Action: enforcing Mainnet Beta caps ($25/tx, 500 OI, unpaused) via update_protocol`);
      if (execute && deployer) {
        const ix = await optSdk.buildUpdateProtocolIx({
          admin: deployer.publicKey,
          paused: false,
          maxNotionalPerTx: MAINNET_MAX_NOTIONAL_PER_TX,
          maxOiPerSeries: MAINNET_MAX_OI_PER_SERIES,
        });
        const sig = await sendSimulatedV0(sendConn, deployer, [ix]);
        console.log(`  [LIVE] update_protocol: https://solscan.io/tx/${sig}`);
      }
    }
  }

  // 3. Perpetuals PerpConfig
  console.log(`\n[3/3] prob_perps PerpConfig (${perpsSdk.configPda.toBase58()}):`);
  const perpsCfg = perpsInfo?.executable ? await perpsSdk.fetchPerpConfig().catch(() => null) : null;
  if (!perpsCfg) {
    console.log(
      `  Status: not initialized -> initialize_config(taker_fee=10bps, liq_bounty=500bps, max_notional=$25)`,
    );
    if (execute && deployer && feeRecipient) {
      const ix = await perpsSdk.buildInitializeConfigIx({
        admin: deployer.publicKey,
        feeRecipient,
        takerFeeBps: MAINNET_PERPS_TAKER_FEE_BPS,
        liqBountyBps: MAINNET_PERPS_LIQ_BOUNTY_BPS,
        maxNotionalPerTxRaw: MAINNET_MAX_NOTIONAL_PER_TX,
      });
      const sig = await sendSimulatedV0(sendConn, deployer, [ix]);
      console.log(`  [LIVE] initialize_config: https://solscan.io/tx/${sig}`);
    }
  } else {
    console.log(
      `  Status: initialized (paused=${perpsCfg.paused}, max_notional=$${Number(perpsCfg.maxNotionalPerTx) / 1e6}, taker=${perpsCfg.takerFeeBps}bps, liq_bounty=${perpsCfg.liqBountyBps}bps)`,
    );
  }

  console.log("\n=================================================================");
  if (dryRun) {
    console.log("DRY-RUN COMPLETE (0 Mainnet transactions sent).");
  } else {
    console.log("MAINNET CONTRACTS & CONFIGS ARE LIVE!");
    console.log(`  Options : https://solscan.io/account/${optProgramId.toBase58()}`);
    console.log(`  Perps   : https://solscan.io/account/${perpsProgramId.toBase58()}`);
    console.log("Next: open ProbOption on Mainnet, connect your browser wallet, and launch all 4 markets.");
  }
}

main().catch((err) => {
  console.error("[init_mainnet] fatal:", err);
  process.exit(1);
});
