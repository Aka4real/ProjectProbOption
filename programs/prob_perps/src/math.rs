use anchor_lang::prelude::*;

use crate::constants::{
    BPS_DENOM, FUNDING_SCALE, MAINT_MARGIN_BPS, MAX_PRICE_BPS, MAX_SINGLE_Z_JUMP,
    MIN_BASE_LEVERAGE_BPS, MIN_PRICE_BPS, PM_AMM_END_TS_OFFSET, PM_AMM_LAST_ACCRUAL_TS_OFFSET,
    PM_AMM_L_ZERO_OFFSET, PM_AMM_MARKET_DISCRIMINATOR, PM_AMM_MARKET_MIN_LEN,
    PM_AMM_RESERVE_NO_OFFSET, PM_AMM_RESERVE_YES_OFFSET, PM_AMM_RESOLVED_OFFSET,
    PM_AMM_WINNING_SIDE_OFFSET, PRICE_SCALE, SIDE_LONG, SIDE_SHORT, Z_CLAMP, Z_SCALE,
};
use crate::errors::ProbPerpsError;

/// Exact 129-point lookup table of Phi(z) * 1_000_000 for z = k / 32, k = 0..=128 (z in [0, 4.0]).
/// Linear interpolation between adjacent points has max error < 0.30 bps across [-4σ, +4σ].
const NORM_CDF_LUT: [u32; 129] = [
    500000_u32, 512465_u32, 524918_u32, 537346_u32, 549738_u32, 562082_u32, 574366_u32, 586578_u32,
    598706_u32, 610741_u32, 622670_u32, 634483_u32, 646170_u32, 657721_u32, 669126_u32, 680376_u32,
    691462_u32, 702377_u32, 713112_u32, 723660_u32, 734014_u32, 744168_u32, 754116_u32, 763853_u32,
    773373_u32, 782672_u32, 791748_u32, 800595_u32, 809213_u32, 817598_u32, 825749_u32, 833665_u32,
    841345_u32, 848788_u32, 855996_u32, 862968_u32, 869705_u32, 876211_u32, 882485_u32, 888530_u32,
    894350_u32, 899947_u32, 905324_u32, 910485_u32, 915434_u32, 920175_u32, 924712_u32, 929050_u32,
    933193_u32, 937146_u32, 940915_u32, 944504_u32, 947919_u32, 951164_u32, 954246_u32, 957170_u32,
    959941_u32, 962564_u32, 965046_u32, 967390_u32, 969604_u32, 971691_u32, 973658_u32, 975509_u32,
    977250_u32, 978885_u32, 980420_u32, 981859_u32, 983207_u32, 984468_u32, 985647_u32, 986748_u32,
    987776_u32, 988733_u32, 989625_u32, 990455_u32, 991226_u32, 991941_u32, 992605_u32, 993221_u32,
    993790_u32, 994317_u32, 994804_u32, 995253_u32, 995668_u32, 996049_u32, 996401_u32, 996724_u32,
    997020_u32, 997292_u32, 997542_u32, 997771_u32, 997980_u32, 998171_u32, 998346_u32, 998505_u32,
    998650_u32, 998782_u32, 998903_u32, 999012_u32, 999111_u32, 999201_u32, 999282_u32, 999356_u32,
    999423_u32, 999483_u32, 999538_u32, 999587_u32, 999631_u32, 999671_u32, 999706_u32, 999739_u32,
    999767_u32, 999793_u32, 999816_u32, 999837_u32, 999856_u32, 999872_u32, 999887_u32, 999900_u32,
    999912_u32, 999922_u32, 999931_u32, 999939_u32, 999947_u32, 999953_u32, 999959_u32, 999964_u32,
    999968_u32,
];

/// Integer floor(a * b / denom) using u128 intermediates.
pub fn floor_mul_div(a: u64, b: u64, denom: u64) -> Result<u64> {
    if denom == 0 {
        return err!(ProbPerpsError::MathOverflow);
    }
    let prod = (a as u128)
        .checked_mul(b as u128)
        .ok_or(ProbPerpsError::MathOverflow)?;
    u64::try_from(prod / (denom as u128)).map_err(|_| error!(ProbPerpsError::MathOverflow))
}

