import { NextResponse, type NextRequest } from "next/server";
import { computeAlpha, priceCall, pricePut } from "@prob-option/math";
import {
  estimateExecutableIntrinsicUsdc,
  floorMulDiv,
  marketState,
  PRICE_SCALE,
  ProbOptionClient,
  SIDE_CALL,
} from "@prob-option/sdk";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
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
import { QUOTE_STALE_MS } from "../../../../lib/constants";
import {
  getServerConnection,
  getServerKeeperKeypair,
  getServerProgramIds,
  getServerQuoteMint,
  parseClusterParam,
} from "../../../../lib/server-signer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAINNET_MAX_PAYOUT_RAW = 25_000_000n; // $25.00 USDC hard cap on Mainnet Beta
const TAKE_PROFIT_SPREAD_BPS = 300n; // 3% spread below BVN fair value (floored at executable intrinsic)

/**
 * Stateless Vercel Serverless Atomic Early Take-Profit Co-Signer (`POST /api/tx/sell-position`).
 *
 * Security Invariants:
 *  - Fetches live on-chain OptionSeries + $PREDICT Market via Helius RPC.
 *  - Computes fresh BVN fair bid (preserving remaining time value, floored at executable intrinsic).
 *  - Enforces $25 Mainnet payout cap and verifies keeper USDC liquidity before co-signing.
 *  - Builds ONLY ComputeBudget + optional idempotent ATA creation + EXACTLY 2 SPL Transfers
 *    (seller option SPL -> keeper, keeper USDC -> seller) and partially signs as keeper.
 */
