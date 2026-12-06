import { AnchorProvider } from "@anchor-lang/core";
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
   * sorted by effective dynamic liquidity `lEff` descending.
   */
  public async fetchActiveMarketsSummary(opts?: {
    now?: number;
    minSecondsLeft?: number;
    limit?: number;
    excludeSyntheticFeeds?: boolean;
  }): Promise<
    Array<{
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
    }>
  > {
    const now = opts?.now ?? Math.floor(Date.now() / 1000);
    const minSecondsLeft = opts?.minSecondsLeft ?? 3_600;
    const all = await this.client.fetchAllMarkets();
    const out: Array<{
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
    }> = [];

    for (const entry of all) {
      const acc = entry.account;
      if (!acc.collateralMint.equals(this.collateralMint)) continue;
      const st = marketState(acc, now);
      if (st.resolved || st.expired || st.lEff <= 0 || st.secondsLeft < minSecondsLeft) continue;
      const question = decodeMarketQuestion(acc.name);
      if (!question) continue;
      if (opts?.excludeSyntheticFeeds && /^(PREC:|RAIN:|BASIS\||AC\s)/i.test(question)) {
        continue;
      }
      out.push({
        marketPda: entry.publicKey,
        marketId: acc.marketId.bitLength() <= 53 ? acc.marketId.toNumber() : 0,
        question,
        category: inferMarketCategory(question),
        authority: acc.authority.toBase58(),
        yesMint: acc.yesMint,
        noMint: acc.noMint,
        spotYes: st.price,
        spotNo: 1 - st.price,
        lEff: st.lEff,
        secondsLeft: st.secondsLeft,
        endTs: acc.endTs.toNumber(),
      });
    }

    out.sort((a, b) => b.lEff - a.lEff);
    return opts?.limit ? out.slice(0, opts.limit) : out;
  }
}

export type MarketCategory = "Crypto" | "Macro" | "Tech" | "Sports";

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
    /\b(arsenal|premier league|epl|chelsea|liverpool|manchester|tottenham|spurs|real madrid|barcelona|ucl|champions league|nba|lakers|celtics|warriors|knicks|nfl|ufc|f1|grand prix|abu dhabi gp|pole-sitter|world cup|fifa|tennis|mlb|nhl|super bowl|playoffs|gyökeres|wirtz|athletic bilbao)\b/i.test(
      q,
    ) ||
    /\b(beat|vs\.?|v\s+[a-z]{3})\b/i.test(q)
  ) {
    return "Sports";
  }
  if (
    /\b(fed|fomc|rate cut|rate hike|cuts rates|raises rates|bps|cpi|inflation|gdp|recession|unemployment|nonfarm|payroll|treasury|ecb|boj|tariff|fx|1 usd buy|ihsg|gold above)\b/i.test(
      q,
    ) ||
    /\bgold\s*>/i.test(q)
  ) {
    return "Macro";
  }
  if (/\b(btc|bitcoin|sol|solana|eth|ethereum|doge|xrp|sui|bonk|jup|usdc depeg)\b/i.test(q)) {
    return "Crypto";
  }
  if (
    /\b(openai|gpt|chatgpt|google|gemini|anthropic|claude|apple|ios|iphone|nvidia|nvda|jensen huang|microsoft|msft|msftx|spacex|falcon|starship|tesla|tsla|meta|llama|agi|flagship model|frontier model|ai model|semiconductor|tsmc|gta|youtube|hackathon)\b/i.test(
      q,
    )
  ) {
    return "Tech";
  }
  return "Crypto";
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

  const isProbOptionSandboxAuth = authority === "9mazR9FsNuQQJPR7eDuyRVeDq1RpNBVyXHn3pRD3V2hw";
  const resolutionAuthorityLabel = isProbOptionSandboxAuth
    ? "Manual Resolver: ProbOption Devnet Sandbox Authority"
    : cluster === "devnet"
      ? `Manual Resolver: Spark $PREDICT Creator (${shortAuth})`
      : `Manual Resolver: Spark $PREDICT Authority (${shortAuth})`;

  let resolutionSource = "Public Reference Feed & Market Creator Specification";
  if (/\b(btc|bitcoin)\b/i.test(question)) {
    resolutionSource = "Pyth Network BTC/USD Reference Feed";
  } else if (/\b(sol|solana)\b/i.test(question)) {
    resolutionSource = "Pyth Network SOL/USD Reference Feed";
  } else if (/\b(eth|ethereum)\b/i.test(question)) {
    resolutionSource = "Pyth Network ETH/USD Reference Feed";
  } else if (category === "Macro") {
    resolutionSource = "Federal Reserve FOMC / Official BLS Macroeconomic Release";
  } else if (category === "Tech") {
    resolutionSource = "Official Vendor Release Notes / Public Exchange Feed";
  } else if (category === "Sports") {
    resolutionSource = "Official League Standings & Match Box Score";
  }

  const resolutionDisclosure =
    cluster === "devnet"
      ? "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real monetary value."
      : "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Mainnet Beta enforces a $25 USDC max contractual liability cap per transaction.";

  return {
    category,
    resolutionAuthority: authority,
    resolutionAuthorityLabel,
    resolutionSource,
    resolutionDisclosure,
  };
}

