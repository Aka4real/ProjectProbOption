use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::{
    BPS_DENOM, FUNDING_SCALE, MAX_LIQ_BOUNTY_USDC, PERP_CONFIG_SEED, PERP_MARKET_SEED,
    PERP_POSITION_SEED, PM_AMM_PROGRAM_ID, PRICE_SCALE, SIDE_LONG, Z_SCALE,
};
use crate::errors::ProbPerpsError;
use crate::events::{FundingCranked, PositionLiquidatedOrSettled};
use crate::math::{
    ceil_mul_div, compute_funding_owed_usdc, compute_gaussian_mark, compute_pnl_usdc,
    maintenance_margin_usdc, parse_pm_amm_snapshot, total_required_lp_reserve, update_z_twap,
};
use crate::state::{PerpConfig, PerpMarket, PerpPosition};

pub struct SyncedMarketQuotes {
    pub spot_mark_bps: u16,
    pub twap_mark_bps: u16,
    pub hourly_funding_bps: i16,
}

/// Core shared funding, TWAP index, and cutoff-lock engine called by crank, open, close,
/// and liquidate_or_settle. Strictly preserves `lp_equity >= total_required_lp_reserve`.
pub fn sync_market_and_funding(
    market: &mut PerpMarket,
    pm_amm_account: &AccountInfo,
    now: i64,
) -> Result<SyncedMarketQuotes> {
    require_keys_eq!(
        *pm_amm_account.owner,
        PM_AMM_PROGRAM_ID,
        ProbPerpsError::InvalidPmAmmMarket
    );
    require_keys_eq!(
        pm_amm_account.key(),
        market.pm_amm_market,
        ProbPerpsError::InvalidPmAmmMarket
    );

    if market.is_cutoff_settled() {
        return Ok(SyncedMarketQuotes {
            spot_mark_bps: market.settled_final_bps,
            twap_mark_bps: market.settled_final_bps,
            hourly_funding_bps: 0,
        });
    }

    let data = pm_amm_account.try_borrow_data()?;
    let snap = parse_pm_amm_snapshot(&data)?;
    drop(data);

    // 1. Advance manipulation-resistant Gaussian TWAP index
    let dt_twap = now.saturating_sub(market.last_twap_ts);
    if dt_twap > 0 {
        market.index_z_twap = update_z_twap(
            market.index_z_twap,
            snap.z_spot,
            dt_twap,
            market.twap_window_secs,
        );
        market.last_twap_ts = now;
    }
    market.index_price_bps = crate::math::norm_cdf_bps(market.index_z_twap);

    // 2. Compute Gaussian-score TWAP mark and live spot mark (for adverse-selection guards)
    let (_twap_mark_z, twap_mark_bps, z_basis) = compute_gaussian_mark(
        market.index_z_twap,
        market.long_oi,
        market.short_oi,
        market.lp_equity_usdc,
        market.skew_k_z_scaled,
    );
    let (_spot_mark_z, spot_mark_bps, _) = compute_gaussian_mark(
        snap.z_spot,
        market.long_oi,
        market.short_oi,
        market.lp_equity_usdc,
        market.skew_k_z_scaled,
    );
    market.mark_price_bps = twap_mark_bps;

    // 3. Clamped Gaussian-score funding accrual (bounded by free LP reserve for 100% solvency)
    let max_f = market.max_funding_bps_hr as i128;
    let raw_f_bps = ((z_basis as i128) * (market.funding_k_bps_hr as i128)) / (Z_SCALE as i128);
    let hourly_funding_bps = raw_f_bps.clamp(-max_f, max_f) as i16;

    let effective_now = now.min(market.resolution_cutoff_ts);
    let dt_fund = effective_now.saturating_sub(market.last_funding_ts);
    if dt_fund > 0 && hourly_funding_bps != 0 {
        // delta_per_contract_scaled = PRICE_SCALE * |f_bps| * dt * FUNDING_SCALE / (10_000 * 3600)
        // Stored in units where `qty * delta / (FUNDING_SCALE * PRICE_SCALE)` = micro-USDC.
        let abs_bps = hourly_funding_bps.unsigned_abs() as u128;
        let step_per_unit_scaled: u128 = ((PRICE_SCALE as u128)
            .saturating_mul(abs_bps)
            .saturating_mul(dt_fund as u128)
            .saturating_mul(FUNDING_SCALE as u128))
            / ((BPS_DENOM as u128) * 3_600u128);

        if step_per_unit_scaled > 0 {
            let step_i128 = step_per_unit_scaled as i128;
            if hourly_funding_bps > 0 {
                // Longs pay; Shorts receive (capped by free LP funding reserve so vault stays 100% solvent)
                let new_long = market
                    .cum_funding_long()
                    .checked_add(step_i128)
                    .ok_or(ProbPerpsError::MathOverflow)?;
                market.set_cum_funding_long(new_long);

                if market.short_oi > 0 {
                    let denom = (FUNDING_SCALE as u128) * (PRICE_SCALE as u128);
                    let needed_credit = ((market.short_oi as u128)
                        .saturating_mul(step_per_unit_scaled)
                        .saturating_add(denom - 1))
                        / denom;
                    let base_reserve = total_required_lp_reserve(
                        market.sum_long_max_profit,
                        market.sum_short_max_profit,
                        market.accrued_funding_reserve_usdc,
                    )?;
                    let free_lp = market.lp_equity_usdc.saturating_sub(base_reserve) as u128;
                    if needed_credit <= free_lp && needed_credit <= u64::MAX as u128 {
                        let new_short = market
                            .cum_funding_short()
                            .checked_sub(step_i128)
                            .ok_or(ProbPerpsError::MathOverflow)?;
                        market.set_cum_funding_short(new_short);
                        market.accrued_funding_reserve_usdc = market
                            .accrued_funding_reserve_usdc
                            .checked_add(needed_credit as u64)
                            .ok_or(ProbPerpsError::MathOverflow)?;
                    }
                }
            } else {
                // Shorts pay; Longs receive (capped by free LP funding reserve)
                let new_short = market
                    .cum_funding_short()
                    .checked_add(step_i128)
                    .ok_or(ProbPerpsError::MathOverflow)?;
                market.set_cum_funding_short(new_short);

                if market.long_oi > 0 {
                    let denom = (FUNDING_SCALE as u128) * (PRICE_SCALE as u128);
                    let needed_credit = ((market.long_oi as u128)
                        .saturating_mul(step_per_unit_scaled)
                        .saturating_add(denom - 1))
                        / denom;
                    let base_reserve = total_required_lp_reserve(
                        market.sum_long_max_profit,
                        market.sum_short_max_profit,
                        market.accrued_funding_reserve_usdc,
                    )?;
                    let free_lp = market.lp_equity_usdc.saturating_sub(base_reserve) as u128;
                    if needed_credit <= free_lp && needed_credit <= u64::MAX as u128 {
                        let new_long = market
                            .cum_funding_long()
                            .checked_sub(step_i128)
                            .ok_or(ProbPerpsError::MathOverflow)?;
                        market.set_cum_funding_long(new_long);
                        market.accrued_funding_reserve_usdc = market
                            .accrued_funding_reserve_usdc
                            .checked_add(needed_credit as u64)
                            .ok_or(ProbPerpsError::MathOverflow)?;
                    }
                }
            }
        }
        market.last_funding_ts = effective_now;
    } else if dt_fund > 0 {
        market.last_funding_ts = effective_now;
    }

    // 4. Lock final settlement price if underlying resolved OR pre-resolution cutoff reached
    if snap.resolved {
        market.settled_final_bps = snap.spot_price_bps;
        market.index_price_bps = snap.spot_price_bps;
        market.mark_price_bps = snap.spot_price_bps;
        return Ok(SyncedMarketQuotes {
            spot_mark_bps: snap.spot_price_bps,
            twap_mark_bps: snap.spot_price_bps,
            hourly_funding_bps: 0,
        });
    }
    if now >= market.resolution_cutoff_ts {
        market.settled_final_bps = market.index_price_bps;
        market.mark_price_bps = market.index_price_bps;
        return Ok(SyncedMarketQuotes {
            spot_mark_bps: market.index_price_bps,
            twap_mark_bps: market.index_price_bps,
            hourly_funding_bps: 0,
        });
    }

    Ok(SyncedMarketQuotes {
        spot_mark_bps,
        twap_mark_bps,
        hourly_funding_bps,
    })
}

