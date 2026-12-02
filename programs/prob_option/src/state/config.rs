use anchor_lang::prelude::*;

#[account]
pub struct ProtocolConfig {
    /// Can ONLY toggle non-blocking pause and update caps/fees/fee_recipient.
    /// ZERO withdrawal instruction exists in the protocol.
    pub admin: Pubkey,
    pub fee_recipient: Pubkey,
    /// Default 50 bps; hard-capped <= 200 bps (`MAX_FEE_BPS`).
    pub buyer_fee_bps: u16,
    /// Worst-case contractual liability cap per tx ($25 = 25_000_000 on Mainnet; 0 = uncapped Devnet).
    pub max_notional_per_tx: u64,
    /// Max open interest cap per series (0 = uncapped).
    pub max_oi_per_series: u64,
    /// Non-blocking pause: blocks ONLY new series/asks/buys; NEVER blocks exits, exercises, or cancels.
    pub paused: bool,
    pub bump: u8,
}

impl ProtocolConfig {
    // 8 (discriminator) + 32 + 32 + 2 + 8 + 8 + 1 + 1 = 92 bytes
    pub const SPACE: usize = 8 + 32 + 32 + 2 + 8 + 8 + 1 + 1;
}
