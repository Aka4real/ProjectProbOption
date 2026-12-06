use anchor_lang::prelude::*;

pub mod constants;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod math;
pub mod state;

use instructions::*;

#[cfg(feature = "mainnet")]
declare_id!("6Th6AdL8k5tYSwtwJiRXB7EZD11A9ddZk4tE4s75UKhU");
#[cfg(not(feature = "mainnet"))]
declare_id!("8PyY684WKrUJnx4mztLt1a8PVvP23TyoCk9sbfrm65qQ");

#[program]
pub mod prob_option {
    use super::*;

    pub fn initialize_protocol(
        ctx: Context<InitializeProtocol>,
        buyer_fee_bps: u16,
        max_notional_per_tx: u64,
        max_oi_per_series: u64,
    ) -> Result<()> {
        instructions::admin::handle_initialize_protocol(
            ctx,
            buyer_fee_bps,
            max_notional_per_tx,
            max_oi_per_series,
        )
    }

    pub fn update_protocol(
        ctx: Context<UpdateProtocol>,
        fee_recipient: Option<Pubkey>,
        buyer_fee_bps: Option<u16>,
        max_notional_per_tx: Option<u64>,
        max_oi_per_series: Option<u64>,
        paused: Option<bool>,
    ) -> Result<()> {
        instructions::admin::handle_update_protocol(
            ctx,
            fee_recipient,
            buyer_fee_bps,
            max_notional_per_tx,
            max_oi_per_series,
            paused,
        )
    }

    pub fn create_series(
        ctx: Context<CreateSeries>,
        side: u8,
        strike_bps: u16,
        option_expiry_ts: i64,
    ) -> Result<()> {
        instructions::series::handle_create_series(ctx, side, strike_bps, option_expiry_ts)
    }

    pub fn close_series(ctx: Context<CloseSeries>) -> Result<()> {
        instructions::series::handle_close_series(ctx)
    }

    pub fn post_ask(ctx: Context<PostAsk>, qty: u64, price_per_unit: u64) -> Result<()> {
        instructions::orderbook::handle_post_ask(ctx, qty, price_per_unit)
    }

    pub fn cancel_ask(ctx: Context<CancelAsk>, slot_id: u64) -> Result<()> {
        instructions::orderbook::handle_cancel_ask(ctx, slot_id)
    }

    pub fn buy_option<'info>(
        ctx: Context<'info, BuyOption<'info>>,
        qty: u64,
        max_price_per_unit: u64,
    ) -> Result<()> {
        instructions::orderbook::handle_buy_option(ctx, qty, max_price_per_unit)
    }

    pub fn exercise_physical(ctx: Context<ExercisePhysical>, qty: u64) -> Result<()> {
        instructions::settlement::handle_exercise_physical(ctx, qty)
    }

    pub fn settle_writer(ctx: Context<SettleWriter>) -> Result<()> {
        instructions::settlement::handle_settle_writer(ctx)
    }
}