#[derive(Accounts)]
pub struct CrankFunding<'info> {
    #[account(mut)]
    pub perp_market: AccountLoader<'info, PerpMarket>,

    /// CHECK: Verified in sync_market_and_funding against perp_market.pm_amm_market & PM_AMM_PROGRAM_ID.
    pub pm_amm_market: UncheckedAccount<'info>,
}

/// Unpausable, permissionless funding & cutoff crank.
pub fn handle_crank_funding(ctx: Context<CrankFunding>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let mut market = ctx.accounts.perp_market.load_mut()?;
    let quotes = sync_market_and_funding(&mut market, &ctx.accounts.pm_amm_market.to_account_info(), now)?;

    emit!(FundingCranked {
        perp_market: ctx.accounts.perp_market.key(),
        index_price_bps: market.index_price_bps,
        mark_price_bps: market.mark_price_bps,
        index_z_twap: market.index_z_twap,
        hourly_funding_bps: quotes.hourly_funding_bps,
        long_oi: market.long_oi,
        short_oi: market.short_oi,
        settled_final_bps: market.settled_final_bps,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct LiquidateOrSettle<'info> {
    #[account(mut)]
    pub keeper: Signer<'info>,

    #[account(
        seeds = [PERP_CONFIG_SEED],
        bump = config.bump
    )]
    pub config: Box<Account<'info, PerpConfig>>,

    #[account(mut)]
    pub perp_market: AccountLoader<'info, PerpMarket>,

    /// CHECK: Verified in sync_market_and_funding against perp_market.pm_amm_market.
    pub pm_amm_market: UncheckedAccount<'info>,

    #[account(
        mut,
        address = perp_market.load()?.usdc_vault
    )]
    pub usdc_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        close = rent_recipient,
        seeds = [
            PERP_POSITION_SEED,
            perp_market.key().as_ref(),
            position.trader.as_ref(),
            &[position.side]
        ],
        bump = position.bump,
        constraint = position.perp_market == perp_market.key() @ ProbPerpsError::PositionMismatch
    )]
    pub position: Box<Account<'info, PerpPosition>>,

    /// CHECK: Must equal `position.trader` so cutoff settlements credit the trader directly.
    #[account(mut, address = position.trader @ ProbPerpsError::PositionMismatch)]
    pub rent_recipient: UncheckedAccount<'info>,

    #[account(
        mut,
        token::mint = usdc_vault.mint,
        token::authority = position.trader
    )]
    pub trader_usdc_ata: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = usdc_vault.mint,
        token::authority = keeper
    )]
    pub keeper_usdc_ata: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

