use anchor_lang::prelude::*;
use anchor_spl::associated_token::get_associated_token_address;
use anchor_spl::token::{self, Burn, Mint, Token, TokenAccount, Transfer};

use crate::constants::{ASSIGNMENT_SCALE, BPS_DENOM, SERIES_SEED, SIDE_CALL};
use crate::errors::ProbOptionError;
use crate::events::{OptionExercised, WriterSettled};
use crate::math::{ceil_mul_div, crystallize_writer, floor_mul_div};
use crate::state::{OptionSeries, WriterSlot};

#[derive(Accounts)]
pub struct ExercisePhysical<'info> {
    #[account(mut)]
    pub exerciser: Signer<'info>,

    #[account(mut)]
    pub option_series: AccountLoader<'info, OptionSeries>,

    #[account(mut)]
    pub position_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        token::mint = position_mint,
        token::authority = exerciser
    )]
    pub exerciser_position_ata: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::authority = exerciser
    )]
    pub exerciser_yes_ata: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::authority = exerciser
    )]
    pub exerciser_quote_ata: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub collateral_vault: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub settlement_vault: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct SettleWriter<'info> {
    /// Permissionless cranker; pays tx fees only.
    pub cranker: Signer<'info>,

    /// CHECK: Writer pubkey matched against an active WriterSlot and canonical YES/USDC ATAs.
    pub writer: UncheckedAccount<'info>,

    #[account(mut)]
    pub option_series: AccountLoader<'info, OptionSeries>,

    #[account(mut)]
    pub collateral_vault: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub settlement_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::authority = writer
    )]
    pub writer_yes_ata: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::authority = writer
    )]
    pub writer_quote_ata: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_exercise_physical(ctx: Context<ExercisePhysical>, qty: u64) -> Result<()> {
    // Unpausable by design: American-style physical settlement with zero external DeFi/oracle CPIs
    require!(qty > 0, ProbOptionError::InvalidQuantity);
    let now = Clock::get()?.unix_timestamp;

    let (
        pm_amm_market,
        side,
        strike_bps,
        option_expiry_ts,
        bump,
        new_oi,
        new_prod,
        new_epoch,
    ) = {
        let mut series = ctx.accounts.option_series.load_mut()?;
        require!(
            now <= series.option_expiry_ts,
            ProbOptionError::OptionExpired
        );
        require_keys_eq!(
            ctx.accounts.position_mint.key(),
            series.position_mint,
            ProbOptionError::InvalidVaultMint
        );
        require_keys_eq!(
            ctx.accounts.collateral_vault.key(),
            series.collateral_vault,
            ProbOptionError::InvalidVaultMint
        );
        require_keys_eq!(
            ctx.accounts.settlement_vault.key(),
            series.settlement_vault,
            ProbOptionError::InvalidVaultMint
        );
        require_keys_eq!(
            ctx.accounts.exerciser_yes_ata.mint,
            series.yes_mint,
            ProbOptionError::InvalidYesMint
        );
        require_keys_eq!(
            ctx.accounts.exerciser_quote_ata.mint,
            series.quote_mint,
            ProbOptionError::InvalidQuoteMint
        );
        require!(
            qty <= series.open_interest,
            ProbOptionError::InsufficientOpenInterest
        );

        let old_oi = series.open_interest;
        let new_oi = old_oi
            .checked_sub(qty)
            .ok_or(ProbOptionError::MathOverflow)?;
        series.open_interest = new_oi;
        series.unsettled_assigned = series
            .unsettled_assigned
            .checked_add(qty)
            .ok_or(ProbOptionError::MathOverflow)?;

        if new_oi == 0 {
            series.assignment_epoch = series
                .assignment_epoch
                .checked_add(1)
                .ok_or(ProbOptionError::MathOverflow)?;
            series.assignment_product = ASSIGNMENT_SCALE;
        } else {
            series.assignment_product =
                floor_mul_div(series.assignment_product, new_oi, old_oi)?;
        }

        (
            series.pm_amm_market,
            series.side,
            series.strike_bps,
            series.option_expiry_ts,
            series.bump,
            series.open_interest,
            series.assignment_product,
            series.assignment_epoch,
        )
    };

    // Burn option position tokens from exerciser
    token::burn(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Burn {
                mint: ctx.accounts.position_mint.to_account_info(),
                from: ctx.accounts.exerciser_position_ata.to_account_info(),
                authority: ctx.accounts.exerciser.to_account_info(),
            },
        ),
        qty,
    )?;

    let side_bytes = [side];
    let strike_bytes = strike_bps.to_le_bytes();
    let expiry_bytes = option_expiry_ts.to_le_bytes();
    let bump_bytes = [bump];
    let signer_seeds: &[&[&[u8]]] = &[&[
        SERIES_SEED,
        pm_amm_market.as_ref(),
        &side_bytes,
        &strike_bytes,
        &expiry_bytes,
        &bump_bytes,
    ]];

    if side == SIDE_CALL {
        // Call: collect ceil(qty * K) USDC into settlement_vault, release qty YES from collateral_vault
        let usdc_in = ceil_mul_div(qty, strike_bps as u64, BPS_DENOM)?;
        if usdc_in > 0 {
            token::transfer(
                CpiContext::new(
                    ctx.accounts.token_program.key(),
                    Transfer {
                        from: ctx.accounts.exerciser_quote_ata.to_account_info(),
                        to: ctx.accounts.settlement_vault.to_account_info(),
                        authority: ctx.accounts.exerciser.to_account_info(),
                    },
                ),
                usdc_in,
            )?;
        }
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.collateral_vault.to_account_info(),
                    to: ctx.accounts.exerciser_yes_ata.to_account_info(),
                    authority: ctx.accounts.option_series.to_account_info(),
                },
                signer_seeds,
            ),
            qty,
        )?;
    } else {
        // Put: collect qty YES into settlement_vault, release floor(qty * K) USDC from collateral_vault
        let usdc_out = floor_mul_div(qty, strike_bps as u64, BPS_DENOM)?;
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.exerciser_yes_ata.to_account_info(),
                    to: ctx.accounts.settlement_vault.to_account_info(),
                    authority: ctx.accounts.exerciser.to_account_info(),
                },
            ),
            qty,
        )?;
        if usdc_out > 0 {
            token::transfer(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.key(),
                    Transfer {
                        from: ctx.accounts.collateral_vault.to_account_info(),
                        to: ctx.accounts.exerciser_quote_ata.to_account_info(),
                        authority: ctx.accounts.option_series.to_account_info(),
                    },
                    signer_seeds,
                ),
                usdc_out,
            )?;
        }
    }

    emit!(OptionExercised {
        series: ctx.accounts.option_series.key(),
        exerciser: ctx.accounts.exerciser.key(),
        qty,
        open_interest: new_oi,
        assignment_product: new_prod,
        assignment_epoch: new_epoch,
    });

    Ok(())
}

