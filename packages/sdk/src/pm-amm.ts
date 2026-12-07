import { AnchorProvider } from "@anchor-lang/core";
import { normCdf } from "@prob-option/math";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import type { Connection, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { type MarketAccount, PmAmmClient, randomU48, type SwapDirection } from "@pm-amm/sdk";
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
  const grossIntrinsic = BigInt(
    Math.max(
      0,
      Math.floor(
        qtyNum * (side === SIDE_CALL ? Math.max(0, s.price - strikeRatio) : Math.max(0, strikeRatio - s.price)),
      ),
    ),
  );

  // If the underlying pm-AMM pool has zero deposited liquidity (lEff <= 0), AMM swap leg yields 0
  if (s.lEff <= 0 || s.expired || s.resolved) {
    return {
      executableIntrinsicUsdcRaw: 0n,
      grossIntrinsicUsdcRaw: grossIntrinsic,
      pmAmmFeeUsdcRaw: 0n,
      spotPrice: s.price,
    };
  }

  if (side === SIDE_CALL) {
    // Call atomic exercise: pay ceil(qty * K) USDC, receive qty YES, sell qty YES -> USDC on pm-AMM
    const strikeCostUsdc = ceilMulDiv(qtyRaw, BigInt(strikeBps), BPS_DENOM);
    const sellQuote = quoteSwap(market, "yesToUsdc", qtyNum, now);
    const executableProceeds = BigInt(minOutput(sellQuote, slippageBps));
    const executableIntrinsic =
      executableProceeds > strikeCostUsdc ? executableProceeds - strikeCostUsdc : 0n;
    return {
      executableIntrinsicUsdcRaw: executableIntrinsic,
      grossIntrinsicUsdcRaw: grossIntrinsic,
      pmAmmFeeUsdcRaw: BigInt(sellQuote.fee),
      spotPrice: s.price,
    };
  }

  // Put atomic exercise: buy qty YES via USDC -> YES on pm-AMM, exercise Put to receive floor(qty * K) USDC
  const strikeProceedsUsdc = floorMulDiv(qtyRaw, BigInt(strikeBps), BPS_DENOM);
  try {
    const acquireQuote = estimateUsdcInForYesOut(market, qtyNum, slippageBps, now);
    const acquireCostUsdc = BigInt(acquireQuote.usdcInRaw);
    const executableIntrinsic =
      strikeProceedsUsdc > acquireCostUsdc ? strikeProceedsUsdc - acquireCostUsdc : 0n;
    return {
      executableIntrinsicUsdcRaw: executableIntrinsic,
      grossIntrinsicUsdcRaw: grossIntrinsic,
      pmAmmFeeUsdcRaw: BigInt(acquireQuote.feeUsdcRaw),
      spotPrice: s.price,
    };
  } catch {
    return {
      executableIntrinsicUsdcRaw: 0n,
      grossIntrinsicUsdcRaw: grossIntrinsic,
      pmAmmFeeUsdcRaw: 0n,
      spotPrice: s.price,
    };
  }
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

  /**
   * Composable browser-wallet `$PREDICT` market creation builder (`initializeMarket` + optional
   * `depositLiquidity`) requiring zero Node `Keypair` inside the client.
   */
  public async buildCreateMarketIxs(params: {
    authority: PublicKey;
    payer?: PublicKey;
    name: string;
    durationSecs: number;
    initialPriceBps: number;
    depositUsdc: number;
    marketId?: number;
    collateralMint?: PublicKey;
    now?: number;
  }): Promise<{
    instructions: TransactionInstruction[];
    marketId: number;
    marketPda: PublicKey;
    yesMint: PublicKey;
    noMint: PublicKey;
    endTs: number;
  }> {
    const cleanName = params.name.trim();
    if (!cleanName || new TextEncoder().encode(cleanName).length > 64) {
      throw new Error("Market question must be 1–64 UTF-8 bytes.");
    }
    if (params.durationSecs < 900) {
      throw new Error("Market duration must be at least 15 minutes.");
    }
    if (params.initialPriceBps < 500 || params.initialPriceBps > 9500) {
      throw new Error("Initial YES probability must be between 5% and 95%.");
    }

    const payer = params.payer ?? params.authority;
    const collateralMint = params.collateralMint ?? this.collateralMint;
    const marketId = params.marketId ?? randomU48();
    const marketPda = this.client.marketPda(marketId);
    const yesMint = derivePmAmmYesMintPda(marketPda, this.programId);
    const noMint = derivePmAmmNoMintPda(marketPda, this.programId);
    const now = params.now ?? Math.floor(Date.now() / 1000);
    const endTs = now + Math.floor(params.durationSecs);

    const instructions: TransactionInstruction[] = [];
    const initIx = await this.client.ix.initializeMarket({
      authority: params.authority,
      marketId,
      endTs,
      name: cleanName,
      initialPriceBps: Math.round(params.initialPriceBps),
      collateralMint,
    });
    instructions.push(initIx);

    if (params.depositUsdc > 0) {
      const authorityQuoteAta = getAssociatedTokenAddressSync(
        collateralMint,
        params.authority,
        true,
        TOKEN_PROGRAM_ID,
      );
      instructions.push(
        createAssociatedTokenAccountIdempotentInstruction(
          payer,
          authorityQuoteAta,
          params.authority,
          collateralMint,
          TOKEN_PROGRAM_ID,
        ),
      );
      const depositRaw = Math.max(1, Math.round(params.depositUsdc * 1_000_000));
      const depositIx = await this.client.ix.depositLiquidity({
        signer: params.authority,
        market: marketPda,
        amount: depositRaw,
        collateralMint,
      });
      instructions.push(depositIx);
    }

    return {
      instructions,
      marketId,
      marketPda,
      yesMint,
      noMint,
      endTs,
    };
  }

  /**
   * Scans active, unresolved `$PREDICT` pm-AMM markets matching `collateralMint`,
   * enforcing live trade freshness (`maxStaleAccrualSecs`), minimum liquidity (`minLiquidityUsdc`),
   * synthetic/bot noise exclusion, and optional real-time crypto spot sanity validation,
   * sorted by effective dynamic liquidity `lEff` descending.
   */
  public async fetchActiveMarketsSummary(opts?: {
    now?: number;
    minSecondsLeft?: number;
    maxStaleAccrualSecs?: number;
    minLiquidityUsdc?: number;
    limit?: number;
    excludeSyntheticFeeds?: boolean;
    spotPrices?: LiveSpotPrices;
    excludeUncalibratedAuthorities?: boolean;
  }): Promise<ActivePredictMarketSummary[]> {
    const now = opts?.now ?? Math.floor(Date.now() / 1000);
    const minSecondsLeft = opts?.minSecondsLeft ?? 3_600;
    const minLiquidityRaw =
      opts?.minLiquidityUsdc != null ? opts.minLiquidityUsdc * 1_000_000 : 0;
    const excludeUncalibrated =
      opts?.excludeUncalibratedAuthorities ?? Boolean(opts?.spotPrices);
    const all = await this.client.fetchAllMarkets();

    // Pass 1: Identify authorities operating uncalibrated crypto test bots whose active
    // markets grossly contradict live spot prices (e.g. BTC > $100k at 37% when BTC is $48k).
    const uncalibratedAuthorities = new Set<string>();
    if (excludeUncalibrated && opts?.spotPrices) {
      for (const entry of all) {
        const acc = entry.account;
        if (!acc.collateralMint.equals(this.collateralMint)) continue;
        const st = marketState(acc, now);
        if (st.resolved || st.expired || st.lEff <= 0) continue;
        const q = decodeMarketQuestion(acc.name);
        if (!q) continue;
        const sanity = evaluateCryptoMarketSanity(q, st.price, st.secondsLeft, opts.spotPrices);
        if (sanity.checked && !sanity.ok) {
          uncalibratedAuthorities.add(acc.authority.toBase58());
        }
      }
    }

    const out: ActivePredictMarketSummary[] = [];

    for (const entry of all) {
      const acc = entry.account;
      if (!acc.collateralMint.equals(this.collateralMint)) continue;
      const st = marketState(acc, now);
      if (st.resolved || st.expired || st.lEff <= 0 || st.secondsLeft < minSecondsLeft) continue;
      if (minLiquidityRaw > 0 && st.lEff < minLiquidityRaw) continue;

      const lastAccrualTs = acc.lastAccrualTs.toNumber();
      const lastTradeAgeSecs = Math.max(0, now - lastAccrualTs);
      if (opts?.maxStaleAccrualSecs != null && lastTradeAgeSecs > opts.maxStaleAccrualSecs) {
        continue;
      }

      const question = decodeMarketQuestion(acc.name);
      if (!question) continue;
      if (opts?.excludeSyntheticFeeds && isSyntheticOrTestMarketQuestion(question)) {
        continue;
      }

      const authority = acc.authority.toBase58();
      if (excludeUncalibrated && uncalibratedAuthorities.has(authority)) {
        continue;
      }

      const spotSanity = opts?.spotPrices
        ? evaluateCryptoMarketSanity(question, st.price, st.secondsLeft, opts.spotPrices)
        : undefined;
      if (spotSanity && spotSanity.checked && !spotSanity.ok) {
        continue;
      }

      out.push({
        marketPda: entry.publicKey,
        marketId: acc.marketId.bitLength() <= 53 ? acc.marketId.toNumber() : 0,
        question,
        category: inferMarketCategory(question),
        authority,
        yesMint: acc.yesMint,
        noMint: acc.noMint,
        spotYes: st.price,
        spotNo: 1 - st.price,
        lEff: st.lEff,
        secondsLeft: st.secondsLeft,
        endTs: acc.endTs.toNumber(),
        lastAccrualTs,
        lastTradeAgeSecs,
        spotSanity,
      });
    }

    out.sort((a, b) => b.lEff - a.lEff);
    return opts?.limit ? out.slice(0, opts.limit) : out;
  }
}