/// Unpausable, permissionless liquidation & pre-resolution cutoff settlement crank.
pub fn handle_liquidate_or_settle(ctx: Context<LiquidateOrSettle>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let pos = &ctx.accounts.position;
    require!(pos.qty > 0, ProbPerpsError::ZeroAmount);

    let (
        is_cutoff,
        exit_bps,
        trader_payout,
        keeper_bounty,
        pm_amm_key,
        market_bump,
    ) = {
        let mut market = ctx.accounts.perp_market.load_mut()?;
        let quotes = sync_market_and_funding(&mut market, &ctx.accounts.pm_amm_market.to_account_info(), now)?;
        let is_cutoff = market.is_cutoff_settled();
        // Liquidations strictly use manipulation-resistant TWAP mark (never 1-block flash wick)
        let exit_bps = if is_cutoff {
            market.settled_final_bps
        } else {
            quotes.twap_mark_bps
        };

        let cum_fund = if pos.side == SIDE_LONG {
            market.cum_funding_long()
        } else {
            market.cum_funding_short()
        };
        let pnl_i64 = compute_pnl_usdc(pos.side, pos.qty, pos.entry_price_bps, exit_bps)?;
        let fund_owed = compute_funding_owed_usdc(pos.qty, cum_fund, pos.entry_cum_funding)?;
        let funding_credit_cap = if fund_owed < 0 {
            ((-fund_owed) as u64).min(market.accrued_funding_reserve_usdc)
        } else {
            0
        };

        let raw_equity = (pos.margin_usdc as i128) + (pnl_i64 as i128) - (fund_owed as i128);
        let max_legal_payout = pos
            .margin_usdc
            .checked_add(pos.max_profit_usdc)
            .and_then(|v| v.checked_add(funding_credit_cap))
            .ok_or(ProbPerpsError::MathOverflow)?;
        let equity_u64 = raw_equity.clamp(0, max_legal_payout as i128) as u64;

        let (trader_payout, keeper_bounty) = if is_cutoff {
            // Penalty-free pre-resolution cutoff settlement!
            (equity_u64, 0u64)
        } else {
            // Active liquidation: must be <= maintenance margin (5% of 1x notional)
            let maint = maintenance_margin_usdc(pos.side, pos.qty, pos.entry_price_bps)?;
            require!(raw_equity <= maint as i128, ProbPerpsError::PositionNotLiquidatable);
            let bounty = ceil_mul_div(
                equity_u64,
                ctx.accounts.config.liq_bounty_bps as u64,
                BPS_DENOM,
            )?
            .min(MAX_LIQ_BOUNTY_USDC)
            .min(equity_u64);
            // Remaining underwater equity flows to LP vault as jump-protection buffer
            (0u64, bounty)
        };

        let total_out = trader_payout
            .checked_add(keeper_bounty)
            .ok_or(ProbPerpsError::MathOverflow)?;

        // Update side OI, margin, and reserved max profit
        if pos.side == SIDE_LONG {
            market.long_oi = market.long_oi.saturating_sub(pos.qty);
            market.sum_long_margin = market.sum_long_margin.saturating_sub(pos.margin_usdc);
            market.sum_long_max_profit = market.sum_long_max_profit.saturating_sub(pos.max_profit_usdc);
        } else {
            market.short_oi = market.short_oi.saturating_sub(pos.qty);
            market.sum_short_margin = market.sum_short_margin.saturating_sub(pos.margin_usdc);
            market.sum_short_max_profit = market.sum_short_max_profit.saturating_sub(pos.max_profit_usdc);
        }
        if funding_credit_cap > 0 {
            market.accrued_funding_reserve_usdc =
                market.accrued_funding_reserve_usdc.saturating_sub(funding_credit_cap);
        }

        // Exact vault conservation: usdc_vault = sum_long_margin + sum_short_margin + lp_equity
        if total_out >= pos.margin_usdc {
            let pool_loss = total_out - pos.margin_usdc;
            market.lp_equity_usdc = market
                .lp_equity_usdc
                .checked_sub(pool_loss)
                .ok_or(ProbPerpsError::MathOverflow)?;
        } else {
            let pool_gain = pos.margin_usdc - total_out;
            market.lp_equity_usdc = market
                .lp_equity_usdc
                .checked_add(pool_gain)
                .ok_or(ProbPerpsError::MathOverflow)?;
        }

        (
            is_cutoff,
            exit_bps,
            trader_payout,
            keeper_bounty,
            market.pm_amm_market,
            market.bump,
        )
    };

    let signer_seeds: &[&[&[u8]]] = &[&[PERP_MARKET_SEED, pm_amm_key.as_ref(), &[market_bump]]];

    if trader_payout > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.usdc_vault.to_account_info(),
                    to: ctx.accounts.trader_usdc_ata.to_account_info(),
                    authority: ctx.accounts.perp_market.to_account_info(),
                },
                signer_seeds,
            ),
            trader_payout,
        )?;
    }

    if keeper_bounty > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.usdc_vault.to_account_info(),
                    to: ctx.accounts.keeper_usdc_ata.to_account_info(),
                    authority: ctx.accounts.perp_market.to_account_info(),
                },
                signer_seeds,
            ),
            keeper_bounty,
        )?;
    }

    emit!(PositionLiquidatedOrSettled {
        perp_market: ctx.accounts.perp_market.key(),
        trader: ctx.accounts.position.trader,
        keeper: ctx.accounts.keeper.key(),
        side: ctx.accounts.position.side,
        is_cutoff_settlement: is_cutoff,
        qty: ctx.accounts.position.qty,
        exit_price_bps: exit_bps,
        trader_payout_usdc: trader_payout,
        keeper_bounty_usdc: keeper_bounty,
    });
    Ok(())
}
