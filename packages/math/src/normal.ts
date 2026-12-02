/**
 * High-precision standard normal PDF, CDF, and inverse CDF (probit) in pure TypeScript.
 *
 * - `erfc` uses W. J. Cody's rational Chebyshev approximation (Algorithm 715),
 *   accurate to ~1e-15 across the full IEEE-754 double range.
 * - `normInv` uses Peter Acklam's rational approximation followed by 1 Halley
 *   refinement step, achieving full float64 precision (~1e-16).
 */

const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);
const INV_SQRT_2 = Math.SQRT1_2;

// Cody's rational Chebyshev coefficients for erf/erfc
const ERF_A = [
  3.1611237438705656,
  1.13864154151050156e2,
  3.77485237685302021e2,
  3.20937758913846947e3,
  1.85777706184603153e-1,
];
const ERF_B = [
  2.36012909523441209e1,
  2.44024637934444173e2,
  1.28261652607737228e3,
  2.84423683343917062e3,
];

const ERFC_C = [
  5.64188496988670089e-1,
  8.88314979438837594,
  6.61191906371416295e1,
  2.98635138197400131e2,
  8.8195222124176909e2,
  1.71204761263407058e3,
  2.05107837782607147e3,
  1.23033935479799725e3,
  2.15311535474403846e-8,
];
const ERFC_D = [
  1.57449261107098347e1,
  1.17693950891312499e2,
  5.37181101862009858e2,
  1.62138957456669019e3,
  3.29079923573345963e3,
  4.36261909014324716e3,
  3.43936767414372164e3,
  1.23033935480374942e3,
];

const ERFC_P = [
  3.05326634961232344e-1,
  3.60344899949804439e-1,
  1.25781726111229246e-1,
  1.60837851487422766e-2,
  6.58749161529837803e-4,
  1.63153871373020978e-2,
];
const ERFC_Q = [
  2.56852019228982242,
  1.87295284992346047,
  5.27905102951428412e-1,
  6.05183413124413191e-2,
  2.33520497626869185e-3,
];

const THRESHOLD = 0.46875;
const XBIG = 26.543;
const INV_SQRT_PI = 0.56418958354775628695;

/**
 * Complementary error function erfc(x) via Cody's rational Chebyshev approximation.
 */
export function erfc(x: number): number {
  if (Number.isNaN(x)) return Number.NaN;
  const y = Math.abs(x);

  if (y <= THRESHOLD) {
    const z = y * y;
    let xnum = ERF_A[4] * z;
    let xden = z;
    for (let i = 0; i < 3; i++) {
      xnum = (xnum + ERF_A[i]) * z;
      xden = (xden + ERF_B[i]) * z;
    }
    const erfVal = (x * (xnum + ERF_A[3])) / (xden + ERF_B[3]);
    return 1 - erfVal;
  }

  if (y <= 4.0) {
    let xnum = ERFC_C[8] * y;
    let xden = y;
    for (let i = 0; i < 7; i++) {
      xnum = (xnum + ERFC_C[i]) * y;
      xden = (xden + ERFC_D[i]) * y;
    }
    const res = (xnum + ERFC_C[7]) / (xden + ERFC_D[7]);
    const ysq = Math.trunc(y * 16) / 16;
    const del = (y - ysq) * (y + ysq);
    const val = Math.exp(-ysq * ysq) * Math.exp(-del) * res;
    return x < 0 ? 2 - val : val;
  }

  if (y >= XBIG) {
    return x < 0 ? 2 : 0;
  }

  const z = 1 / (y * y);
  let xnum = ERFC_P[5] * z;
  let xden = z;
  for (let i = 0; i < 4; i++) {
    xnum = (xnum + ERFC_P[i]) * z;
    xden = (xden + ERFC_Q[i]) * z;
  }
  const res = (z * (xnum + ERFC_P[4])) / (xden + ERFC_Q[4]);
  const corr = (INV_SQRT_PI - res) / y;
  const ysq = Math.trunc(y * 16) / 16;
  const del = (y - ysq) * (y + ysq);
  const val = Math.exp(-ysq * ysq) * Math.exp(-del) * corr;
  return x < 0 ? 2 - val : val;
}

