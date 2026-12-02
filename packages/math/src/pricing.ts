/**
 * ProbOption V3.1 Bivariate Normal (BVN) Prediction Market Option Pricer.
 *
 * Shares exact Gaussian latent-score DNA with Paradigm / Spark $PREDICT pm-AMM:
 *   P_t = Φ(Z_t / (σ √(T - t))),   α = (τ - t) / (T - t) ∈ (0, 1),   ρ = √α.
 *
 * Exact closed-form prices:
 *   C(P₀, K, α) = Φ₂(x₀, d₂; √α) - K · Φ(d₂)
 *   P(P₀, K, α) = K · Φ(-d₂) - Φ₂(x₀, -d₂; -√α)
 * where x₀ = Φ⁻¹(P₀), x_K = Φ⁻¹(K), d₂ = (x₀ - √(1 - α) · x_K) / √α,
 * and d₁ = (√(1 - α) · x₀ - x_K) / √α.
 *
 * Bounded-outcome superhedging ceilings (exact limits as α → 1⁻):
 *   Call: C ≤ P₀ (1 - K)
 *   Put:  P ≤ K (1 - P₀)
 */

import { bvnCdf } from "./bvn.js";
import { normCdf, normInv, normPdf } from "./normal.js";

export type OptionSide = "call" | "put";

export interface BoundedCeilings {
  callCeiling: number;
  putCeiling: number;
}

export interface BvnGreeks {
  /** ∂C / ∂P₀ = Φ(d₁) ∈ [0, 1] */
  deltaCall: number;
  /** ∂P / ∂P₀ = Φ(d₁) - 1 = -Φ(-d₁) ∈ [-1, 0] */
  deltaPut: number;
  /** ∂C / ∂α = ∂P / ∂α = φ(x₀) φ(d₁) / (2 √(α(1 - α))) > 0 */
  catalystVega: number;
  /** ∂²C / ∂P₀² = (φ(d₁) / φ(x₀)) √((1 - α) / α) */
  gamma: number;
  d1: number;
  d2: number;
}

function validateProbability(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0 || value >= 1) {
    throw new RangeError(`${name} must lie strictly inside (0, 1), received ${value}`);
  }
}

function validateAlpha(alpha: number): void {
  if (!Number.isFinite(alpha) || alpha < 0 || alpha > 1) {
    throw new RangeError(`alpha must lie in [0, 1], received ${alpha}`);
  }
}

/**
 * Bounded-outcome superhedging ceiling for a binary-event Call: C ≤ P₀ (1 - K).
 */
export function callCeiling(p0: number, strike: number): number {
  if (!Number.isFinite(p0) || p0 < 0 || p0 > 1) {
    throw new RangeError(`p0 must be in [0, 1], received ${p0}`);
  }
  if (!Number.isFinite(strike) || strike < 0 || strike > 1) {
    throw new RangeError(`strike must be in [0, 1], received ${strike}`);
  }
  return p0 * (1 - strike);
}

/**
 * Bounded-outcome superhedging ceiling for a binary-event Put: P ≤ K (1 - P₀).
 */
export function putCeiling(p0: number, strike: number): number {
  if (!Number.isFinite(p0) || p0 < 0 || p0 > 1) {
    throw new RangeError(`p0 must be in [0, 1], received ${p0}`);
  }
  if (!Number.isFinite(strike) || strike < 0 || strike > 1) {
    throw new RangeError(`strike must be in [0, 1], received ${strike}`);
  }
  return strike * (1 - p0);
}

/** Both bounded-outcome superhedging ceilings for a given (P₀, K). */
export function boundedCeilings(p0: number, strike: number): BoundedCeilings {
  return {
    callCeiling: callCeiling(p0, strike),
    putCeiling: putCeiling(p0, strike),
  };
}

/**
 * Information/variance fraction α = (optionExpiryTs - nowTs) / (eventExpiryTs - nowTs) ∈ [0, 1].
 */
export function computeAlpha(
  nowTs: number,
  optionExpiryTs: number,
  eventExpiryTs: number,
): number {
  if (optionExpiryTs >= eventExpiryTs) {
    throw new RangeError("optionExpiryTs must be strictly less than eventExpiryTs");
  }
  if (nowTs >= optionExpiryTs) return 0;
  const denom = eventExpiryTs - nowTs;
  const numer = optionExpiryTs - nowTs;
  return Math.max(0, Math.min(1, numer / denom));
}

/**
 * Exact BVN European Call price C(P₀, K, α).
 * Respects intrinsic floor max(0, P₀ - K) and bounded-outcome ceiling P₀ (1 - K).
 */
export function priceCall(p0: number, strike: number, alpha: number): number {
  validateProbability("p0", p0);
  validateProbability("strike", strike);
  validateAlpha(alpha);

  const intrinsic = Math.max(0, p0 - strike);
  const ceiling = callCeiling(p0, strike);
  if (alpha === 0) return intrinsic;
  if (alpha === 1) return ceiling;

  const x0 = normInv(p0);
  const xk = normInv(strike);
  const rho = Math.sqrt(alpha);
  const sqrtOneMinusAlpha = Math.sqrt(1 - alpha);
  const d2 = (x0 - sqrtOneMinusAlpha * xk) / rho;

  const raw = bvnCdf(x0, d2, rho) - strike * normCdf(d2);
  return Math.max(intrinsic, Math.min(ceiling, raw));
}

/**
 * Exact BVN European Put price P(P₀, K, α).
 * Computed directly via Φ₂(x₀, -d₂; -√α) and guaranteed to satisfy Put-Call parity
 * C - P = P₀ - K as well as intrinsic floor max(0, K - P₀) and ceiling K (1 - P₀).
 */
