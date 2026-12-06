use anchor_lang::prelude::*;

/// Spark $PREDICT pm-AMM Program ID (identical on Devnet & Mainnet-beta).
pub const PM_AMM_PROGRAM_ID: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");

/// Anchor account discriminator for `pm_amm::Market` (`sha256("account:Market")[..8]`).
pub const PM_AMM_MARKET_DISCRIMINATOR: [u8; 8] = [219, 190, 213, 55, 0, 227, 198, 154];

/// Verified byte offsets inside Spark `pm_amm::Market` (total on-chain length >= 429 bytes).
pub const PM_AMM_MARKET_MIN_LEN: usize = 315;
pub const PM_AMM_COLLATERAL_MINT_OFFSET: usize = 48;
pub const PM_AMM_YES_MINT_OFFSET: usize = 80;
pub const PM_AMM_END_TS_OFFSET: usize = 184;
pub const PM_AMM_L_ZERO_OFFSET: usize = 192;
pub const PM_AMM_RESERVE_YES_OFFSET: usize = 208;
pub const PM_AMM_RESERVE_NO_OFFSET: usize = 224;
pub const PM_AMM_LAST_ACCRUAL_TS_OFFSET: usize = 240;
pub const PM_AMM_RESOLVED_OFFSET: usize = 312;
pub const PM_AMM_WINNING_SIDE_OFFSET: usize = 313;

/// Precision constants.
pub const BPS_DENOM: u64 = 10_000;
pub const PRICE_SCALE: u64 = 1_000_000; // 6-dp SPL USDC ($1.00 = 1_000_000)
pub const Z_SCALE: i64 = 1_000_000; // 1.0 sigma = 1_000_000
pub const Z_CLAMP: i64 = 4_000_000; // +/- 4.0 sigma clamp
pub const FUNDING_SCALE: i128 = 1_000_000_000_000; // 1e12 per-contract funding accumulator scale

/// Risk & parameter hard bounds.
pub const REQUIRED_DECIMALS: u8 = 6;
pub const MAX_TAKER_FEE_BPS: u16 = 100; // <= 1.00%
pub const MAX_LIQ_BOUNTY_BPS: u16 = 500; // <= 5.00% of remaining margin (capped at $2 USDC)
pub const MAX_LIQ_BOUNTY_USDC: u64 = 2_000_000; // $2.00 hard liquidator bounty cap
pub const MAX_BASE_LEVERAGE_BPS: u32 = 50_000; // 5.00x max base leverage
pub const MIN_BASE_LEVERAGE_BPS: u32 = 10_000; // 1.00x min leverage
pub const MAINT_MARGIN_BPS: u64 = 500; // 5.00% of 1x unlevered cost
pub const MIN_PRICE_BPS: u16 = 100; // 1¢ lower clamp pre-resolution
pub const MAX_PRICE_BPS: u16 = 9_900; // 99¢ upper clamp pre-resolution
pub const SETTLED_ACTIVE_SENTINEL: u16 = u16::MAX;

/// Default resolution-aware parameters.
pub const DEFAULT_CUTOFF_SECS: i64 = 7_200; // 2h pre-resolution reduce-only & auto-settle cutoff
pub const DEFAULT_RAMP_SECS: i64 = 172_800; // 48h leverage compression ramp
pub const DEFAULT_SKEW_K_Z_SCALED: u32 = 350_000; // 0.35 sigma max skew shift
pub const DEFAULT_FUNDING_K_BPS_HR: u16 = 15; // 15 bps/hr per 1 sigma z-basis
pub const DEFAULT_MAX_FUNDING_BPS_HR: u16 = 25; // +/- 25 bps/hr hard funding clamp
pub const DEFAULT_TWAP_WINDOW_SECS: u16 = 60; // 60s EMA TWAP smoothing
pub const MAX_SINGLE_Z_JUMP: i64 = 1_500_000; // 1.5 sigma max per-crank jump for TWAP manipulation guard
pub const DEAD_LP_SHARES: u64 = 1_000; // First-depositor share inflation protection

/// Side codes.
pub const SIDE_LONG: u8 = 0;
pub const SIDE_SHORT: u8 = 1;

/// PDA seeds.
pub const PERP_CONFIG_SEED: &[u8] = b"perp_config";
pub const PERP_MARKET_SEED: &[u8] = b"perp_market";
pub const PERP_VAULT_SEED: &[u8] = b"perp_vault";
pub const PERP_LP_MINT_SEED: &[u8] = b"perp_lp_mint";
pub const PERP_POSITION_SEED: &[u8] = b"perp_position";
pub const PM_AMM_YES_MINT_SEED: &[u8] = b"yes_mint";
