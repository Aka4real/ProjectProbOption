use anchor_lang::prelude::*;

pub const PERP_POSITION_ACCOUNT_SPACE: usize = 8 + 32 + 32 + 8 + 8 + 2 + 8 + 16 + 8 + 1 + 1;

/// Per-trader, per-market, per-side isolated-margin Event Perp position PDA.
/// Seeds: `[b"perp_position", perp_market, trader, &[side]]`.
#[account]
pub struct PerpPosition {
    pub trader: Pubkey,
    pub perp_market: Pubkey,
    /// Open binary contracts (6-dp, 1_000_000 = 1 contract with $1.00 face value).
    pub qty: u64,
    /// Isolated USDC margin posted in `usdc_vault` (6-dp).
    pub margin_usdc: u64,
    /// Weighted-average entry probability price in basis points [100..9900].
    pub entry_price_bps: u16,
    /// Pre-reserved maximum possible profit in USDC for this position:
    /// - Long:  ceil(qty * (10_000 - entry_price_bps) / 10_000)
    /// - Short: ceil(qty * entry_price_bps / 10_000)
    pub max_profit_usdc: u64,
    /// Cumulative funding accumulator snapshot at last entry/adjustment (FUNDING_SCALE = 1e12).
    pub entry_cum_funding: i128,
    pub opened_ts: i64,
    /// 0 = Long YES, 1 = Short YES.
    pub side: u8,
    pub bump: u8,
}
