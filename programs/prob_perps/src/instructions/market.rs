use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::constants::{
    DEFAULT_CUTOFF_SECS, DEFAULT_FUNDING_K_BPS_HR, DEFAULT_MAX_FUNDING_BPS_HR, DEFAULT_RAMP_SECS,
    DEFAULT_SKEW_K_Z_SCALED, DEFAULT_TWAP_WINDOW_SECS, MAX_BASE_LEVERAGE_BPS,
    MIN_BASE_LEVERAGE_BPS, PERP_CONFIG_SEED, PERP_LP_MINT_SEED, PERP_MARKET_SEED, PERP_VAULT_SEED,
    PM_AMM_COLLATERAL_MINT_OFFSET, PM_AMM_PROGRAM_ID, PM_AMM_YES_MINT_OFFSET, PM_AMM_YES_MINT_SEED,
    REQUIRED_DECIMALS, SETTLED_ACTIVE_SENTINEL,
};
use crate::errors::ProbPerpsError;
use crate::events::PerpMarketCreated;
use crate::math::parse_pm_amm_snapshot;
use crate::state::{PerpConfig, PerpMarket, PERP_MARKET_ACCOUNT_SPACE};

#[derive(Accounts)]
pub struct CreatePerpMarket<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    #[account(
        seeds = [PERP_CONFIG_SEED],
        bump = config.bump
    )]
    pub config: Box<Account<'info, PerpConfig>>,

    /// CHECK: Verified in handler for PM_AMM_PROGRAM_ID ownership, Market discriminator,
    /// yes_mint PDA, collateral_mint == quote_mint, unresolved state, and non-zero liquidity.
    pub pm_amm_market: UncheckedAccount<'info>,

    pub yes_mint: Box<Account<'info, Mint>>,
    pub quote_mint: Box<Account<'info, Mint>>,

    #[account(
        init,
        payer = payer,
        space = PERP_MARKET_ACCOUNT_SPACE,
        seeds = [PERP_MARKET_SEED, pm_amm_market.key().as_ref()],
        bump
    )]
    pub perp_market: AccountLoader<'info, PerpMarket>,

    #[account(
        init,
        payer = payer,
        token::mint = quote_mint,
        token::authority = perp_market,
        token::token_program = token_program,
        seeds = [PERP_VAULT_SEED, perp_market.key().as_ref()],
        bump
    )]
    pub usdc_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        init,
        payer = payer,
        mint::decimals = REQUIRED_DECIMALS,
        mint::authority = perp_market,
        mint::token_program = token_program,
        seeds = [PERP_LP_MINT_SEED, perp_market.key().as_ref()],
        bump
    )]
    pub lp_mint: Box<Account<'info, Mint>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Permissionless Event Perp market creation on ANY live Spark `$PREDICT` pm-AMM market.
