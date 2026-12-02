import { AnchorProvider } from "@anchor-lang/core";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import type { Connection, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { type MarketAccount, PmAmmClient, type SwapDirection } from "@pm-amm/sdk";
import {
  fetchMarkets,
  type MarketState,
  marketState,
  minOutput,
  quoteSwap,
  type SwapQuote,
} from "./pm-amm-helpers.js";
import {
  BPS_DENOM,
  ceilMulDiv,
  derivePmAmmNoMintPda,
  derivePmAmmYesMintPda,
  floorMulDiv,
  type OptionSideCode,
  PM_AMM_PROGRAM_ID,
  SIDE_CALL,
} from "./pdas.js";

export interface DualAtaInstructionsResult {
  instructions: TransactionInstruction[];
  userYesAta: PublicKey;
  userNoAta: PublicKey;
}

export interface PmAmmSwapBuildResult {
  instructions: TransactionInstruction[];
  quote: SwapQuote;
  minOutRaw: number;
  state: MarketState;
  userYesAta: PublicKey;
  userNoAta: PublicKey;
}

export interface InverseQuoteResult {
  /** Raw 6-dp USDC input required to obtain >= targetYesQty (including bufferBps). */
  usdcInRaw: number;
  /** Expected YES output from quoting `usdcInRaw` on the accrued pm-AMM curve. */
  expectedYesOutRaw: number;
  /** Minimum YES output guaranteed (equals >= targetYesQty). */
  minYesOutRaw: number;
  /** Exact 2% pm-AMM fee charged on the USDC input leg (raw 6-dp). */
  feeUsdcRaw: number;
}

export interface ExecutableIntrinsicQuote {
  /** Executable intrinsic value in raw 6-dp USDC net of 2% pm-AMM fee & slippage. */
  executableIntrinsicUsdcRaw: bigint;
  /** Gross intrinsic value before 2% pm-AMM fee & slippage (for UI comparison). */
  grossIntrinsicUsdcRaw: bigint;
  /** Exact pm-AMM 2% swap fee in raw 6-dp USDC. */
  pmAmmFeeUsdcRaw: bigint;
  /** Current accrued spot YES probability P₀ ∈ [0, 1]. */
  spotPrice: number;
}

/**
 * Mandatory Dual ATA Mandate (Section 6.2 of PROBOPTION_V3_1_MASTER.md):
 * Every `$PREDICT` `ix.swap(...)` requires BOTH `user_yes` AND `user_no` ATAs
 * to exist regardless of swap direction, otherwise the program throws
 * `AccountNotInitialized (3012)`.
 */
export function buildDualOutcomeAtaIxs(
  payer: PublicKey,
  owner: PublicKey,
  market: PublicKey,
  pmAmmProgramId: PublicKey = PM_AMM_PROGRAM_ID,
): DualAtaInstructionsResult {
  const yesMint = derivePmAmmYesMintPda(market, pmAmmProgramId);
  const noMint = derivePmAmmNoMintPda(market, pmAmmProgramId);

  const userYesAta = getAssociatedTokenAddressSync(yesMint, owner, true, TOKEN_PROGRAM_ID);
  const userNoAta = getAssociatedTokenAddressSync(noMint, owner, true, TOKEN_PROGRAM_ID);

  return {
    instructions: [
      createAssociatedTokenAccountIdempotentInstruction(
        payer,
        userYesAta,
        owner,
        yesMint,
        TOKEN_PROGRAM_ID,
      ),
      createAssociatedTokenAccountIdempotentInstruction(
        payer,
        userNoAta,
        owner,
        noMint,
        TOKEN_PROGRAM_ID,
      ),
    ],
    userYesAta,
    userNoAta,
  };
}

/**
 * Inverse Quote Sizer (Section 6.2 of PROBOPTION_V3_1_MASTER.md):
 * Monotone binary search solving `quoteSwap(market, "usdcToYes", usdcInRaw, now).out >= bufferedTarget`
 * using live dynamic-liquidity accrued reserves (`marketState` + `quoteSwap`).
 *
 * Used for Put self-funded atomic exercise and 1-Click Direct P2P Covered Call entry.
 */
export function estimateUsdcInForYesOut(
  market: MarketAccount,
  targetYesQty: number,
  bufferBps = 30,
  now = Math.floor(Date.now() / 1000),
): InverseQuoteResult {
  if (!Number.isFinite(targetYesQty) || targetYesQty <= 0) {
    throw new RangeError(`targetYesQty must be positive, received ${targetYesQty}`);
  }
  const target = Math.ceil(targetYesQty);
  const bufferedTarget = Math.ceil((target * (10_000 + bufferBps)) / 10_000);

  // Verify market is tradable right now
  const s = marketState(market, now);
  if (s.resolved || s.expired) {
    throw new Error("pm-AMM market is resolved or expired");
  }

  // Exponential search to bracket upper bound where quoteSwap.out >= bufferedTarget
  let lo = 1;
  let hi = Math.max(Math.ceil(bufferedTarget * Math.max(s.price, 0.05) * 1.1), 100);
  const MAX_SEARCH_USDC = 1_000_000_000_000; // $1,000,000 raw 6-dp cap

  while (quoteSwap(market, "usdcToYes", hi, now).out < bufferedTarget) {
    lo = hi;
    hi = Math.min(hi * 2, MAX_SEARCH_USDC);
    if (hi >= MAX_SEARCH_USDC && quoteSwap(market, "usdcToYes", hi, now).out < bufferedTarget) {
      throw new Error(
        `Insufficient pm-AMM liquidity to acquire ${target} raw YES tokens (even at $1M USDC input)`,
      );
    }
  }

  // Monotone binary search for smallest integer micro-USDC yielding >= bufferedTarget YES
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const q = quoteSwap(market, "usdcToYes", mid, now);
    if (q.out >= bufferedTarget) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }

  const finalQuote = quoteSwap(market, "usdcToYes", lo, now);
  return {
    usdcInRaw: lo,
    expectedYesOutRaw: finalQuote.out,
    minYesOutRaw: target,
    feeUsdcRaw: finalQuote.fee,
  };
}

