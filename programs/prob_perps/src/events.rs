use anchor_lang::prelude::*;

#[event]
pub struct PerpConfigUpdated {
    pub admin: Pubkey,
    pub fee_recipient: Pubkey,
    pub taker_fee_bps: u16,
    pub liq_bounty_bps: u16,
    pub max_notional_per_tx: u64,
    pub paused: bool,
}

#[event]
pub struct PerpMarketCreated {
    pub perp_market: Pubkey,
    pub pm_amm_market: Pubkey,
    pub quote_mint: Pubkey,
    pub lp_mint: Pubkey,
    pub usdc_vault: Pubkey,
    pub event_expiry_ts: i64,
    pub resolution_cutoff_ts: i64,
    pub initial_price_bps: u16,
}

#[event]
pub struct LpDeposited {
    pub perp_market: Pubkey,
    pub provider: Pubkey,
    pub usdc_amount: u64,
    pub shares_minted: u64,
    pub lp_equity_after: u64,
}

#[event]
pub struct LpWithdrawn {
    pub perp_market: Pubkey,
    pub provider: Pubkey,
    pub shares_burned: u64,
    pub usdc_returned: u64,
    pub lp_equity_after: u64,
}

#[event]
pub struct FundingCranked {
    pub perp_market: Pubkey,
    pub index_price_bps: u16,
    pub mark_price_bps: u16,
    pub index_z_twap: i64,
    pub hourly_funding_bps: i16,
    pub long_oi: u64,
    pub short_oi: u64,
    pub settled_final_bps: u16,
}

#[event]
pub struct PositionOpened {
    pub perp_market: Pubkey,
    pub trader: Pubkey,
    pub side: u8,
    pub qty_added: u64,
    pub margin_added: u64,
    pub entry_price_bps: u16,
    pub taker_fee_usdc: u64,
    pub jump_risk_fee_usdc: u64,
    pub total_qty: u64,
    pub total_margin: u64,
}

#[event]
pub struct MarginAdded {
    pub perp_market: Pubkey,
    pub trader: Pubkey,
    pub side: u8,
    pub margin_added: u64,
    pub new_margin: u64,
}

#[event]
pub struct PositionClosed {
    pub perp_market: Pubkey,
    pub trader: Pubkey,
    pub side: u8,
    pub qty_closed: u64,
    pub exit_price_bps: u16,
    pub realized_pnl_usdc: i64,
    pub funding_settled_usdc: i64,
    pub payout_usdc: u64,
}

#[event]
pub struct PositionLiquidatedOrSettled {
    pub perp_market: Pubkey,
    pub trader: Pubkey,
    pub keeper: Pubkey,
    pub side: u8,
    pub is_cutoff_settlement: bool,
    pub qty: u64,
    pub exit_price_bps: u16,
    pub trader_payout_usdc: u64,
    pub keeper_bounty_usdc: u64,
}