pub fn handle_create_perp_market(
    ctx: Context<CreatePerpMarket>,
    base_max_leverage_bps: Option<u32>,
    cutoff_secs: Option<i64>,
    ramp_secs: Option<i64>,
) -> Result<()> {
    require!(!ctx.accounts.config.paused, ProbPerpsError::ProtocolPaused);
    require!(
        ctx.accounts.yes_mint.decimals == REQUIRED_DECIMALS
            && ctx.accounts.quote_mint.decimals == REQUIRED_DECIMALS,
        ProbPerpsError::InvalidMintDecimals
    );

    let pm_info = &ctx.accounts.pm_amm_market;
    require_keys_eq!(
        *pm_info.owner,
        PM_AMM_PROGRAM_ID,
        ProbPerpsError::InvalidPmAmmMarket
    );

    let data = pm_info.try_borrow_data()?;
    let snap = parse_pm_amm_snapshot(&data)?;
    require!(!snap.resolved, ProbPerpsError::MarketExpiredOrResolved);

    // Verify collateral_mint == quote_mint and yes_mint matches both Market bytes & canonical PDA
    let stored_collateral = Pubkey::new_from_array(
        data[PM_AMM_COLLATERAL_MINT_OFFSET..PM_AMM_COLLATERAL_MINT_OFFSET + 32]
            .try_into()
            .map_err(|_| ProbPerpsError::InvalidPmAmmMarket)?,
    );
    let stored_yes = Pubkey::new_from_array(
        data[PM_AMM_YES_MINT_OFFSET..PM_AMM_YES_MINT_OFFSET + 32]
            .try_into()
            .map_err(|_| ProbPerpsError::InvalidPmAmmMarket)?,
    );
    require_keys_eq!(
        stored_collateral,
        ctx.accounts.quote_mint.key(),
        ProbPerpsError::InvalidPmAmmMarket
    );
    require_keys_eq!(
        stored_yes,
        ctx.accounts.yes_mint.key(),
        ProbPerpsError::InvalidPmAmmMarket
    );
    let (expected_yes_pda, _) = Pubkey::find_program_address(
        &[PM_AMM_YES_MINT_SEED, pm_info.key().as_ref()],
        &PM_AMM_PROGRAM_ID,
    );
    require_keys_eq!(
        expected_yes_pda,
        ctx.accounts.yes_mint.key(),
        ProbPerpsError::InvalidPmAmmMarket
    );
    drop(data);

    let now = Clock::get()?.unix_timestamp;
    let cutoff = cutoff_secs.unwrap_or(DEFAULT_CUTOFF_SECS);
    let ramp = ramp_secs.unwrap_or(DEFAULT_RAMP_SECS);
    let max_lev = base_max_leverage_bps.unwrap_or(MAX_BASE_LEVERAGE_BPS);

    require!(
        (MIN_BASE_LEVERAGE_BPS..=MAX_BASE_LEVERAGE_BPS).contains(&max_lev),
        ProbPerpsError::InvalidParams
    );
    require!(cutoff >= 60 && cutoff <= 7 * 86_400, ProbPerpsError::InvalidParams);
    require!(ramp >= 60 && ramp <= 30 * 86_400, ProbPerpsError::InvalidParams);

    let resolution_cutoff_ts = snap
        .end_ts
        .checked_sub(cutoff)
        .ok_or(ProbPerpsError::MathOverflow)?;
    require!(
        resolution_cutoff_ts > now,
        ProbPerpsError::MarketExpiredOrResolved
    );

    let mut market = ctx.accounts.perp_market.load_init()?;
    market.pm_amm_market = pm_info.key();
    market.yes_mint = ctx.accounts.yes_mint.key();
    market.quote_mint = ctx.accounts.quote_mint.key();
    market.usdc_vault = ctx.accounts.usdc_vault.key();
    market.lp_mint = ctx.accounts.lp_mint.key();
    market.event_expiry_ts = snap.end_ts;
    market.resolution_cutoff_ts = resolution_cutoff_ts;
    market.ramp_secs = ramp;
    market.last_funding_ts = now;
    market.last_twap_ts = now;
    market.index_z_twap = snap.z_spot;
    market.long_oi = 0;
    market.short_oi = 0;
    market.sum_long_margin = 0;
    market.sum_short_margin = 0;
    market.sum_long_max_profit = 0;
    market.sum_short_max_profit = 0;
    market.lp_equity_usdc = 0;
    market.total_lp_shares = 0;
    market.cumulative_fees_to_lp = 0;
    market.accrued_funding_reserve_usdc = 0;
    market.set_cum_funding_long(0);
    market.set_cum_funding_short(0);
    market.base_max_leverage_bps = max_lev;
    market.skew_k_z_scaled = DEFAULT_SKEW_K_Z_SCALED;
    market.funding_k_bps_hr = DEFAULT_FUNDING_K_BPS_HR;
    market.max_funding_bps_hr = DEFAULT_MAX_FUNDING_BPS_HR;
    market.twap_window_secs = DEFAULT_TWAP_WINDOW_SECS;
    market.index_price_bps = snap.spot_price_bps;
    market.mark_price_bps = snap.spot_price_bps;
    market.settled_final_bps = SETTLED_ACTIVE_SENTINEL;
    market.bump = ctx.bumps.perp_market;

    emit!(PerpMarketCreated {
        perp_market: ctx.accounts.perp_market.key(),
        pm_amm_market: pm_info.key(),
        quote_mint: ctx.accounts.quote_mint.key(),
        lp_mint: ctx.accounts.lp_mint.key(),
        usdc_vault: ctx.accounts.usdc_vault.key(),
        event_expiry_ts: snap.end_ts,
        resolution_cutoff_ts,
        initial_price_bps: snap.spot_price_bps,
    });
    Ok(())
}
