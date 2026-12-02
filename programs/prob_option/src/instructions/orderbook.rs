use anchor_lang::prelude::*;
use anchor_spl::associated_token::get_associated_token_address;
use anchor_spl::token::{self, Mint, MintTo, Token, TokenAccount, Transfer};

use crate::constants::{
    BPS_DENOM, CONFIG_SEED, MAX_ASKS, MAX_FILLS_PER_BUY, MAX_WRITERS, PRICE_SCALE, SERIES_SEED,
};
use crate::errors::ProbOptionError;
use crate::events::{AskCancelled, AskPosted, OptionBought};
use crate::math::{
    ceil_mul_div, crystallize_writer, max_payout_per_unit, partial_fill_locked_collateral,
    required_collateral, worst_case_notional,
};
use crate::state::{AskSlot, OptionSeries, ProtocolConfig};

#[derive(Accounts)]
pub struct PostAsk<'info> {
    #[account(mut)]
    pub maker: Signer<'info>,

    #[account(
        seeds = [CONFIG_SEED],
        bump = config.bump
    )]
    pub config: Box<Account<'info, ProtocolConfig>>,

    #[account(mut)]
    pub option_series: AccountLoader<'info, OptionSeries>,

    #[account(
        mut,
        token::authority = maker
    )]
    pub maker_collateral_ata: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub collateral_vault: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct CancelAsk<'info> {
    #[account(mut)]
    pub maker: Signer<'info>,

    #[account(mut)]
    pub option_series: AccountLoader<'info, OptionSeries>,

    #[account(
        mut,
        token::authority = maker
    )]
    pub maker_collateral_ata: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub collateral_vault: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct BuyOption<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,

    #[account(
        seeds = [CONFIG_SEED],
        bump = config.bump
    )]
    pub config: Box<Account<'info, ProtocolConfig>>,

    #[account(mut)]
    pub option_series: AccountLoader<'info, OptionSeries>,

    #[account(mut)]
    pub position_mint: Box<Account<'info, Mint>>,

    #[account(
        mut,
        token::authority = buyer
    )]
    pub buyer_quote_ata: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = position_mint,
        token::authority = buyer
    )]
    pub buyer_position_ata: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::authority = config.fee_recipient
    )]
    pub fee_recipient_quote_ata: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_post_ask(ctx: Context<PostAsk>, qty: u64, price_per_unit: u64) -> Result<()> {
    require!(!ctx.accounts.config.paused, ProbOptionError::ProtocolPaused);
    require!(qty > 0, ProbOptionError::InvalidQuantity);

    let now = Clock::get()?.unix_timestamp;
    let maker_key = ctx.accounts.maker.key();

    let (slot_id, locked_collateral) = {
        let mut series = ctx.accounts.option_series.load_mut()?;
        require!(
            now <= series.option_expiry_ts,
            ProbOptionError::OptionExpired
        );
        require_keys_eq!(
            ctx.accounts.collateral_vault.key(),
            series.collateral_vault,
            ProbOptionError::InvalidVaultMint
        );
        require_keys_eq!(
            ctx.accounts.maker_collateral_ata.mint,
            ctx.accounts.collateral_vault.mint,
            ProbOptionError::InvalidVaultMint
        );

        let max_payout = max_payout_per_unit(series.side, series.strike_bps)?;
        require!(
            price_per_unit > 0 && price_per_unit < max_payout,
            ProbOptionError::InvalidPrice
        );

        let locked = required_collateral(series.side, qty, series.strike_bps)?;
        let slot_id = series.next_slot_id;
        series.next_slot_id = slot_id
            .checked_add(1)
            .ok_or(ProbOptionError::MathOverflow)?;

        let free_idx = series
            .asks
            .iter()
            .position(|a| a.active == 0)
            .ok_or(ProbOptionError::AskBookFull)?;

        series.asks[free_idx] = AskSlot {
            maker: maker_key,
            price_per_unit,
            remaining_qty: qty,
            locked_collateral: locked,
            slot_id,
            active: 1,
            _pad: [0; 7],
        };

        (slot_id, locked)
    };

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.maker_collateral_ata.to_account_info(),
                to: ctx.accounts.collateral_vault.to_account_info(),
                authority: ctx.accounts.maker.to_account_info(),
            },
        ),
        locked_collateral,
    )?;

    emit!(AskPosted {
        series: ctx.accounts.option_series.key(),
        maker: maker_key,
        slot_id,
        qty,
        price_per_unit,
        locked_collateral,
    });

    Ok(())
}