/**
 * Computes exact executable intrinsic value (in raw 6-dp USDC) for an option position
 * net of live accrued `$PREDICT` dynamic liquidity, 2% USDC-leg fee, and slippage tolerance.
 *
 * Used by `keeper-worker.ts` (executable intrinsic-value ask floor) and UI Honest Exercise Drawer.
 */
export function estimateExecutableIntrinsicUsdc(
  market: MarketAccount,
  side: OptionSideCode,
  strikeBps: number,
  qtyRaw: bigint,
  slippageBps = 100,
  now = Math.floor(Date.now() / 1000),
): ExecutableIntrinsicQuote {
  const s = marketState(market, now);
  const qtyNum = Number(qtyRaw);
  const strikeRatio = strikeBps / 10_000;

  if (side === SIDE_CALL) {
    // Call atomic exercise: pay ceil(qty * K) USDC, receive qty YES, sell qty YES -> USDC on pm-AMM
    const strikeCostUsdc = ceilMulDiv(qtyRaw, BigInt(strikeBps), BPS_DENOM);
    const sellQuote = quoteSwap(market, "yesToUsdc", qtyNum, now);
    const executableProceeds = BigInt(minOutput(sellQuote, slippageBps));
    const executableIntrinsic =
      executableProceeds > strikeCostUsdc ? executableProceeds - strikeCostUsdc : 0n;
    const grossIntrinsic = BigInt(
      Math.max(0, Math.floor(qtyNum * Math.max(0, s.price - strikeRatio))),
    );
    return {
      executableIntrinsicUsdcRaw: executableIntrinsic,
      grossIntrinsicUsdcRaw: grossIntrinsic,
      pmAmmFeeUsdcRaw: BigInt(sellQuote.fee),
      spotPrice: s.price,
    };
  }

  // Put atomic exercise: buy qty YES via USDC -> YES on pm-AMM, exercise Put to receive floor(qty * K) USDC
  const strikeProceedsUsdc = floorMulDiv(qtyRaw, BigInt(strikeBps), BPS_DENOM);
  const acquireQuote = estimateUsdcInForYesOut(market, qtyNum, slippageBps, now);
  const acquireCostUsdc = BigInt(acquireQuote.usdcInRaw);
  const executableIntrinsic =
    strikeProceedsUsdc > acquireCostUsdc ? strikeProceedsUsdc - acquireCostUsdc : 0n;
  const grossIntrinsic = BigInt(
    Math.max(0, Math.floor(qtyNum * Math.max(0, strikeRatio - s.price))),
  );
  return {
    executableIntrinsicUsdcRaw: executableIntrinsic,
    grossIntrinsicUsdcRaw: grossIntrinsic,
    pmAmmFeeUsdcRaw: BigInt(acquireQuote.feeUsdcRaw),
    spotPrice: s.price,
  };
}

