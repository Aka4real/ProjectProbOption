import { AnchorProvider, Program } from "@anchor-lang/core";
import BN from "bn.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  type Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  type TransactionInstruction,
} from "@solana/web3.js";
import type { MarketAccount } from "@pm-amm/sdk";
import probPerpsIdl from "./idl/prob_perps.json" with { type: "json" };
import type { ProbPerps } from "./idl/prob_perps.js";
import { PM_AMM_PROGRAM_ID } from "./pdas.js";
import {
  derivePerpConfigPda,
  derivePerpLpMintPda,
  derivePerpMarketPda,
  derivePerpPositionPda,
  derivePerpVaultPda,
  PERP_SETTLED_ACTIVE_SENTINEL,
  PERP_SIDE_LONG,
  type PerpSideCode,
  PROB_PERPS_PROGRAM_ID,
} from "./perps-pdas.js";
import { PmAmmWrapper } from "./pm-amm.js";

export interface DecodedPerpConfig {
  address: PublicKey;
  admin: PublicKey;
  feeRecipient: PublicKey;
  takerFeeBps: number;
  liqBountyBps: number;
  maxNotionalPerTx: bigint;
  paused: boolean;
  bump: number;
}

export interface DecodedPerpMarket {
  address: PublicKey;
  pmAmmMarket: PublicKey;
  yesMint: PublicKey;
  quoteMint: PublicKey;
  usdcVault: PublicKey;
  lpMint: PublicKey;
  eventExpiryTs: number;
  resolutionCutoffTs: number;
  rampSecs: number;
  lastFundingTs: number;
  lastTwapTs: number;
  indexZTwap: number;
  longOi: bigint;
  shortOi: bigint;
  sumLongMargin: bigint;
  sumShortMargin: bigint;
  sumLongMaxProfit: bigint;
  sumShortMaxProfit: bigint;
  lpEquityUsdc: bigint;
  totalLpShares: bigint;
  cumulativeFeesToLp: bigint;
  accruedFundingReserveUsdc: bigint;
  cumFundingLong: bigint;
  cumFundingShort: bigint;
  baseMaxLeverageBps: number;
  skewKZScaled: number;
  fundingKBpsHr: number;
  maxFundingBpsHr: number;
  twapWindowSecs: number;
  indexPriceBps: number;
  markPriceBps: number;
  settledFinalBps: number;
  isCutoffSettled: boolean;
  bump: number;
}

export interface DecodedPerpPosition {
  address: PublicKey;
  trader: PublicKey;
  perpMarket: PublicKey;
  qty: bigint;
  marginUsdc: bigint;
  entryPriceBps: number;
  maxProfitUsdc: bigint;
  entryCumFunding: bigint;
  openedTs: number;
  side: PerpSideCode;
  bump: number;
}

function combineI128(lo: BN, hi: BN): bigint {
  const loU64 = BigInt(lo.toString());
  const hiI64 = BigInt(hi.toString());
  return (hiI64 << 64n) | loU64;
}