/// Integer ceil(a * b / denom) using u128 intermediates.
pub fn ceil_mul_div(a: u64, b: u64, denom: u64) -> Result<u64> {
    if denom == 0 {
        return err!(ProbPerpsError::MathOverflow);
    }
    if a == 0 || b == 0 {
        return Ok(0);
    }
    let prod = (a as u128)
        .checked_mul(b as u128)
        .ok_or(ProbPerpsError::MathOverflow)?;
    let d = denom as u128;
    let q = prod
        .checked_add(d - 1)
        .ok_or(ProbPerpsError::MathOverflow)?
        / d;
    u64::try_from(q).map_err(|_| error!(ProbPerpsError::MathOverflow))
}

/// Exact integer square root for u128 (Newton's method).
pub fn isqrt_u128(n: u128) -> u128 {
    if n < 2 {
        return n;
    }
    let mut x = 1u128 << ((128 - n.leading_zeros()).div_ceil(2));
    loop {
        let next = (x + n / x) >> 1;
        if next >= x {
            return x;
        }
        x = next;
    }
}

/// Pure fixed-point Normal CDF Phi(z) returning probability in basis points [100..=9900].
/// `z_scaled` is in units of Z_SCALE = 1_000_000 (1.0 sigma = 1_000_000).
pub fn norm_cdf_bps(z_scaled: i64) -> u16 {
    let clamped = z_scaled.clamp(-Z_CLAMP, Z_CLAMP);
    let neg = clamped < 0;
    let abs_z = clamped.unsigned_abs() as u128; // [0..4_000_000]

    // Step size in z_scaled is 1_000_000 / 32 = 31_250
    const STEP: u128 = 31_250;
    let idx = ((abs_z / STEP) as usize).min(127);
    let rem = abs_z - (idx as u128) * STEP;
    let y0 = NORM_CDF_LUT[idx] as u128;
    let y1 = NORM_CDF_LUT[idx + 1] as u128;
    let phi_micro = y0 + ((y1 - y0) * rem + STEP / 2) / STEP; // in [500_000..999_968]

    let prob_micro = if neg {
        1_000_000u128.saturating_sub(phi_micro)
    } else {
        phi_micro
    };
    let bps = ((prob_micro + 50) / 100) as u16;
    bps.clamp(MIN_PRICE_BPS, MAX_PRICE_BPS)
}

pub struct PmAmmSnapshot {
    pub end_ts: i64,
    pub resolved: bool,
    pub winning_side: u8,
    pub z_spot: i64,
    pub spot_price_bps: u16,
}

