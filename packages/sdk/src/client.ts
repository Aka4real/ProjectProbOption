import { AnchorProvider, Program } from "@anchor-lang/core";
import BN from "bn.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  type AccountMeta,
  type Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  type TransactionInstruction,
} from "@solana/web3.js";
import type { MarketAccount } from "@pm-amm/sdk";
import probOptionIdl from "./idl/prob_option.json" with { type: "json" };
import type { ProbOption } from "./idl/prob_option.js";
import {
  BPS_DENOM,
  ceilMulDiv,
  derivePmAmmYesMintPda,
  deriveProtocolConfigPda,
  deriveSeriesPdas,
  floorMulDiv,
  MAX_FILLS_PER_BUY,
  type OptionSideCode,
  PM_AMM_PROGRAM_ID,
  PRICE_SCALE,
  PROB_OPTION_PROGRAM_ID,
  SIDE_CALL,
  SIDE_PUT,
} from "./pdas.js";
import { estimateUsdcInForYesOut, PmAmmWrapper } from "./pm-amm.js";
import { minOutput, quoteSwap } from "./pm-amm-helpers.js";

export interface DecodedAskSlot {
  maker: PublicKey;
  pricePerUnit: bigint;
  remainingQty: bigint;
  lockedCollateral: bigint;
  slotId: bigint;
  active: boolean;
}

export interface DecodedWriterSlot {
  writer: PublicKey;
  unassignedContracts: bigint;
  assignedContracts: bigint;
  entryProduct: bigint;
  entryEpoch: number;
  active: boolean;
}

export interface DecodedOptionSeries {
  address: PublicKey;
  pmAmmMarket: PublicKey;
  yesMint: PublicKey;
  quoteMint: PublicKey;
  positionMint: PublicKey;
  collateralVault: PublicKey;
  settlementVault: PublicKey;
  optionExpiryTs: number;
  eventExpiryTs: number;
  openInterest: bigint;
  unsettledAssigned: bigint;
  assignmentProduct: bigint;
  nextSlotId: bigint;
  assignmentEpoch: number;
  strikeBps: number;
  side: OptionSideCode;
  bump: number;
  asks: DecodedAskSlot[];
  writers: DecodedWriterSlot[];
}

export interface DecodedProtocolConfig {
  address: PublicKey;
  admin: PublicKey;
  feeRecipient: PublicKey;
  buyerFeeBps: number;
  maxNotionalPerTx: bigint;
  maxOiPerSeries: bigint;
  paused: boolean;
  bump: number;
}

export interface BuyOptionSweepPlan {
  filledQty: bigint;
  totalPremiumUsdc: bigint;
  feeUsdc: bigint;
  totalCostUsdc: bigint;
  matchedMakers: PublicKey[];
  remainingAccounts: AccountMeta[];
}

export interface ProtectedBetBuildResult {
  instructions: TransactionInstruction[];
  usdcForYesSwapRaw: number;
  expectedYesOutRaw: number;
  minYesOutRaw: number;
  putQtyRaw: bigint;
  putPremiumUsdcRaw: bigint;
  protocolFeeUsdcRaw: bigint;
  pmAmmSwapFeeUsdcRaw: number;
  totalBudgetUsedUsdcRaw: bigint;
  guaranteedFloorUsdcRaw: bigint;
  maxLossUsdcRaw: bigint;
  maxUpsideUsdcRaw: bigint;
}

export interface AtomicExerciseBuildResult {
  instructions: TransactionInstruction[];
  side: OptionSideCode;
  qtyRaw: bigint;
  expectedNetUsdcRaw: bigint;
  minNetUsdcRaw: bigint;
  pmAmmSwapFeeUsdcRaw: number;
}

export interface AssetSpecificSolvencyCheck {
  series: PublicKey;
  side: OptionSideCode;
  strikeBps: number;
  collateralVault: PublicKey;
  settlementVault: PublicKey;
  /** Check 1 (Calls): Locked YES >= active asks YES + open_interest */
  coveredCallsCheck: {
    applicable: boolean;
    lockedYes: bigint;
    requiredYes: bigint;
    solvent: boolean;
  };
  /** Check 2 (Puts): Locked USDC >= active asks USDC + ceil(open_interest * K) */
  cashSecuredPutsCheck: {
    applicable: boolean;
    lockedUsdc: bigint;
    requiredUsdcFloor: bigint;
    requiredUsdcExactNum: bigint; // compare lockedUsdc * 10_000 >= requiredUsdcExactNum
    solvent: boolean;
  };
  /** Check 3 (Assigned Calls): Settlement USDC >= unsettled_assigned * K */
  assignedCallProceedsCheck: {
    applicable: boolean;
    settlementUsdc: bigint;
    requiredUsdcExactNum: bigint;
    solvent: boolean;
  };
  /** Check 4 (Assigned Puts): Settlement YES >= unsettled_assigned */
  assignedPutProceedsCheck: {
    applicable: boolean;
    settlementYes: bigint;
    requiredYes: bigint;
    solvent: boolean;
  };
  allSolvent: boolean;
}

function createReadOnlyProvider(connection: Connection): AnchorProvider {
  const dummy = Keypair.generate();
  const readOnlyWallet = {
    publicKey: dummy.publicKey,
    signTransaction: async <T,>(tx: T): Promise<T> => {
      throw new Error("Read-only ProbOptionClient cannot sign transactions");
    },
    signAllTransactions: async <T,>(txs: T[]): Promise<T[]> => {
      throw new Error("Read-only ProbOptionClient cannot sign transactions");
    },
  };
  return new AnchorProvider(connection, readOnlyWallet as never, { commitment: "confirmed" });
}