function createReadOnlyProvider(connection: Connection): AnchorProvider {
  const dummy = Keypair.generate();
  const wallet = {
    publicKey: dummy.publicKey,
    signTransaction: async <T>(tx: T) => tx,
    signAllTransactions: async <T>(txs: T[]) => txs,
  };
  return new AnchorProvider(connection, wallet as never, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
}

function decodePerpMarket(address: PublicKey, raw: Record<string, unknown>): DecodedPerpMarket {
  const settledFinalBps = Number(raw.settledFinalBps);
  return {
    address,
    pmAmmMarket: raw.pmAmmMarket as PublicKey,
    yesMint: raw.yesMint as PublicKey,
    quoteMint: raw.quoteMint as PublicKey,
    usdcVault: raw.usdcVault as PublicKey,
    lpMint: raw.lpMint as PublicKey,
    eventExpiryTs: Number((raw.eventExpiryTs as BN).toString()),
    resolutionCutoffTs: Number((raw.resolutionCutoffTs as BN).toString()),
    rampSecs: Number((raw.rampSecs as BN).toString()),
    lastFundingTs: Number((raw.lastFundingTs as BN).toString()),
    lastTwapTs: Number((raw.lastTwapTs as BN).toString()),
    indexZTwap: Number((raw.indexZTwap as BN).toString()),
    longOi: BigInt((raw.longOi as BN).toString()),
    shortOi: BigInt((raw.shortOi as BN).toString()),
    sumLongMargin: BigInt((raw.sumLongMargin as BN).toString()),
    sumShortMargin: BigInt((raw.sumShortMargin as BN).toString()),
    sumLongMaxProfit: BigInt((raw.sumLongMaxProfit as BN).toString()),
    sumShortMaxProfit: BigInt((raw.sumShortMaxProfit as BN).toString()),
    lpEquityUsdc: BigInt((raw.lpEquityUsdc as BN).toString()),
    totalLpShares: BigInt((raw.totalLpShares as BN).toString()),
    cumulativeFeesToLp: BigInt((raw.cumulativeFeesToLp as BN).toString()),
    accruedFundingReserveUsdc: BigInt((raw.accruedFundingReserveUsdc as BN).toString()),
    cumFundingLong: combineI128(raw.cumFundingLongLo as BN, raw.cumFundingLongHi as BN),
    cumFundingShort: combineI128(raw.cumFundingShortLo as BN, raw.cumFundingShortHi as BN),
    baseMaxLeverageBps: Number(raw.baseMaxLeverageBps),
    skewKZScaled: Number(raw.skewKZScaled),
    fundingKBpsHr: Number(raw.fundingKBpsHr),
    maxFundingBpsHr: Number(raw.maxFundingBpsHr),
    twapWindowSecs: Number(raw.twapWindowSecs),
    indexPriceBps: Number(raw.indexPriceBps),
    markPriceBps: Number(raw.markPriceBps),
    settledFinalBps,
    isCutoffSettled: settledFinalBps !== PERP_SETTLED_ACTIVE_SENTINEL,
    bump: Number(raw.bump),
  };
}

function decodePerpPosition(address: PublicKey, raw: Record<string, unknown>): DecodedPerpPosition {
  return {
    address,
    trader: raw.trader as PublicKey,
    perpMarket: raw.perpMarket as PublicKey,
    qty: BigInt((raw.qty as BN).toString()),
    marginUsdc: BigInt((raw.marginUsdc as BN).toString()),
    entryPriceBps: Number(raw.entryPriceBps),
    maxProfitUsdc: BigInt((raw.maxProfitUsdc as BN).toString()),
    entryCumFunding: BigInt((raw.entryCumFunding as BN).toString()),
    openedTs: Number((raw.openedTs as BN).toString()),
    side: Number(raw.side) as PerpSideCode,
    bump: Number(raw.bump),
  };
}

export class ProbPerpsClient {
  public readonly connection: Connection;
  public readonly programId: PublicKey;
  public readonly program: Program<ProbPerps>;
  public readonly pmAmm: PmAmmWrapper;
  public readonly quoteMint: PublicKey;
  public readonly configPda: PublicKey;

  constructor(params: {
    connection: Connection;
    quoteMint: PublicKey;
    programId?: PublicKey;
    pmAmmProgramId?: PublicKey;
    provider?: AnchorProvider;
  }) {
    this.connection = params.connection;
    this.quoteMint = params.quoteMint;
    this.programId = params.programId ?? PROB_PERPS_PROGRAM_ID;
    const pmAmmProgramId = params.pmAmmProgramId ?? PM_AMM_PROGRAM_ID;
    const provider = params.provider ?? createReadOnlyProvider(params.connection);

    const idlWithAddress = {
      ...probPerpsIdl,
      address: this.programId.toBase58(),
    } as unknown as ProbPerps;

    this.program = new Program<ProbPerps>(idlWithAddress, provider);
    this.pmAmm = new PmAmmWrapper(
      params.connection,
      params.quoteMint,
      pmAmmProgramId,
      params.provider,
    );
    this.configPda = derivePerpConfigPda(this.programId)[0];
  }

  public async fetchPerpConfig(): Promise<DecodedPerpConfig | null> {
    const raw = await this.program.account.perpConfig.fetchNullable(this.configPda);
    if (!raw) return null;
    return {
      address: this.configPda,
      admin: raw.admin,
      feeRecipient: raw.feeRecipient,
      takerFeeBps: raw.takerFeeBps,
      liqBountyBps: raw.liqBountyBps,
      maxNotionalPerTx: BigInt(raw.maxNotionalPerTx.toString()),
      paused: raw.paused,
      bump: raw.bump,
    };
  }

  public async fetchAllPerpMarkets(): Promise<DecodedPerpMarket[]> {
    const all = await this.program.account.perpMarket.all();
    return all.map((entry) =>
      decodePerpMarket(entry.publicKey, entry.account as unknown as Record<string, unknown>),
    );
  }

  public async fetchPerpMarket(perpMarketPda: PublicKey): Promise<DecodedPerpMarket | null> {
    const raw = await this.program.account.perpMarket.fetchNullable(perpMarketPda);
    if (!raw) return null;
    return decodePerpMarket(perpMarketPda, raw as unknown as Record<string, unknown>);
  }

  public async fetchAllPositions(trader?: PublicKey): Promise<DecodedPerpPosition[]> {
    const filters = trader
      ? [{ memcmp: { offset: 8, bytes: trader.toBase58() } }]
      : undefined;
    const all = await this.program.account.perpPosition.all(filters);
    return all
      .map((entry) =>
        decodePerpPosition(entry.publicKey, entry.account as unknown as Record<string, unknown>),
      )
      .filter((p) => p.qty > 0n);
  }

  // ---- Instruction Builders ----

  public async buildInitializeConfigIx(params: {
    admin: PublicKey;
    feeRecipient: PublicKey;
    takerFeeBps: number;
    liqBountyBps: number;
    maxNotionalPerTxRaw: bigint;
  }): Promise<TransactionInstruction> {
    return this.program.methods
      .initializePerpConfig(
        params.takerFeeBps,
        params.liqBountyBps,
        new BN(params.maxNotionalPerTxRaw.toString()),
      )
      .accountsStrict({
        admin: params.admin,
        feeRecipient: params.feeRecipient,
        config: this.configPda,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
  }

  public async buildCreatePerpMarketIx(params: {
    payer: PublicKey;
    pmAmmMarket: PublicKey;
    yesMint: PublicKey;
    baseMaxLeverageBps?: number | null;
    cutoffSecs?: number | null;
    rampSecs?: number | null;
  }): Promise<{
    instruction: TransactionInstruction;
    perpMarketPda: PublicKey;
    usdcVault: PublicKey;
    lpMint: PublicKey;
  }> {
    const [perpMarketPda] = derivePerpMarketPda(params.pmAmmMarket, this.programId);
    const [usdcVault] = derivePerpVaultPda(perpMarketPda, this.programId);
    const [lpMint] = derivePerpLpMintPda(perpMarketPda, this.programId);

    const instruction = await this.program.methods
      .createPerpMarket(
        params.baseMaxLeverageBps ?? null,
        params.cutoffSecs != null ? new BN(params.cutoffSecs) : null,
        params.rampSecs != null ? new BN(params.rampSecs) : null,
      )
      .accountsStrict({
        payer: params.payer,
        config: this.configPda,
        pmAmmMarket: params.pmAmmMarket,
        yesMint: params.yesMint,
        quoteMint: this.quoteMint,
        perpMarket: perpMarketPda,
        usdcVault,
        lpMint,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();

    return { instruction, perpMarketPda, usdcVault, lpMint };
  }

  public async buildDepositLpIxs(params: {
    provider: PublicKey;
    perpMarket: PublicKey;
    usdcAmountRaw: bigint;
  }): Promise<TransactionInstruction[]> {
    const [usdcVault] = derivePerpVaultPda(params.perpMarket, this.programId);
    const [lpMint] = derivePerpLpMintPda(params.perpMarket, this.programId);
    const providerUsdcAta = getAssociatedTokenAddressSync(
      this.quoteMint,
      params.provider,
      true,
      TOKEN_PROGRAM_ID,
    );
    const providerLpAta = getAssociatedTokenAddressSync(
      lpMint,
      params.provider,
      true,
      TOKEN_PROGRAM_ID,
    );

    const createLpAtaIx = createAssociatedTokenAccountIdempotentInstruction(
      params.provider,
      providerLpAta,
      params.provider,
      lpMint,
      TOKEN_PROGRAM_ID,
    );
    const depIx = await this.program.methods
      .depositLp(new BN(params.usdcAmountRaw.toString()))
      .accountsStrict({
        provider: params.provider,
        config: this.configPda,
        perpMarket: params.perpMarket,
        usdcVault,
        lpMint,
        providerUsdcAta,
        providerLpAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();

    return [createLpAtaIx, depIx];
  }

  public async buildWithdrawLpIx(params: {
    provider: PublicKey;
    perpMarket: PublicKey;
    sharesToBurnRaw: bigint;
  }): Promise<TransactionInstruction> {
    const [usdcVault] = derivePerpVaultPda(params.perpMarket, this.programId);
    const [lpMint] = derivePerpLpMintPda(params.perpMarket, this.programId);
    const providerUsdcAta = getAssociatedTokenAddressSync(
      this.quoteMint,
      params.provider,
      true,
      TOKEN_PROGRAM_ID,
    );
    const providerLpAta = getAssociatedTokenAddressSync(
      lpMint,
      params.provider,
      true,
      TOKEN_PROGRAM_ID,
    );

    return this.program.methods
      .withdrawLp(new BN(params.sharesToBurnRaw.toString()))
      .accountsStrict({
        provider: params.provider,
        perpMarket: params.perpMarket,
        usdcVault,
        lpMint,
        providerUsdcAta,
        providerLpAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
  }

  public async buildCrankFundingIx(params: {
    perpMarket: PublicKey;
    pmAmmMarket: PublicKey;
  }): Promise<TransactionInstruction> {
    return this.program.methods
      .crankFunding()
      .accountsStrict({
        perpMarket: params.perpMarket,
        pmAmmMarket: params.pmAmmMarket,
      })
      .instruction();
  }

  public async buildOpenPositionIxs(params: {
    trader: PublicKey;
    perpMarket: PublicKey;
    pmAmmMarket: PublicKey;
    feeRecipient: PublicKey;
    side: PerpSideCode;
    qtyRaw: bigint;
    marginUsdcRaw: bigint;
    limitPriceBps: number;
  }): Promise<TransactionInstruction[]> {
    const [usdcVault] = derivePerpVaultPda(params.perpMarket, this.programId);
    const [position] = derivePerpPositionPda(
      params.perpMarket,
      params.trader,
      params.side,
      this.programId,
    );
    const traderUsdcAta = getAssociatedTokenAddressSync(
      this.quoteMint,
      params.trader,
      true,
      TOKEN_PROGRAM_ID,
    );
    const feeRecipientAta = getAssociatedTokenAddressSync(
      this.quoteMint,
      params.feeRecipient,
      true,
      TOKEN_PROGRAM_ID,
    );

    const createFeeAtaIx = createAssociatedTokenAccountIdempotentInstruction(
      params.trader,
      feeRecipientAta,
      params.feeRecipient,
      this.quoteMint,
      TOKEN_PROGRAM_ID,
    );

    const openIx = await this.program.methods
      .openPosition(
        params.side,
        new BN(params.qtyRaw.toString()),
        new BN(params.marginUsdcRaw.toString()),
        params.limitPriceBps,
      )
      .accountsStrict({
        trader: params.trader,
        config: this.configPda,
        perpMarket: params.perpMarket,
        pmAmmMarket: params.pmAmmMarket,
        usdcVault,
        position,
        traderUsdcAta,
        feeRecipientAta,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();

    return [createFeeAtaIx, openIx];
  }

  public async buildAddMarginIx(params: {
    trader: PublicKey;
    perpMarket: PublicKey;
    side: PerpSideCode;
    amountUsdcRaw: bigint;
  }): Promise<TransactionInstruction> {
    const [usdcVault] = derivePerpVaultPda(params.perpMarket, this.programId);
    const [position] = derivePerpPositionPda(
      params.perpMarket,
      params.trader,
      params.side,
      this.programId,
    );
    const traderUsdcAta = getAssociatedTokenAddressSync(
      this.quoteMint,
      params.trader,
      true,
      TOKEN_PROGRAM_ID,
    );

    return this.program.methods
      .addMargin(new BN(params.amountUsdcRaw.toString()))
      .accountsStrict({
        trader: params.trader,
        perpMarket: params.perpMarket,
        usdcVault,
        position,
        traderUsdcAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
  }

  public async buildClosePositionIx(params: {
    trader: PublicKey;
    perpMarket: PublicKey;
    pmAmmMarket: PublicKey;
    side: PerpSideCode;
    qtyToCloseRaw: bigint;
    limitPriceBps: number;
  }): Promise<TransactionInstruction> {
    const [usdcVault] = derivePerpVaultPda(params.perpMarket, this.programId);
    const [position] = derivePerpPositionPda(
      params.perpMarket,
      params.trader,
      params.side,
      this.programId,
    );
    const traderUsdcAta = getAssociatedTokenAddressSync(
      this.quoteMint,
      params.trader,
      true,
      TOKEN_PROGRAM_ID,
    );

    return this.program.methods
      .closePosition(new BN(params.qtyToCloseRaw.toString()), params.limitPriceBps)
      .accountsStrict({
        trader: params.trader,
        perpMarket: params.perpMarket,
        pmAmmMarket: params.pmAmmMarket,
        usdcVault,
        position,
        traderUsdcAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
  }

  public async buildLiquidateOrSettleIxs(params: {
    keeper: PublicKey;
    trader: PublicKey;
    perpMarket: PublicKey;
    pmAmmMarket: PublicKey;
    side: PerpSideCode;
  }): Promise<TransactionInstruction[]> {
    const [usdcVault] = derivePerpVaultPda(params.perpMarket, this.programId);
    const [position] = derivePerpPositionPda(
      params.perpMarket,
      params.trader,
      params.side,
      this.programId,
    );
    const traderUsdcAta = getAssociatedTokenAddressSync(
      this.quoteMint,
      params.trader,
      true,
      TOKEN_PROGRAM_ID,
    );
    const keeperUsdcAta = getAssociatedTokenAddressSync(
      this.quoteMint,
      params.keeper,
      true,
      TOKEN_PROGRAM_ID,
    );

    const createKeeperAta = createAssociatedTokenAccountIdempotentInstruction(
      params.keeper,
      keeperUsdcAta,
      params.keeper,
      this.quoteMint,
      TOKEN_PROGRAM_ID,
    );
    const ix = await this.program.methods
      .liquidateOrSettle()
      .accountsStrict({
        keeper: params.keeper,
        config: this.configPda,
        perpMarket: params.perpMarket,
        pmAmmMarket: params.pmAmmMarket,
        usdcVault,
        position,
        rentRecipient: params.trader,
        traderUsdcAta,
        keeperUsdcAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();

    return [createKeeperAta, ix];
  }

  /**
   * Builds a live `$PREDICT` pm-AMM delta-hedge swap (`UsdcToYes` when Long-heavy, `YesToUsdc`
   * when Short-heavy) using the keeper/hedger wallet to neutralize Perp LP inventory skew
   * while driving real on-chain Spark `$PREDICT` pm-AMM volume.
   */
  public async buildDeltaHedgePmAmmSwap(params: {
    hedger: PublicKey;
    pmAmmMarketPda: PublicKey;
    marketAccount: MarketAccount;
    /** Signed net perp OI skew (`longOi - shortOi`) minus current YES hedge inventory (raw 6-dp). */
    unhedgedNetLongRaw: bigint;
    maxHedgeUsdcRaw?: number;
    slippageBps?: number;
  }) {
    const absDelta =
      params.unhedgedNetLongRaw >= 0n ? params.unhedgedNetLongRaw : -params.unhedgedNetLongRaw;
    if (absDelta === 0n) return null;

    if (params.unhedgedNetLongRaw > 0n) {
      // Traders are net Long YES -> LP is net Short YES -> Buy YES on $PREDICT pm-AMM!
      const rawUsdcIn = Math.min(
        Number(absDelta) / 2, // approximate spot cost at 50¢, clamped by cap
        params.maxHedgeUsdcRaw ?? 25_000_000,
      );
      const amountIn = Math.max(1_000_000, Math.floor(rawUsdcIn));
      return this.pmAmm.buildSwapIxs({
        signer: params.hedger,
        marketPda: params.pmAmmMarketPda,
        marketAccount: params.marketAccount,
        direction: "usdcToYes",
        amountInRaw: amountIn,
        slippageBps: params.slippageBps ?? 150,
      });
    }

    // Traders are net Short YES -> LP is net Long YES -> Sell YES to USDC on $PREDICT pm-AMM!
    const amountIn = Math.max(
      1_000_000,
      Math.min(Number(absDelta), params.maxHedgeUsdcRaw ?? 25_000_000),
    );
    return this.pmAmm.buildSwapIxs({
      signer: params.hedger,
      marketPda: params.pmAmmMarketPda,
      marketAccount: params.marketAccount,
      direction: "yesToUsdc",
      amountInRaw: amountIn,
      slippageBps: params.slippageBps ?? 150,
    });
  }
}

export { PERP_SIDE_LONG };