/// Reads Spark `$PREDICT` `Market` account bytes directly on-chain and computes the
/// accrual-invariant Gaussian score `z_spot = (r_NO - r_YES) / (L_0 * sqrt(max(T - t_last, 1)))`
/// with zero external oracle CPIs.
pub fn parse_pm_amm_snapshot(data: &[u8]) -> Result<PmAmmSnapshot> {
    require!(
        data.len() >= PM_AMM_MARKET_MIN_LEN,
        ProbPerpsError::InvalidPmAmmMarket
    );
    require!(
        data[0..8] == PM_AMM_MARKET_DISCRIMINATOR,
        ProbPerpsError::InvalidPmAmmMarket
    );

    let end_ts = i64::from_le_bytes(
        data[PM_AMM_END_TS_OFFSET..PM_AMM_END_TS_OFFSET + 8]
            .try_into()
            .map_err(|_| ProbPerpsError::InvalidPmAmmMarket)?,
    );
    let l_zero = u128::from_le_bytes(
        data[PM_AMM_L_ZERO_OFFSET..PM_AMM_L_ZERO_OFFSET + 16]
            .try_into()
            .map_err(|_| ProbPerpsError::InvalidPmAmmMarket)?,
    );
    let reserve_yes = u128::from_le_bytes(
        data[PM_AMM_RESERVE_YES_OFFSET..PM_AMM_RESERVE_YES_OFFSET + 16]
            .try_into()
            .map_err(|_| ProbPerpsError::InvalidPmAmmMarket)?,
    );
    let reserve_no = u128::from_le_bytes(
        data[PM_AMM_RESERVE_NO_OFFSET..PM_AMM_RESERVE_NO_OFFSET + 16]
            .try_into()
            .map_err(|_| ProbPerpsError::InvalidPmAmmMarket)?,
    );
    let last_accrual_ts = i64::from_le_bytes(
        data[PM_AMM_LAST_ACCRUAL_TS_OFFSET..PM_AMM_LAST_ACCRUAL_TS_OFFSET + 8]
            .try_into()
            .map_err(|_| ProbPerpsError::InvalidPmAmmMarket)?,
    );
    let resolved = data[PM_AMM_RESOLVED_OFFSET] != 0;
    let winning_side = data[PM_AMM_WINNING_SIDE_OFFSET];

    if resolved || winning_side == 1 || winning_side == 2 {
        let (z, p) = match winning_side {
            1 => (Z_CLAMP, 10_000u16),
            2 => (-Z_CLAMP, 0u16),
            _ => (0i64, 5_000u16),
        };
        return Ok(PmAmmSnapshot {
            end_ts,
            resolved: true,
            winning_side,
            z_spot: z,
            spot_price_bps: p,
        });
    }

    require!(l_zero > 0, ProbPerpsError::ZeroPmAmmLiquidity);

    // dt_last = max(end_ts - last_accrual_ts, 1). Scale sqrt by 1e4 for high precision.
    let dt_last = end_ts.saturating_sub(last_accrual_ts).max(1) as u128;
    const SQRT_SCALE: u128 = 10_000;
    let sqrt_dt_scaled = isqrt_u128(
        dt_last
            .checked_mul(SQRT_SCALE * SQRT_SCALE)
            .ok_or(ProbPerpsError::MathOverflow)?,
    )
    .max(1);

    // Since reserve_no, reserve_yes, and l_zero all share identical I80F48 scaling (2^48),
    // the 2^48 factor cancels identically in (reserve_no - reserve_yes) / l_zero!
    // Shift down by 16 bits to guarantee zero overflow during multiplication by Z_SCALE * SQRT_SCALE.
    let r_no_s = (reserve_no >> 16) as i128;
    let r_yes_s = (reserve_yes >> 16) as i128;
    let l_zero_s = (l_zero >> 16).max(1);
    let diff = r_no_s - r_yes_s;

    let numer_abs = diff
        .unsigned_abs()
        .checked_mul((Z_SCALE as u128) * SQRT_SCALE)
        .ok_or(ProbPerpsError::MathOverflow)?;
    let denom = l_zero_s
        .checked_mul(sqrt_dt_scaled)
        .ok_or(ProbPerpsError::MathOverflow)?
        .max(1);
    let z_abs = (numer_abs / denom).min(Z_CLAMP as u128) as i64;
    let z_spot = if diff < 0 { -z_abs } else { z_abs };
    let spot_price_bps = norm_cdf_bps(z_spot);

    Ok(PmAmmSnapshot {
        end_ts,
        resolved: false,
        winning_side: 0,
        z_spot,
        spot_price_bps,
    })
}

/// Manipulation-resistant EMA TWAP update in Gaussian score space.
/// Clamps single-update jump to +/- MAX_SINGLE_Z_JUMP to block single-tx flash attacks.
pub fn update_z_twap(prev_z: i64, spot_z: i64, dt_secs: i64, window_secs: u16) -> i64 {
    if dt_secs <= 0 || window_secs == 0 {
        return prev_z.clamp(-Z_CLAMP, Z_CLAMP);
    }
    let delta = (spot_z - prev_z).clamp(-MAX_SINGLE_Z_JUMP, MAX_SINGLE_Z_JUMP);
    let w = window_secs as i128;
    let dt = (dt_secs as i128).min(w);
    let updated = (prev_z as i128) + (delta as i128 * dt) / w;
    (updated as i64).clamp(-Z_CLAMP, Z_CLAMP)
}