function decodeSeries(address: PublicKey, raw: Record<string, unknown>): DecodedOptionSeries {
  const rawAsks = raw.asks as Array<Record<string, unknown>>;
  const rawWriters = raw.writers as Array<Record<string, unknown>>;

  return {
    address,
    pmAmmMarket: raw.pmAmmMarket as PublicKey,
    yesMint: raw.yesMint as PublicKey,
    quoteMint: raw.quoteMint as PublicKey,
    positionMint: raw.positionMint as PublicKey,
    collateralVault: raw.collateralVault as PublicKey,
    settlementVault: raw.settlementVault as PublicKey,
    optionExpiryTs: Number((raw.optionExpiryTs as BN).toString()),
    eventExpiryTs: Number((raw.eventExpiryTs as BN).toString()),
    openInterest: BigInt((raw.openInterest as BN).toString()),
    unsettledAssigned: BigInt((raw.unsettledAssigned as BN).toString()),
    assignmentProduct: BigInt((raw.assignmentProduct as BN).toString()),
    nextSlotId: BigInt((raw.nextSlotId as BN).toString()),
    assignmentEpoch: Number(raw.assignmentEpoch),
    strikeBps: Number(raw.strikeBps),
    side: Number(raw.side) as OptionSideCode,
    bump: Number(raw.bump),
    asks: rawAsks.map((a) => ({
      maker: a.maker as PublicKey,
      pricePerUnit: BigInt((a.pricePerUnit as BN).toString()),
      remainingQty: BigInt((a.remainingQty as BN).toString()),
      lockedCollateral: BigInt((a.lockedCollateral as BN).toString()),
      slotId: BigInt((a.slotId as BN).toString()),
      active: Number(a.active) !== 0,
    })),
    writers: rawWriters.map((w) => ({
      writer: w.writer as PublicKey,
      unassignedContracts: BigInt((w.unassignedContracts as BN).toString()),
      assignedContracts: BigInt((w.assignedContracts as BN).toString()),
      entryProduct: BigInt((w.entryProduct as BN).toString()),
      entryEpoch: Number(w.entryEpoch),
      active: Number(w.active) !== 0,
    })),
  };
}

/**
 * Mirrors the on-chain O(8 x 32) price-time sweep in `orderbook.rs` to compute exact
 * premiums, fees, and `remaining_accounts` (deduplicated canonical maker quote ATAs).
 */
export function simulateBuyOptionSweep(
  series: DecodedOptionSeries,
  qtyRaw: bigint,
  maxPricePerUnitRaw: bigint,
  buyerFeeBps: number,
): BuyOptionSweepPlan {
  const book = series.asks.map((a) => ({ ...a }));
  let remaining = qtyRaw;
  let filledQty = 0n;
  let totalPremiumUsdc = 0n;
  const matchedMakers: PublicKey[] = [];
  const makerSet = new Set<string>();

  for (let step = 0; step < MAX_FILLS_PER_BUY && remaining > 0n; step++) {
    let bestIdx = -1;
    let bestPrice = BigInt("18446744073709551615");
    let bestSlotId = BigInt("18446744073709551615");

    for (let i = 0; i < book.length; i++) {
      const ask = book[i];
      if (ask.active && ask.remainingQty > 0n && ask.pricePerUnit <= maxPricePerUnitRaw) {
        if (
          ask.pricePerUnit < bestPrice ||
          (ask.pricePerUnit === bestPrice && ask.slotId < bestSlotId)
        ) {
          bestIdx = i;
          bestPrice = ask.pricePerUnit;
          bestSlotId = ask.slotId;
        }
      }
    }

    if (bestIdx < 0) break;
    const ask = book[bestIdx];
    const fill = remaining < ask.remainingQty ? remaining : ask.remainingQty;
    ask.remainingQty -= fill;
    if (ask.remainingQty === 0n) ask.active = false;

    const premium = ceilMulDiv(fill, ask.pricePerUnit, PRICE_SCALE);
    totalPremiumUsdc += premium;
    filledQty += fill;
    remaining -= fill;

    const makerKey = ask.maker.toBase58();
    if (!makerSet.has(makerKey)) {
      makerSet.add(makerKey);
      matchedMakers.push(ask.maker);
    }
  }

  const feeUsdc = ceilMulDiv(totalPremiumUsdc, BigInt(buyerFeeBps), BPS_DENOM);
  const remainingAccounts: AccountMeta[] = matchedMakers.map((maker) => ({
    pubkey: getAssociatedTokenAddressSync(series.quoteMint, maker, true, TOKEN_PROGRAM_ID),
    isSigner: false,
    isWritable: true,
  }));

  return {
    filledQty,
    totalPremiumUsdc,
    feeUsdc,
    totalCostUsdc: totalPremiumUsdc + feeUsdc,
    matchedMakers,
    remainingAccounts,
  };
}

export class ProbOptionClient {
  public readonly connection: Connection;
  public readonly programId: PublicKey;
  public readonly program: Program<ProbOption>;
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
    this.programId = params.programId ?? PROB_OPTION_PROGRAM_ID;
    const pmAmmProgramId = params.pmAmmProgramId ?? PM_AMM_PROGRAM_ID;
    const provider = params.provider ?? createReadOnlyProvider(params.connection);