export async function POST(req: NextRequest) {
  let body: { seller?: string; seriesPda?: string; qtyRaw?: string; cluster?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const network = parseClusterParam(body.cluster ?? process.env.NEXT_PUBLIC_CLUSTER);
  const keeper = getServerKeeperKeypair(network);
  if (!keeper) {
    return NextResponse.json(
      {
        error:
          network === "mainnet"
            ? "Mainnet keeper buyback co-signer is not configured."
            : "Devnet keeper buyback wallet is not configured on this deployment.",
      },
      { status: 503 },
    );
  }

  let seller: PublicKey;
  let seriesPda: PublicKey;
  let qtyRaw: bigint;
  try {
    seller = new PublicKey(String(body.seller ?? ""));
    seriesPda = new PublicKey(String(body.seriesPda ?? ""));
    qtyRaw = BigInt(String(body.qtyRaw ?? "0"));
    if (qtyRaw <= 0n) throw new Error("Quantity must be positive");
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid request parameters" },
      { status: 400 },
    );
  }

  const connection = getServerConnection(network);
  const quoteMint = getServerQuoteMint(network);
  const { programId, pmAmmProgramId } = getServerProgramIds();
  const sdk = new ProbOptionClient({ connection, quoteMint, programId, pmAmmProgramId });

  try {
    const series = await sdk.fetchSeries(seriesPda);
    if (!series) {
      return NextResponse.json({ error: "OptionSeries not found on-chain" }, { status: 404 });
    }

    const fetchedAtMs = Date.now();
    const nowSec = Math.floor(fetchedAtMs / 1000);
    if (nowSec >= series.optionExpiryTs) {
      return NextResponse.json(
        { error: "OptionSeries has expired — cannot use Early Take-Profit." },
        { status: 400 },
      );
    }

    const market = await sdk.pmAmm.fetchMarket(series.pmAmmMarket);
    if (!market) {
      return NextResponse.json({ error: "Underlying $PREDICT market not found" }, { status: 404 });
    }

    const st = marketState(market, nowSec);
    if (st.resolved || st.expired) {
      return NextResponse.json({ error: "Underlying market is already resolved or expired" }, { status: 400 });
    }

    const alpha = computeAlpha(nowSec, series.optionExpiryTs, series.eventExpiryTs);
    const p0 = Math.min(0.9999, Math.max(0.0001, st.price));
    const k = series.strikeBps / 10_000;
    const bvnFair = series.side === SIDE_CALL ? priceCall(p0, k, alpha) : pricePut(p0, k, alpha);
    const bvnFairRaw = BigInt(Math.max(0, Math.round(bvnFair * 1_000_000)));
    const discountedBidRaw = (bvnFairRaw * (10_000n - TAKE_PROFIT_SPREAD_BPS)) / 10_000n;

    const intr = estimateExecutableIntrinsicUsdc(
      market,
      series.side,
      series.strikeBps,
      1_000_000n,
      100,
      nowSec,
    );
    const bidPerUnitRaw =
      discountedBidRaw > intr.executableIntrinsicUsdcRaw
        ? discountedBidRaw
        : intr.executableIntrinsicUsdcRaw;

    const usdcPayoutRaw = floorMulDiv(qtyRaw, bidPerUnitRaw, PRICE_SCALE);
    if (usdcPayoutRaw <= 0n) {
      return NextResponse.json({ error: "Early Take-Profit bid is zero for this quantity" }, { status: 400 });
    }

    if (network === "mainnet" && usdcPayoutRaw > MAINNET_MAX_PAYOUT_RAW) {
      return NextResponse.json(
        { error: "Early Take-Profit payout exceeds $25.00 Mainnet Beta cap" },
        { status: 400 },
      );
    }

    const sellerPosAta = getAssociatedTokenAddressSync(
      series.positionMint,
      seller,
      true,
      TOKEN_PROGRAM_ID,
    );
    const keeperPosAta = getAssociatedTokenAddressSync(
      series.positionMint,
      keeper.publicKey,
      true,
      TOKEN_PROGRAM_ID,
    );
    const keeperQuoteAta = getAssociatedTokenAddressSync(
      quoteMint,
      keeper.publicKey,
      true,
      TOKEN_PROGRAM_ID,
    );
    const sellerQuoteAta = getAssociatedTokenAddressSync(
      quoteMint,
      seller,
      true,
      TOKEN_PROGRAM_ID,
    );

    const [sellerPosAcc, keeperQuoteAcc, keeperPosInfo, sellerQuoteInfo] = await Promise.all([
      getAccount(connection, sellerPosAta, "confirmed", TOKEN_PROGRAM_ID).catch(() => null),
      getAccount(connection, keeperQuoteAta, "confirmed", TOKEN_PROGRAM_ID).catch(() => null),
      connection.getAccountInfo(keeperPosAta, "confirmed").catch(() => null),
      connection.getAccountInfo(sellerQuoteAta, "confirmed").catch(() => null),
    ]);

    if (!sellerPosAcc || sellerPosAcc.amount < qtyRaw) {
      return NextResponse.json({ error: "Insufficient option position balance in wallet" }, { status: 400 });
    }
    if (!keeperQuoteAcc || keeperQuoteAcc.amount < usdcPayoutRaw) {
      return NextResponse.json(
        {
          error:
            "Keeper USDC buyback buffer is temporarily low — use Atomic Exercise to close immediately on-chain.",
        },
        { status: 503 },
      );
    }

    const instructions: TransactionInstruction[] = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 120_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 2_000 }),
    ];

    if (!keeperPosInfo) {
      instructions.push(
        createAssociatedTokenAccountIdempotentInstruction(
          keeper.publicKey,
          keeperPosAta,
          keeper.publicKey,
          series.positionMint,
          TOKEN_PROGRAM_ID,
        ),
      );
    }
    if (!sellerQuoteInfo) {
      instructions.push(
        createAssociatedTokenAccountIdempotentInstruction(
          seller,
          sellerQuoteAta,
          seller,
          quoteMint,
          TOKEN_PROGRAM_ID,
        ),
      );
    }

    // Strict 2-SPL-transfer atomic swap: Seller Option -> Keeper, Keeper USDC -> Seller
    instructions.push(
      createTransferInstruction(
        sellerPosAta,
        keeperPosAta,
        seller,
        qtyRaw,
        [],
        TOKEN_PROGRAM_ID,
      ),
      createTransferInstruction(
        keeperQuoteAta,
        sellerQuoteAta,
        keeper.publicKey,
        usdcPayoutRaw,
        [],
        TOKEN_PROGRAM_ID,
      ),
    );

    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
    const msg = new TransactionMessage({
      payerKey: seller,
      recentBlockhash: blockhash,
      instructions,
    }).compileToV0Message();

    const tx = new VersionedTransaction(msg);
    tx.sign([keeper]); // Partial co-signature by keeper; browser wallet/burner adds seller signature

    const transactionBase64 = Buffer.from(tx.serialize()).toString("base64");
    return NextResponse.json({
      transactionBase64,
      blockhash,
      lastValidBlockHeight,
      computeUnitLimit: 120_000,
      optionQtyRaw: qtyRaw.toString(),
      usdcPayoutRaw: usdcPayoutRaw.toString(),
      quotedAtMs: fetchedAtMs,
      expiresAtMs: fetchedAtMs + QUOTE_STALE_MS,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    );
  }
}