/// Computes Gaussian-score skew shift & bounded mark price in bps.
/// Returns `(mark_z_scaled, mark_price_bps, z_basis_scaled)`.
pub fn compute_gaussian_mark(
    index_z: i64,
    long_oi: u64,
    short_oi: u64,
    lp_equity_usdc: u64,
    skew_k_z_scaled: u32,
) -> (i64, u16, i64) {
    let net_skew = (long_oi as i128) - (short_oi as i128);
    // Scale OI denominator by 2x lp_equity_usdc (minimum $10 = 10_000_000) for smooth skew response
    let skew_scale = ((lp_equity_usdc as u128) * 2).max(10_000_000) as i128;
    let skew_ratio_micro = ((net_skew * (Z_SCALE as i128)) / skew_scale)
        .clamp(-(Z_SCALE as i128), Z_SCALE as i128);
    let z_shift = ((skew_ratio_micro * (skew_k_z_scaled as i128)) / (Z_SCALE as i128)) as i64;
    let mark_z = (index_z + z_shift).clamp(-Z_CLAMP, Z_CLAMP);
    let mark_bps = norm_cdf_bps(mark_z);
    let z_basis = mark_z - index_z;
    (mark_z, mark_bps, z_basis)
}

/// Resolution-Aware Dynamic Max Leverage L_max(P, tau) in basis points (10_000 = 1.00x, 50_000 = 5.00x).
///
/// L_max = 1 + (L_base - 1) * [4 * P * (1 - P)] * min(1, sqrt(tau / ramp_secs))
pub fn compute_max_leverage_bps(
    price_bps: u16,
    secs_to_cutoff: i64,
    ramp_secs: i64,
    base_max_leverage_bps: u32,
) -> u32 {
    if secs_to_cutoff <= 0 || base_max_leverage_bps <= MIN_BASE_LEVERAGE_BPS {
        return MIN_BASE_LEVERAGE_BPS;
    }
    let p = (price_bps as u128).min(BPS_DENOM as u128);
    // boundary_bps = 4 * p * (10_000 - p) / 10_000 in [0..10_000]
    let boundary_bps = (4u128 * p * (BPS_DENOM as u128 - p)) / (BPS_DENOM as u128);

    // time_bps = min(10_000, floor(10_000 * sqrt(tau / ramp_secs)))
    let time_bps = if ramp_secs <= 0 || secs_to_cutoff >= ramp_secs {
        BPS_DENOM as u128
    } else {
        let ratio_scaled = ((secs_to_cutoff as u128) * 100_000_000u128) / (ramp_secs as u128);
        isqrt_u128(ratio_scaled).min(BPS_DENOM as u128)
    };

    let extra = (base_max_leverage_bps - MIN_BASE_LEVERAGE_BPS) as u128;
    let scaled_extra = (extra * boundary_bps * time_bps) / ((BPS_DENOM as u128) * (BPS_DENOM as u128));
    (MIN_BASE_LEVERAGE_BPS as u128 + scaled_extra) as u32
}

/// Exact 1x unlevered cost in USDC (6-dp):
/// - Long YES:  ceil(qty * price_bps / 10_000)
/// - Short YES: ceil(qty * (10_000 - price_bps) / 10_000)
pub fn unlevered_cost_usdc(side: u8, qty: u64, price_bps: u16) -> Result<u64> {
    let bps = match side {
        SIDE_LONG => price_bps as u64,
        SIDE_SHORT => BPS_DENOM
            .checked_sub(price_bps as u64)
            .ok_or(ProbPerpsError::MathOverflow)?,
        _ => return err!(ProbPerpsError::InvalidSide),
    };
    ceil_mul_div(qty, bps, BPS_DENOM)
}

/// Pre-reserved maximum possible profit for a binary perp position (6-dp USDC):
/// - Long YES:  ceil(qty * (10_000 - entry_bps) / 10_000)
/// - Short YES: ceil(qty * entry_bps / 10_000)
pub fn max_profit_usdc(side: u8, qty: u64, entry_price_bps: u16) -> Result<u64> {
    let bps = match side {
        SIDE_LONG => BPS_DENOM
            .checked_sub(entry_price_bps as u64)
            .ok_or(ProbPerpsError::MathOverflow)?,
        SIDE_SHORT => entry_price_bps as u64,
        _ => return err!(ProbPerpsError::InvalidSide),
    };
    ceil_mul_div(qty, bps, BPS_DENOM)
}

