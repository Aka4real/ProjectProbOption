import { NextResponse, type NextRequest } from "next/server";
import { marketState, ProbOptionClient } from "@prob-option/sdk";
import { getAccount, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  getServerConnection,
  getServerKeeperKeypair,
  getServerProgramIds,
  getServerQuoteMint,
} from "../../../../lib/server-signer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SHOCK_COOLDOWN_MS = 5_000;
const lastShockByMarket = new Map<string, number>();

/**
 * Stateless Vercel Serverless Devnet-Only Breaking News Shock (`POST /api/devnet/shock`).
 *
 * SECURITY INVARIANT: Strictly disabled on Mainnet Beta (HTTP 403).
 * Executes a live `$PREDICT` Devnet swap via Helius Devnet RPC so judges can test
 * dramatic live probability repricing, Protected Bet floor protection, and Take-Profit in 1 tap.
 */
export async function POST(req: NextRequest) {
  if (
    process.env.CLUSTER === "mainnet-beta" ||
    process.env.NEXT_PUBLIC_CLUSTER === "mainnet-beta"
  ) {
    return NextResponse.json(
      { error: "Breaking News Shock is strictly disabled on Mainnet Beta." },
      { status: 403 },
    );
  }

  let body: {
    marketPda?: string;
    direction?: "pump_yes" | "dump_yes";
    amountUsdcRaw?: number;
    cluster?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (body.cluster === "mainnet" || body.cluster === "mainnet-beta") {
    return NextResponse.json(
      { error: "Breaking News Shock is strictly disabled on Mainnet Beta." },
      { status: 403 },
    );
  }

  const keeper = getServerKeeperKeypair("devnet");
  if (!keeper) {
    return NextResponse.json(
      { error: "Devnet shock signer is not configured on this deployment." },
      { status: 503 },
    );
  }

  let marketPda: PublicKey;
  try {
    marketPda = new PublicKey(String(body.marketPda ?? ""));
  } catch {
    return NextResponse.json({ error: "Invalid marketPda" }, { status: 400 });
  }

  const direction = body.direction === "dump_yes" ? "dump_yes" : "pump_yes";
  const amountInRaw = Math.min(
    80_000_000,
    Math.max(10_000_000, Number(body.amountUsdcRaw ?? 55_000_000)),
  );

  const nowMs = Date.now();
  const prevMs = lastShockByMarket.get(marketPda.toBase58()) ?? 0;
  if (nowMs - prevMs < SHOCK_COOLDOWN_MS) {
    return NextResponse.json(
      { error: "Shock cooldown active (wait 5 seconds between simulated shocks)." },
      { status: 429 },
    );
  }

  const connection = getServerConnection("devnet");
  const quoteMint = getServerQuoteMint("devnet");
  const { programId, pmAmmProgramId } = getServerProgramIds();
  const sdk = new ProbOptionClient({ connection, quoteMint, programId, pmAmmProgramId });

  try {
    // Auto top-up keeper mUSDC from Spark faucet if running low
    const keeperUsdcAta = getAssociatedTokenAddressSync(
      quoteMint,
      keeper.publicKey,
      true,
      TOKEN_PROGRAM_ID,
    );
    const usdcAcc = await getAccount(connection, keeperUsdcAta, "confirmed", TOKEN_PROGRAM_ID).catch(
      () => null,
    );
    if (!usdcAcc || usdcAcc.amount < BigInt(amountInRaw)) {
      await fetch("https://pm-amm-devnet.vercel.app/api/faucet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: keeper.publicKey.toBase58(), role: "player" }),
      }).catch(() => {});
    }

    const beforeAcc = await sdk.pmAmm.fetchMarket(marketPda);
    if (!beforeAcc) {
      return NextResponse.json({ error: "Devnet $PREDICT market not found" }, { status: 404 });
    }
    const spotBefore = marketState(beforeAcc, Math.floor(Date.now() / 1000)).price;

    const built = await sdk.pmAmm.buildSwapIxs({
      signer: keeper.publicKey,
      marketPda,
      marketAccount: beforeAcc,
      direction: direction === "pump_yes" ? "usdcToYes" : "usdcToNo",
      amountInRaw,
      slippageBps: 800,
    });

    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
    const msg = new TransactionMessage({
      payerKey: keeper.publicKey,
      recentBlockhash: blockhash,
      instructions: [
        ComputeBudgetProgram.setComputeUnitLimit({ units: 1_200_000 }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 2_000 }),
        ...built.instructions,
      ],
    }).compileToV0Message();

    const tx = new VersionedTransaction(msg);
    tx.sign([keeper]);

    const signature = await connection.sendRawTransaction(tx.serialize(), {
      skipPreflight: false,
      preflightCommitment: "confirmed",
      maxRetries: 3,
    });
    await connection.confirmTransaction(
      { signature, blockhash, lastValidBlockHeight },
      "confirmed",
    );

    const afterAcc = await sdk.pmAmm.fetchMarket(marketPda);
    const spotAfter = afterAcc
      ? marketState(afterAcc, Math.floor(Date.now() / 1000)).price
      : spotBefore;

    lastShockByMarket.set(marketPda.toBase58(), Date.now());

    return NextResponse.json({
      ok: true,
      cluster: "devnet",
      direction,
      signature,
      spotBefore,
      spotAfter,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    );
  }
}
