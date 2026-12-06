use anchor_lang::prelude::*;

#[error_code]
pub enum ProbPerpsError {
    #[msg("Unauthorized signer")]
    Unauthorized,
    #[msg("Protocol new entries are currently paused (exits, margin top-ups & LP withdrawals remain live)")]
    ProtocolPaused,
    #[msg("Fee exceeds hard protocol cap")]
    FeeTooHigh,
    #[msg("Invalid position side (must be 0 = Long YES or 1 = Short YES)")]
    InvalidSide,
    #[msg("Invalid $PREDICT pm-AMM market account")]
    InvalidPmAmmMarket,
    #[msg("Underlying $PREDICT market is already resolved or inside resolution cutoff")]
    MarketExpiredOrResolved,
    #[msg("Underlying $PREDICT market has zero liquidity (l_zero == 0)")]
    ZeroPmAmmLiquidity,
    #[msg("SPL mint must use 6 decimals")]
    InvalidMintDecimals,
    #[msg("Invalid parameter configuration")]
    InvalidParams,
    #[msg("Amount or quantity must be greater than zero")]
    ZeroAmount,
    #[msg("Requested leverage exceeds dynamic resolution-aware L_max(P, tau)")]
    LeverageTooHigh,
    #[msg("Order size exceeds max_notional_per_tx Beta safety cap")]
    NotionalCapExceeded,
    #[msg("Slippage limit exceeded (mark price moved past limit)")]
    SlippageExceeded,
    #[msg("Insufficient free LP pool liquidity to guarantee 100% endpoint reserve solvency")]
    InsufficientLpLiquidity,
    #[msg("LP withdrawal exceeds unreserved free liquidity")]
    WithdrawalExceedsFreeLiquidity,
    #[msg("Position is healthy and market is before pre-resolution cutoff")]
    PositionNotLiquidatable,
    #[msg("Close quantity exceeds open position quantity")]
    InvalidCloseQty,
    #[msg("Position belongs to a different market or trader")]
    PositionMismatch,
    #[msg("Arithmetic overflow or underflow")]
    MathOverflow,
}