pub fn handle_settle_writer(ctx: Context<SettleWriter>) -> Result<()> {
    // Permissionless crank & unpausable by design
    let now = Clock::get()?.unix_timestamp;
    let writer_key = ctx.accounts.writer.key();

    let (
        pm_amm_market,
        side,
        strike_bps,
        option_expiry_ts,
        bump,
        unassigned,
        payable_assigned,
        collat_out,
        settle_out,
    ) = {
        let mut series = ctx.accounts.option_series.load_mut()?;
        require_keys_eq!(
            ctx.accounts.collateral_vault.key(),
            series.collateral_vault,
            ProbOptionError::InvalidVaultMint
        );
        require_keys_eq!(
            ctx.accounts.settlement_vault.key(),
            series.settlement_vault,
            ProbOptionError::InvalidVaultMint
        );

        let expected_yes_ata = get_associated_token_address(&writer_key, &series.yes_mint);
        let expected_quote_ata = get_associated_token_address(&writer_key, &series.quote_mint);
        require_keys_eq!(
            ctx.accounts.writer_yes_ata.key(),
            expected_yes_ata,
            ProbOptionError::InvalidYesMint
        );
        require_keys_eq!(
            ctx.accounts.writer_quote_ata.key(),
            expected_quote_ata,
            ProbOptionError::InvalidQuoteMint
        );

        let w_idx = series
            .writers
            .iter()
            .position(|w| w.active != 0 && w.writer == writer_key)
            .ok_or(ProbOptionError::WriterNotFound)?;

        let is_expired = now > series.option_expiry_ts;
        let is_prior_epoch = series.writers[w_idx].entry_epoch < series.assignment_epoch;
        require!(
            is_expired || is_prior_epoch,
            ProbOptionError::WriterNotSettleable
        );

        let series_prod = series.assignment_product;
        let series_epoch = series.assignment_epoch;
        crystallize_writer(&mut series.writers[w_idx], series_prod, series_epoch)?;

        let unassigned = series.writers[w_idx].unassigned_contracts;
        let assigned_raw = series.writers[w_idx].assigned_contracts;
        let payable_assigned = assigned_raw.min(series.unsettled_assigned);

        series.writers[w_idx] = WriterSlot::default();
        series.unsettled_assigned = series
            .unsettled_assigned
            .checked_sub(payable_assigned)
            .ok_or(ProbOptionError::MathOverflow)?;
        if is_expired {
            series.open_interest = series.open_interest.saturating_sub(unassigned);
        }

        let side = series.side;
        let strike_bps = series.strike_bps;
        let (collat_out, settle_out) = if side == SIDE_CALL {
            (
                unassigned,
                floor_mul_div(payable_assigned, strike_bps as u64, BPS_DENOM)?,
            )
        } else {
            (
                floor_mul_div(unassigned, strike_bps as u64, BPS_DENOM)?,
                payable_assigned,
            )
        };

        (
            series.pm_amm_market,
            side,
            strike_bps,
            series.option_expiry_ts,
            series.bump,
            unassigned,
            payable_assigned,
            collat_out,
            settle_out,
        )
    };

    let side_bytes = [side];
    let strike_bytes = strike_bps.to_le_bytes();
    let expiry_bytes = option_expiry_ts.to_le_bytes();
    let bump_bytes = [bump];
    let signer_seeds: &[&[&[u8]]] = &[&[
        SERIES_SEED,
        pm_amm_market.as_ref(),
        &side_bytes,
        &strike_bytes,
        &expiry_bytes,
        &bump_bytes,
    ]];

    if side == SIDE_CALL {
        // Call: collateral_vault = YES -> writer_yes_ata, settlement_vault = USDC -> writer_quote_ata
        if collat_out > 0 {
            token::transfer(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.key(),
                    Transfer {
                        from: ctx.accounts.collateral_vault.to_account_info(),
                        to: ctx.accounts.writer_yes_ata.to_account_info(),
                        authority: ctx.accounts.option_series.to_account_info(),
                    },
                    signer_seeds,
                ),
                collat_out,
            )?;
        }
        if settle_out > 0 {
            token::transfer(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.key(),
                    Transfer {
                        from: ctx.accounts.settlement_vault.to_account_info(),
                        to: ctx.accounts.writer_quote_ata.to_account_info(),
                        authority: ctx.accounts.option_series.to_account_info(),
                    },
                    signer_seeds,
                ),
                settle_out,
            )?;
        }
    } else {
        // Put: collateral_vault = USDC -> writer_quote_ata, settlement_vault = YES -> writer_yes_ata
        if collat_out > 0 {
            token::transfer(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.key(),
                    Transfer {
                        from: ctx.accounts.collateral_vault.to_account_info(),
                        to: ctx.accounts.writer_quote_ata.to_account_info(),
                        authority: ctx.accounts.option_series.to_account_info(),
                    },
                    signer_seeds,
                ),
                collat_out,
            )?;
        }
        if settle_out > 0 {
            token::transfer(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.key(),
                    Transfer {
                        from: ctx.accounts.settlement_vault.to_account_info(),
                        to: ctx.accounts.writer_yes_ata.to_account_info(),
                        authority: ctx.accounts.option_series.to_account_info(),
                    },
                    signer_seeds,
                ),
                settle_out,
            )?;
        }
    }

    emit!(WriterSettled {
        series: ctx.accounts.option_series.key(),
        writer: writer_key,
        unassigned_contracts: unassigned,
        assigned_contracts: payable_assigned,
        collateral_returned: collat_out,
        settlement_paid: settle_out,
    });

    Ok(())
}