/// Maintenance margin required (5% of 1x unlevered cost).
pub fn maintenance_margin_usdc(side: u8, qty: u64, entry_price_bps: u16) -> Result<u64> {
    let cost_1x = unlevered_cost_usdc(side, qty, entry_price_bps)?;
    ceil_mul_div(cost_1x, MAINT_MARGIN_BPS, BPS_DENOM)
}

/// Deterministic on-chain Jump-Risk Spread (calibrated to BVN gap-through-liquidation Put/Call).
/// Strictly 0 at 1.00x leverage; scales quadratically with excess leverage (L - 1)^2 * 4 bps
/// of 1x unlevered cost (e.g., 0 bps at 1x, 4 bps at 2x, 16 bps at 3x, 64 bps at 5x).
pub fn compute_jump_risk_fee_usdc(
    side: u8,
    qty: u64,
    entry_price_bps: u16,
    effective_leverage_bps: u32,
) -> Result<u64> {
    if effective_leverage_bps <= MIN_BASE_LEVERAGE_BPS {
        return Ok(0);
    }
    let cost_1x = unlevered_cost_usdc(side, qty, entry_price_bps)?;
    let excess = (effective_leverage_bps - MIN_BASE_LEVERAGE_BPS) as u128; // 0..40_000
    // fee_bps = 4 * (excess / 10_000)^2 = (4 * excess^2) / 100_000_000
    let fee_bps = ((4u128 * excess * excess) / 100_000_000u128).min(150) as u64;
    ceil_mul_div(cost_1x, fee_bps, BPS_DENOM)
}

/// Path-independent total pool reserve required for 100% Zero-ADL solvency across ANY
/// sequence of early closes, bounces, or terminal 0/1 jumps:
/// `required_lp_equity >= sum_long_max_profit + sum_short_max_profit + accrued_funding_reserve_usdc`.
pub fn total_required_lp_reserve(
    sum_long_max_profit: u64,
    sum_short_max_profit: u64,
    accrued_funding_reserve_usdc: u64,
) -> Result<u64> {
    sum_long_max_profit
        .checked_add(sum_short_max_profit)
        .and_then(|v| v.checked_add(accrued_funding_reserve_usdc))
        .ok_or_else(|| error!(ProbPerpsError::MathOverflow))
}

/// Computes signed unrealized PnL (6-dp USDC) for `qty` contracts at `exit_price_bps`.
pub fn compute_pnl_usdc(side: u8, qty: u64, entry_price_bps: u16, exit_price_bps: u16) -> Result<i64> {
    let diff_bps: i128 = match side {
        SIDE_LONG => (exit_price_bps as i128) - (entry_price_bps as i128),
        SIDE_SHORT => (entry_price_bps as i128) - (exit_price_bps as i128),
        _ => return err!(ProbPerpsError::InvalidSide),
    };
    let raw = (qty as i128)
        .checked_mul(diff_bps)
        .ok_or(ProbPerpsError::MathOverflow)?
        / (BPS_DENOM as i128);
    i64::try_from(raw).map_err(|_| error!(ProbPerpsError::MathOverflow))
}

