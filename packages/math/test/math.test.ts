import { describe, expect, it } from "vitest";
import {
  boundedCeilings,
  bvnCdf,
  callCeiling,
  computeAlpha,
  computeGreeks,
  impliedAlpha,
  normCdf,
  normInv,
  normPdf,
  priceCall,
  pricePut,
  putCeiling,
} from "../src/index.js";

describe("@prob-option/math — Normal primitives", () => {
  it("computes standard normal PDF and CDF accurately", () => {
    expect(normPdf(0)).toBeCloseTo(0.3989422804014327, 14);
    expect(normCdf(0)).toBeCloseTo(0.5, 15);
    expect(normCdf(1.959963984540054)).toBeCloseTo(0.975, 14);
    expect(normCdf(-1.959963984540054)).toBeCloseTo(0.025, 14);
    expect(normCdf(6)).toBeCloseTo(0.9999999990134123, 14);
    expect(normCdf(-6)).toBeCloseTo(9.86587645037698e-10, 18);
    expect(normCdf(Infinity)).toBe(1);
    expect(normCdf(-Infinity)).toBe(0);
  });

  it("inverts normCdf to ~1e-15 across interior and extreme tails (Acklam + Halley)", () => {
    const probs = [1e-12, 1e-6, 0.001, 0.02, 0.02424, 0.02426, 0.1, 0.25, 0.5, 0.75, 0.9, 0.97575, 0.98, 0.999, 1 - 1e-6];
    for (const p of probs) {
      const z = normInv(p);
      const back = normCdf(z);
      expect(Math.abs(back - p)).toBeLessThan(1e-14);
    }
    expect(normInv(0)).toBe(-Infinity);
    expect(normInv(1)).toBe(Infinity);
    expect(() => normInv(-0.01)).toThrow(RangeError);
    expect(() => normInv(1.01)).toThrow(RangeError);
  });
});

describe("@prob-option/math — Bivariate Normal CDF", () => {
  it("matches exact analytical special cases", () => {
    // Independent: Φ₂(h, k; 0) = Φ(h) Φ(k)
    expect(bvnCdf(0.7, -0.4, 0)).toBeCloseTo(normCdf(0.7) * normCdf(-0.4), 15);
    // Perfect positive correlation: Φ₂(h, k; 1) = Φ(min(h, k))
    expect(bvnCdf(0.7, -0.4, 1)).toBeCloseTo(normCdf(-0.4), 15);
    // Perfect negative correlation: Φ₂(h, k; -1) = max(0, Φ(h) + Φ(k) - 1)
    expect(bvnCdf(0.7, 0.4, -1)).toBeCloseTo(normCdf(0.7) + normCdf(0.4) - 1, 15);
    expect(bvnCdf(-0.7, -0.4, -1)).toBeCloseTo(0, 15);
    // Sheppard's exact median identity: Φ₂(0, 0; ρ) = 1/4 + arcsin(ρ)/(2π)
    for (const rho of [-0.99, -0.925, -0.5, 0, 0.5, 0.924, 0.925, 0.99, 0.999]) {
      const exact = 0.25 + Math.asin(rho) / (2 * Math.PI);
      expect(Math.abs(bvnCdf(0, 0, rho) - exact)).toBeLessThan(1e-10);
    }
  });

  it("is symmetric in (h, k) and continuous across the |ρ| = 0.925 branch boundary", () => {
    for (const rho of [-0.96, -0.925, -0.5, 0.5, 0.924999, 0.925001, 0.99]) {
      const a = bvnCdf(1.2, -0.5, rho);
      const b = bvnCdf(-0.5, 1.2, rho);
      expect(Math.abs(a - b)).toBeLessThan(1e-10);
    }
    const left = bvnCdf(0.8, 0.6, 0.9249999);
    const right = bvnCdf(0.8, 0.6, 0.9250001);
    expect(Math.abs(left - right)).toBeLessThan(1e-6);
  });
});

