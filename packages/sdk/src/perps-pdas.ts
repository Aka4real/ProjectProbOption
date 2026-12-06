import { PublicKey } from "@solana/web3.js";

/** Companion Zero-Copy Event Perpetuals Program ID (Anchor 1.2.2). */
export const PROB_PERPS_PROGRAM_ID = new PublicKey(
  "6paXWo4nqNMYYfQC8v7nZ9h2coE6voAsLvQxXyybuLHj",
);

export const PERP_CONFIG_SEED = Buffer.from("perp_config");
export const PERP_MARKET_SEED = Buffer.from("perp_market");
export const PERP_VAULT_SEED = Buffer.from("perp_vault");
export const PERP_LP_MINT_SEED = Buffer.from("perp_lp_mint");
export const PERP_POSITION_SEED = Buffer.from("perp_position");

export const PERP_SIDE_LONG = 0 as const;
export const PERP_SIDE_SHORT = 1 as const;
export type PerpSideCode = typeof PERP_SIDE_LONG | typeof PERP_SIDE_SHORT;

export const PERP_FUNDING_SCALE = 1_000_000_000_000n; // 1e12
export const PERP_Z_SCALE = 1_000_000;
export const PERP_SETTLED_ACTIVE_SENTINEL = 65_535;

export function derivePerpConfigPda(
  programId: PublicKey = PROB_PERPS_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([PERP_CONFIG_SEED], programId);
}

export function derivePerpMarketPda(
  pmAmmMarket: PublicKey,
  programId: PublicKey = PROB_PERPS_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [PERP_MARKET_SEED, pmAmmMarket.toBuffer()],
    programId,
  );
}

export function derivePerpVaultPda(
  perpMarket: PublicKey,
  programId: PublicKey = PROB_PERPS_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [PERP_VAULT_SEED, perpMarket.toBuffer()],
    programId,
  );
}

export function derivePerpLpMintPda(
  perpMarket: PublicKey,
  programId: PublicKey = PROB_PERPS_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [PERP_LP_MINT_SEED, perpMarket.toBuffer()],
    programId,
  );
}

export function derivePerpPositionPda(
  perpMarket: PublicKey,
  trader: PublicKey,
  side: PerpSideCode,
  programId: PublicKey = PROB_PERPS_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [PERP_POSITION_SEED, perpMarket.toBuffer(), trader.toBuffer(), Buffer.from([side])],
    programId,
  );
}
