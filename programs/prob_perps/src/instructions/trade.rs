use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::{
    BPS_DENOM, MIN_BASE_LEVERAGE_BPS, PERP_CONFIG_SEED, PERP_MARKET_SEED, PERP_POSITION_SEED,
    SIDE_LONG, SIDE_SHORT,
};
use crate::errors::ProbPerpsError;
use crate::events::{MarginAdded, PositionClosed, PositionOpened};
use crate::instructions::lifecycle::sync_market_and_funding;
use crate::math::{
    ceil_mul_div, compute_funding_owed_usdc, compute_jump_risk_fee_usdc, compute_max_leverage_bps,
    compute_pnl_usdc, floor_mul_div, max_profit_usdc, total_required_lp_reserve,
    unlevered_cost_usdc,
};
use crate::state::{PerpConfig, PerpMarket, PerpPosition, PERP_POSITION_ACCOUNT_SPACE};

#[derive(Accounts)]
#[instruction(side: u8)]
pub struct OpenPosition<'info> {
    #[account(mut)]
    pub trader: Signer<'info>,

    #[account(
        seeds = [PERP_CONFIG_SEED],
        bump = config.bump
    )]
    pub config: Box<Account<'info, PerpConfig>>,

    #[account(mut)]
    pub perp_market: AccountLoader<'info, PerpMarket>,

    /// CHECK: Verified inside sync_market_and_funding.
    pub pm_amm_market: UncheckedAccount<'info>,

    #[account(
        mut,
        address = perp_market.load()?.usdc_vault
    )]
    pub usdc_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = trader,
        space = PERP_POSITION_ACCOUNT_SPACE,
        seeds = [
            PERP_POSITION_SEED,
            perp_market.key().as_ref(),
            trader.key().as_ref(),
            &[side]
        ],
        bump
    )]
    pub position: Box<Account<'info, PerpPosition>>,

    #[account(
        mut,
        token::mint = usdc_vault.mint,
        token::authority = trader
    )]
    pub trader_usdc_ata: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = usdc_vault.mint,
        token::authority = config.fee_recipient
    )]
    pub fee_recipient_ata: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_open_position(
    ctx: Context<OpenPosition>,
    side: u8,
    qty: u64,
    margin_usdc: u64,
    limit_price_bps: u16,
) -> Result<()> {
    require!(!ctx.accounts.config.paused, ProbPerpsError::ProtocolPaused);
    require!(
        side == SIDE_LONG || side == SIDE_SHORT,
        ProbPerpsError::InvalidSide
    );
    require!(qty > 0 && margin_usdc > 0, ProbPerpsError::ZeroAmount);
    if ctx.accounts.config.max_notional_per_tx > 0 {
        require!(
            qty <= ctx.accounts.config.max_notional_per_tx,
            ProbPerpsError::NotionalCapExceeded
        );
    }

    let now = Clock::get()?.unix_timestamp;
    let (entry_bps, taker_fee, jump_fee, total_qty, total_margin) = {
        let mut market = ctx.accounts.perp_market.load_mut()?;
        let quotes = sync_market_and_funding(&mut market, &ctx.accounts.pm_amm_market.to_account_info(), now)?;
        require!(
            !market.is_cutoff_settled() && now < market.resolution_cutoff_ts,
            ProbPerpsError::MarketExpiredOrResolved
        );

        // Adverse-selection guard: Long opens at max(twap_mark, spot_mark); Short at min(twap_mark, spot_mark)
        let entry_bps = if side == SIDE_LONG {
            quotes.twap_mark_bps.max(quotes.spot_mark_bps)
        } else {
            quotes.twap_mark_bps.min(quotes.spot_mark_bps)
        };

        if side == SIDE_LONG {
            require!(entry_bps <= limit_price_bps, ProbPerpsError::SlippageExceeded);
        } else {
            require!(entry_bps >= limit_price_bps, ProbPerpsError::SlippageExceeded);
        }

        // Dynamic resolution-aware max leverage check L_max(P, tau)
        let secs_to_cutoff = market.resolution_cutoff_ts.saturating_sub(now);
        let max_lev_bps = compute_max_leverage_bps(
            entry_bps,
            secs_to_cutoff,
            market.ramp_secs,
            market.base_max_leverage_bps,
        );
        let cost_1x = unlevered_cost_usdc(side, qty, entry_bps)?;
        require!(cost_1x > 0, ProbPerpsError::ZeroAmount);

        // effective_lev_bps = ceil(cost_1x * 10_000 / margin_usdc), floored at 10_000 (1.00x)
        let eff_lev_u64 = ceil_mul_div(cost_1x, BPS_DENOM, margin_usdc)?;
        let eff_lev_bps = u32::try_from(eff_lev_u64)
            .map_err(|_| error!(ProbPerpsError::LeverageTooHigh))?
            .max(MIN_BASE_LEVERAGE_BPS);
        require!(eff_lev_bps <= max_lev_bps, ProbPerpsError::LeverageTooHigh);

        let taker_fee = ceil_mul_div(
            cost_1x,
            ctx.accounts.config.taker_fee_bps as u64,
            BPS_DENOM,
        )?;
        let jump_fee = compute_jump_risk_fee_usdc(side, qty, entry_bps, eff_lev_bps)?;

        let cum_fund = if side == SIDE_LONG {
            market.cum_funding_long()
        } else {
            market.cum_funding_short()
        };

        let pos = &mut ctx.accounts.position;
        if pos.qty == 0 {
            pos.trader = ctx.accounts.trader.key();
            pos.perp_market = ctx.accounts.perp_market.key();
            pos.qty = qty;
            pos.margin_usdc = margin_usdc;
            pos.entry_price_bps = entry_bps;
            pos.max_profit_usdc = max_profit_usdc(side, qty, entry_bps)?;
            pos.entry_cum_funding = cum_fund;
            pos.opened_ts = now;
            pos.side = side;
            pos.bump = ctx.bumps.position;

            if side == SIDE_LONG {
                market.long_oi = market.long_oi.checked_add(qty).ok_or(ProbPerpsError::MathOverflow)?;
                market.sum_long_margin = market.sum_long_margin.checked_add(margin_usdc).ok_or(ProbPerpsError::MathOverflow)?;
                market.sum_long_max_profit = market.sum_long_max_profit.checked_add(pos.max_profit_usdc).ok_or(ProbPerpsError::MathOverflow)?;
            } else {
                market.short_oi = market.short_oi.checked_add(qty).ok_or(ProbPerpsError::MathOverflow)?;
                market.sum_short_margin = market.sum_short_margin.checked_add(margin_usdc).ok_or(ProbPerpsError::MathOverflow)?;
                market.sum_short_max_profit = market.sum_short_max_profit.checked_add(pos.max_profit_usdc).ok_or(ProbPerpsError::MathOverflow)?;
            }
        } else {
            // Adding to an existing position: settle accrued funding on old qty cleanly into margin/LP first
            require_keys_eq!(pos.trader, ctx.accounts.trader.key(), ProbPerpsError::PositionMismatch);
            require_keys_eq!(pos.perp_market, ctx.accounts.perp_market.key(), ProbPerpsError::PositionMismatch);

            let old_fund_owed = compute_funding_owed_usdc(pos.qty, cum_fund, pos.entry_cum_funding)?;
            if old_fund_owed > 0 {
                let paid = (old_fund_owed as u64).min(pos.margin_usdc);
                pos.margin_usdc -= paid;
                if side == SIDE_LONG {
                    market.sum_long_margin = market.sum_long_margin.saturating_sub(paid);
                } else {
                    market.sum_short_margin = market.sum_short_margin.saturating_sub(paid);
                }
                market.lp_equity_usdc = market.lp_equity_usdc.checked_add(paid).ok_or(ProbPerpsError::MathOverflow)?;
            } else if old_fund_owed < 0 {
                let credit = ((-old_fund_owed) as u64)
                    .min(market.accrued_funding_reserve_usdc)
                    .min(market.lp_equity_usdc);
                pos.margin_usdc = pos.margin_usdc.checked_add(credit).ok_or(ProbPerpsError::MathOverflow)?;
                if side == SIDE_LONG {
                    market.sum_long_margin = market.sum_long_margin.checked_add(credit).ok_or(ProbPerpsError::MathOverflow)?;
                } else {
                    market.sum_short_margin = market.sum_short_margin.checked_add(credit).ok_or(ProbPerpsError::MathOverflow)?;
                }
                market.lp_equity_usdc = market.lp_equity_usdc.saturating_sub(credit);
                market.accrued_funding_reserve_usdc = market.accrued_funding_reserve_usdc.saturating_sub(credit);
            }

            let old_max_profit = pos.max_profit_usdc;
            let new_qty = pos.qty.checked_add(qty).ok_or(ProbPerpsError::MathOverflow)?;
            let new_margin = pos.margin_usdc.checked_add(margin_usdc).ok_or(ProbPerpsError::MathOverflow)?;

            // Weighted-average entry bps rounded conservatively against trader (floor for Long, ceil for Short)
            let weighted_num = (pos.qty as u128) * (pos.entry_price_bps as u128)
                + (qty as u128) * (entry_bps as u128);
            let new_entry_bps = if side == SIDE_LONG {
                (weighted_num / (new_qty as u128)) as u16
            } else {
                ((weighted_num + (new_qty as u128) - 1) / (new_qty as u128)) as u16
            };
            let new_max_profit = max_profit_usdc(side, new_qty, new_entry_bps)?;

            // Verify combined position still respects dynamic leverage cap
            let comb_cost_1x = unlevered_cost_usdc(side, new_qty, new_entry_bps)?;
            let comb_lev = ceil_mul_div(comb_cost_1x, BPS_DENOM, new_margin)?;
            require!(comb_lev <= max_lev_bps as u64, ProbPerpsError::LeverageTooHigh);

            pos.qty = new_qty;
            pos.margin_usdc = new_margin;
            pos.entry_price_bps = new_entry_bps;
            pos.max_profit_usdc = new_max_profit;
            pos.entry_cum_funding = cum_fund;

            if side == SIDE_LONG {
                market.long_oi = market.long_oi.checked_add(qty).ok_or(ProbPerpsError::MathOverflow)?;
                market.sum_long_margin = market.sum_long_margin.checked_add(margin_usdc).ok_or(ProbPerpsError::MathOverflow)?;
                market.sum_long_max_profit = market
                    .sum_long_max_profit
                    .saturating_sub(old_max_profit)
                    .checked_add(new_max_profit)
                    .ok_or(ProbPerpsError::MathOverflow)?;
            } else {
                market.short_oi = market.short_oi.checked_add(qty).ok_or(ProbPerpsError::MathOverflow)?;
                market.sum_short_margin = market.sum_short_margin.checked_add(margin_usdc).ok_or(ProbPerpsError::MathOverflow)?;
                market.sum_short_max_profit = market
                    .sum_short_max_profit
                    .saturating_sub(old_max_profit)
                    .checked_add(new_max_profit)
                    .ok_or(ProbPerpsError::MathOverflow)?;
            }
        }

        // Credit BVN jump-risk spread straight into pLP vault equity
        market.lp_equity_usdc = market
            .lp_equity_usdc
            .checked_add(jump_fee)
            .ok_or(ProbPerpsError::MathOverflow)?;
        market.cumulative_fees_to_lp = market
            .cumulative_fees_to_lp
            .checked_add(jump_fee)
            .ok_or(ProbPerpsError::MathOverflow)?;

        // HARD SOLVENCY INVARIANT: LP equity MUST cover 100% of path-independent max payouts + funding reserve
        let req_reserve = total_required_lp_reserve(
            market.sum_long_max_profit,
            market.sum_short_max_profit,
            market.accrued_funding_reserve_usdc,
        )?;
        require!(
            market.lp_equity_usdc >= req_reserve,
            ProbPerpsError::InsufficientLpLiquidity
        );

        (entry_bps, taker_fee, jump_fee, pos.qty, pos.margin_usdc)
    };

    // Transfer isolated margin + jump-risk spread to usdc_vault
    let vault_deposit = margin_usdc
        .checked_add(jump_fee)
        .ok_or(ProbPerpsError::MathOverflow)?;
    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.trader_usdc_ata.to_account_info(),
                to: ctx.accounts.usdc_vault.to_account_info(),
                authority: ctx.accounts.trader.to_account_info(),
            },
        ),
        vault_deposit,
    )?;

    // Route taker fee directly to fee_recipient (zero vault fee custody, zero admin withdraw ix!)
    if taker_fee > 0 {
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.trader_usdc_ata.to_account_info(),
                    to: ctx.accounts.fee_recipient_ata.to_account_info(),
                    authority: ctx.accounts.trader.to_account_info(),
                },
            ),
            taker_fee,
        )?;
    }

    emit!(PositionOpened {
        perp_market: ctx.accounts.perp_market.key(),
        trader: ctx.accounts.trader.key(),
        side,
        qty_added: qty,
        margin_added: margin_usdc,
        entry_price_bps: entry_bps,
        taker_fee_usdc: taker_fee,
        jump_risk_fee_usdc: jump_fee,
        total_qty,
        total_margin,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct AddMargin<'info> {
    #[account(mut)]
    pub trader: Signer<'info>,

    #[account(mut)]
    pub perp_market: AccountLoader<'info, PerpMarket>,

    #[account(
        mut,
        address = perp_market.load()?.usdc_vault
    )]
    pub usdc_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        seeds = [
            PERP_POSITION_SEED,
            perp_market.key().as_ref(),
            trader.key().as_ref(),
            &[position.side]
        ],
        bump = position.bump,
        constraint = position.trader == trader.key() @ ProbPerpsError::Unauthorized,
        constraint = position.perp_market == perp_market.key() @ ProbPerpsError::PositionMismatch
    )]
    pub position: Box<Account<'info, PerpPosition>>,

    #[account(
        mut,
        token::mint = usdc_vault.mint,
        token::authority = trader
    )]
    pub trader_usdc_ata: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

