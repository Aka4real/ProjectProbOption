use anchor_lang::prelude::*;
use anchor_spl::token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer};

use crate::constants::{
    ASSIGNMENT_SCALE, COLLATERAL_VAULT_SEED, CONFIG_SEED, MAX_STRIKE_BPS, MIN_STRIKE_BPS,
    PM_AMM_COLLATERAL_MINT_OFFSET, PM_AMM_END_TS_OFFSET, PM_AMM_MARKET_DISCRIMINATOR,
    PM_AMM_MARKET_MIN_LEN, PM_AMM_PROGRAM_ID, PM_AMM_RESOLVED_OFFSET, PM_AMM_WINNING_SIDE_OFFSET,
    PM_AMM_YES_MINT_OFFSET, PM_AMM_YES_MINT_SEED, POSITION_MINT_SEED, REQUIRED_DECIMALS,
    SERIES_SEED, SETTLEMENT_VAULT_SEED, SIDE_CALL, SIDE_PUT,
};
use crate::errors::ProbOptionError;
use crate::events::{SeriesClosed, SeriesCreated};
use crate::state::{OptionSeries, ProtocolConfig, OPTION_SERIES_ACCOUNT_SPACE};

#[derive(Accounts)]
#[instruction(side: u8, strike_bps: u16, option_expiry_ts: i64)]
pub struct CreateSeries<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    #[account(
        seeds = [CONFIG_SEED],
        bump = config.bump
    )]
    pub config: Box<Account<'info, ProtocolConfig>>,

    /// CHECK: Verified in handler for PM_AMM_PROGRAM_ID ownership, Market discriminator,
    /// yes_mint PDA, collateral_mint == quote_mint, unresolved state, and event expiry.
    pub pm_amm_market: UncheckedAccount<'info>,

    pub yes_mint: Box<Account<'info, Mint>>,
    pub quote_mint: Box<Account<'info, Mint>>,
    pub collateral_mint: Box<Account<'info, Mint>>,
    pub settlement_mint: Box<Account<'info, Mint>>,

    #[account(
        init,
        payer = payer,
        space = OPTION_SERIES_ACCOUNT_SPACE,
        seeds = [
            SERIES_SEED,
            pm_amm_market.key().as_ref(),
            &[side],
            &strike_bps.to_le_bytes(),
            &option_expiry_ts.to_le_bytes()
        ],
        bump
    )]
    pub option_series: AccountLoader<'info, OptionSeries>,

    #[account(
        init,
        payer = payer,
        mint::decimals = REQUIRED_DECIMALS,
        mint::authority = option_series,
        mint::token_program = token_program,
        seeds = [POSITION_MINT_SEED, option_series.key().as_ref()],
        bump
    )]
    pub position_mint: Box<Account<'info, Mint>>,

    #[account(
        init,
        payer = payer,
        token::mint = collateral_mint,
        token::authority = option_series,
        token::token_program = token_program,
        seeds = [COLLATERAL_VAULT_SEED, option_series.key().as_ref()],
        bump
    )]
    pub collateral_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        init,
        payer = payer,
        token::mint = settlement_mint,
        token::authority = option_series,
        token::token_program = token_program,
        seeds = [SETTLEMENT_VAULT_SEED, option_series.key().as_ref()],
        bump
    )]
    pub settlement_vault: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CloseSeries<'info> {
    #[account(mut)]
    pub closer: Signer<'info>,

    /// Used solely to validate `fee_recipient` for dust sweep; `paused` is intentionally ignored.
    #[account(
        seeds = [CONFIG_SEED],
        bump = config.bump
    )]
    pub config: Box<Account<'info, ProtocolConfig>>,

    #[account(
        mut,
        close = closer
    )]
    pub option_series: AccountLoader<'info, OptionSeries>,

    #[account(mut)]
    pub collateral_vault: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub settlement_vault: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = collateral_vault.mint,
        token::authority = config.fee_recipient
    )]
    pub fee_recipient_collateral_ata: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = settlement_vault.mint,
        token::authority = config.fee_recipient
    )]
    pub fee_recipient_settlement_ata: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_create_series(
    ctx: Context<CreateSeries>,
    side: u8,
    strike_bps: u16,
    option_expiry_ts: i64,
) -> Result<()> {
    require!(!ctx.accounts.config.paused, ProbOptionError::ProtocolPaused);
    require!(
        side == SIDE_CALL || side == SIDE_PUT,
        ProbOptionError::InvalidSide
    );
    require!(
        (MIN_STRIKE_BPS..=MAX_STRIKE_BPS).contains(&strike_bps),
        ProbOptionError::InvalidStrike
    );
    require!(
        ctx.accounts.yes_mint.decimals == REQUIRED_DECIMALS
            && ctx.accounts.quote_mint.decimals == REQUIRED_DECIMALS,
        ProbOptionError::InvalidMintDecimals
    );

    let yes_mint_key = ctx.accounts.yes_mint.key();
    let quote_mint_key = ctx.accounts.quote_mint.key();

    // Enforce vault mint mapping for Call vs Put
    if side == SIDE_CALL {
        require_keys_eq!(
            ctx.accounts.collateral_mint.key(),
            yes_mint_key,
            ProbOptionError::InvalidVaultMint
        );
        require_keys_eq!(
            ctx.accounts.settlement_mint.key(),
            quote_mint_key,
            ProbOptionError::InvalidVaultMint
        );
    } else {
        require_keys_eq!(
            ctx.accounts.collateral_mint.key(),
            quote_mint_key,
            ProbOptionError::InvalidVaultMint
        );
        require_keys_eq!(
            ctx.accounts.settlement_mint.key(),
            yes_mint_key,
            ProbOptionError::InvalidVaultMint
        );
    }

    // Verify Spark $PREDICT pm-AMM market account authenticity and unresolved state
    let market_info = &ctx.accounts.pm_amm_market;
    require_keys_eq!(
        *market_info.owner,
        PM_AMM_PROGRAM_ID,
        ProbOptionError::InvalidMarketOwner
    );

    let market_data = market_info.try_borrow_data()?;
    require!(
        market_data.len() >= PM_AMM_MARKET_MIN_LEN,
        ProbOptionError::InvalidMarketAccount
    );
    require!(
        market_data[0..8] == PM_AMM_MARKET_DISCRIMINATOR,
        ProbOptionError::InvalidMarketAccount
    );

    let market_collateral_mint = Pubkey::try_from(
        &market_data[PM_AMM_COLLATERAL_MINT_OFFSET..PM_AMM_COLLATERAL_MINT_OFFSET + 32],
    )
    .map_err(|_| error!(ProbOptionError::InvalidMarketAccount))?;
    require_keys_eq!(
        market_collateral_mint,
        quote_mint_key,
        ProbOptionError::InvalidQuoteMint
    );

    let market_yes_mint =
        Pubkey::try_from(&market_data[PM_AMM_YES_MINT_OFFSET..PM_AMM_YES_MINT_OFFSET + 32])
            .map_err(|_| error!(ProbOptionError::InvalidMarketAccount))?;
    require_keys_eq!(
        market_yes_mint,
        yes_mint_key,
        ProbOptionError::InvalidYesMint
    );

    let (expected_yes_mint, _) = Pubkey::find_program_address(
        &[PM_AMM_YES_MINT_SEED, market_info.key().as_ref()],
        &PM_AMM_PROGRAM_ID,
    );
    require_keys_eq!(
        expected_yes_mint,
        yes_mint_key,
        ProbOptionError::InvalidYesMint
    );

    let end_ts_bytes: [u8; 8] = market_data[PM_AMM_END_TS_OFFSET..PM_AMM_END_TS_OFFSET + 8]
        .try_into()
        .map_err(|_| error!(ProbOptionError::InvalidMarketAccount))?;
    let event_expiry_ts = i64::from_le_bytes(end_ts_bytes);

    let resolved = market_data[PM_AMM_RESOLVED_OFFSET] != 0;
    let winning_side = market_data[PM_AMM_WINNING_SIDE_OFFSET];
    require!(
        !resolved && winning_side == 0,
        ProbOptionError::MarketAlreadyResolved
    );
    drop(market_data);

    let now = Clock::get()?.unix_timestamp;
    require!(
        now < option_expiry_ts && option_expiry_ts < event_expiry_ts,
        ProbOptionError::InvalidExpiry
    );

    let mut series = ctx.accounts.option_series.load_init()?;
    series.pm_amm_market = market_info.key();
    series.yes_mint = yes_mint_key;
    series.quote_mint = quote_mint_key;
    series.position_mint = ctx.accounts.position_mint.key();
    series.collateral_vault = ctx.accounts.collateral_vault.key();
    series.settlement_vault = ctx.accounts.settlement_vault.key();
    series.option_expiry_ts = option_expiry_ts;
    series.event_expiry_ts = event_expiry_ts;
    series.open_interest = 0;
    series.unsettled_assigned = 0;
    series.assignment_product = ASSIGNMENT_SCALE;
    series.next_slot_id = 1;
    series.assignment_epoch = 0;
    series.strike_bps = strike_bps;
    series.side = side;
    series.bump = ctx.bumps.option_series;

    emit!(SeriesCreated {
        series: ctx.accounts.option_series.key(),
        pm_amm_market: series.pm_amm_market,
        yes_mint: series.yes_mint,
        quote_mint: series.quote_mint,
        position_mint: series.position_mint,
        collateral_vault: series.collateral_vault,
        settlement_vault: series.settlement_vault,
        side,
        strike_bps,
        option_expiry_ts,
        event_expiry_ts,
    });

    Ok(())
}