/// Computes signed funding owed by a trader (> 0 => trader pays, < 0 => trader receives credit).
/// Accumulator `cum_funding` is scaled by FUNDING_SCALE = 1e12 per 1_000_000 (1 whole contract).
pub fn compute_funding_owed_usdc(
    qty: u64,
    current_cum_funding: i128,
    entry_cum_funding: i128,
) -> Result<i64> {
    let delta = current_cum_funding
        .checked_sub(entry_cum_funding)
        .ok_or(ProbPerpsError::MathOverflow)?;
    let num = (qty as i128)
        .checked_mul(delta)
        .ok_or(ProbPerpsError::MathOverflow)?;
    let denom = FUNDING_SCALE
        .checked_mul(PRICE_SCALE as i128)
        .ok_or(ProbPerpsError::MathOverflow)?;
    // Round conservatively against trader on positive owed (ceil), floor on credit
    let owed = if num > 0 {
        (num + denom - 1) / denom
    } else {
        num / denom
    };
    i64::try_from(owed).map_err(|_| error!(ProbPerpsError::MathOverflow))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_norm_cdf_bps_accuracy_and_symmetry() {
        assert_eq!(norm_cdf_bps(0), 5000);
        assert_eq!(norm_cdf_bps(1_000_000), 8413); // Phi(1.0) = 0.841345
        assert_eq!(norm_cdf_bps(-1_000_000), 1587); // Phi(-1.0) = 0.158655
        assert_eq!(norm_cdf_bps(500_000), 6915); // Phi(0.5) = 0.691462
        assert_eq!(norm_cdf_bps(-500_000), 3085); // Phi(-0.5) = 0.308538
        assert_eq!(norm_cdf_bps(4_000_000), MAX_PRICE_BPS);
        assert_eq!(norm_cdf_bps(-4_000_000), MIN_PRICE_BPS);
    }

    #[test]
    fn test_dynamic_leverage_compression() {
        // Center P=50%, plenty of time => full 5.00x
        assert_eq!(compute_max_leverage_bps(5000, 200_000, 172_800, 50_000), 50_000);
        // Tail P=90%, plenty of time => 1 + 4 * 0.36 = 2.44x (24_400 bps)
        assert_eq!(compute_max_leverage_bps(9000, 200_000, 172_800, 50_000), 24_400);
        // P=50%, 1/4 of ramp time => sqrt(0.25)=0.5 => 1 + 4*0.5 = 3.00x (30_000 bps)
        assert_eq!(compute_max_leverage_bps(5000, 43_200, 172_800, 50_000), 30_000);
        // Inside cutoff => strictly 1.00x
        assert_eq!(compute_max_leverage_bps(5000, 0, 172_800, 50_000), 10_000);
    }

    #[test]
    fn test_pm_amm_snapshot_accrual_invariance() {
        let mut data = vec![0u8; 429];
        data[0..8].copy_from_slice(&PM_AMM_MARKET_DISCRIMINATOR);
        let end_ts: i64 = 1_800_000_000;
        let last_ts: i64 = end_ts - 10_000; // sqrt(10_000) = 100
        let scale_48: u128 = 1u128 << 48;
        let l_zero: u128 = 1_000_000 * scale_48; // L_last = 1_000_000 * 100 = 100_000_000
        // Set reserve_no - reserve_yes = +50_000_000 => z = +0.5 => Phi(0.5) = 69.15%
        let r_yes: u128 = 100_000_000 * scale_48;
        let r_no: u128 = 150_000_000 * scale_48;
        data[PM_AMM_END_TS_OFFSET..PM_AMM_END_TS_OFFSET + 8].copy_from_slice(&end_ts.to_le_bytes());
        data[PM_AMM_L_ZERO_OFFSET..PM_AMM_L_ZERO_OFFSET + 16].copy_from_slice(&l_zero.to_le_bytes());
        data[PM_AMM_RESERVE_YES_OFFSET..PM_AMM_RESERVE_YES_OFFSET + 16].copy_from_slice(&r_yes.to_le_bytes());
        data[PM_AMM_RESERVE_NO_OFFSET..PM_AMM_RESERVE_NO_OFFSET + 16].copy_from_slice(&r_no.to_le_bytes());
        data[PM_AMM_LAST_ACCRUAL_TS_OFFSET..PM_AMM_LAST_ACCRUAL_TS_OFFSET + 8].copy_from_slice(&last_ts.to_le_bytes());

        let snap = parse_pm_amm_snapshot(&data).unwrap();
        assert!(!snap.resolved);
        assert!((snap.z_spot - 500_000).abs() <= 2);
        assert_eq!(snap.spot_price_bps, 6915);
    }

    #[test]
    fn test_jump_risk_fee_zero_at_1x_and_monotonic() {
        assert_eq!(compute_jump_risk_fee_usdc(SIDE_LONG, 10_000_000, 5000, 10_000).unwrap(), 0);
        let f2 = compute_jump_risk_fee_usdc(SIDE_LONG, 10_000_000, 5000, 20_000).unwrap();
        let f5 = compute_jump_risk_fee_usdc(SIDE_LONG, 10_000_000, 5000, 50_000).unwrap();
        assert!(f2 > 0);
        assert!(f5 > f2);
    }
}
