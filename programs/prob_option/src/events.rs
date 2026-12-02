use anchor_lang::prelude::*;

#[event]
pub struct ProtocolInitialized {
    pub admin: Pubkey,
    pub fee_recipient: Pubkey,
    pub buyer_fee_bps: u16,
    pub max_notional_per_tx: u64,
    pub max_oi_per_series: u64,
}

#[event]
pub struct ProtocolUpdated {
    pub admin: Pubkey,
    pub fee_recipient: Pubkey,
    pub buyer_fee_bps: u16,
    pub max_notional_per_tx: u64,
    pub max_oi_per_series: u64,
    pub paused: bool,
}

#[event]
pub struct SeriesCreated {
    pub series: Pubkey,
    pub pm_amm_market: Pubkey,
    pub yes_mint: Pubkey,
    pub quote_mint: Pubkey,
    pub position_mint: Pubkey,
    pub collateral_vault: Pubkey,
    pub settlement_vault: Pubkey,
    pub side: u8,
    pub strike_bps: u16,
    pub option_expiry_ts: i64,
    pub event_expiry_ts: i64,
}

#[event]
pub struct AskPosted {
    pub series: Pubkey,
    pub maker: Pubkey,
    pub slot_id: u64,
    pub qty: u64,
    pub price_per_unit: u64,
    pub locked_collateral: u64,
}

#[event]
pub struct AskCancelled {
    pub series: Pubkey,
    pub maker: Pubkey,
    pub slot_id: u64,
    pub refunded_collateral: u64,
}

#[event]
pub struct OptionBought {
    pub series: Pubkey,
    pub buyer: Pubkey,
    pub filled_qty: u64,
    pub total_premium: u64,
    pub fee_usdc: u64,
    pub open_interest: u64,
}

#[event]
pub struct OptionExercised {
    pub series: Pubkey,
    pub exerciser: Pubkey,
    pub qty: u64,
    pub open_interest: u64,
    pub assignment_product: u64,
    pub assignment_epoch: u32,
}

#[event]
pub struct WriterSettled {
    pub series: Pubkey,
    pub writer: Pubkey,
    pub unassigned_contracts: u64,
    pub assigned_contracts: u64,
    pub collateral_returned: u64,
    pub settlement_paid: u64,
}

#[event]
pub struct SeriesClosed {
    pub series: Pubkey,
    pub closer: Pubkey,
    pub swept_collateral_dust: u64,
    pub swept_settlement_dust: u64,
}