export type MarketCategory = "Crypto" | "Macro" | "Tech" | "Sports";

export interface LiveSpotPrices {
  BTC?: number;
  ETH?: number;
  SOL?: number;
}

export interface CryptoThresholdSpec {
  asset: "BTC" | "ETH" | "SOL";
  strikeUsd: number;
  isBelow: boolean;
  isTouch: boolean;
}

export interface CryptoMarketSanityResult {
  checked: boolean;
  ok: boolean;
  asset?: "BTC" | "ETH" | "SOL";
  spotUsd?: number;
  strikeUsd?: number;
  referenceProb?: number;
  deviation?: number;
  reason?: string;
}

export interface ActivePredictMarketSummary {
  marketPda: PublicKey;
  marketId: number;
  question: string;
  category: MarketCategory;
  authority: string;
  yesMint: PublicKey;
  noMint: PublicKey;
  spotYes: number;
  spotNo: number;
  lEff: number;
  secondsLeft: number;
  endTs: number;
  lastAccrualTs: number;
  lastTradeAgeSecs: number;
  spotSanity?: CryptoMarketSanityResult;
}

const CRYPTO_ANNUAL_SIGMA: Record<"BTC" | "ETH" | "SOL", number> = {
  BTC: 0.8,
  ETH: 0.9,
  SOL: 1.1,
};

