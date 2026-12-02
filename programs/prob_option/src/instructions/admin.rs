use anchor_lang::prelude::*;

use crate::constants::{CONFIG_SEED, MAX_FEE_BPS};
use crate::errors::ProbOptionError;
use crate::events::{ProtocolInitialized, ProtocolUpdated};
use crate::state::ProtocolConfig;

#[derive(Accounts)]
pub struct InitializeProtocol<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    /// CHECK: Any pubkey receiving protocol buyer fees and post-expiry vault rounding dust.
    pub fee_recipient: UncheckedAccount<'info>,

    #[account(
        init,
        payer = admin,
        space = ProtocolConfig::SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, ProtocolConfig>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateProtocol<'info> {
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = admin @ ProbOptionError::Unauthorized
    )]
    pub config: Account<'info, ProtocolConfig>,
}

pub fn handle_initialize_protocol(
    ctx: Context<InitializeProtocol>,
    buyer_fee_bps: u16,
    max_notional_per_tx: u64,
    max_oi_per_series: u64,
) -> Result<()> {
    require!(buyer_fee_bps <= MAX_FEE_BPS, ProbOptionError::FeeTooHigh);

    let config = &mut ctx.accounts.config;
    config.admin = ctx.accounts.admin.key();
    config.fee_recipient = ctx.accounts.fee_recipient.key();
    config.buyer_fee_bps = buyer_fee_bps;
    config.max_notional_per_tx = max_notional_per_tx;
    config.max_oi_per_series = max_oi_per_series;
    config.paused = false;
    config.bump = ctx.bumps.config;

    emit!(ProtocolInitialized {
        admin: config.admin,
        fee_recipient: config.fee_recipient,
        buyer_fee_bps: config.buyer_fee_bps,
        max_notional_per_tx: config.max_notional_per_tx,
        max_oi_per_series: config.max_oi_per_series,
    });

    Ok(())
}

pub fn handle_update_protocol(
    ctx: Context<UpdateProtocol>,
    fee_recipient: Option<Pubkey>,
    buyer_fee_bps: Option<u16>,
    max_notional_per_tx: Option<u64>,
    max_oi_per_series: Option<u64>,
    paused: Option<bool>,
) -> Result<()> {
    let config = &mut ctx.accounts.config;

    if let Some(recipient) = fee_recipient {
        config.fee_recipient = recipient;
    }
    if let Some(fee) = buyer_fee_bps {
        require!(fee <= MAX_FEE_BPS, ProbOptionError::FeeTooHigh);
        config.buyer_fee_bps = fee;
    }
    if let Some(notional_cap) = max_notional_per_tx {
        config.max_notional_per_tx = notional_cap;
    }
    if let Some(oi_cap) = max_oi_per_series {
        config.max_oi_per_series = oi_cap;
    }
    if let Some(is_paused) = paused {
        config.paused = is_paused;
    }

    emit!(ProtocolUpdated {
        admin: config.admin,
        fee_recipient: config.fee_recipient,
        buyer_fee_bps: config.buyer_fee_bps,
        max_notional_per_tx: config.max_notional_per_tx,
        max_oi_per_series: config.max_oi_per_series,
        paused: config.paused,
    });

    Ok(())
}
