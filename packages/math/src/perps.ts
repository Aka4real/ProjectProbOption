import { normCdf, normInv, normPdf } from "./normal.js";
import { computeAlpha, priceCall, pricePut } from "./pricing.js";

export type PerpSide = "long" | "short";

export const DEFAULT_BASE_MAX_LEVERAGE = 5.0;
export const DEFAULT_MAINT_MARGIN_RATE = 0.05; // 5% of 1x notional
export const DEFAULT_CUTOFF_SECS = 7_200; // 2 hours before event expiry
export const DEFAULT_RAMP_SECS = 48 * 3_600; // 48-hour leverage compression ramp
export const DEFAULT_SKEW_KAPPA_Z = 0.35; // max ±0.35σ shift in Gaussian z-space
export const DEFAULT_FUNDING_K_BPS_HR = 15; // 15 bps/hr per 1σ z-basis
export const DEFAULT_MAX_FUNDING_BPS_HR = 25; // ±25 bps/hr hard funding clamp
export const DEFAULT_JUMP_HORIZON_SECS = 1_800; // 30-min news-shock / keeper horizon

const Z_CLAMP = 4.0;
const EPS_P = 1e-4;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export interface MaxLeverageBreakdown {
  /** Final dynamic maximum leverage in [1.0, baseMaxLeverage]. */
  maxLeverage: number;
  /** Boundary factor 4 * P * (1 - P) in [0, 1]. */
  boundaryFactor: number;
  /** Time-to-cutoff decay factor min(1, sqrt(tau / rampSecs)) in [0, 1]. */
  timeFactor: number;
  /** True when inside the pre-resolution reduce-only cutoff window. */
  inCutoffWindow: boolean;
}

/**
 * Resolution-Aware Dynamic Leverage Compression L_max(P, tau):
 *
 *   L_max(P, tau) = 1 + (L_base - 1) * [4 * P * (1 - P)] * min(1, sqrt(tau / rampSecs))
 *
 * Smoothly compresses max leverage toward 1x near binary boundaries (0¢ / 100¢) and
 * inside the final 48h before the 2h pre-resolution cutoff, matching Spark $PREDICT pm-AMM's
 * sqrt(T - t) liquidity decay.
 */
export function computeMaxLeverage(
  spotYes: number,
  secsToCutoff: number,
  rampSecs: number = DEFAULT_RAMP_SECS,
  baseMaxLeverage: number = DEFAULT_BASE_MAX_LEVERAGE,
): MaxLeverageBreakdown {
  const p = clamp(spotYes, 0, 1);
  const boundaryFactor = clamp(4 * p * (1 - p), 0, 1);
  if (secsToCutoff <= 0) {
    return {
      maxLeverage: 1.0,
      boundaryFactor,
      timeFactor: 0,
      inCutoffWindow: true,
    };
  }
  const timeFactor = rampSecs > 0 ? Math.min(1, Math.sqrt(secsToCutoff / rampSecs)) : 1;
  const maxLeverage = 1 + Math.max(0, baseMaxLeverage - 1) * boundaryFactor * timeFactor;
  return {
    maxLeverage: Math.round(maxLeverage * 100) / 100,
    boundaryFactor,
    timeFactor,
    inCutoffWindow: false,
  };
}

export interface GaussianSkewMarkQuote {
  /** Underlying $PREDICT pm-AMM probability P_index in (0, 1). */
  indexPrice: number;
  /** Latent Gaussian score z_index = Phi^-1(P_index). */
  indexZ: number;
  /** Perp mark Gaussian score z_mark = clamp(z_index + kappaZ * skewRatio, -4, 4). */
  markZ: number;
  /** Bounded perp mark probability P_mark = Phi(z_mark) in (0, 1). */
  markPrice: number;
  /** Signed Gaussian basis z_mark - z_index. */
  zBasis: number;
  /** Clamped hourly funding rate (positive => longs pay shorts + LP). */
  hourlyFundingRate: number;
  /** Signed hourly funding rate in basis points. */
  hourlyFundingBps: number;
  /** Normalized OI skew ratio in [-1, 1]. */
  skewRatio: number;
}