    const idlWithAddress = {
      ...probOptionIdl,
      address: this.programId.toBase58(),
    } as unknown as ProbOption;

    this.program = new Program<ProbOption>(idlWithAddress, provider);
    this.pmAmm = new PmAmmWrapper(
      params.connection,
      params.quoteMint,
      pmAmmProgramId,
      params.provider,
    );
    this.configPda = deriveProtocolConfigPda(this.programId)[0];
  }

  // ---- On-Chain Reads ----

  public async fetchProtocolConfig(): Promise<DecodedProtocolConfig | null> {
    const raw = await this.program.account.protocolConfig.fetchNullable(this.configPda);
    if (!raw) return null;
    return {
      address: this.configPda,
      admin: raw.admin,
      feeRecipient: raw.feeRecipient,
      buyerFeeBps: raw.buyerFeeBps,
      maxNotionalPerTx: BigInt(raw.maxNotionalPerTx.toString()),
      maxOiPerSeries: BigInt(raw.maxOiPerSeries.toString()),
      paused: raw.paused,
      bump: raw.bump,
    };
  }

  public async fetchSeries(seriesPda: PublicKey): Promise<DecodedOptionSeries | null> {
    const raw = await this.program.account.optionSeries.fetchNullable(seriesPda);
    if (!raw) return null;
    return decodeSeries(seriesPda, raw as unknown as Record<string, unknown>);
  }

  public async fetchAllSeries(): Promise<DecodedOptionSeries[]> {
    const all = await this.program.account.optionSeries.all();
    return all.map((entry) =>
      decodeSeries(entry.publicKey, entry.account as unknown as Record<string, unknown>),
    );
  }

  /**
   * Queries on-chain vaults and computes all 4 Asset-Specific Collateral Proof invariants
   * required by Section 4.5 of `PROBOPTION_V3_1_MASTER.md`.
   */
  public async fetchSeriesSolvency(seriesPda: PublicKey): Promise<AssetSpecificSolvencyCheck> {
    const series = await this.fetchSeries(seriesPda);
    if (!series) {
      throw new Error(`OptionSeries not found: ${seriesPda.toBase58()}`);
    }

    const [collatAcc, settleAcc] = await Promise.all([
      getAccount(this.connection, series.collateralVault, "confirmed", TOKEN_PROGRAM_ID),
      getAccount(this.connection, series.settlementVault, "confirmed", TOKEN_PROGRAM_ID),
    ]);

    const activeAskLocked = series.asks
      .filter((a) => a.active)
      .reduce((acc, a) => acc + a.lockedCollateral, 0n);

    const isCall = series.side === SIDE_CALL;
    const strikeBig = BigInt(series.strikeBps);

    // Check 1: Covered Calls — Locked YES >= activeAskLocked + openInterest
    const requiredCallYes = activeAskLocked + series.openInterest;
    const coveredCallsCheck = {
      applicable: isCall,
      lockedYes: isCall ? collatAcc.amount : 0n,
      requiredYes: isCall ? requiredCallYes : 0n,
      solvent: !isCall || collatAcc.amount >= requiredCallYes,
    };

    // Check 2: Cash-Secured Puts — Locked USDC >= activeAskLocked + openInterest * K
    const requiredPutExactNum = activeAskLocked * BPS_DENOM + series.openInterest * strikeBig;
    const cashSecuredPutsCheck = {
      applicable: !isCall,
      lockedUsdc: !isCall ? collatAcc.amount : 0n,
      requiredUsdcFloor: !isCall
        ? activeAskLocked + floorMulDiv(series.openInterest, strikeBig, BPS_DENOM)
        : 0n,
      requiredUsdcExactNum: !isCall ? requiredPutExactNum : 0n,
      solvent: isCall || collatAcc.amount * BPS_DENOM >= requiredPutExactNum,
    };

    // Check 3: Assigned Call Proceeds — Settlement USDC >= unsettledAssigned * K
    const requiredCallSettleNum = series.unsettledAssigned * strikeBig;
    const assignedCallProceedsCheck = {
      applicable: isCall,
      settlementUsdc: isCall ? settleAcc.amount : 0n,
      requiredUsdcExactNum: isCall ? requiredCallSettleNum : 0n,
      solvent: !isCall || settleAcc.amount * BPS_DENOM >= requiredCallSettleNum,
    };

    // Check 4: Assigned Put Proceeds — Settlement YES >= unsettledAssigned
    const assignedPutProceedsCheck = {
      applicable: !isCall,
      settlementYes: !isCall ? settleAcc.amount : 0n,
      requiredYes: !isCall ? series.unsettledAssigned : 0n,
      solvent: isCall || settleAcc.amount >= series.unsettledAssigned,
    };

    return {
      series: seriesPda,
      side: series.side,
      strikeBps: series.strikeBps,
      collateralVault: series.collateralVault,
      settlementVault: series.settlementVault,
      coveredCallsCheck,
      cashSecuredPutsCheck,
      assignedCallProceedsCheck,
      assignedPutProceedsCheck,
      allSolvent:
        coveredCallsCheck.solvent &&
        cashSecuredPutsCheck.solvent &&
        assignedCallProceedsCheck.solvent &&
        assignedPutProceedsCheck.solvent,
    };
  }

  // ---- Core Protocol Instruction Builders ----

  public async buildInitializeProtocolIx(params: {
    admin: PublicKey;
    feeRecipient: PublicKey;
    buyerFeeBps: number;
    maxNotionalPerTx: bigint;
    maxOiPerSeries: bigint;
  }): Promise<TransactionInstruction> {
    return this.program.methods
      .initializeProtocol(
        params.buyerFeeBps,
        new BN(params.maxNotionalPerTx.toString()),
        new BN(params.maxOiPerSeries.toString()),
      )
      .accountsStrict({
        admin: params.admin,
        feeRecipient: params.feeRecipient,
        config: this.configPda,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
  }

  public async buildUpdateProtocolIx(params: {
    admin: PublicKey;
    feeRecipient?: PublicKey | null;
    buyerFeeBps?: number | null;
    maxNotionalPerTx?: bigint | null;
    maxOiPerSeries?: bigint | null;
    paused?: boolean | null;
  }): Promise<TransactionInstruction> {
    return this.program.methods
      .updateProtocol(
        params.feeRecipient ?? null,
        params.buyerFeeBps ?? null,
        params.maxNotionalPerTx != null ? new BN(params.maxNotionalPerTx.toString()) : null,
        params.maxOiPerSeries != null ? new BN(params.maxOiPerSeries.toString()) : null,
        params.paused ?? null,
      )
      .accountsStrict({
        admin: params.admin,
        config: this.configPda,
      })
      .instruction();
  }

  public async buildCreateSeriesIx(params: {
    payer: PublicKey;
    pmAmmMarket: PublicKey;
    side: OptionSideCode;
    strikeBps: number;
    optionExpiryTs: number;
    yesMint?: PublicKey;
  }): Promise<{ instruction: TransactionInstruction; pdas: ReturnType<typeof deriveSeriesPdas> }> {
    const yesMint =
      params.yesMint ?? derivePmAmmYesMintPda(params.pmAmmMarket, this.pmAmm.programId);
    const pdas = deriveSeriesPdas(
      params.pmAmmMarket,
      params.side,
      params.strikeBps,
      params.optionExpiryTs,
      this.programId,
    );
    const collateralMint = params.side === SIDE_CALL ? yesMint : this.quoteMint;
    const settlementMint = params.side === SIDE_CALL ? this.quoteMint : yesMint;

    const instruction = await this.program.methods
      .createSeries(params.side, params.strikeBps, new BN(params.optionExpiryTs))
      .accountsStrict({
        payer: params.payer,
        config: this.configPda,
        pmAmmMarket: params.pmAmmMarket,
        yesMint,
        quoteMint: this.quoteMint,
        collateralMint,
        settlementMint,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        collateralVault: pdas.collateralVault,
        settlementVault: pdas.settlementVault,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();

    return { instruction, pdas };
  }

  /**
   * Permissionless Multi-Strike Chain Builder (`create_series` for Call & Put across `strikesBps`).
   * Skips already-initialized series PDAs and chunks instructions into packet-safe batches
   * (default 2 instructions per v0 tx = ~540 bytes, ~120k CU).
   */
  public async buildCreateOptionChainBatches(params: {
    payer: PublicKey;
    pmAmmMarket: PublicKey;
    strikesBps: number[];
    optionExpiryTs: number;
    yesMint?: PublicKey;
    existingSeries?: DecodedOptionSeries[];
    maxPerBatch?: number;
  }): Promise<{
    batches: TransactionInstruction[][];
    targetSeries: Array<{
      side: "call" | "put";
      sideCode: OptionSideCode;
      strikeBps: number;
      seriesPda: PublicKey;
      positionMint: PublicKey;
      alreadyExists: boolean;
    }>;
  }> {
    const maxPerBatch = Math.max(1, Math.min(3, params.maxPerBatch ?? 2));
    const existingSet = new Set(
      (params.existingSeries ?? []).map((s) => s.address.toBase58()),
    );

    const pendingIxs: TransactionInstruction[] = [];
    const targetSeries: Array<{
      side: "call" | "put";
      sideCode: OptionSideCode;
      strikeBps: number;
      seriesPda: PublicKey;
      positionMint: PublicKey;
      alreadyExists: boolean;
    }> = [];

    for (const strikeBps of params.strikesBps) {
      for (const sideCode of [SIDE_CALL, SIDE_PUT] as const) {
        const built = await this.buildCreateSeriesIx({
          payer: params.payer,
          pmAmmMarket: params.pmAmmMarket,
          side: sideCode,
          strikeBps,
          optionExpiryTs: params.optionExpiryTs,
          yesMint: params.yesMint,
        });
        const pdaStr = built.pdas.series.toBase58();
        let alreadyExists = existingSet.has(pdaStr);
        if (!alreadyExists && !params.existingSeries) {
          const info = await this.connection.getAccountInfo(built.pdas.series, "confirmed");
          alreadyExists = Boolean(info);
        }
        targetSeries.push({
          side: sideCode === SIDE_CALL ? "call" : "put",
          sideCode,
          strikeBps,
          seriesPda: built.pdas.series,
          positionMint: built.pdas.positionMint,
          alreadyExists,
        });
        if (!alreadyExists) {
          pendingIxs.push(built.instruction);
        }
      }
    }

    const batches: TransactionInstruction[][] = [];
    for (let i = 0; i < pendingIxs.length; i += maxPerBatch) {
      batches.push(pendingIxs.slice(i, i + maxPerBatch));
    }

    return { batches, targetSeries };
  }

  public async buildPostAskIxs(params: {
    maker: PublicKey;
    series: DecodedOptionSeries;
    qtyRaw: bigint;
    pricePerUnitRaw: bigint;
    payer?: PublicKey;
  }): Promise<TransactionInstruction[]> {
    const payer = params.payer ?? params.maker;
    const collateralMint =
      params.series.side === SIDE_CALL ? params.series.yesMint : params.series.quoteMint;
    const makerCollateralAta = getAssociatedTokenAddressSync(
      collateralMint,
      params.maker,
      true,
      TOKEN_PROGRAM_ID,
    );
    // Ensure maker's canonical quote ATA exists so future buyers can route premium to it
    const makerQuoteAta = getAssociatedTokenAddressSync(
      params.series.quoteMint,
      params.maker,
      true,
      TOKEN_PROGRAM_ID,
    );

    const createQuoteAtaIx = createAssociatedTokenAccountIdempotentInstruction(
      payer,
      makerQuoteAta,
      params.maker,
      params.series.quoteMint,
      TOKEN_PROGRAM_ID,
    );

    const postAskIx = await this.program.methods
      .postAsk(new BN(params.qtyRaw.toString()), new BN(params.pricePerUnitRaw.toString()))
      .accountsStrict({
        maker: params.maker,
        config: this.configPda,
        optionSeries: params.series.address,
        makerCollateralAta,
        collateralVault: params.series.collateralVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();

    return [createQuoteAtaIx, postAskIx];
  }

  public async buildCancelAskIx(params: {
    maker: PublicKey;
    series: DecodedOptionSeries;
    slotId: bigint;
  }): Promise<TransactionInstruction> {
    const collateralMint =
      params.series.side === SIDE_CALL ? params.series.yesMint : params.series.quoteMint;
    const makerCollateralAta = getAssociatedTokenAddressSync(
      collateralMint,
      params.maker,
      true,
      TOKEN_PROGRAM_ID,
    );

    return this.program.methods
      .cancelAsk(new BN(params.slotId.toString()))
      .accountsStrict({
        maker: params.maker,
        optionSeries: params.series.address,
        makerCollateralAta,
        collateralVault: params.series.collateralVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
  }

  /**
   * Hero Flow #2: Direct Leveraged Upside (`buy_option` for Calls & Puts).
   * Auto-creates buyer's position ATA and computes exact maker `remaining_accounts`.
   */
  public async buildBuyOptionIxs(params: {
    buyer: PublicKey;
    series: DecodedOptionSeries;
    config: DecodedProtocolConfig;
    qtyRaw: bigint;
    maxPricePerUnitRaw: bigint;
    payer?: PublicKey;
  }): Promise<{ instructions: TransactionInstruction[]; plan: BuyOptionSweepPlan }> {
    const payer = params.payer ?? params.buyer;
    const plan = simulateBuyOptionSweep(
      params.series,
      params.qtyRaw,
      params.maxPricePerUnitRaw,
      params.config.buyerFeeBps,
    );
    if (plan.filledQty === 0n) {
      throw new Error("No active asks satisfy maxPricePerUnitRaw");
    }

    const buyerQuoteAta = getAssociatedTokenAddressSync(
      params.series.quoteMint,
      params.buyer,
      true,
      TOKEN_PROGRAM_ID,
    );
    const buyerPositionAta = getAssociatedTokenAddressSync(
      params.series.positionMint,
      params.buyer,
      true,
      TOKEN_PROGRAM_ID,
    );
    const feeRecipientQuoteAta = getAssociatedTokenAddressSync(
      params.series.quoteMint,
      params.config.feeRecipient,
      true,
      TOKEN_PROGRAM_ID,
    );

    const preIxs: TransactionInstruction[] = [
      createAssociatedTokenAccountIdempotentInstruction(
        payer,
        buyerPositionAta,
        params.buyer,
        params.series.positionMint,
        TOKEN_PROGRAM_ID,
      ),
      createAssociatedTokenAccountIdempotentInstruction(
        payer,
        feeRecipientQuoteAta,
        params.config.feeRecipient,
        params.series.quoteMint,
        TOKEN_PROGRAM_ID,
      ),
    ];

    // Ensure every matched maker quote ATA exists idempotently
    for (const maker of plan.matchedMakers) {
      const makerAta = getAssociatedTokenAddressSync(
        params.series.quoteMint,
        maker,
        true,
        TOKEN_PROGRAM_ID,
      );
      preIxs.push(
        createAssociatedTokenAccountIdempotentInstruction(
          payer,
          makerAta,
          maker,
          params.series.quoteMint,
          TOKEN_PROGRAM_ID,
        ),
      );
    }

    const buyIx = await this.program.methods
      .buyOption(new BN(params.qtyRaw.toString()), new BN(params.maxPricePerUnitRaw.toString()))
      .accountsStrict({
        buyer: params.buyer,
        config: this.configPda,
        optionSeries: params.series.address,
        positionMint: params.series.positionMint,
        buyerQuoteAta,
        buyerPositionAta,
        feeRecipientQuoteAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts(plan.remainingAccounts)
      .instruction();

    return {
      instructions: [...preIxs, buyIx],
      plan,
    };
  }

  /**
   * Hero Flow #1 (Default): 1-Click Protected Bet.
   * Atomically bundles `$PREDICT` `ix.swap(usdcToYes)` + `prob_option::buy_option(Put)`
   * in a single v0 transaction so every YES token acquired is floor-protected at strike K.
   */
  public async buildProtectedBetIxs(params: {
    buyer: PublicKey;
    marketPda: PublicKey;
    marketAccount: MarketAccount;
    putSeries: DecodedOptionSeries;
    config: DecodedProtocolConfig;
    budgetUsdcRaw: bigint;
    maxPutPricePerUnitRaw: bigint;
    slippageBps?: number;
    now?: number;
    payer?: PublicKey;
  }): Promise<ProtectedBetBuildResult> {
    if (params.putSeries.side !== SIDE_PUT) {
      throw new Error("Protected Bet requires a Put OptionSeries");
    }
    if (params.budgetUsdcRaw <= 0n) {
      throw new RangeError("budgetUsdcRaw must be positive");
    }

    const now = params.now ?? Math.floor(Date.now() / 1000);
    const slippageBps = params.slippageBps ?? 100;

    // Monotone binary search for largest USDC swap allocation `swapUsdc` such that:
    //   yesOut = quoteSwap(market, "usdcToYes", swapUsdc).out
    //   putCost = simulateBuyOptionSweep(putSeries, yesOut, maxPutPrice, feeBps).totalCostUsdc
    //   swapUsdc + putCost <= budgetUsdcRaw  AND  putSweep fills 100% of yesOut
    let lo = 1;
    let hi = Number(params.budgetUsdcRaw);
    let bestSwapUsdc = 0;

    const evalSplit = (swapUsdc: number) => {
      const q = quoteSwap(params.marketAccount, "usdcToYes", swapUsdc, now);
      const yesQty = BigInt(minOutput(q, slippageBps));
      if (yesQty <= 0n) return null;
      const sweep = simulateBuyOptionSweep(
        params.putSeries,
        yesQty,
        params.maxPutPricePerUnitRaw,
        params.config.buyerFeeBps,
      );
      if (sweep.filledQty < yesQty) return null;
      // Enforce Mainnet worst-case liability cap on Put leg if configured
      if (params.config.maxNotionalPerTx > 0n) {
        const liability = ceilMulDiv(yesQty, BigInt(params.putSeries.strikeBps), BPS_DENOM);
        if (liability > params.config.maxNotionalPerTx) return null;
      }
      const totalUsed = BigInt(swapUsdc) + sweep.totalCostUsdc;
      return { q, yesQty, sweep, totalUsed };
    };

    for (let i = 0; i < 40 && lo <= hi; i++) {
      const mid = Math.floor((lo + hi) / 2);
      const res = evalSplit(mid);
      if (res && res.totalUsed <= params.budgetUsdcRaw) {
        bestSwapUsdc = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    if (bestSwapUsdc <= 0) {
      throw new Error(
        "Unable to size Protected Bet within budgetUsdcRaw and available Put ask liquidity",
      );
    }

    const chosen = evalSplit(bestSwapUsdc)!;
    const swapRes = await this.pmAmm.buildSwapIxs({
      signer: params.buyer,
      payer: params.payer,
      marketPda: params.marketPda,
      marketAccount: params.marketAccount,
      direction: "usdcToYes",
      amountInRaw: bestSwapUsdc,
      slippageBps,
      explicitMinOutRaw: Number(chosen.yesQty),
      now,
    });

    const buyRes = await this.buildBuyOptionIxs({
      buyer: params.buyer,
      payer: params.payer,
      series: params.putSeries,
      config: params.config,
      qtyRaw: chosen.yesQty,
      maxPricePerUnitRaw: params.maxPutPricePerUnitRaw,
    });

    const guaranteedFloorUsdcRaw = floorMulDiv(
      chosen.yesQty,
      BigInt(params.putSeries.strikeBps),
      BPS_DENOM,
    );
    const maxLossUsdcRaw =
      chosen.totalUsed > guaranteedFloorUsdcRaw
        ? chosen.totalUsed - guaranteedFloorUsdcRaw
        : 0n;
    // If YES resolves to $1.00, buyer holds expectedYesOutRaw worth $1 each
    const maxUpsideUsdcRaw = BigInt(swapRes.quote.out);

    return {
      instructions: [...swapRes.instructions, ...buyRes.instructions],
      usdcForYesSwapRaw: bestSwapUsdc,
      expectedYesOutRaw: swapRes.quote.out,
      minYesOutRaw: swapRes.minOutRaw,
      putQtyRaw: chosen.yesQty,
      putPremiumUsdcRaw: buyRes.plan.totalPremiumUsdc,
      protocolFeeUsdcRaw: buyRes.plan.feeUsdc,
      pmAmmSwapFeeUsdcRaw: swapRes.quote.fee,
      totalBudgetUsedUsdcRaw: chosen.totalUsed,
      guaranteedFloorUsdcRaw,
      maxLossUsdcRaw,
      maxUpsideUsdcRaw,
    };
  }

  /**
   * 1-Click Direct P2P Covered Call Underwriting (`/earn`):
   * Atomically buys exact `qtyRaw` YES on `$PREDICT` (via `estimateUsdcInForYesOut`)
   * and locks them in `prob_option::post_ask(Call)` in 1 v0 transaction.
   */
  public async buildCoveredCallWriteIxs(params: {
    maker: PublicKey;
    marketPda: PublicKey;
    marketAccount: MarketAccount;
    callSeries: DecodedOptionSeries;
    qtyRaw: bigint;
    pricePerUnitRaw: bigint;
    bufferBps?: number;
    now?: number;
    payer?: PublicKey;
  }): Promise<{
    instructions: TransactionInstruction[];
    usdcInRaw: number;
    expectedYesOutRaw: number;
    pmAmmSwapFeeUsdcRaw: number;
  }> {
    if (params.callSeries.side !== SIDE_CALL) {
      throw new Error("Covered Call underwriting requires a Call OptionSeries");
    }
    const now = params.now ?? Math.floor(Date.now() / 1000);
    const inv = estimateUsdcInForYesOut(
      params.marketAccount,
      Number(params.qtyRaw),
      params.bufferBps ?? 30,
      now,
    );

    const swapRes = await this.pmAmm.buildSwapIxs({
      signer: params.maker,
      payer: params.payer,
      marketPda: params.marketPda,
      marketAccount: params.marketAccount,
      direction: "usdcToYes",
      amountInRaw: inv.usdcInRaw,
      explicitMinOutRaw: inv.minYesOutRaw,
      now,
    });

    const postAskIxs = await this.buildPostAskIxs({
      maker: params.maker,
      payer: params.payer,
      series: params.callSeries,
      qtyRaw: params.qtyRaw,
      pricePerUnitRaw: params.pricePerUnitRaw,
    });

    return {
      instructions: [...swapRes.instructions, ...postAskIxs],
      usdcInRaw: inv.usdcInRaw,
      expectedYesOutRaw: inv.expectedYesOutRaw,
      pmAmmSwapFeeUsdcRaw: inv.feeUsdcRaw,
    };
  }

  /** 1-Click Direct P2P Cash-Secured Put Underwriting (`/earn`). */
  public async buildCashSecuredPutWriteIxs(params: {
    maker: PublicKey;
    putSeries: DecodedOptionSeries;
    qtyRaw: bigint;
    pricePerUnitRaw: bigint;
    payer?: PublicKey;
  }): Promise<TransactionInstruction[]> {
    if (params.putSeries.side !== SIDE_PUT) {
      throw new Error("Cash-Secured Put underwriting requires a Put OptionSeries");
    }
    return this.buildPostAskIxs({
      maker: params.maker,
      payer: params.payer,
      series: params.putSeries,
      qtyRaw: params.qtyRaw,
      pricePerUnitRaw: params.pricePerUnitRaw,
    });
  }

  /** Standalone physical exercise (oracle-free, unpausable). */
  public async buildPhysicalExerciseIxs(params: {
    exerciser: PublicKey;
    series: DecodedOptionSeries;
    qtyRaw: bigint;
    payer?: PublicKey;
  }): Promise<TransactionInstruction[]> {
    const payer = params.payer ?? params.exerciser;
    const exerciserPositionAta = getAssociatedTokenAddressSync(
      params.series.positionMint,
      params.exerciser,
      true,
      TOKEN_PROGRAM_ID,
    );
    const exerciserYesAta = getAssociatedTokenAddressSync(
      params.series.yesMint,
      params.exerciser,
      true,
      TOKEN_PROGRAM_ID,
    );
    const exerciserQuoteAta = getAssociatedTokenAddressSync(
      params.series.quoteMint,
      params.exerciser,
      true,
      TOKEN_PROGRAM_ID,
    );

    const preIxs: TransactionInstruction[] = [
      createAssociatedTokenAccountIdempotentInstruction(
        payer,
        exerciserYesAta,
        params.exerciser,
        params.series.yesMint,
        TOKEN_PROGRAM_ID,
      ),
      createAssociatedTokenAccountIdempotentInstruction(
        payer,
        exerciserQuoteAta,
        params.exerciser,
        params.series.quoteMint,
        TOKEN_PROGRAM_ID,
      ),
    ];

    const exIx = await this.program.methods
      .exercisePhysical(new BN(params.qtyRaw.toString()))
      .accountsStrict({
        exerciser: params.exerciser,
        optionSeries: params.series.address,
        positionMint: params.series.positionMint,
        exerciserPositionAta,
        exerciserYesAta,
        exerciserQuoteAta,
        collateralVault: params.series.collateralVault,
        settlementVault: params.series.settlementVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();

    return [...preIxs, exIx];
  }

  /**
   * Hero Flow #3: Self-Funded Atomic Exercise composed with `$PREDICT` pm-AMM swap.
   * - Call: `exercise_physical` (pay ceil(qty*K) USDC -> receive qty YES) + `ix.swap(yesToUsdc)`
   * - Put:  `ix.swap(usdcToYes)` (via inverse quote sizer to get >= qty YES) + `exercise_physical` (deliver qty YES -> receive floor(qty*K) USDC)
   */
  public async buildAtomicExerciseIxs(params: {
    exerciser: PublicKey;
    marketPda: PublicKey;
    marketAccount: MarketAccount;
    series: DecodedOptionSeries;
    qtyRaw: bigint;
    slippageBps?: number;
    bufferBps?: number;
    now?: number;
    payer?: PublicKey;
  }): Promise<AtomicExerciseBuildResult> {
    const now = params.now ?? Math.floor(Date.now() / 1000);
    const slippageBps = params.slippageBps ?? 100;

    if (params.series.side === SIDE_CALL) {
      const strikeCostUsdc = ceilMulDiv(
        params.qtyRaw,
        BigInt(params.series.strikeBps),
        BPS_DENOM,
      );
      const exIxs = await this.buildPhysicalExerciseIxs({
        exerciser: params.exerciser,
        payer: params.payer,
        series: params.series,
        qtyRaw: params.qtyRaw,
      });
      const swapRes = await this.pmAmm.buildSwapIxs({
        signer: params.exerciser,
        payer: params.payer,
        marketPda: params.marketPda,
        marketAccount: params.marketAccount,
        direction: "yesToUsdc",
        amountInRaw: Number(params.qtyRaw),
        slippageBps,
        now,
      });
      return {
        instructions: [...exIxs, ...swapRes.instructions],
        side: SIDE_CALL,
        qtyRaw: params.qtyRaw,
        expectedNetUsdcRaw: BigInt(swapRes.quote.out) - strikeCostUsdc,
        minNetUsdcRaw: BigInt(swapRes.minOutRaw) - strikeCostUsdc,
        pmAmmSwapFeeUsdcRaw: swapRes.quote.fee,
      };
    }

    // Put: acquire qtyRaw YES first via pm-AMM inverse quote sizer, then physically exercise Put
    const inv = estimateUsdcInForYesOut(
      params.marketAccount,
      Number(params.qtyRaw),
      params.bufferBps ?? 30,
      now,
    );
    const swapRes = await this.pmAmm.buildSwapIxs({
      signer: params.exerciser,
      payer: params.payer,
      marketPda: params.marketPda,
      marketAccount: params.marketAccount,
      direction: "usdcToYes",
      amountInRaw: inv.usdcInRaw,
      explicitMinOutRaw: inv.minYesOutRaw,
      now,
    });
    const exIxs = await this.buildPhysicalExerciseIxs({
      exerciser: params.exerciser,
      payer: params.payer,
      series: params.series,
      qtyRaw: params.qtyRaw,
    });
    const strikeProceeds = floorMulDiv(
      params.qtyRaw,
      BigInt(params.series.strikeBps),
      BPS_DENOM,
    );
    const netUsdc = strikeProceeds - BigInt(inv.usdcInRaw);

    return {
      instructions: [...swapRes.instructions, ...exIxs],
      side: SIDE_PUT,
      qtyRaw: params.qtyRaw,
      expectedNetUsdcRaw: netUsdc,
      minNetUsdcRaw: netUsdc,
      pmAmmSwapFeeUsdcRaw: inv.feeUsdcRaw,
    };
  }

  /** Permissionless crank to settle an expired or 100%-assigned writer into canonical YES/USDC ATAs. */
  public async buildSettleWriterIxs(params: {
    cranker: PublicKey;
    writer: PublicKey;
    series: DecodedOptionSeries;
  }): Promise<TransactionInstruction[]> {
    const writerYesAta = getAssociatedTokenAddressSync(
      params.series.yesMint,
      params.writer,
      true,
      TOKEN_PROGRAM_ID,
    );
    const writerQuoteAta = getAssociatedTokenAddressSync(
      params.series.quoteMint,
      params.writer,
      true,
      TOKEN_PROGRAM_ID,
    );

    const preIxs: TransactionInstruction[] = [
      createAssociatedTokenAccountIdempotentInstruction(
        params.cranker,
        writerYesAta,
        params.writer,
        params.series.yesMint,
        TOKEN_PROGRAM_ID,
      ),
      createAssociatedTokenAccountIdempotentInstruction(
        params.cranker,
        writerQuoteAta,
        params.writer,
        params.series.quoteMint,
        TOKEN_PROGRAM_ID,
      ),
    ];

    const settleIx = await this.program.methods
      .settleWriter()
      .accountsStrict({
        cranker: params.cranker,
        writer: params.writer,
        optionSeries: params.series.address,
        collateralVault: params.series.collateralVault,
        settlementVault: params.series.settlementVault,
        writerYesAta,
        writerQuoteAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();

    return [...preIxs, settleIx];
  }

  /** Permissionless post-expiry series close sweeping 0-N rounding dust to fee_recipient & reclaiming rent. */
  public async buildCloseSeriesIxs(params: {
    closer: PublicKey;
    series: DecodedOptionSeries;
    config: DecodedProtocolConfig;
  }): Promise<TransactionInstruction[]> {
    const collatMint =
      params.series.side === SIDE_CALL ? params.series.yesMint : params.series.quoteMint;
    const settleMint =
      params.series.side === SIDE_CALL ? params.series.quoteMint : params.series.yesMint;

    const feeCollatAta = getAssociatedTokenAddressSync(
      collatMint,
      params.config.feeRecipient,
      true,
      TOKEN_PROGRAM_ID,
    );
    const feeSettleAta = getAssociatedTokenAddressSync(
      settleMint,
      params.config.feeRecipient,
      true,
      TOKEN_PROGRAM_ID,
    );

    const preIxs: TransactionInstruction[] = [
      createAssociatedTokenAccountIdempotentInstruction(
        params.closer,
        feeCollatAta,
        params.config.feeRecipient,
        collatMint,
        TOKEN_PROGRAM_ID,
      ),
      createAssociatedTokenAccountIdempotentInstruction(
        params.closer,
        feeSettleAta,
        params.config.feeRecipient,
        settleMint,
        TOKEN_PROGRAM_ID,
      ),
    ];

    const closeIx = await this.program.methods
      .closeSeries()
      .accountsStrict({
        closer: params.closer,
        config: this.configPda,
        optionSeries: params.series.address,
        collateralVault: params.series.collateralVault,
        settlementVault: params.series.settlementVault,
        feeRecipientCollateralAta: feeCollatAta,
        feeRecipientSettlementAta: feeSettleAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();

    return [...preIxs, closeIx];
  }
}
