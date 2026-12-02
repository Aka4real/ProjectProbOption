use anchor_lang::prelude::*;

use crate::constants::{MAX_ASKS, MAX_WRITERS};

/// Account space: 8-byte Anchor discriminator + 4,600-byte zero-copy OptionSeries struct.
pub const OPTION_SERIES_ACCOUNT_SPACE: usize = 8 + 4600;

/// 72-byte zero-copy ask slot (strictly 8-byte aligned, zero implicit padding).
#[zero_copy]
#[derive(Default)]
pub struct AskSlot {
    pub maker: Pubkey,          // 32 (0..32)
    pub price_per_unit: u64,    // 8  (32..40)
    pub remaining_qty: u64,     // 8  (40..48)
    pub locked_collateral: u64, // 8  (48..56)
    pub slot_id: u64,           // 8  (56..64)
    pub active: u8,             // 1  (64..65)
    pub _pad: [u8; 7],          // 7  (65..72)
}

/// 64-byte zero-copy writer slot (strictly 8-byte aligned, zero implicit padding).
#[zero_copy]
#[derive(Default)]
pub struct WriterSlot {
    pub writer: Pubkey,            // 32 (0..32)
    pub unassigned_contracts: u64, // 8  (32..40)
    pub assigned_contracts: u64,   // 8  (40..48)
    pub entry_product: u64,        // 8  (48..56)
    pub entry_epoch: u32,          // 4  (56..60)
    pub active: u8,                // 1  (60..61)
    pub _pad: [u8; 3],             // 3  (61..64)
}

/// 4,600-byte zero-copy OptionSeries layout:
/// 192 (6 Pubkeys) + 48 (6 u64/i64) + 8 (u32 + u16 + 2*u8) + 2,304 (32*72B) + 2,048 (32*64B) = 4,600 B.
#[account(zero_copy)]
pub struct OptionSeries {
    pub pm_amm_market: Pubkey,       // 32 (0..32)
    pub yes_mint: Pubkey,            // 32 (32..64)
    pub quote_mint: Pubkey,          // 32 (64..96)
    pub position_mint: Pubkey,       // 32 (96..128)
    pub collateral_vault: Pubkey,    // 32 (128..160)
    pub settlement_vault: Pubkey,    // 32 (160..192)
    pub option_expiry_ts: i64,       // 8  (192..200)
    pub event_expiry_ts: i64,        // 8  (200..208)
    pub open_interest: u64,          // 8  (208..216)
    pub unsettled_assigned: u64,     // 8  (216..224)
    pub assignment_product: u64,     // 8  (224..232)
    pub next_slot_id: u64,           // 8  (232..240)
    pub assignment_epoch: u32,       // 4  (240..244)
    pub strike_bps: u16,             // 2  (244..246)
    pub side: u8,                    // 1  (246..247)
    pub bump: u8,                    // 1  (247..248)
    pub asks: [AskSlot; MAX_ASKS],   // 2,304 (248..2552)
    pub writers: [WriterSlot; MAX_WRITERS], // 2,048 (2552..4600)
}

// Compile-time layout assertions (exact match with Section 4.2 of PROBOPTION_V3_1_MASTER.md)
const _: () = {
    assert!(core::mem::size_of::<AskSlot>() == 72);
    assert!(core::mem::size_of::<WriterSlot>() == 64);
    assert!(core::mem::size_of::<OptionSeries>() == 4600);
    assert!(OPTION_SERIES_ACCOUNT_SPACE == 8 + 4600);
};

#[cfg(test)]
mod tests {
    use super::*;

    macro_rules! const_assert_eq {
        ($left:expr, $right:expr) => {
            const _: () = assert!($left == $right);
            assert_eq!($left, $right);
        };
    }

    #[test]
    fn verify_zero_copy_account_sizes() {
        const_assert_eq!(core::mem::size_of::<AskSlot>(), 72);
        const_assert_eq!(core::mem::size_of::<WriterSlot>(), 64);
        const_assert_eq!(core::mem::size_of::<OptionSeries>(), 4600);
        const_assert_eq!(OPTION_SERIES_ACCOUNT_SPACE, 8 + 4600);
    }
}