/**
 * Gaussian-Score Skew Mark & Clamped Probit Funding Rate (solves arXiv:2605.10400 Funding Trilemma):
 *
 * Shifts perp mark in Spark pm-AMM's native Gaussian score space z = Phi^-1(P) so mark
 * strictly respects [0, 1] boundaries and funding retains economic force in the tails
 * without exploding to infinity near 0¢.
 */
export function computeGaussianSkewMark(
  spotYes: number,
  netSkewOi: number,
  skewScaleOi: number,
  opts?: {
    kappaZ?: number;
    fundingKBpsHr?: number;
    maxFundingBpsHr?: number;
  },
): GaussianSkewMarkQuote {
  const kappaZ = opts?.kappaZ ?? DEFAULT_SKEW_KAPPA_Z;
  const fundingKBpsHr = opts?.fundingKBpsHr ?? DEFAULT_FUNDING_K_BPS_HR;
  const maxFundingBpsHr = opts?.maxFundingBpsHr ?? DEFAULT_MAX_FUNDING_BPS_HR;

  const indexPrice = clamp(spotYes, EPS_P, 1 - EPS_P);
  const indexZ = clamp(normInv(indexPrice), -Z_CLAMP, Z_CLAMP);
  const skewRatio = skewScaleOi > 0 ? clamp(netSkewOi / skewScaleOi, -1, 1) : 0;
  const markZ = clamp(indexZ + kappaZ * skewRatio, -Z_CLAMP, Z_CLAMP);
  const markPrice = clamp(normCdf(markZ), 0.01, 0.99);
  const zBasis = markZ - indexZ;

  const rawFundingBps = fundingKBpsHr * zBasis;
  const hourlyFundingBps = clamp(rawFundingBps, -maxFundingBpsHr, maxFundingBpsHr);
  const hourlyFundingRate = hourlyFundingBps / 10_000;

  return {
    indexPrice,
    indexZ,
    markZ,
    markPrice,
    zBasis,
    hourlyFundingRate,
    hourlyFundingBps,
    skewRatio,
  };
}

/**
 * Computes exact 1x unlevered cost per binary contract:
 * - Long YES: entryPrice (max loss = entryPrice if P -> 0)
 * - Short YES (= Long NO): 1 - entryPrice (max loss = 1 - entryPrice if P -> 1)
 */
export function perpUnleveredUnitCost(side: PerpSide, entryPrice: number): number {
  const p = clamp(entryPrice, 0.01, 0.99);
  return side === "long" ? p : 1 - p;
}

/**
 * Computes deterministic isolated-margin liquidation / knockout probability price in [0, 1].
 * At leverage <= 1.0x, the position has zero liquidation price (0 for Long, 1 for Short).
 */
export function computeLiquidationPrice(
  side: PerpSide,
  entryPrice: number,
  leverage: number,
  maintMarginRate: number = DEFAULT_MAINT_MARGIN_RATE,
): number {
  const p = clamp(entryPrice, 0.01, 0.99);
  const lev = Math.max(1, leverage);
  if (lev <= 1.0001) {
    return side === "long" ? 0 : 1;
  }
  const unitCost = perpUnleveredUnitCost(side, p);
  const unitMargin = unitCost / lev;
  const maintPerContract = unitCost * maintMarginRate;
  const buffer = Math.max(0, unitMargin - maintPerContract);
  if (side === "long") {
    return clamp(p - buffer, 0, p);
  }
  return clamp(p + buffer, p, 1);
}

/**
 * Prices the trader's embedded gap-through-liquidation Put (Long) or Call (Short)
 * using ProbOption's exact closed-form BVN option pricer over the jump horizon.
 *
 * Returns per-contract USDC jump-risk spread (strictly 0 at 1x leverage).
 */