pub fn handle_close_series(ctx: Context<CloseSeries>) -> Result<()> {
    // Unpausable by design: ignores `config.paused`
    let now = Clock::get()?.unix_timestamp;

    let (pm_amm_market, side, strike_bps, option_expiry_ts, bump) = {
        let series = ctx.accounts.option_series.load()?;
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
        require!(
            now > series.option_expiry_ts,
            ProbOptionError::OptionNotExpired
        );
        require!(
            series.asks.iter().all(|a| a.active == 0),
            ProbOptionError::ActiveAsksRemain
        );
        require!(
            series.writers.iter().all(|w| w.active == 0),
            ProbOptionError::ActiveWritersRemain
        );
        (
            series.pm_amm_market,
            series.side,
            series.strike_bps,
            series.option_expiry_ts,
            series.bump,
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

    let collat_dust = ctx.accounts.collateral_vault.amount;
    if collat_dust > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.collateral_vault.to_account_info(),
                    to: ctx.accounts.fee_recipient_collateral_ata.to_account_info(),
                    authority: ctx.accounts.option_series.to_account_info(),
                },
                signer_seeds,
            ),
            collat_dust,
        )?;
    }

    let settle_dust = ctx.accounts.settlement_vault.amount;
    if settle_dust > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.settlement_vault.to_account_info(),
                    to: ctx.accounts.fee_recipient_settlement_ata.to_account_info(),
                    authority: ctx.accounts.option_series.to_account_info(),
                },
                signer_seeds,
            ),
            settle_dust,
        )?;
    }

    // Close both token vaults and reclaim rent to closer
    token::close_account(CpiContext::new_with_signer(
        ctx.accounts.token_program.key(),
        CloseAccount {
            account: ctx.accounts.collateral_vault.to_account_info(),
            destination: ctx.accounts.closer.to_account_info(),
            authority: ctx.accounts.option_series.to_account_info(),
        },
        signer_seeds,
    ))?;

    token::close_account(CpiContext::new_with_signer(
        ctx.accounts.token_program.key(),
        CloseAccount {
            account: ctx.accounts.settlement_vault.to_account_info(),
            destination: ctx.accounts.closer.to_account_info(),
            authority: ctx.accounts.option_series.to_account_info(),
        },
        signer_seeds,
    ))?;

    emit!(SeriesClosed {
        series: ctx.accounts.option_series.key(),
        closer: ctx.accounts.closer.key(),
        swept_collateral_dust: collat_dust,
        swept_settlement_dust: settle_dust,
    });

    Ok(())
}