pub fn handle_cancel_ask(ctx: Context<CancelAsk>, slot_id: u64) -> Result<()> {
    // Unpausable by design: makers can ALWAYS cancel unfilled asks even when protocol is paused
    let maker_key = ctx.accounts.maker.key();

    let (pm_amm_market, side, strike_bps, option_expiry_ts, bump, refund) = {
        let mut series = ctx.accounts.option_series.load_mut()?;
        require_keys_eq!(
            ctx.accounts.collateral_vault.key(),
            series.collateral_vault,
            ProbOptionError::InvalidVaultMint
        );
        require_keys_eq!(
            ctx.accounts.maker_collateral_ata.mint,
            ctx.accounts.collateral_vault.mint,
            ProbOptionError::InvalidVaultMint
        );

        let idx = series
            .asks
            .iter()
            .position(|a| a.active != 0 && a.slot_id == slot_id && a.maker == maker_key)
            .ok_or(ProbOptionError::AskNotFound)?;

        let refund = series.asks[idx].locked_collateral;
        series.asks[idx] = AskSlot::default();

        (
            series.pm_amm_market,
            series.side,
            series.strike_bps,
            series.option_expiry_ts,
            series.bump,
            refund,
        )
    };

    if refund > 0 {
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

        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.collateral_vault.to_account_info(),
                    to: ctx.accounts.maker_collateral_ata.to_account_info(),
                    authority: ctx.accounts.option_series.to_account_info(),
                },
                signer_seeds,
            ),
            refund,
        )?;
    }

    emit!(AskCancelled {
        series: ctx.accounts.option_series.key(),
        maker: maker_key,
        slot_id,
        refunded_collateral: refund,
    });

    Ok(())
}

