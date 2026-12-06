use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Mint, MintTo, Token, TokenAccount, Transfer};

use crate::constants::{DEAD_LP_SHARES, PERP_CONFIG_SEED, PERP_MARKET_SEED};
use crate::errors::ProbPerpsError;
use crate::events::{LpDeposited, LpWithdrawn};
use crate::math::{floor_mul_div, total_required_lp_reserve};
use crate::state::{PerpConfig, PerpMarket};

#[derive(Accounts)]
pub struct DepositLp<'info> {
    #[account(mut)]
    pub provider: Signer<'info>,

    #[account(
        seeds = [PERP_CONFIG_SEED],
        bump = config.bump
    )]
    pub config: Box<Account<'info, PerpConfig>>,

    #[account(mut)]
    pub perp_market: AccountLoader<'info, PerpMarket>,

    #[account(
        mut,
        address = perp_market.load()?.usdc_vault
    )]
    pub usdc_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        address = perp_market.load()?.lp_mint
    )]
    pub lp_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        token::mint = usdc_vault.mint,
        token::authority = provider
    )]
    pub provider_usdc_ata: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = lp_mint,
        token::authority = provider
    )]
    pub provider_lp_ata: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct WithdrawLp<'info> {
    #[account(mut)]
    pub provider: Signer<'info>,

    #[account(mut)]
    pub perp_market: AccountLoader<'info, PerpMarket>,

    #[account(
        mut,
        address = perp_market.load()?.usdc_vault
    )]
    pub usdc_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        address = perp_market.load()?.lp_mint
    )]
    pub lp_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        token::mint = usdc_vault.mint,
        token::authority = provider
    )]
    pub provider_usdc_ata: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = lp_mint,
        token::authority = provider
    )]
    pub provider_lp_ata: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_deposit_lp(ctx: Context<DepositLp>, usdc_amount: u64) -> Result<()> {
    require!(!ctx.accounts.config.paused, ProbPerpsError::ProtocolPaused);
    require!(usdc_amount > 0, ProbPerpsError::ZeroAmount);

    let (shares_to_mint, pm_amm_key, market_bump, lp_equity_after) = {
        let mut market = ctx.accounts.perp_market.load_mut()?;
        require!(!market.is_cutoff_settled(), ProbPerpsError::MarketExpiredOrResolved);

        let shares = if market.total_lp_shares == 0 || market.lp_equity_usdc == 0 {
            require!(usdc_amount > DEAD_LP_SHARES, ProbPerpsError::ZeroAmount);
            market.total_lp_shares = usdc_amount;
            usdc_amount
                .checked_sub(DEAD_LP_SHARES)
                .ok_or(ProbPerpsError::MathOverflow)?
        } else {
            let s = floor_mul_div(usdc_amount, market.total_lp_shares, market.lp_equity_usdc)?;
            require!(s > 0, ProbPerpsError::ZeroAmount);
            market.total_lp_shares = market
                .total_lp_shares
                .checked_add(s)
                .ok_or(ProbPerpsError::MathOverflow)?;
            s
        };

        market.lp_equity_usdc = market
            .lp_equity_usdc
            .checked_add(usdc_amount)
            .ok_or(ProbPerpsError::MathOverflow)?;

        (shares, market.pm_amm_market, market.bump, market.lp_equity_usdc)
    };

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.provider_usdc_ata.to_account_info(),
                to: ctx.accounts.usdc_vault.to_account_info(),
                authority: ctx.accounts.provider.to_account_info(),
            },
        ),
        usdc_amount,
    )?;

    let signer_seeds: &[&[&[u8]]] = &[&[PERP_MARKET_SEED, pm_amm_key.as_ref(), &[market_bump]]];
    token::mint_to(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            MintTo {
                mint: ctx.accounts.lp_mint.to_account_info(),
                to: ctx.accounts.provider_lp_ata.to_account_info(),
                authority: ctx.accounts.perp_market.to_account_info(),
            },
            signer_seeds,
        ),
        shares_to_mint,
    )?;

    emit!(LpDeposited {
        perp_market: ctx.accounts.perp_market.key(),
        provider: ctx.accounts.provider.key(),
        usdc_amount,
        shares_minted: shares_to_mint,
        lp_equity_after,
    });
    Ok(())
}

/// Unpausable LP withdrawal of unreserved USDC liquidity (`lp_equity - reserved_pool_usdc`).
pub fn handle_withdraw_lp(ctx: Context<WithdrawLp>, shares_to_burn: u64) -> Result<()> {
    require!(shares_to_burn > 0, ProbPerpsError::ZeroAmount);

    let (usdc_out, pm_amm_key, market_bump, lp_equity_after) = {
        let mut market = ctx.accounts.perp_market.load_mut()?;
        require!(
            market.total_lp_shares > 0 && shares_to_burn <= market.total_lp_shares,
            ProbPerpsError::ZeroAmount
        );

        let usdc_out = floor_mul_div(shares_to_burn, market.lp_equity_usdc, market.total_lp_shares)?;
        require!(usdc_out > 0, ProbPerpsError::ZeroAmount);

        let new_equity = market
            .lp_equity_usdc
            .checked_sub(usdc_out)
            .ok_or(ProbPerpsError::MathOverflow)?;
        let required_reserve = total_required_lp_reserve(
            market.sum_long_max_profit,
            market.sum_short_max_profit,
            market.accrued_funding_reserve_usdc,
        )?;
        require!(
            new_equity >= required_reserve,
            ProbPerpsError::WithdrawalExceedsFreeLiquidity
        );

        market.lp_equity_usdc = new_equity;
        market.total_lp_shares = market
            .total_lp_shares
            .checked_sub(shares_to_burn)
            .ok_or(ProbPerpsError::MathOverflow)?;

        (usdc_out, market.pm_amm_market, market.bump, new_equity)
    };

    token::burn(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Burn {
                mint: ctx.accounts.lp_mint.to_account_info(),
                from: ctx.accounts.provider_lp_ata.to_account_info(),
                authority: ctx.accounts.provider.to_account_info(),
            },
        ),
        shares_to_burn,
    )?;

    let signer_seeds: &[&[&[u8]]] = &[&[PERP_MARKET_SEED, pm_amm_key.as_ref(), &[market_bump]]];
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.usdc_vault.to_account_info(),
                to: ctx.accounts.provider_usdc_ata.to_account_info(),
                authority: ctx.accounts.perp_market.to_account_info(),
            },
            signer_seeds,
        ),
        usdc_out,
    )?;

    emit!(LpWithdrawn {
        perp_market: ctx.accounts.perp_market.key(),
        provider: ctx.accounts.provider.key(),
        shares_burned: shares_to_burn,
        usdc_returned: usdc_out,
        lp_equity_after,
    });
    Ok(())
}