describe("@prob-option/math — BVN Option Pricing, Ceilings, Greeks & Implied Alpha", () => {
  it("enforces bounded-outcome superhedging ceilings and Put-Call parity across grid", () => {
    const gridP = [0.02, 0.15, 0.5, 0.85, 0.98];
    const gridK = [0.02, 0.2, 0.5, 0.8, 0.98];
    const gridA = [0, 0.01, 0.25, 0.5, 0.86, 0.95, 0.99, 1];

    for (const p0 of gridP) {
      for (const k of gridK) {
        const { callCeiling: cCap, putCeiling: pCap } = boundedCeilings(p0, k);
        expect(cCap).toBeCloseTo(callCeiling(p0, k), 15);
        expect(pCap).toBeCloseTo(putCeiling(p0, k), 15);

        let prevCall = -1;
        let prevPut = -1;
        for (const alpha of gridA) {
          const c = priceCall(p0, k, alpha);
          const p = pricePut(p0, k, alpha);

          // Intrinsic & superhedging ceiling invariants
          expect(c).toBeGreaterThanOrEqual(Math.max(0, p0 - k) - 1e-15);
          expect(c).toBeLessThanOrEqual(cCap + 1e-15);
          expect(p).toBeGreaterThanOrEqual(Math.max(0, k - p0) - 1e-15);
          expect(p).toBeLessThanOrEqual(pCap + 1e-15);

          // Put-Call parity: C - P = P₀ - K
          expect(Math.abs(c - p - (p0 - k))).toBeLessThan(1e-12);

          // Monotonicity in alpha
          expect(c).toBeGreaterThanOrEqual(prevCall - 1e-12);
          expect(p).toBeGreaterThanOrEqual(prevPut - 1e-12);
          prevCall = c;
          prevPut = p;
        }
      }
    }
  });

  it("matches analytical Greeks against central finite differences", () => {
    const epsP = 1e-6;
    const epsA = 1e-6;
    const cases: Array<[number, number, number]> = [
      [0.5, 0.5, 0.5],
      [0.3, 0.6, 0.25],
      [0.8, 0.4, 0.92],
      [0.15, 0.2, 0.97],
    ];

    for (const [p0, k, alpha] of cases) {
      const g = computeGreeks(p0, k, alpha);
      const fdDeltaCall = (priceCall(p0 + epsP, k, alpha) - priceCall(p0 - epsP, k, alpha)) / (2 * epsP);
      const fdDeltaPut = (pricePut(p0 + epsP, k, alpha) - pricePut(p0 - epsP, k, alpha)) / (2 * epsP);
      const fdVega = (priceCall(p0, k, alpha + epsA) - priceCall(p0, k, alpha - epsA)) / (2 * epsA);
      const fdGamma =
        (computeGreeks(p0 + epsP, k, alpha).deltaCall - computeGreeks(p0 - epsP, k, alpha).deltaCall) /
        (2 * epsP);

      expect(Math.abs(g.deltaCall - fdDeltaCall)).toBeLessThan(1e-6);
      expect(Math.abs(g.deltaPut - fdDeltaPut)).toBeLessThan(1e-6);
      expect(Math.abs(g.deltaCall - g.deltaPut - 1)).toBeLessThan(1e-15);
      expect(Math.abs(g.catalystVega - fdVega)).toBeLessThan(1e-5);
      expect(Math.abs(g.gamma - fdGamma)).toBeLessThan(1e-5);
      expect(g.catalystVega).toBeGreaterThan(0);
    }
  });

  it("recovers alpha via 3-step Newton-Raphson impliedAlpha for Calls and Puts", () => {
    const cases: Array<[number, number, number]> = [
      [0.5, 0.5, 0.1],
      [0.5, 0.5, 0.5],
      [0.5, 0.5, 0.95],
      [0.35, 0.55, 0.4],
      [0.7, 0.4, 0.75],
      [0.2, 0.8, 0.6],
      [0.85, 0.9, 0.92],
      [0.1, 0.15, 0.05],
    ];

    for (const [p0, k, alpha] of cases) {
      const c = priceCall(p0, k, alpha);
      const p = pricePut(p0, k, alpha);

      const invCall = impliedAlpha(p0, k, c, "call");
      const invPut = impliedAlpha(p0, k, p, "put");

      expect(Math.abs(invCall - alpha)).toBeLessThan(1e-6);
      expect(Math.abs(invPut - alpha)).toBeLessThan(1e-6);
      expect(Math.abs(priceCall(p0, k, invCall) - c)).toBeLessThan(1e-9);
      expect(Math.abs(pricePut(p0, k, invPut) - p)).toBeLessThan(1e-9);
    }

    expect(impliedAlpha(0.5, 0.5, 0, "call")).toBe(0);
    expect(impliedAlpha(0.5, 0.5, 0.25, "call")).toBe(1);
    expect(() => impliedAlpha(0.5, 0.5, 0.3, "call")).toThrow(RangeError);
  });

  it("computes computeAlpha accurately", () => {
    expect(computeAlpha(1000, 1500, 2000)).toBeCloseTo(0.5, 15);
    expect(computeAlpha(1500, 1500, 2000)).toBe(0);
    expect(() => computeAlpha(1000, 2000, 2000)).toThrow(RangeError);
  });
});