/**
 * Parses directional crypto price-threshold questions (e.g. "BTC > $56,000 on Dec 14",
 * "Will BTC trade above $120k before Dec 15, 2026?", "Will BTC be below $40,000 on Dec 31?").
 */
export function parseCryptoPriceThreshold(question: string): CryptoThresholdSpec | null {
  const clean = question.replace(/,/g, "");
  let asset: "BTC" | "ETH" | "SOL" | null = null;
  if (/\b(btc|bitcoin)\b/i.test(clean)) asset = "BTC";
  else if (/\b(eth|ethereum)\b/i.test(clean)) asset = "ETH";
  else if (/\b(sol|solana)\b/i.test(clean)) asset = "SOL";
  if (!asset) return null;

  const match = clean.match(
    /(>=|<=|>|<|≥|≤|\babove\b|\bover\b|\bbelow\b|\bunder\b|\bdip to\b|\bdrop to\b|\bhit\b|\breach\b|\btouch\b)\s*\$?\s*(\d+(?:\.\d+)?)\s*(k)?\b/i,
  );
  if (!match) return null;

  const op = match[1].toLowerCase();
  let strikeUsd = Number(match[2]);
  if (match[3]?.toLowerCase() === "k") strikeUsd *= 1_000;
  if (!Number.isFinite(strikeUsd) || strikeUsd <= 0) return null;

  // Guard against confusing ratios, dates, or percentages with USD price strikes
  if (asset === "BTC" && strikeUsd < 5_000) return null;
  if (asset === "ETH" && strikeUsd < 100) return null;
  if (asset === "SOL" && strikeUsd < 5) return null;

  const isBelow =
    op === "<" ||
    op === "<=" ||
    op === "≤" ||
    op === "below" ||
    op === "under" ||
    op === "dip to" ||
    op === "drop to";
  const isTouch =
    /\b(before|by|dip to|drop to|touch|hit|reach)\b/i.test(clean) &&
    !/\b(on |at |close )\b/i.test(clean);

  return { asset, strikeUsd, isBelow, isTouch };
}

