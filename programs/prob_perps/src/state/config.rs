use anchor_lang::prelude::*;

pub const PERP_CONFIG_ACCOUNT_SPACE: usize = 8 + 32 + 32 + 2 + 2 + 8 + 1 + 1;

/// Global protocol configuration for ProbPerps.
/// Admin can ONLY toggle non-blocking `paused` and update caps/fees — ZERO admin withdrawal ix exists.
#[account]
pub struct PerpConfig {
    pub admin: Pubkey,
    pub fee_recipient: Pubkey,
    pub taker_fee_bps: u16,
    pub liq_bounty_bps: u16,
    /// Worst-case binary face-value notional cap per open tx ($25 = 25_000_000 on Mainnet; 0 = uncapped Devnet).
    pub max_notional_per_tx: u64,
    /// Blocks ONLY create_perp_market, deposit_lp, and open_position; NEVER blocks exits or withdrawals.
    pub paused: bool,
    pub bump: u8,
}
