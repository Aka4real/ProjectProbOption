use anchor_lang::prelude::*;

#[error_code]
pub enum ProbOptionError {
    #[msg("Protocol is paused for new entries (exits, exercises, and cancellations remain live)")]
    ProtocolPaused,
    #[msg("Unauthorized caller")]
    Unauthorized,
    #[msg("Buyer fee exceeds hard cap of 200 bps")]
    FeeTooHigh,
    #[msg("Invalid option side (must be 0 = Call or 1 = Put)")]
    InvalidSide,
    #[msg("Strike bps must be within 100..=9900")]
    InvalidStrike,
    #[msg("Invalid option or event expiry timestamp")]
    InvalidExpiry,
    #[msg("pm-AMM market account is not owned by the verified $PREDICT pm-AMM program")]
    InvalidMarketOwner,
    #[msg("pm-AMM market account data is invalid or unrecognized")]
    InvalidMarketAccount,
    #[msg("pm-AMM market is already resolved")]
    MarketAlreadyResolved,
    #[msg("YES mint does not match the canonical pm-AMM PDA or market state")]
    InvalidYesMint,
    #[msg("Quote mint does not match the pm-AMM market collateral mint")]
    InvalidQuoteMint,
    #[msg("Mint decimals must equal 6")]
    InvalidMintDecimals,
    #[msg("Vault mint does not match expected collateral/settlement asset for this option side")]
    InvalidVaultMint,
    #[msg("Quantity must be greater than zero")]
    InvalidQuantity,
    #[msg("Ask price must satisfy 0 < price_per_unit < max_payout")]
    InvalidPrice,
    #[msg("Series ask orderbook is full (32 active asks)")]
    AskBookFull,
    #[msg("Matching active ask not found or not owned by maker")]
    AskNotFound,
    #[msg("Series writer ledger is full (32 active writers)")]
    WriterBookFull,
    #[msg("Writer slot not found")]
    WriterNotFound,
    #[msg("Transaction worst-case contractual liability exceeds max_notional_per_tx cap")]
    NotionalCapExceeded,
    #[msg("Series open interest exceeds max_oi_per_series cap")]
    OpenInterestCapExceeded,
    #[msg("No active asks satisfy the buyer's max_price_per_unit limit")]
    NoMatchingAsks,
    #[msg("Missing or invalid maker quote ATA in remaining_accounts")]
    InvalidMakerAta,
    #[msg("Option series has expired")]
    OptionExpired,
    #[msg("Option series has not expired yet")]
    OptionNotExpired,
    #[msg("Insufficient open interest to exercise requested quantity")]
    InsufficientOpenInterest,
    #[msg("Writer is not yet eligible for settlement (neither expired nor 100% assigned epoch)")]
    WriterNotSettleable,
    #[msg("Cannot close series while active asks remain")]
    ActiveAsksRemain,
    #[msg("Cannot close series while active writers remain")]
    ActiveWritersRemain,
    #[msg("Arithmetic overflow or division by zero")]
    MathOverflow,
}