/**
 * Validates whether a crypto price-threshold market's pm-AMM odds (`poolYes`) are consistent
 * with live spot prices under a lognormal Black-Scholes digital / one-touch reference model.
 * Catches stale or unarbitraged test pools (e.g. BTC > $120k at 62% when spot BTC is $48.5k).
 */
export function evaluateCryptoMarketSanity(
  question: string,
  poolYes: number,
  secondsLeft: number,
  spotPrices?: LiveSpotPrices,
): CryptoMarketSanityResult {
  const parsed = parseCryptoPriceThreshold(question);
  if (!parsed) {
    return { checked: false, ok: true, reason: "non-threshold" };
  }
  const spotUsd = spotPrices?.[parsed.asset];
  if (!spotUsd || !Number.isFinite(spotUsd) || spotUsd <= 0) {
    return { checked: false, ok: true, asset: parsed.asset, strikeUsd: parsed.strikeUsd, reason: "missing-spot" };
  }

  const T = Math.max(secondsLeft, 300) / (365 * 86_400);
  const sigma = CRYPTO_ANNUAL_SIGMA[parsed.asset];
  const volT = sigma * Math.sqrt(T);
  const d2 = (Math.log(spotUsd / parsed.strikeUsd) - 0.5 * sigma * sigma * T) / volT;
  const pAbove = normCdf(d2);
  let referenceProb = parsed.isBelow ? 1 - pAbove : pAbove;

  if (parsed.isTouch) {
    const dist = Math.abs(Math.log(spotUsd / parsed.strikeUsd)) / volT;
    const alreadyCrossed = parsed.isBelow
      ? spotUsd <= parsed.strikeUsd
      : spotUsd >= parsed.strikeUsd;
    referenceProb = alreadyCrossed ? 0.99 : Math.min(0.99, 2 * normCdf(-dist));
  }

  const deviation = Math.abs(poolYes - referenceProb);
  const grossMismatch =
    (referenceProb < 0.02 && poolYes > 0.15) ||
    (referenceProb > 0.98 && poolYes < 0.85) ||
    deviation > 0.35;

  return {
    checked: true,
    ok: !grossMismatch,
    asset: parsed.asset,
    spotUsd,
    strikeUsd: parsed.strikeUsd,
    referenceProb,
    deviation,
    reason: grossMismatch
      ? `Pool ${(poolYes * 100).toFixed(1)}% diverges from live ${parsed.asset} ($${spotUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}) implied ${(referenceProb * 100).toFixed(1)}%`
      : "calibrated",
  };
}

/**
 * Fetches live BTC/USD, ETH/USD, and SOL/USD spot prices with multi-exchange failover
 * (Kraken -> Coinbase -> CoinGecko). Returns empty object if all feeds fail (zero fabrication).
 */