pub fn handle_buy_option<'info>(
    ctx: Context<'info, BuyOption<'info>>,
    qty: u64,
    max_price_per_unit: u64,
) -> Result<()> {
    require!(!ctx.accounts.config.paused, ProbOptionError::ProtocolPaused);
    require!(qty > 0, ProbOptionError::InvalidQuantity);
    require!(max_price_per_unit > 0, ProbOptionError::InvalidPrice);

    let now = Clock::get()?.unix_timestamp;
    let max_notional_per_tx = ctx.accounts.config.max_notional_per_tx;
    let max_oi_per_series = ctx.accounts.config.max_oi_per_series;
    let buyer_fee_bps = ctx.accounts.config.buyer_fee_bps;

    // Compact stack buffer for up to MAX_FILLS_PER_BUY (8) maker payouts (320 B total)
    let mut maker_payouts: [(Pubkey, u64); MAX_FILLS_PER_BUY] =
        [(Pubkey::default(), 0u64); MAX_FILLS_PER_BUY];
    let mut payout_count: usize = 0;

    let (
        pm_amm_market,
        quote_mint_key,
        side,
        strike_bps,
        option_expiry_ts,
        bump,
        total_filled,
        total_premium,
        new_oi,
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
            ctx.accounts.buyer_quote_ata.mint,
            series.quote_mint,
            ProbOptionError::InvalidQuoteMint
        );
        require_keys_eq!(
            ctx.accounts.fee_recipient_quote_ata.mint,
            series.quote_mint,
            ProbOptionError::InvalidQuoteMint
        );

        let side = series.side;
        let strike_bps = series.strike_bps;

        // Enforce worst-case contractual liability cap on requested qty
        if max_notional_per_tx > 0 {
            let requested_liability = worst_case_notional(side, qty, strike_bps)?;
            require!(
                requested_liability <= max_notional_per_tx,
                ProbOptionError::NotionalCapExceeded
            );
        }

        let mut remaining = qty;
        let mut total_filled: u64 = 0;
        let mut total_premium: u64 = 0;

        // In-place O(8 x 32) price-time sweep (zero array copy onto 4 KiB SBF stack)
        for _ in 0..MAX_FILLS_PER_BUY {
            if remaining == 0 {
                break;
            }

            let mut best_idx: Option<usize> = None;
            let mut best_price: u64 = u64::MAX;
            let mut best_slot_id: u64 = u64::MAX;

            for i in 0..MAX_ASKS {
                let ask = &series.asks[i];
                if ask.active != 0
                    && ask.remaining_qty > 0
                    && ask.price_per_unit <= max_price_per_unit
                {
                    if ask.price_per_unit < best_price
                        || (ask.price_per_unit == best_price && ask.slot_id < best_slot_id)
                    {
                        best_idx = Some(i);
                        best_price = ask.price_per_unit;
                        best_slot_id = ask.slot_id;
                    }
                }
            }

            let idx = match best_idx {
                Some(i) => i,
                None => break,
            };

            let maker = series.asks[idx].maker;
            let ask_price = series.asks[idx].price_per_unit;
            let ask_rem = series.asks[idx].remaining_qty;
            let fill_qty = remaining.min(ask_rem);

            let new_rem = ask_rem
                .checked_sub(fill_qty)
                .ok_or(ProbOptionError::MathOverflow)?;
            if new_rem == 0 {
                series.asks[idx] = AskSlot::default();
            } else {
                series.asks[idx].remaining_qty = new_rem;
                series.asks[idx].locked_collateral =
                    partial_fill_locked_collateral(side, new_rem, strike_bps)?;
            }

            let fill_premium = ceil_mul_div(fill_qty, ask_price, PRICE_SCALE)?;
            total_premium = total_premium
                .checked_add(fill_premium)
                .ok_or(ProbOptionError::MathOverflow)?;
            total_filled = total_filled
                .checked_add(fill_qty)
                .ok_or(ProbOptionError::MathOverflow)?;
            remaining = remaining
                .checked_sub(fill_qty)
                .ok_or(ProbOptionError::MathOverflow)?;

            // Aggregate maker payout in compact stack array
            let mut merged = false;
            for entry in maker_payouts.iter_mut().take(payout_count) {
                if entry.0 == maker {
                    entry.1 = entry
                        .1
                        .checked_add(fill_premium)
                        .ok_or(ProbOptionError::MathOverflow)?;
                    merged = true;
                    break;
                }
            }
            if !merged {
                maker_payouts[payout_count] = (maker, fill_premium);
                payout_count += 1;
            }

            // Credit WriterSlot: crystallize existing assignments before adding fill_qty
            let series_prod = series.assignment_product;
            let series_epoch = series.assignment_epoch;

            let mut existing_writer_idx: Option<usize> = None;
            let mut free_writer_idx: Option<usize> = None;
            for wi in 0..MAX_WRITERS {
                let w = &series.writers[wi];
                if w.active != 0 {
                    if w.writer == maker {
                        existing_writer_idx = Some(wi);
                        break;
                    }
                } else if free_writer_idx.is_none() {
                    free_writer_idx = Some(wi);
                }
            }

            let w_idx = if let Some(i) = existing_writer_idx {
                i
            } else {
                let i = free_writer_idx.ok_or(ProbOptionError::WriterBookFull)?;
                let w = &mut series.writers[i];
                w.writer = maker;
                w.unassigned_contracts = 0;
                w.assigned_contracts = 0;
                w.entry_product = series_prod;
                w.entry_epoch = series_epoch;
                w.active = 1;
                w._pad = [0; 3];
                i
            };

            let w = &mut series.writers[w_idx];
            crystallize_writer(w, series_prod, series_epoch)?;
            w.unassigned_contracts = w
                .unassigned_contracts
                .checked_add(fill_qty)
                .ok_or(ProbOptionError::MathOverflow)?;

            series.open_interest = series
                .open_interest
                .checked_add(fill_qty)
                .ok_or(ProbOptionError::MathOverflow)?;
        }

        require!(total_filled > 0, ProbOptionError::NoMatchingAsks);

        if max_notional_per_tx > 0 {
            let filled_liability = worst_case_notional(side, total_filled, strike_bps)?;
            require!(
                filled_liability <= max_notional_per_tx,
                ProbOptionError::NotionalCapExceeded
            );
        }

        if max_oi_per_series > 0 {
            require!(
                series.open_interest <= max_oi_per_series,
                ProbOptionError::OpenInterestCapExceeded
            );
        }

        (
            series.pm_amm_market,
            series.quote_mint,
            side,
            strike_bps,
            series.option_expiry_ts,
            series.bump,
            total_filled,
            total_premium,
            series.open_interest,
        )
    };

    // Route ceil USDC premium to each matched maker's canonical ATA(maker, quote_mint)
    for (maker, premium) in maker_payouts.iter().take(payout_count) {
        if *premium == 0 {
            continue;
        }
        let expected_ata = get_associated_token_address(maker, &quote_mint_key);
        let maker_ata_info = ctx
            .remaining_accounts
            .iter()
            .find(|acc| acc.key() == expected_ata && acc.is_writable)
            .ok_or(ProbOptionError::InvalidMakerAta)?;

        require_keys_eq!(
            *maker_ata_info.owner,
            token::ID,
            ProbOptionError::InvalidMakerAta
        );

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.buyer_quote_ata.to_account_info(),
                    to: maker_ata_info.to_account_info(),
                    authority: ctx.accounts.buyer.to_account_info(),
                },
            ),
            *premium,
        )?;
    }

    // Collect protocol buyer fee (ceil rounding)
    let fee_usdc = ceil_mul_div(total_premium, buyer_fee_bps as u64, BPS_DENOM)?;
    if fee_usdc > 0 {
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.buyer_quote_ata.to_account_info(),
                    to: ctx.accounts.fee_recipient_quote_ata.to_account_info(),
                    authority: ctx.accounts.buyer.to_account_info(),
                },
            ),
            fee_usdc,
        )?;
    }

    // Mint fungible SPL option tokens to buyer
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

    token::mint_to(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            MintTo {
                mint: ctx.accounts.position_mint.to_account_info(),
                to: ctx.accounts.buyer_position_ata.to_account_info(),
                authority: ctx.accounts.option_series.to_account_info(),
            },
            signer_seeds,
        ),
        total_filled,
    )?;

    emit!(OptionBought {
        series: ctx.accounts.option_series.key(),
        buyer: ctx.accounts.buyer.key(),
        filled_qty: total_filled,
        total_premium,
        fee_usdc,
        open_interest: new_oi,
    });

    Ok(())
}
