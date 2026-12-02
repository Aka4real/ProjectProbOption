use anchor_lang::prelude::*;

use crate::constants::{BPS_DENOM, PRICE_SCALE, SIDE_CALL, SIDE_PUT};
use crate::errors::ProbOptionError;
use crate::state::WriterSlot;

/// Computes `floor(a * b / denom)` using u128 intermediates without overflow.
pub fn floor_mul_div(a: u64, b: u64, denom: u64) -> Result<u64> {
    if denom == 0 {
        return err!(ProbOptionError::MathOverflow);
    }
    let prod = (a as u128)
        .checked_mul(b as u128)
        .ok_or(ProbOptionError::MathOverflow)?;
    let q = prod / (denom as u128);
    u64::try_from(q).map_err(|_| error!(ProbOptionError::MathOverflow))
}

/// Computes `ceil(a * b / denom)` using u128 intermediates without overflow.
pub fn ceil_mul_div(a: u64, b: u64, denom: u64) -> Result<u64> {
    if denom == 0 {
        return err!(ProbOptionError::MathOverflow);
    }
    if a == 0 || b == 0 {
        return Ok(0);
    }
    let prod = (a as u128)
        .checked_mul(b as u128)
        .ok_or(ProbOptionError::MathOverflow)?;
    let denom_u128 = denom as u128;
    let q = prod
        .checked_add(denom_u128 - 1)
        .ok_or(ProbOptionError::MathOverflow)?
        / denom_u128;
    u64::try_from(q).map_err(|_| error!(ProbOptionError::MathOverflow))
}

/// Maximum possible payout per whole contract (6-dp micro-USDC scale):
/// - Call: $(1 - K) = (10_000 - strike_bps) * 100
/// - Put:  $K       = strike_bps * 100
pub fn max_payout_per_unit(side: u8, strike_bps: u16) -> Result<u64> {
    let bps = match side {
        SIDE_CALL => BPS_DENOM
            .checked_sub(strike_bps as u64)
            .ok_or(ProbOptionError::InvalidStrike)?,
        SIDE_PUT => strike_bps as u64,
        _ => return err!(ProbOptionError::InvalidSide),
    };
    floor_mul_div(PRICE_SCALE, bps, BPS_DENOM)
}

/// Initial collateral required when posting an ask:
/// - Call: `qty` YES tokens
/// - Put:  `ceil(qty * strike_bps / 10_000)` USDC
pub fn required_collateral(side: u8, qty: u64, strike_bps: u16) -> Result<u64> {
    match side {
        SIDE_CALL => Ok(qty),
        SIDE_PUT => ceil_mul_div(qty, strike_bps as u64, BPS_DENOM),
        _ => err!(ProbOptionError::InvalidSide),
    }
}

/// Refundable locked collateral recomputed after a partial fill (`0 < remaining_qty < original_qty`).
///
/// For Put asks originally locking `ceil((F + r) * K / 10_000)`, setting remaining refundable
/// collateral to `floor(r * K / 10_000)` guarantees `ceil((F+r)*k) - floor(r*k) >= ceil(F*k) >= F*k`
/// across arbitrary partial fills, cancellations, and aggregate exercises.
pub fn partial_fill_locked_collateral(
    side: u8,
    remaining_qty: u64,
    strike_bps: u16,
) -> Result<u64> {
    if remaining_qty == 0 {
        return Ok(0);
    }
    match side {
        SIDE_CALL => Ok(remaining_qty),
        SIDE_PUT => floor_mul_div(remaining_qty, strike_bps as u64, BPS_DENOM),
        _ => err!(ProbOptionError::InvalidSide),
    }
}

/// Worst-case contractual liability enforced against `ProtocolConfig.max_notional_per_tx`:
/// - Call: `qty` (max $1/contract liability)
/// - Put:  `ceil(qty * strike_bps / 10_000)` (max $K/contract liability)
pub fn worst_case_notional(side: u8, qty: u64, strike_bps: u16) -> Result<u64> {
    required_collateral(side, qty, strike_bps)
}

