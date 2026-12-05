import { NextResponse, type NextRequest } from "next/server";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { computeAlpha, priceCall, pricePut } from "@prob-option/math";
import {
  decodeMarketQuestion,
  estimateExecutableIntrinsicUsdc,
  marketState,
  ProbOptionClient,
  SIDE_CALL,
  SIDE_PUT,
} from "@prob-option/sdk";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  PublicKey,
  type TransactionInstruction,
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

async function sendSignedV0(
  connection: ReturnType<typeof getServerConnection>,
  signer: NonNullable<ReturnType<typeof getServerKeeperKeypair>>,
  instructions: TransactionInstruction[],
  cuLimit = 1_200_000,
): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({
    payerKey: signer.publicKey,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: cuLimit }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 2_000 }),
      ...instructions,
    ],
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign([signer]);
  const sig = await connection.sendRawTransaction(tx.serialize(), {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  return sig;
}

/**
 * Stateless Devnet Sandbox Permissionless Market & Chain Sponsor (`POST /api/devnet/list-market`).
 *
 * SECURITY INVARIANT: Strictly disabled on Mainnet Beta (HTTP 403).
 * When a judge uses the 1-Tap Burner Wallet on Devnet (which only holds 0.02 SOL gas while
 * creating 6 zero-copy `OptionSeries` vaults requires ~0.23 SOL rent), this route allows
 * frictionless 1-click Devnet deployment via the throwaway Devnet sandbox signer.
 * When unconfigured (HTTP 503), the browser falls back to direct user-wallet signing.
 */
export async function POST(req: NextRequest) {
  if (
    process.env.CLUSTER === "mainnet-beta" ||
    process.env.NEXT_PUBLIC_CLUSTER === "mainnet-beta"
  ) {
    return NextResponse.json(
      { error: "Devnet sandbox sponsor is strictly disabled on Mainnet Beta." },
      { status: 403 },
    );
  }

  let body: {
    cluster?: string;
    marketPda?: string;
    createNewMarket?: {
      name: string;
      durationSecs: number;
      initialPriceBps: number;
      depositUsdc: number;
    };
    strikesBps?: number[];
    optionExpiryTs?: number;
    seedInitialAsks?: boolean;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (body.cluster === "mainnet" || body.cluster === "mainnet-beta") {
    return NextResponse.json(
      { error: "Devnet sandbox sponsor is strictly disabled on Mainnet Beta." },
      { status: 403 },
    );
  }

  const keeper = getServerKeeperKeypair("devnet");
  if (!keeper) {
    return NextResponse.json(
      { error: "Devnet sandbox sponsor signer is not configured; sign directly with wallet." },
      { status: 503 },
    );
  }

  const connection = getServerConnection("devnet");
  const quoteMint = getServerQuoteMint("devnet");
  const { programId, pmAmmProgramId } = getServerProgramIds();
  const provider = new AnchorProvider(connection, new Wallet(keeper), {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  const sdk = new ProbOptionClient({
    connection,
    quoteMint,
    programId,
    pmAmmProgramId,
    provider,
  });

  try {
    const signatures: string[] = [];

    // Ensure sandbox signer has Devnet mUSDC if creating a market or seeding initial asks
    if (body.createNewMarket || body.seedInitialAsks) {
      const keeperQuoteAta = getAssociatedTokenAddressSync(
        quoteMint,
        keeper.publicKey,
        true,
        TOKEN_PROGRAM_ID,
      );
      const quoteAcc = await getAccount(connection, keeperQuoteAta, "confirmed", TOKEN_PROGRAM_ID).catch(
        () => null,
      );
      if (!quoteAcc || quoteAcc.amount < 150_000_000n) {
        const fRes = await fetch("https://pm-amm-devnet.vercel.app/api/faucet", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ wallet: keeper.publicKey.toBase58(), role: "creator" }),
        }).catch(() => null);
        if (fRes?.ok) {
          const fJson = (await fRes.json()) as { signature?: string };
          if (fJson.signature) {
            await connection.confirmTransaction(fJson.signature, "confirmed").catch(() => {});
          }
        }
      }
    }

    let marketPda: PublicKey;
    if (body.createNewMarket) {
      const builtMkt = await sdk.pmAmm.buildCreateMarketIxs({
        authority: keeper.publicKey,
        name: body.createNewMarket.name,
        durationSecs: Math.max(3_600, Number(body.createNewMarket.durationSecs || 7 * 86_400)),
        initialPriceBps: Math.min(9000, Math.max(1000, Number(body.createNewMarket.initialPriceBps || 5000))),
        depositUsdc: Math.min(200, Math.max(20, Number(body.createNewMarket.depositUsdc || 80))),
      });
      const mktSig = await sendSignedV0(connection, keeper, builtMkt.instructions, 1_200_000);
      signatures.push(mktSig);
      marketPda = builtMkt.marketPda;
    } else if (body.marketPda) {
      marketPda = new PublicKey(body.marketPda);
    } else {
      return NextResponse.json({ error: "Provide marketPda or createNewMarket" }, { status: 400 });
    }

    let mAcc = await sdk.pmAmm.fetchMarket(marketPda);
    if (!mAcc) {
      return NextResponse.json({ error: "$PREDICT market account not found on Devnet" }, { status: 404 });
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const st = marketState(mAcc, nowSec);
    if (st.resolved || st.expired) {
      return NextResponse.json({ error: "Market is already resolved or expired" }, { status: 400 });
    }

    const rawStrikes = Array.isArray(body.strikesBps) && body.strikesBps.length > 0
      ? body.strikesBps.map((n) => Math.round(Number(n)))
      : [3500, 5000, 6500];
    const strikesBps = [...new Set(rawStrikes.filter((k) => k >= 500 && k <= 9500))].slice(0, 4);
    if (strikesBps.length === 0) {
      return NextResponse.json({ error: "No valid strikes between 5¢ and 95¢" }, { status: 400 });
    }

    const eventExpiryTs = mAcc.endTs.toNumber();
    const defaultExpiry = Math.max(
      nowSec + 1_800,
      Math.min(nowSec + 7 * 86_400, eventExpiryTs - Math.min(21_600, Math.floor(st.secondsLeft * 0.2))),
    );
    const optionExpiryTs =
      body.optionExpiryTs && body.optionExpiryTs > nowSec && body.optionExpiryTs < eventExpiryTs
        ? Math.floor(body.optionExpiryTs)
        : defaultExpiry;

    const existingAll = await sdk.fetchAllSeries().catch(() => []);
    const existingForMarket = existingAll.filter((s) => s.pmAmmMarket.equals(marketPda));
    const effectiveExpiryTs = existingForMarket[0]?.optionExpiryTs ?? optionExpiryTs;

    const plan = await sdk.buildCreateOptionChainBatches({
      payer: keeper.publicKey,
      pmAmmMarket: marketPda,
      yesMint: mAcc.yesMint,
      strikesBps,
      optionExpiryTs: effectiveExpiryTs,
      existingSeries: existingAll,
      maxPerBatch: 2,
    });

    for (const batchIxs of plan.batches) {
      const sig = await sendSignedV0(connection, keeper, batchIxs, 450_000);
      signatures.push(sig);
    }

    // Optionally seed initial BVN-priced Covered Call & Cash-Secured Put asks + Keeper ATAs
    if (body.seedInitialAsks && st.lEff > 0) {
      for (const target of plan.targetSeries) {
        const liveSeries = await sdk.fetchSeries(target.seriesPda);
        if (!liveSeries) continue;
        const hasAsk = liveSeries.asks.some((a) => a.active && a.remainingQty > 0n);
        if (hasAsk) continue;

        mAcc = (await sdk.pmAmm.fetchMarket(marketPda))!;
        const now = Math.floor(Date.now() / 1000);
        const stNow = marketState(mAcc, now);
        const alpha = computeAlpha(now, liveSeries.optionExpiryTs, liveSeries.eventExpiryTs);
        const k = target.strikeBps / 10_000;
        const bvn =
          target.sideCode === SIDE_CALL
            ? priceCall(stNow.price, k, alpha)
            : pricePut(stNow.price, k, alpha);
        const intr = estimateExecutableIntrinsicUsdc(
          mAcc,
          target.sideCode,
          target.strikeBps,
          1_000_000n,
          100,
          now,
        );
        const askPriceRaw = BigInt(
          Math.max(
            Math.ceil(bvn * 1_000_000 * 1.02),
            Number(intr.executableIntrinsicUsdcRaw) + 10_000,
            20_000,
          ),
        );

        if (target.sideCode === SIDE_CALL) {
          const cc = await sdk.buildCoveredCallWriteIxs({
            maker: keeper.publicKey,
            marketPda,
            marketAccount: mAcc,
            callSeries: liveSeries,
            qtyRaw: 12_000_000n,
            pricePerUnitRaw: askPriceRaw,
            now,
          });
          const sig = await sendSignedV0(connection, keeper, cc.instructions, 1_400_000);
          signatures.push(sig);
        } else {
          const csp = await sdk.buildCashSecuredPutWriteIxs({
            maker: keeper.publicKey,
            putSeries: liveSeries,
            qtyRaw: 20_000_000n,
            pricePerUnitRaw: askPriceRaw,
          });
          const sig = await sendSignedV0(connection, keeper, csp, 400_000);
          signatures.push(sig);
        }
      }
    }

    // Pre-create keeper positionMint ATAs for instant Early Take-Profit buybacks
    const ataIxs: TransactionInstruction[] = [];
    for (const t of plan.targetSeries) {
      const ata = getAssociatedTokenAddressSync(
        t.positionMint,
        keeper.publicKey,
        true,
        TOKEN_PROGRAM_ID,
      );
      ataIxs.push(
        createAssociatedTokenAccountIdempotentInstruction(
          keeper.publicKey,
          ata,
          keeper.publicKey,
          t.positionMint,
          TOKEN_PROGRAM_ID,
        ),
      );
    }
    if (ataIxs.length > 0) {
      const ataSig = await sendSignedV0(connection, keeper, ataIxs.slice(0, 8), 400_000);
      signatures.push(ataSig);
    }

    return NextResponse.json({
      ok: true,
      cluster: "devnet",
      marketPda: marketPda.toBase58(),
      question: decodeMarketQuestion(mAcc.name),
      optionExpiryTs: effectiveExpiryTs,
      createdSeriesCount: plan.targetSeries.filter((t) => !t.alreadyExists).length,
      totalSeriesCount: plan.targetSeries.length,
      signatures,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    );
  }
}