/// Unpausable margin top-up lowering a position's liquidation probability.
pub fn handle_add_margin(ctx: Context<AddMargin>, amount_usdc: u64) -> Result<()> {
    require!(amount_usdc > 0, ProbPerpsError::ZeroAmount);
    require!(ctx.accounts.position.qty > 0, ProbPerpsError::ZeroAmount);

    let (side, new_margin) = {
        let mut market = ctx.accounts.perp_market.load_mut()?;
        let pos = &mut ctx.accounts.position;
        pos.margin_usdc = pos
            .margin_usdc
            .checked_add(amount_usdc)
            .ok_or(ProbPerpsError::MathOverflow)?;
        if pos.side == SIDE_LONG {
            market.sum_long_margin = market
                .sum_long_margin
                .checked_add(amount_usdc)
                .ok_or(ProbPerpsError::MathOverflow)?;
        } else {
            market.sum_short_margin = market
                .sum_short_margin
                .checked_add(amount_usdc)
                .ok_or(ProbPerpsError::MathOverflow)?;
        }
        (pos.side, pos.margin_usdc)
    };

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.trader_usdc_ata.to_account_info(),
                to: ctx.accounts.usdc_vault.to_account_info(),
                authority: ctx.accounts.trader.to_account_info(),
            },
        ),
        amount_usdc,
    )?;

    emit!(MarginAdded {
        perp_market: ctx.accounts.perp_market.key(),
        trader: ctx.accounts.trader.key(),
        side,
        margin_added: amount_usdc,
        new_margin,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct ClosePosition<'info> {
    #[account(mut)]
    pub trader: Signer<'info>,

    #[account(mut)]
    pub perp_market: AccountLoader<'info, PerpMarket>,

    /// CHECK: Verified inside sync_market_and_funding.
    pub pm_amm_market: UncheckedAccount<'info>,

    #[account(
        mut,
        address = perp_market.load()?.usdc_vault
    )]
    pub usdc_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        seeds = [
            PERP_POSITION_SEED,
            perp_market.key().as_ref(),
            trader.key().as_ref(),
            &[position.side]
        ],
        bump = position.bump,
        constraint = position.trader == trader.key() @ ProbPerpsError::Unauthorized,
        constraint = position.perp_market == perp_market.key() @ ProbPerpsError::PositionMismatch
    )]
    pub position: Box<Account<'info, PerpPosition>>,

    #[account(
        mut,
        token::mint = usdc_vault.mint,
        token::authority = trader
    )]
    pub trader_usdc_ata: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