export function computeBvnJumpRiskPremium(
  side: PerpSide,
  spotYes: number,
  liqPrice: number,
  secsToExpiry: number,
  jumpHorizonSecs: number = DEFAULT_JUMP_HORIZON_SECS,
): number {
  const p0 = clamp(spotYes, 0.01, 0.99);
  if (side === "long" && liqPrice <= 0.005) return 0;
  if (side === "short" && liqPrice >= 0.995) return 0;

  const now = 0;
  const horizon = Math.max(60, Math.min(jumpHorizonSecs, Math.max(120, secsToExpiry * 0.25)));
  const eventEnd = Math.max(horizon + 60, secsToExpiry);
  const alphaJump = computeAlpha(now, horizon, eventEnd);
  if (alphaJump <= 0) return 0;

  const k = clamp(liqPrice, 0.01, 0.99);
  return side === "long" ? pricePut(p0, k, alphaJump) : priceCall(p0, k, alphaJump);
}

/**
 * Computes exact path-independent counterparty pool reserve requirement guaranteeing 100%
 * Zero-ADL solvency across BOTH binary endpoints (YES = $1, NO = $0) AND any arbitrary
 * sequence of early closes or price bounces:
 *   `lpEquity >= sumLongMaxProfit + sumShortMaxProfit + accruedFundingReserve`
 */
export function computeEndpointPoolReserve(params: {
  sumLongMaxProfit: number;
  sumShortMargin: number;
  sumShortMaxProfit: number;
  sumLongMargin: number;
  accruedFundingReserve?: number;
}): {
  worstCaseYesReserve: number;
  worstCaseNoReserve: number;
  requiredPoolReserve: number;
} {
  const fundingRes = Math.max(0, params.accruedFundingReserve ?? 0);
  const worstCaseYesReserve = Math.max(0, params.sumLongMaxProfit);
  const worstCaseNoReserve = Math.max(0, params.sumShortMaxProfit);
  return {
    worstCaseYesReserve,
    worstCaseNoReserve,
    requiredPoolReserve: worstCaseYesReserve + worstCaseNoReserve + fundingRes,
  };
}

export interface FundingTrilemmaPoint {
  prob: number;
  /** Naive linear basis |P_mark - P_index| (vanishes near 0¢ & 100¢). */
  linearBasisForce: number;
  /** Naive relative basis |P_mark - P_index| / min(P, 1-P) (diverges near boundaries). */
  relativeBasisForce: number;
  /** ProbOption clamped Gaussian-score funding force |Phi^-1(P_mark) - Phi^-1(P_index)|. */
  gaussianScoreForce: number;
  /** pm-AMM Gaussian liquidity density phi(Phi^-1(P)) for intuition. */
  pmAmmLiquidityDensity: number;
}

/**
 * Generates side-by-side comparison curves illustrating how ProbOption's Gaussian-Score
 * funding resolves the arXiv:2605.10400 Bounded-Support Funding Trilemma.
 */
export function computeFundingTrilemmaCurve(
  zSkew: number = 0.25,
  steps: number = 49,
): FundingTrilemmaPoint[] {
  const pts: FundingTrilemmaPoint[] = [];
  for (let i = 0; i < steps; i++) {
    const p = 0.02 + (0.96 * i) / (steps - 1);
    const z0 = normInv(p);
    const zMark = clamp(z0 + zSkew, -Z_CLAMP, Z_CLAMP);
    const pMark = normCdf(zMark);
    const absBasis = Math.abs(pMark - p);
    const boundaryDist = Math.max(0.01, Math.min(p, 1 - p));
    pts.push({
      prob: p,
      linearBasisForce: absBasis,
      relativeBasisForce: Math.min(3.5, absBasis / boundaryDist),
      gaussianScoreForce: Math.min(0.4, Math.abs(zMark - z0)),
      pmAmmLiquidityDensity: normPdf(z0),
    });
  }
  return pts;
}