export async function fetchLiveCryptoSpotPrices(
  fetchFn: typeof fetch = fetch,
): Promise<LiveSpotPrices> {
  // 1. Kraken public multi-pair ticker (single fast request)
  try {
    const res = await fetchFn(
      "https://api.kraken.com/0/public/Ticker?pair=XBTUSD,ETHUSD,SOLUSD",
      {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(4_500),
      },
    );
    if (res.ok) {
      const json = (await res.json()) as {
        result?: Record<string, { c?: string[] }>;
      };
      const r = json.result ?? {};
      const btc = Number(r.XXBTZUSD?.c?.[0] ?? r.XBTUSD?.c?.[0]);
      const eth = Number(r.XETHZUSD?.c?.[0] ?? r.ETHUSD?.c?.[0]);
      const sol = Number(r.SOLUSD?.c?.[0]);
      if (Number.isFinite(btc) && btc > 0 && Number.isFinite(eth) && Number.isFinite(sol)) {
        return { BTC: btc, ETH: eth, SOL: sol };
      }
    }
  } catch {
    // fall through to Coinbase
  }

  // 2. Coinbase public spot endpoints
  try {
    const pairs = [
      ["BTC", "BTC-USD"],
      ["ETH", "ETH-USD"],
      ["SOL", "SOL-USD"],
    ] as const;
    const out: LiveSpotPrices = {};
    await Promise.all(
      pairs.map(async ([sym, pair]) => {
        const res = await fetchFn(`https://api.coinbase.com/v2/prices/${pair}/spot`, {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(4_500),
        });
        if (!res.ok) return;
        const json = (await res.json()) as { data?: { amount?: string } };
        const val = Number(json.data?.amount);
        if (Number.isFinite(val) && val > 0) out[sym] = val;
      }),
    );
    if (out.BTC && out.ETH && out.SOL) return out;
  } catch {
    // fall through to CoinGecko
  }

  // 3. CoinGecko public simple price fallback
  try {
    const res = await fetchFn(
      "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=usd",
      {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(4_500),
      },
    );
    if (res.ok) {
      const json = (await res.json()) as {
        bitcoin?: { usd?: number };
        ethereum?: { usd?: number };
        solana?: { usd?: number };
      };
      const out: LiveSpotPrices = {};
      if (json.bitcoin?.usd && json.bitcoin.usd > 0) out.BTC = json.bitcoin.usd;
      if (json.ethereum?.usd && json.ethereum.usd > 0) out.ETH = json.ethereum.usd;
      if (json.solana?.usd && json.solana.usd > 0) out.SOL = json.solana.usd;
      return out;
    }
  } catch {
    // zero fabricated fallback
  }

  return {};
}

/** Filters out synthetic bot tickers, hackathon demo markets, and context-free fragments. */
export function isSyntheticOrTestMarketQuestion(question: string): boolean {
  const q = question.trim();
  if (q.length < 14) return true;
  if (
    /^(PREC:|RAIN:|BASIS\||AC\s|ABG:|TW:|VM\s|HW\s|\d+\|1X2|HL#|COPPER|WTI|0x|cyantarb|EXITRA|Sutli|FAIRLINE|Eventype|PARADOX|KX[A-Z0-9-]+\||putup:|Beckora)/i.test(
      q,
    )
  ) {
    return true;
  }
  if (/\b(hackathon|sovereign|demo:|test market|strategy lab)\b/i.test(q)) {
    return true;
  }
  if (/-vs-|-in-profit-|@\d{9,}/i.test(q)) {
    return true;
  }
  // Reject context-free multi-leg fragments (e.g. "25 bps increase", "Above $3.00", "December 31, 2027")
  if (/^(Above|Below|Over|Under|\d+\s*bps|December\s+\d|January\s+\d)/i.test(q)) {
    return true;
  }
  // Reject truncated calendar suffix like "Ethereum Up or Down on December"
  if (/\bon\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s*$/i.test(q)) {
    return true;
  }
  return false;
}

/** Decodes a fixed-size `$PREDICT` `MarketAccount.name` byte array safely in Node & Browser. */
export function decodeMarketQuestion(nameBytes: ArrayLike<number>): string {
  const bytes = Uint8Array.from(nameBytes);
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) {
    end--;
  }
  return new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, end))
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim();
}

