use anchor_lang::prelude::*;

pub mod constants;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod math;
pub mod state;

use instructions::*;

declare_id!("6paXWo4nqNMYYfQC8v7nZ9h2coE6voAsLvQxXyybuLHj");

#[program]
pub mod prob_perps {
    use super::*;

    pub fn initialize_perp_config(
        ctx: Context<InitializePerpConfig>,
        taker_fee_bps: u16,
        liq_bounty_bps: u16,
        max_notional_per_tx: u64,
    ) -> Result<()> {
        instructions::admin::handle_initialize_perp_config(
            ctx,
            taker_fee_bps,
            liq_bounty_bps,
            max_notional_per_tx,
        )
    }

    pub fn update_perp_config(
        ctx: Context<UpdatePerpConfig>,
        fee_recipient: Option<Pubkey>,
        taker_fee_bps: Option<u16>,
        liq_bounty_bps: Option<u16>,
        max_notional_per_tx: Option<u64>,
        paused: Option<bool>,
    ) -> Result<()> {
        instructions::admin::handle_update_perp_config(
            ctx,
            fee_recipient,
            taker_fee_bps,
            liq_bounty_bps,
            max_notional_per_tx,
            paused,
        )
    }

    pub fn create_perp_market(
        ctx: Context<CreatePerpMarket>,
        base_max_leverage_bps: Option<u32>,
        cutoff_secs: Option<i64>,
        ramp_secs: Option<i64>,
    ) -> Result<()> {
        instructions::market::handle_create_perp_market(
            ctx,
            base_max_leverage_bps,
            cutoff_secs,
            ramp_secs,
        )
    }

    pub fn deposit_lp(ctx: Context<DepositLp>, usdc_amount: u64) -> Result<()> {
        instructions::lp::handle_deposit_lp(ctx, usdc_amount)
    }

    pub fn withdraw_lp(ctx: Context<WithdrawLp>, shares_to_burn: u64) -> Result<()> {
        instructions::lp::handle_withdraw_lp(ctx, shares_to_burn)
    }

    pub fn crank_funding(ctx: Context<CrankFunding>) -> Result<()> {
        instructions::lifecycle::handle_crank_funding(ctx)
    }

    pub fn open_position(
        ctx: Context<OpenPosition>,
        side: u8,
        qty: u64,
        margin_usdc: u64,
        limit_price_bps: u16,
    ) -> Result<()> {
        instructions::trade::handle_open_position(ctx, side, qty, margin_usdc, limit_price_bps)
    }

    pub fn add_margin(ctx: Context<AddMargin>, amount_usdc: u64) -> Result<()> {
        instructions::trade::handle_add_margin(ctx, amount_usdc)
    }

    pub fn close_position(
        ctx: Context<ClosePosition>,
        qty_to_close: u64,
        limit_price_bps: u16,
    ) -> Result<()> {
        instructions::trade::handle_close_position(ctx, qty_to_close, limit_price_bps)
    }

    pub fn liquidate_or_settle(ctx: Context<LiquidateOrSettle>) -> Result<()> {
        instructions::lifecycle::handle_liquidate_or_settle(ctx)
    }
}
