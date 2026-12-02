/**
 * Standard Bivariate Normal CDF Φ₂(h, k; ρ) = P(X ≤ h, Y ≤ k) for Corr(X, Y) = ρ.
 *
 * Uses 10-point Gauss-Legendre quadrature on Plackett's integral for |ρ| < 0.925,
 * and switches to Genz's (2004) complementary tail transform on [0, arccos|ρ|]
 * (with analytical leading-order singularity extraction) for |ρ| ≥ 0.925.
 */

import { normCdf } from "./normal.js";

const TWO_PI = 2 * Math.PI;
const SQRT_TWO_PI = Math.sqrt(TWO_PI);

// 10-point Gauss-Legendre nodes & weights on [-1, 1]
const GL10_X: readonly number[] = [
  -0.97390652851717174,
  -0.86506336668898454,
  -0.67940956829902444,
  -0.43339539412924721,
  -0.14887433898163122,
  0.14887433898163122,
  0.43339539412924721,
  0.67940956829902444,
  0.86506336668898454,
  0.97390652851717174,
];

const GL10_W: readonly number[] = [
  0.06667134430868814,
  0.14945134915058039,
  0.21908636251598201,
  0.26926671930999652,
  0.29552422471475281,
  0.29552422471475281,
  0.26926671930999652,
  0.21908636251598201,
  0.14945134915058039,
  0.06667134430868814,
];

function clamp01(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

/**
 * Computes Φ₂(h, k; ρ) for ρ ∈ [0, 1].
 */
function bvnCdfNonNegativeRho(h: number, k: number, rho: number): number {
  if (rho === 0) {
    return normCdf(h) * normCdf(k);
  }
  if (rho >= 1) {
    return normCdf(Math.min(h, k));
  }

  if (rho < 0.925) {
    // 10-point Gauss-Legendre on Plackett's integral with r = sin(t), t ∈ [0, arcsin(ρ)]
    const asr = Math.asin(rho);
    const halfAsr = 0.5 * asr;
    const hs = 0.5 * (h * h + k * k);
    const hk = h * k;

    let sum = 0;
    for (let i = 0; i < 10; i++) {
      const t = halfAsr * (1 + GL10_X[i]);
      const sn = Math.sin(t);
      const cs = Math.cos(t);
      sum += GL10_W[i] * Math.exp((sn * hk - hs) / (cs * cs));
    }

    return clamp01(normCdf(h) * normCdf(k) + (halfAsr / TWO_PI) * sum);
  }

  // |ρ| ≥ 0.925: Genz (2004) complementary tail transform over ψ ∈ [0, arccos(ρ)]
  // parameterized via u = sin(ψ) ∈ [0, a] where a = sin(arccos(ρ)) = √((1-ρ)(1+ρ)).
  const a = Math.sqrt((1 - rho) * (1 + rho));
  const diff = h - k;
  const bs = diff * diff;
  const hk = h * k;
  const c = (4 - hk) / 8;
  const dd = (12 - hk) / 16;

  let bvn = 0;
  const asr = -0.5 * (bs / (a * a) + hk);
  if (asr > -100) {
    bvn =
      a *
      Math.exp(asr) *
      (1 -
        (c * (bs - a * a) * (1 - (dd * bs) / 5)) / 3 +
        (c * dd * a * a * a * a) / 5);
  }

  if (-hk < 100) {
    const b = Math.abs(diff);
    bvn -=
      Math.exp(-0.5 * hk) *
      SQRT_TWO_PI *
      normCdf(-b / a) *
      b *
      (1 - (c * bs * (1 - (dd * bs) / 5)) / 3);
  }

  // Smooth residual integral over u ∈ [0, a] using 10-point Gauss-Legendre
  const halfA = 0.5 * a;
  for (let i = 0; i < 10; i++) {
    const u = halfA * (1 + GL10_X[i]);
    const xs = u * u;
    const rs = Math.sqrt(1 - xs);
    const asrI = -0.5 * (bs / xs + hk);
    if (asrI > -100) {
      bvn +=
        halfA *
        GL10_W[i] *
        Math.exp(asrI) *
        (Math.exp((-hk * (1 - rs)) / (2 * (1 + rs))) / rs -
          (1 + c * xs * (1 + dd * xs)));
    }
  }

  return clamp01(normCdf(Math.min(h, k)) - bvn / TWO_PI);
}

/**
 * Standard Bivariate Normal CDF Φ₂(h, k; ρ) = P(X ≤ h, Y ≤ k) with Corr(X, Y) = ρ ∈ [-1, 1].
 */
export function bvnCdf(h: number, k: number, rho: number): number {
  if (Number.isNaN(h) || Number.isNaN(k) || Number.isNaN(rho)) {
    return Number.NaN;
  }
  if (rho < -1 || rho > 1) {
    throw new RangeError(`bvnCdf correlation rho must be in [-1, 1], received ${rho}`);
  }
  if (h === Number.NEGATIVE_INFINITY || k === Number.NEGATIVE_INFINITY) {
    return 0;
  }
  if (h === Number.POSITIVE_INFINITY) {
    return normCdf(k);
  }
  if (k === Number.POSITIVE_INFINITY) {
    return normCdf(h);
  }
  if (rho < 0) {
    // Exact identity: P(X ≤ h, Y ≤ k) = P(X ≤ h) - P(X ≤ h, -Y ≤ -k)
    // Also preserves Put-Call parity to machine epsilon.
    return clamp01(normCdf(h) - bvnCdfNonNegativeRho(h, -k, -rho));
  }
  return bvnCdfNonNegativeRho(h, k, rho);
}