/** Standard normal PDF: φ(x) = (1 / √(2π)) exp(-x² / 2). */
export function normPdf(x: number): number {
  return INV_SQRT_2PI * Math.exp(-0.5 * x * x);
}

/** Standard normal CDF: Φ(x) = ½ erfc(-x / √2). */
export function normCdf(x: number): number {
  if (Number.isNaN(x)) return Number.NaN;
  if (x === Number.POSITIVE_INFINITY) return 1;
  if (x === Number.NEGATIVE_INFINITY) return 0;
  return 0.5 * erfc(-x * INV_SQRT_2);
}

// Peter Acklam's rational approximation coefficients for Φ⁻¹(p)
const ACKLAM_A = [
  -3.969683028665376e1,
  2.209460984245205e2,
  -2.759285104469687e2,
  1.38357751867269e2,
  -3.066479806614716e1,
  2.506628277459239,
];
const ACKLAM_B = [
  -5.447609879822406e1,
  1.615858368580409e2,
  -1.556989798598866e2,
  6.680131188771972e1,
  -1.328068155288572e1,
];
const ACKLAM_C = [
  -7.784894002430293e-3,
  -3.223964580411365e-1,
  -2.400758277161838,
  -2.549732539343734,
  4.374664141464968,
  2.938163982698783,
];
const ACKLAM_D = [
  7.784695709041462e-3,
  3.224671290700398e-1,
  2.445134137142996,
  3.754408661907416,
];

const P_LOW = 0.02425;
const P_HIGH = 1 - P_LOW;

/**
 * Standard normal inverse CDF Φ⁻¹(p) via Peter Acklam's rational approximation
 * refined with 1 Halley step.
 */
export function normInv(p: number): number {
  if (Number.isNaN(p) || p < 0 || p > 1) {
    throw new RangeError(`normInv probability must be in [0, 1], received ${p}`);
  }
  if (p === 0) return Number.NEGATIVE_INFINITY;
  if (p === 1) return Number.POSITIVE_INFINITY;
  if (p === 0.5) return 0;

  let x: number;
  if (p < P_LOW) {
    const q = Math.sqrt(-2 * Math.log(p));
    x =
      (((((ACKLAM_C[0] * q + ACKLAM_C[1]) * q + ACKLAM_C[2]) * q + ACKLAM_C[3]) *
        q +
        ACKLAM_C[4]) *
        q +
        ACKLAM_C[5]) /
      ((((ACKLAM_D[0] * q + ACKLAM_D[1]) * q + ACKLAM_D[2]) * q + ACKLAM_D[3]) *
        q +
        1);
  } else if (p <= P_HIGH) {
    const q = p - 0.5;
    const r = q * q;
    x =
      ((((((ACKLAM_A[0] * r + ACKLAM_A[1]) * r + ACKLAM_A[2]) * r + ACKLAM_A[3]) *
        r +
        ACKLAM_A[4]) *
        r +
        ACKLAM_A[5]) *
        q) /
      (((((ACKLAM_B[0] * r + ACKLAM_B[1]) * r + ACKLAM_B[2]) * r + ACKLAM_B[3]) *
        r +
        ACKLAM_B[4]) *
        r +
        1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x =
      -(
        (((((ACKLAM_C[0] * q + ACKLAM_C[1]) * q + ACKLAM_C[2]) * q + ACKLAM_C[3]) *
          q +
          ACKLAM_C[4]) *
          q +
          ACKLAM_C[5]) /
        ((((ACKLAM_D[0] * q + ACKLAM_D[1]) * q + ACKLAM_D[2]) * q + ACKLAM_D[3]) *
          q +
          1)
      );
  }

  // 1 Halley refinement step:
  // f(x) = Φ(x) - p, f'(x) = φ(x), f''(x) = -x φ(x)
  // u = (Φ(x) - p) / φ(x), x <- x - u / (1 + 0.5 * x * u)
  const pdf = normPdf(x);
  if (pdf > 0) {
    const e = normCdf(x) - p;
    const u = e / pdf;
    x -= u / (1 + 0.5 * x * u);
  }
  return x;
}