/// Unpausable partial or full position close at live mark (or locked cutoff settlement price).
pub fn handle_close_position(
    ctx: Context<ClosePosition>,
    qty_to_close: u64,
    limit_price_bps: u16,
) -> Result<()> {
    let pos_qty = ctx.accounts.position.qty;
    require!(qty_to_close > 0 && qty_to_close <= pos_qty, ProbPerpsError::InvalidCloseQty);

    let now = Clock::get()?.unix_timestamp;
    let is_full_close = qty_to_close == pos_qty;

    let (
        side,
        exit_bps,
        pnl_i64,
        fund_owed,
        payout,
        pm_amm_key,
        market_bump,
    ) = {
        let mut market = ctx.accounts.perp_market.load_mut()?;
        let quotes = sync_market_and_funding(&mut market, &ctx.accounts.pm_amm_market.to_account_info(), now)?;
        let pos = &mut ctx.accounts.position;

        // Adverse-selection guard on active exit; exact locked price if post-cutoff
        let exit_bps = if market.is_cutoff_settled() {
            market.settled_final_bps
        } else if pos.side == SIDE_LONG {
            quotes.twap_mark_bps.min(quotes.spot_mark_bps)
        } else {
            quotes.twap_mark_bps.max(quotes.spot_mark_bps)
        };

        if !market.is_cutoff_settled() {
            if pos.side == SIDE_LONG {
                require!(exit_bps >= limit_price_bps, ProbPerpsError::SlippageExceeded);
            } else {
                require!(exit_bps <= limit_price_bps, ProbPerpsError::SlippageExceeded);
            }
        }

        let margin_slice = if is_full_close {
            pos.margin_usdc
        } else {
            floor_mul_div(pos.margin_usdc, qty_to_close, pos.qty)?
        };
        let rem_qty = pos.qty - qty_to_close;
        let rem_max_profit = if is_full_close {
            0
        } else {
            max_profit_usdc(pos.side, rem_qty, pos.entry_price_bps)?
        };
        let slice_max_profit = pos.max_profit_usdc.saturating_sub(rem_max_profit);

        let cum_fund = if pos.side == SIDE_LONG {
            market.cum_funding_long()
        } else {
            market.cum_funding_short()
        };
        let pnl_i64 = compute_pnl_usdc(pos.side, qty_to_close, pos.entry_price_bps, exit_bps)?;
        let fund_owed = compute_funding_owed_usdc(qty_to_close, cum_fund, pos.entry_cum_funding)?;
        let funding_credit_cap = if fund_owed < 0 {
            ((-fund_owed) as u64).min(market.accrued_funding_reserve_usdc)
        } else {
            0
        };

        let raw_equity = (margin_slice as i128) + (pnl_i64 as i128) - (fund_owed as i128);
        let max_legal_payout = margin_slice
            .checked_add(slice_max_profit)
            .and_then(|v| v.checked_add(funding_credit_cap))
            .ok_or(ProbPerpsError::MathOverflow)?;
        let payout = raw_equity.clamp(0, max_legal_payout as i128) as u64;

        // Update position & market ledgers
        let side = pos.side;
        pos.qty = rem_qty;
        pos.margin_usdc = pos.margin_usdc.saturating_sub(margin_slice);
        pos.max_profit_usdc = rem_max_profit;

        if side == SIDE_LONG {
            market.long_oi = market.long_oi.saturating_sub(qty_to_close);
            market.sum_long_margin = market.sum_long_margin.saturating_sub(margin_slice);
            market.sum_long_max_profit = market.sum_long_max_profit.saturating_sub(slice_max_profit);
        } else {
            market.short_oi = market.short_oi.saturating_sub(qty_to_close);
            market.sum_short_margin = market.sum_short_margin.saturating_sub(margin_slice);
            market.sum_short_max_profit = market.sum_short_max_profit.saturating_sub(slice_max_profit);
        }
        if funding_credit_cap > 0 {
            market.accrued_funding_reserve_usdc =
                market.accrued_funding_reserve_usdc.saturating_sub(funding_credit_cap);
        }

        // Exact vault conservation: usdc_vault = sum_long_margin + sum_short_margin + lp_equity
        if payout >= margin_slice {
            let pool_loss = payout - margin_slice;
            market.lp_equity_usdc = market
                .lp_equity_usdc
                .checked_sub(pool_loss)
                .ok_or(ProbPerpsError::MathOverflow)?;
        } else {
            let pool_gain = margin_slice - payout;
            market.lp_equity_usdc = market
                .lp_equity_usdc
                .checked_add(pool_gain)
                .ok_or(ProbPerpsError::MathOverflow)?;
        }

        (
            side,
            exit_bps,
            pnl_i64,
            fund_owed,
            payout,
            market.pm_amm_market,
            market.bump,
        )
    };

    if payout > 0 {
        let signer_seeds: &[&[&[u8]]] = &[&[PERP_MARKET_SEED, pm_amm_key.as_ref(), &[market_bump]]];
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
            payout,
        )?;
    }

    // Reclaim SOL rent cleanly back to trader on full close
    if is_full_close {
        let pos_info = ctx.accounts.position.to_account_info();
        let trader_info = ctx.accounts.trader.to_account_info();
        let lamports = pos_info.lamports();
        **pos_info.try_borrow_mut_lamports()? = 0;
        **trader_info.try_borrow_mut_lamports()? = trader_info
            .lamports()
            .checked_add(lamports)
            .ok_or(ProbPerpsError::MathOverflow)?;
        pos_info.assign(&anchor_lang::system_program::ID);
        pos_info.resize(0)?;
    }

    emit!(PositionClosed {
        perp_market: ctx.accounts.perp_market.key(),
        trader: ctx.accounts.trader.key(),
        side,
        qty_closed: qty_to_close,
        exit_price_bps: exit_bps,
        realized_pnl_usdc: pnl_i64,
        funding_settled_usdc: fund_owed,
        payout_usdc: payout,
    });
    Ok(())
}