/** Deterministic category classifier across Crypto, Macro, Tech, and Sports. */
export function inferMarketCategory(question: string): MarketCategory {
  const q = question.toLowerCase();
  if (
    /\b(btc|bitcoin|sol|solana|eth|ethereum|doge|xrp|sui|bonk|jup|usdc|crypto|memecoin|defi)\b/i.test(
      q,
    )
  ) {
    return "Crypto";
  }
  if (
    /\b(arsenal|premier league|epl|chelsea|liverpool|manchester|tottenham|spurs|real madrid|barcelona|ucl|champions league|nba|basketball|lakers|celtics|warriors|knicks|nfl|football|belichick|deboer|ufc|f1|grand prix|abu dhabi gp|pole-sitter|world cup|fifa|tennis|mlb|nhl|stanley cup|super bowl|playoffs|gyökeres|wirtz|athletic bilbao)\b/i.test(
      q,
    ) ||
    (/\b(beats?)\b/i.test(q) && !/\b(gold|s&p|spy|qqq|nasdaq|cpi|gdp)\b/i.test(q))
  ) {
    return "Sports";
  }
  if (
    /\b(openai|gpt|chatgpt|google|gemini|anthropic|claude|apple|ios|iphone|nvidia|nvda|jensen huang|microsoft|msft|msftx|spacex|falcon|starship|tesla|tsla|meta|llama|agi|flagship model|frontier model|ai model|semiconductor|tsmc|gta|youtube|dell|salesforce|hodge conjecture|p vs np|quantum|mars|ornn|h200|h100)\b/i.test(
      q,
    )
  ) {
    return "Tech";
  }
  return "Macro";
}

/** Builds truthful resolution authority disclosure for any discovered `$PREDICT` market. */
export function inferResolutionMetadata(
  question: string,
  authority: string,
  cluster: "devnet" | "mainnet-beta",
): {
  category: MarketCategory;
  resolutionAuthority: string;
  resolutionAuthorityLabel: string;
  resolutionSource: string;
  resolutionDisclosure: string;
} {
  const category = inferMarketCategory(question);
  const shortAuth =
    authority.length > 10 ? `${authority.slice(0, 4)}…${authority.slice(-4)}` : authority;

  const isSparkDevnetMaker = authority === "DenDv9473DimiQojN8WMc86QiBDXsKPMj7p9Mu9Xmmny";
  const isSparkMainnetAuth = authority === "GGdfm851W5PBvW82D3ga4CyeeJGViRsnCEZXtMFB3i8N";
  const resolutionAuthorityLabel = isSparkDevnetMaker
    ? `Spark $PREDICT Live Oracle Feed (${shortAuth})`
    : isSparkMainnetAuth
      ? `Spark $PREDICT Mainnet Authority (${shortAuth})`
      : cluster === "devnet"
        ? `Market Authority (${shortAuth})`
        : `Spark $PREDICT Authority (${shortAuth})`;

  let resolutionSource = "Public Reference Feed & Market Specification";
  if (/\b(btc|bitcoin)\b/i.test(question)) {
    resolutionSource = "Pyth / Spot BTC-USD Reference Index";
  } else if (/\b(sol|solana)\b/i.test(question)) {
    resolutionSource = "Pyth / Spot SOL-USD Reference Index";
  } else if (/\b(eth|ethereum)\b/i.test(question)) {
    resolutionSource = "Pyth / Spot ETH-USD Reference Index";
  } else if (/\bgold\b/i.test(question)) {
    resolutionSource = "Spot XAU/USD Gold Reference Feed";
  } else if (category === "Macro") {
    resolutionSource = "Official Macroeconomic / Public Outcome Record";
  } else if (category === "Tech") {
    resolutionSource = "Official Company Announcement / Public Record";
  } else if (category === "Sports") {
    resolutionSource = "Official League Standings & Match Result";
  }

  const resolutionDisclosure =
    cluster === "devnet"
      ? "Live YES/NO odds are priced continuously from on-chain $PREDICT pm-AMM pool reserves P_YES = Φ((y − x) / L_eff) as trades occur, verified against real-time spot prices. After expiry, the market authority settles YES (100%) or NO (0%) against the listed reference source. ProbOption options expire earlier and settle physically without an oracle. Testnet uses free play funds."
      : "Live YES/NO odds are priced continuously from on-chain $PREDICT pm-AMM pool reserves P_YES = Φ((y − x) / L_eff) as real USDC trades occur. After expiry, the market authority settles YES (100%) or NO (0%) against the listed reference source. ProbOption options expire earlier and settle physically without an oracle. Mainnet enforces a $25 USDC max cap per trade.";

  return {
    category,
    resolutionAuthority: authority,
    resolutionAuthorityLabel,
    resolutionSource,
    resolutionDisclosure,
  };
}


