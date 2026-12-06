use anchor_lang::prelude::*;

use crate::constants::{MAX_LIQ_BOUNTY_BPS, MAX_TAKER_FEE_BPS, PERP_CONFIG_SEED};
use crate::errors::ProbPerpsError;
use crate::events::PerpConfigUpdated;
use crate::state::{PerpConfig, PERP_CONFIG_ACCOUNT_SPACE};

#[derive(Accounts)]
pub struct InitializePerpConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    /// CHECK: Any pubkey receiving direct taker fees (no vault custody).
    pub fee_recipient: UncheckedAccount<'info>,

    #[account(
        init,
        payer = admin,
        space = PERP_CONFIG_ACCOUNT_SPACE,
        seeds = [PERP_CONFIG_SEED],
        bump
    )]
    pub config: Box<Account<'info, PerpConfig>>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdatePerpConfig<'info> {
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [PERP_CONFIG_SEED],
        bump = config.bump,
        has_one = admin @ ProbPerpsError::Unauthorized
    )]
    pub config: Box<Account<'info, PerpConfig>>,
}

pub fn handle_initialize_perp_config(
    ctx: Context<InitializePerpConfig>,
    taker_fee_bps: u16,
    liq_bounty_bps: u16,
    max_notional_per_tx: u64,
) -> Result<()> {
    require!(taker_fee_bps <= MAX_TAKER_FEE_BPS, ProbPerpsError::FeeTooHigh);
    require!(liq_bounty_bps <= MAX_LIQ_BOUNTY_BPS, ProbPerpsError::FeeTooHigh);

    let cfg = &mut ctx.accounts.config;
    cfg.admin = ctx.accounts.admin.key();
    cfg.fee_recipient = ctx.accounts.fee_recipient.key();
    cfg.taker_fee_bps = taker_fee_bps;
    cfg.liq_bounty_bps = liq_bounty_bps;
    cfg.max_notional_per_tx = max_notional_per_tx;
    cfg.paused = false;
    cfg.bump = ctx.bumps.config;

    emit!(PerpConfigUpdated {
        admin: cfg.admin,
        fee_recipient: cfg.fee_recipient,
        taker_fee_bps: cfg.taker_fee_bps,
        liq_bounty_bps: cfg.liq_bounty_bps,
        max_notional_per_tx: cfg.max_notional_per_tx,
        paused: cfg.paused,
    });
    Ok(())
}

pub fn handle_update_perp_config(
    ctx: Context<UpdatePerpConfig>,
    fee_recipient: Option<Pubkey>,
    taker_fee_bps: Option<u16>,
    liq_bounty_bps: Option<u16>,
    max_notional_per_tx: Option<u64>,
    paused: Option<bool>,
) -> Result<()> {
    let cfg = &mut ctx.accounts.config;
    if let Some(fr) = fee_recipient {
        cfg.fee_recipient = fr;
    }
    if let Some(fee) = taker_fee_bps {
        require!(fee <= MAX_TAKER_FEE_BPS, ProbPerpsError::FeeTooHigh);
        cfg.taker_fee_bps = fee;
    }
    if let Some(bounty) = liq_bounty_bps {
        require!(bounty <= MAX_LIQ_BOUNTY_BPS, ProbPerpsError::FeeTooHigh);
        cfg.liq_bounty_bps = bounty;
    }
    if let Some(cap) = max_notional_per_tx {
        cfg.max_notional_per_tx = cap;
    }
    if let Some(p) = paused {
        cfg.paused = p;
    }

    emit!(PerpConfigUpdated {
        admin: cfg.admin,
        fee_recipient: cfg.fee_recipient,
        taker_fee_bps: cfg.taker_fee_bps,
        liq_bounty_bps: cfg.liq_bounty_bps,
        max_notional_per_tx: cfg.max_notional_per_tx,
        paused: cfg.paused,
    });
    Ok(())
}