/// Crystallizes pro-rata assignments into a `WriterSlot` before adding new contracts or settling.
///
/// Invariant: `remaining + newly_assigned <= old_unassigned` (0-1 micro-unit dust stays solvent).
pub fn crystallize_writer(
    w: &mut WriterSlot,
    series_prod: u64,
    series_epoch: u32,
) -> Result<()> {
    if w.active == 0 || w.unassigned_contracts == 0 {
        w.entry_product = series_prod;
        w.entry_epoch = series_epoch;
        return Ok(());
    }

    let old_unassigned = w.unassigned_contracts;
    if w.entry_epoch < series_epoch {
        w.assigned_contracts = w
            .assigned_contracts
            .checked_add(old_unassigned)
            .ok_or(ProbOptionError::MathOverflow)?;
        w.unassigned_contracts = 0;
        w.entry_epoch = series_epoch;
        w.entry_product = series_prod;
        return Ok(());
    }

    if w.entry_product > series_prod {
        let delta_prod = w
            .entry_product
            .checked_sub(series_prod)
            .ok_or(ProbOptionError::MathOverflow)?;
        let remaining = floor_mul_div(old_unassigned, series_prod, w.entry_product)?;
        let newly_assigned = floor_mul_div(old_unassigned, delta_prod, w.entry_product)?;
        w.unassigned_contracts = remaining;
        w.assigned_contracts = w
            .assigned_contracts
            .checked_add(newly_assigned)
            .ok_or(ProbOptionError::MathOverflow)?;
        w.entry_product = series_prod;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::constants::ASSIGNMENT_SCALE;

    #[test]
    fn test_rounding_and_collateral_invariants() {
        assert_eq!(ceil_mul_div(10, 3333, 10_000).unwrap(), 4);
        assert_eq!(floor_mul_div(10, 3333, 10_000).unwrap(), 3);
        assert_eq!(required_collateral(SIDE_CALL, 1_000_000, 5000).unwrap(), 1_000_000);
        assert_eq!(required_collateral(SIDE_PUT, 1_000_000, 5000).unwrap(), 500_000);
        assert_eq!(worst_case_notional(SIDE_CALL, 25_000_000, 5000).unwrap(), 25_000_000);
        assert_eq!(worst_case_notional(SIDE_PUT, 50_000_000, 5000).unwrap(), 25_000_000);
        assert_eq!(max_payout_per_unit(SIDE_CALL, 4000).unwrap(), 600_000);
        assert_eq!(max_payout_per_unit(SIDE_PUT, 4000).unwrap(), 400_000);

        // Partial-fill theorem check: ceil((F+r)*k) - floor(r*k) >= ceil(F*k)
        for strike in [101u16, 3333, 3334, 6667, 7000, 9899] {
            for total in 1u64..=30 {
                let locked = required_collateral(SIDE_PUT, total, strike).unwrap();
                for fill in 1..total {
                    let rem = total - fill;
                    let new_locked = partial_fill_locked_collateral(SIDE_PUT, rem, strike).unwrap();
                    assert!(locked >= new_locked);
                    let retained = locked - new_locked;
                    let fill_req = required_collateral(SIDE_PUT, fill, strike).unwrap();
                    assert!(retained >= fill_req);
                }
            }
        }
    }

    #[test]
    fn test_crystallize_writer_conservation() {
        let mut w = WriterSlot {
            writer: Pubkey::default(),
            unassigned_contracts: 1_000_001,
            assigned_contracts: 0,
            entry_product: ASSIGNMENT_SCALE,
            entry_epoch: 0,
            active: 1,
            _pad: [0; 3],
        };
        let prod_after = floor_mul_div(ASSIGNMENT_SCALE, 2, 3).unwrap();
        crystallize_writer(&mut w, prod_after, 0).unwrap();
        assert!(w.unassigned_contracts + w.assigned_contracts <= 1_000_001);
        assert_eq!(w.entry_product, prod_after);

        // Epoch advance moves all remaining unassigned -> assigned
        let before_total = w.unassigned_contracts + w.assigned_contracts;
        crystallize_writer(&mut w, ASSIGNMENT_SCALE, 1).unwrap();
        assert_eq!(w.unassigned_contracts, 0);
        assert_eq!(w.assigned_contracts, before_total);
        assert_eq!(w.entry_epoch, 1);
    }
}
