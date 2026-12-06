import { PublicKey } from "@solana/web3.js";

/** Deployed ProbOption V3.1 program ID (localnet/devnet default). */
export const PROB_OPTION_PROGRAM_ID = new PublicKey(
  "8PyY684WKrUJnx4mztLt1a8PVvP23TyoCk9sbfrm65qQ",
);

/** ProbOption V3.1 Mainnet-Beta program ID. */
export const MAINNET_PROB_OPTION_PROGRAM_ID = new PublicKey(
  "6Th6AdL8k5tYSwtwJiRXB7EZD11A9ddZk4tE4s75UKhU",
);

/** Spark $PREDICT pm-AMM Program ID (same on Devnet & Mainnet-beta). */
export const PM_AMM_PROGRAM_ID = new PublicKey(
  "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y",
);

/** Devnet mock USDC mint (6 decimals). */
export const DEVNET_USDC_MINT = new PublicKey(
  "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ",
);

/** Mainnet Circle USDC mint (6 decimals). */
export const MAINNET_USDC_MINT = new PublicKey(
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
);

export const ASSIGNMENT_SCALE = 1_000_000_000_000n;
export const BPS_DENOM = 10_000n;
export const PRICE_SCALE = 1_000_000n;
export const MAX_FEE_BPS = 200;
export const MAX_ASKS = 32;
export const MAX_WRITERS = 32;
export const MAX_FILLS_PER_BUY = 8;

export const SIDE_CALL = 0 as const;
export const SIDE_PUT = 1 as const;
export type OptionSideCode = typeof SIDE_CALL | typeof SIDE_PUT;

export const CONFIG_SEED = Buffer.from("protocol_config");
export const SERIES_SEED = Buffer.from("option_series");
export const POSITION_MINT_SEED = Buffer.from("position_mint");
export const COLLATERAL_VAULT_SEED = Buffer.from("collateral_vault");
export const SETTLEMENT_VAULT_SEED = Buffer.from("settlement_vault");
export const PM_AMM_YES_MINT_SEED = Buffer.from("yes_mint");
export const PM_AMM_NO_MINT_SEED = Buffer.from("no_mint");

export interface SeriesPdas {
  series: PublicKey;
  seriesBump: number;
  positionMint: PublicKey;
  collateralVault: PublicKey;
  settlementVault: PublicKey;
}

export function deriveProtocolConfigPda(
  programId: PublicKey = PROB_OPTION_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([CONFIG_SEED], programId);
}

export function deriveOptionSeriesPda(
  pmAmmMarket: PublicKey,
  side: OptionSideCode,
  strikeBps: number,
  optionExpiryTs: number | bigint,
  programId: PublicKey = PROB_OPTION_PROGRAM_ID,
): [PublicKey, number] {
  const strikeBuf = Buffer.alloc(2);
  strikeBuf.writeUInt16LE(strikeBps, 0);
  const expiryBuf = Buffer.alloc(8);
  expiryBuf.writeBigInt64LE(BigInt(optionExpiryTs), 0);

  return PublicKey.findProgramAddressSync(
    [SERIES_SEED, pmAmmMarket.toBuffer(), Buffer.from([side]), strikeBuf, expiryBuf],
    programId,
  );
}

export function derivePositionMintPda(
  series: PublicKey,
  programId: PublicKey = PROB_OPTION_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([POSITION_MINT_SEED, series.toBuffer()], programId);
}

export function deriveCollateralVaultPda(
  series: PublicKey,
  programId: PublicKey = PROB_OPTION_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([COLLATERAL_VAULT_SEED, series.toBuffer()], programId);
}

export function deriveSettlementVaultPda(
  series: PublicKey,
  programId: PublicKey = PROB_OPTION_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([SETTLEMENT_VAULT_SEED, series.toBuffer()], programId);
}

export function deriveSeriesPdas(
  pmAmmMarket: PublicKey,
  side: OptionSideCode,
  strikeBps: number,
  optionExpiryTs: number | bigint,
  programId: PublicKey = PROB_OPTION_PROGRAM_ID,
): SeriesPdas {
  const [series, seriesBump] = deriveOptionSeriesPda(
    pmAmmMarket,
    side,
    strikeBps,
    optionExpiryTs,
    programId,
  );
  const [positionMint] = derivePositionMintPda(series, programId);
  const [collateralVault] = deriveCollateralVaultPda(series, programId);
  const [settlementVault] = deriveSettlementVaultPda(series, programId);
  return {
    series,
    seriesBump,
    positionMint,
    collateralVault,
    settlementVault,
  };
}

export function derivePmAmmYesMintPda(
  pmAmmMarket: PublicKey,
  pmAmmProgramId: PublicKey = PM_AMM_PROGRAM_ID,
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [PM_AMM_YES_MINT_SEED, pmAmmMarket.toBuffer()],
    pmAmmProgramId,
  )[0];
}

export function derivePmAmmNoMintPda(
  pmAmmMarket: PublicKey,
  pmAmmProgramId: PublicKey = PM_AMM_PROGRAM_ID,
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [PM_AMM_NO_MINT_SEED, pmAmmMarket.toBuffer()],
    pmAmmProgramId,
  )[0];
}

/** Exact integer `floor(a * b / denom)` matching on-chain Rust `math::floor_mul_div`. */
export function floorMulDiv(a: bigint, b: bigint, denom: bigint): bigint {
  if (denom <= 0n) throw new RangeError("denom must be positive");
  return (a * b) / denom;
}

/** Exact integer `ceil(a * b / denom)` matching on-chain Rust `math::ceil_mul_div`. */
export function ceilMulDiv(a: bigint, b: bigint, denom: bigint): bigint {
  if (denom <= 0n) throw new RangeError("denom must be positive");
  if (a === 0n || b === 0n) return 0n;
  return (a * b + denom - 1n) / denom;
}

/** Initial collateral required for posting an ask (6-dp raw units). */
export function requiredCollateralRaw(
  side: OptionSideCode,
  qtyRaw: bigint,
  strikeBps: number,
): bigint {
  if (side === SIDE_CALL) return qtyRaw;
  return ceilMulDiv(qtyRaw, BigInt(strikeBps), BPS_DENOM);
}

/** Worst-case contractual liability enforced against `max_notional_per_tx`. */
export function worstCaseNotionalRaw(
  side: OptionSideCode,
  qtyRaw: bigint,
  strikeBps: number,
): bigint {
  return requiredCollateralRaw(side, qtyRaw, strikeBps);
}
