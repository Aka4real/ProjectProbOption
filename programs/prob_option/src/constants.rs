use anchor_lang::prelude::*;

/// Spark $PREDICT pm-AMM Program ID (same on Devnet & Mainnet-beta).
pub const PM_AMM_PROGRAM_ID: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");

/// Anchor account discriminator for `pm_amm::Market` (`sha256("account:Market")[..8]`).
pub const PM_AMM_MARKET_DISCRIMINATOR: [u8; 8] = [219, 190, 213, 55, 0, 227, 198, 154];

/// Minimum serialized byte length of a `pm_amm::Market` account required to read
/// `collateral_mint`, `yes_mint`, `end_ts`, `resolved`, and `winning_side`.
/// Full current on-chain Market account length is 443 bytes.
pub const PM_AMM_MARKET_MIN_LEN: usize = 315;
pub const PM_AMM_COLLATERAL_MINT_OFFSET: usize = 48;
pub const PM_AMM_YES_MINT_OFFSET: usize = 80;
pub const PM_AMM_END_TS_OFFSET: usize = 184;
pub const PM_AMM_RESOLVED_OFFSET: usize = 312;
pub const PM_AMM_WINNING_SIDE_OFFSET: usize = 313;

/// Precision scale for pro-rata assignment product accumulator (1e12).
pub const ASSIGNMENT_SCALE: u64 = 1_000_000_000_000;

/// Basis points denominator (100% = 10,000 bps).
pub const BPS_DENOM: u64 = 10_000;

/// Micro-unit scale for 6-decimal SPL tokens ($1.00 = 1,000,000 raw units).
pub const PRICE_SCALE: u64 = 1_000_000;

/// Hard protocol cap on buyer fee (200 bps = 2.00%).
pub const MAX_FEE_BPS: u16 = 200;

/// Allowed strike bounds in basis points [1%, 99%].
pub const MIN_STRIKE_BPS: u16 = 100;
pub const MAX_STRIKE_BPS: u16 = 9_900;

/// Required SPL Token decimals for YES, USDC quote, and option position mints.
pub const REQUIRED_DECIMALS: u8 = 6;

/// Fixed zero-copy orderbook and writer ledger capacities.
pub const MAX_ASKS: usize = 32;
pub const MAX_WRITERS: usize = 32;
pub const MAX_FILLS_PER_BUY: usize = 8;

/// Option side discriminants stored in `OptionSeries.side`.
pub const SIDE_CALL: u8 = 0;
pub const SIDE_PUT: u8 = 1;

/// PDA seeds.
pub const CONFIG_SEED: &[u8] = b"protocol_config";
pub const SERIES_SEED: &[u8] = b"option_series";
pub const POSITION_MINT_SEED: &[u8] = b"position_mint";
pub const COLLATERAL_VAULT_SEED: &[u8] = b"collateral_vault";
pub const SETTLEMENT_VAULT_SEED: &[u8] = b"settlement_vault";
pub const PM_AMM_YES_MINT_SEED: &[u8] = b"yes_mint";
