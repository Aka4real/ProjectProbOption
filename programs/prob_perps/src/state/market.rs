use anchor_lang::prelude::*;

use crate::constants::SETTLED_ACTIVE_SENTINEL;

/// Account space: 8-byte Anchor discriminator + 344-byte zero-copy PerpMarket struct = 352 bytes.
pub const PERP_MARKET_ACCOUNT_SPACE: usize = 8 + 344;

/// Strictly 8-byte aligned zero-copy PerpMarket account (zero implicit padding).
/// Stores per-market pLP equity, Gaussian-score TWAP & funding accumulators, and
/// exact endpoint worst-case payout reserves guaranteeing 100% Zero-ADL solvency.
#[account(zero_copy)]
pub struct PerpMarket {
    pub pm_amm_market: Pubkey,            // 32 (0..32)
    pub yes_mint: Pubkey,                 // 32 (32..64)
    pub quote_mint: Pubkey,               // 32 (64..96)
    pub usdc_vault: Pubkey,               // 32 (96..128)
    pub lp_mint: Pubkey,                  // 32 (128..160)
    pub event_expiry_ts: i64,             // 8  (160..168)
    pub resolution_cutoff_ts: i64,        // 8  (168..176)
    pub ramp_secs: i64,                   // 8  (176..184)
    pub last_funding_ts: i64,             // 8  (184..192)
    pub last_twap_ts: i64,                // 8  (192..200)
    pub index_z_twap: i64,                // 8  (200..208)
    pub long_oi: u64,                     // 8  (208..216)
    pub short_oi: u64,                    // 8  (216..224)
    pub sum_long_margin: u64,             // 8  (224..232)
    pub sum_short_margin: u64,            // 8  (232..240)
    pub sum_long_max_profit: u64,         // 8  (240..248)
    pub sum_short_max_profit: u64,        // 8  (248..256)
    pub lp_equity_usdc: u64,              // 8  (256..264)
    pub total_lp_shares: u64,             // 8  (264..272)
    pub cumulative_fees_to_lp: u64,       // 8  (272..280)
    pub accrued_funding_reserve_usdc: u64,// 8  (280..288)
    pub cum_funding_long_lo: u64,         // 8  (288..296)
    pub cum_funding_long_hi: i64,         // 8  (296..304)
    pub cum_funding_short_lo: u64,        // 8  (304..312)
    pub cum_funding_short_hi: i64,        // 8  (312..320)
    pub base_max_leverage_bps: u32,       // 4  (320..324)
    pub skew_k_z_scaled: u32,             // 4  (324..328)
    pub funding_k_bps_hr: u16,            // 2  (328..330)
    pub max_funding_bps_hr: u16,          // 2  (330..332)
    pub twap_window_secs: u16,            // 2  (332..334)
    pub index_price_bps: u16,             // 2  (334..336)
    pub mark_price_bps: u16,              // 2  (336..338)
    pub settled_final_bps: u16,           // 2  (338..340)
    pub bump: u8,                         // 1  (340..341)
    pub _pad: [u8; 3],                    // 3  (341..344)
}

impl PerpMarket {
    pub fn cum_funding_long(&self) -> i128 {
        ((self.cum_funding_long_hi as i128) << 64) | (self.cum_funding_long_lo as u128 as i128)
    }

    pub fn set_cum_funding_long(&mut self, val: i128) {
        self.cum_funding_long_lo = val as u64;
        self.cum_funding_long_hi = (val >> 64) as i64;
    }

    pub fn cum_funding_short(&self) -> i128 {
        ((self.cum_funding_short_hi as i128) << 64) | (self.cum_funding_short_lo as u128 as i128)
    }

    pub fn set_cum_funding_short(&mut self, val: i128) {
        self.cum_funding_short_lo = val as u64;
        self.cum_funding_short_hi = (val >> 64) as i64;
    }

    pub fn is_cutoff_settled(&self) -> bool {
        self.settled_final_bps != SETTLED_ACTIVE_SENTINEL
    }
}

const _: () = {
    assert!(core::mem::size_of::<PerpMarket>() == 344);
    assert!(PERP_MARKET_ACCOUNT_SPACE == 8 + 344);
};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verify_perp_market_zero_copy_layout() {
        assert_eq!(core::mem::size_of::<PerpMarket>(), 344);
        assert_eq!(PERP_MARKET_ACCOUNT_SPACE, 352);

        let mut m: PerpMarket = bytemuck::Zeroable::zeroed();
        let neg: i128 = -123_456_789_012_345_678_901_234_i128;
        m.set_cum_funding_long(neg);
        assert_eq!(m.cum_funding_long(), neg);
        let pos: i128 = 987_654_321_098_765_432_109_876_i128;
        m.set_cum_funding_short(pos);
        assert_eq!(m.cum_funding_short(), pos);
    }
}