/**
 * Wrapper around `@pm-amm/sdk` enforcing dynamic liquidity accrual (`marketState`/`quoteSwap`)
 * and mandatory dual `user_yes` + `user_no` idempotent ATA creation on every swap.
 */
export class PmAmmWrapper {
  public readonly client: PmAmmClient;
  public readonly programId: PublicKey;
  public readonly collateralMint: PublicKey;

  constructor(
    connection: Connection,
    collateralMint: PublicKey,
    programId: PublicKey = PM_AMM_PROGRAM_ID,
    provider?: AnchorProvider,
  ) {
    this.programId = programId;
    this.collateralMint = collateralMint;
    this.client = provider
      ? PmAmmClient.fromProvider(provider, programId, collateralMint)
      : PmAmmClient.readOnly(connection, programId, collateralMint);
  }

  public async fetchMarket(marketPda: PublicKey): Promise<MarketAccount | null> {
    return this.client.fetchMarket(marketPda);
  }

  public async fetchMarketsBatched(pdas: PublicKey[]): Promise<(MarketAccount | null)[]> {
    return fetchMarkets(this.client, pdas);
  }

  public getMarketState(market: MarketAccount, now?: number): MarketState {
    return marketState(market, now);
  }

  public quoteSwapLive(
    market: MarketAccount,
    direction: SwapDirection,
    amountInRaw: number,
    now?: number,
  ): SwapQuote {
    return quoteSwap(market, direction, amountInRaw, now);
  }

  /**
   * Builds a composable `$PREDICT` swap instruction list with:
   *  1. Idempotent `user_yes` AND `user_no` ATA creation (Dual ATA Mandate)
   *  2. Idempotent `user_usdc` ATA creation
   *  3. Exact live accrued `quoteSwap` + `minOutput` slippage bound
   */
  public async buildSwapIxs(params: {
    signer: PublicKey;
    payer?: PublicKey;
    marketPda: PublicKey;
    marketAccount?: MarketAccount;
    direction: SwapDirection;
    amountInRaw: number;
    slippageBps?: number;
    explicitMinOutRaw?: number;
    now?: number;
  }): Promise<PmAmmSwapBuildResult> {
    const payer = params.payer ?? params.signer;
    const marketAccount =
      params.marketAccount ?? (await this.client.fetchMarket(params.marketPda));
    if (!marketAccount) {
      throw new Error(`pm-AMM market not found: ${params.marketPda.toBase58()}`);
    }

    const now = params.now ?? Math.floor(Date.now() / 1000);
    const state = marketState(marketAccount, now);
    const quote = quoteSwap(marketAccount, params.direction, params.amountInRaw, now);
    const minOutRaw =
      params.explicitMinOutRaw ?? minOutput(quote, params.slippageBps ?? 100);

    const dualAtas = buildDualOutcomeAtaIxs(
      payer,
      params.signer,
      params.marketPda,
      this.programId,
    );
    const userQuoteAta = getAssociatedTokenAddressSync(
      this.collateralMint,
      params.signer,
      true,
      TOKEN_PROGRAM_ID,
    );
    const createQuoteAtaIx = createAssociatedTokenAccountIdempotentInstruction(
      payer,
      userQuoteAta,
      params.signer,
      this.collateralMint,
      TOKEN_PROGRAM_ID,
    );

    const swapIx = await this.client.ix.swap({
      signer: params.signer,
      market: params.marketPda,
      direction: params.direction,
      amountIn: params.amountInRaw,
      minOutput: minOutRaw,
      creatorAuthority: marketAccount.authority,
    });

    return {
      instructions: [...dualAtas.instructions, createQuoteAtaIx, swapIx],
      quote,
      minOutRaw,
      state,
      userYesAta: dualAtas.userYesAta,
      userNoAta: dualAtas.userNoAta,
    };
  }
}