export function pricePut(p0: number, strike: number, alpha: number): number {
  validateProbability("p0", p0);
  validateProbability("strike", strike);
  validateAlpha(alpha);

  const intrinsic = Math.max(0, strike - p0);
  const ceiling = putCeiling(p0, strike);
  if (alpha === 0) return intrinsic;
  if (alpha === 1) return ceiling;

  const x0 = normInv(p0);
  const xk = normInv(strike);
  const rho = Math.sqrt(alpha);
  const sqrtOneMinusAlpha = Math.sqrt(1 - alpha);
  const d2 = (x0 - sqrtOneMinusAlpha * xk) / rho;

  const raw = strike * normCdf(-d2) - bvnCdf(x0, -d2, -rho);
  return Math.max(intrinsic, Math.min(ceiling, raw));
}

/** Price either a Call or a Put under the BVN model. */
export function priceOption(
  side: OptionSide,
  p0: number,
  strike: number,
  alpha: number,
): number {
  return side === "call" ? priceCall(p0, strike, alpha) : pricePut(p0, strike, alpha);
}

/**
 * Analytical BVN Greeks: Δ_Call, Δ_Put, Catalyst-Vega (∂V/∂α), and Gamma.
 */
export function computeGreeks(p0: number, strike: number, alpha: number): BvnGreeks {
  validateProbability("p0", p0);
  validateProbability("strike", strike);
  if (!Number.isFinite(alpha) || alpha <= 0 || alpha >= 1) {
    throw new RangeError(`computeGreeks requires alpha strictly in (0, 1), received ${alpha}`);
  }

  const x0 = normInv(p0);
  const xk = normInv(strike);
  const sqrtAlpha = Math.sqrt(alpha);
  const sqrtOneMinusAlpha = Math.sqrt(1 - alpha);

  const d1 = (sqrtOneMinusAlpha * x0 - xk) / sqrtAlpha;
  const d2 = (x0 - sqrtOneMinusAlpha * xk) / sqrtAlpha;

  const deltaCall = normCdf(d1);
  const deltaPut = deltaCall - 1;

  const phiX0 = normPdf(x0);
  const phiD1 = normPdf(d1);
  const catalystVega = (phiX0 * phiD1) / (2 * sqrtAlpha * sqrtOneMinusAlpha);
  const gamma = (phiD1 / phiX0) * (sqrtOneMinusAlpha / sqrtAlpha);

  return {
    deltaCall,
    deltaPut,
    catalystVega,
    gamma,
    d1,
    d2,
  };
}

/**
 * Inverts a market option price to implied information fraction α ∈ (0, 1)
 * using an exact ATM-calibrated seed + safeguarded 3-step Newton-Raphson
 * powered by analytical Catalyst-Vega.
 */
export function impliedAlpha(
  p0: number,
  strike: number,
  marketPrice: number,
  side: OptionSide = "call",
): number {
  validateProbability("p0", p0);
  validateProbability("strike", strike);
  if (!Number.isFinite(marketPrice)) {
    throw new RangeError(`marketPrice must be finite, received ${marketPrice}`);
  }

  const intrinsic = side === "call" ? Math.max(0, p0 - strike) : Math.max(0, strike - p0);
  const ceiling = side === "call" ? callCeiling(p0, strike) : putCeiling(p0, strike);

  if (marketPrice < intrinsic - 1e-12 || marketPrice > ceiling + 1e-12) {
    throw new RangeError(
      `marketPrice ${marketPrice} violates no-arbitrage bounds [${intrinsic}, ${ceiling}] for ${side}`,
    );
  }
  if (marketPrice <= intrinsic + 1e-14) return 0;
  if (marketPrice >= ceiling - 1e-14) return 1;

  // Normalized time value u ∈ (0, 1). Exact for P₀ = K = 0.5 via α = sin²(π u / 2).
  const u = (marketPrice - intrinsic) / (ceiling - intrinsic);
  const sinTerm = Math.sin(0.5 * Math.PI * u);
  let alpha = Math.min(1 - 1e-9, Math.max(1e-9, sinTerm * sinTerm));

  let lo = 1e-12;
  let hi = 1 - 1e-12;

  const evalFn = (a: number) => priceOption(side, p0, strike, a) - marketPrice;
  const f0 = evalFn(alpha);
  if (Math.abs(f0) < 1e-13) return alpha;
  if (f0 < 0) lo = alpha;
  else hi = alpha;

  // Tighten bracket when away from the ATM exact-seed regime so 3 Newton steps hit full precision
  const { catalystVega: v0 } = computeGreeks(p0, strike, alpha);
  if (v0 < 1e-4 || Math.abs(f0) > 1e-4 * (ceiling - intrinsic)) {
    const bisections = v0 < 1e-5 ? 12 : 7;
    for (let b = 0; b < bisections; b++) {
      const mid = 0.5 * (lo + hi);
      const fm = evalFn(mid);
      if (Math.abs(fm) < 1e-13) return mid;
      if (fm < 0) lo = mid;
      else hi = mid;
    }
    alpha = 0.5 * (lo + hi);
  }

  // 3-step Newton-Raphson with strict bracket safeguard
  for (let iter = 0; iter < 3; iter++) {
    const f = evalFn(alpha);
    if (Math.abs(f) < 1e-13) break;
    if (f < 0) lo = Math.max(lo, alpha);
    else hi = Math.min(hi, alpha);

    const { catalystVega } = computeGreeks(p0, strike, alpha);
    let next = catalystVega > 1e-14 ? alpha - f / catalystVega : 0.5 * (lo + hi);
    if (!(next > lo && next < hi)) {
      next = 0.5 * (lo + hi);
    }
    alpha = next;
  }

  return alpha;
}
