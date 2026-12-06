import { describe, expect, it } from "vitest";
import {
  computeBvnJumpRiskPremium,
  computeEndpointPoolReserve,
  computeFundingTrilemmaCurve,
  computeGaussianSkewMark,
  computeLiquidationPrice,
  computeMaxLeverage,
  DEFAULT_RAMP_SECS,
} from "../src/index.js";

describe("@prob-option/math — Resolution-Aware Event Perps", () => {
  it("compresses max leverage smoothly near boundaries and resolution cutoff", () => {
    const centerFull = computeMaxLeverage(0.5, DEFAULT_RAMP_SECS * 2);
    expect(centerFull.maxLeverage).toBe(5.0);
    expect(centerFull.inCutoffWindow).toBe(false);

    // Near tail P = 90%: boundary factor = 4 * 0.9 * 0.1 = 0.36 -> L = 1 + 4*0.36 = 2.44x
    const tail = computeMaxLeverage(0.9, DEFAULT_RAMP_SECS * 2);
    expect(tail.maxLeverage).toBeCloseTo(2.44, 2);

    // 12h left (1/4 of 48h ramp): time factor = sqrt(0.25) = 0.5 -> L = 1 + 4*0.5 = 3.00x
    const nearExpiry = computeMaxLeverage(0.5, DEFAULT_RAMP_SECS / 4);
    expect(nearExpiry.maxLeverage).toBeCloseTo(3.0, 2);

    // Inside cutoff window -> strictly 1.0x reduce-only
    const cutoff = computeMaxLeverage(0.5, 0);
    expect(cutoff.maxLeverage).toBe(1.0);
    expect(cutoff.inCutoffWindow).toBe(true);
  });

  it("keeps Gaussian-score mark strictly inside (0, 1) and bounds funding rate", () => {
    const extremeLongSkew = computeGaussianSkewMark(0.95, 1_000_000, 100_000);
    expect(extremeLongSkew.markPrice).toBeGreaterThan(0.95);
    expect(extremeLongSkew.markPrice).toBeLessThanOrEqual(0.99);
    expect(extremeLongSkew.hourlyFundingBps).toBeGreaterThan(0);
    expect(extremeLongSkew.hourlyFundingBps).toBeLessThanOrEqual(25);

    const balanced = computeGaussianSkewMark(0.5, 0, 100_000);
    expect(balanced.markPrice).toBeCloseTo(0.5, 6);
    expect(balanced.hourlyFundingBps).toBeCloseTo(0, 6);
  });

  it("computes liquidation prices and BVN jump-risk spread monotonically with leverage", () => {
    // 1x has no liquidation & zero jump-risk spread
    expect(computeLiquidationPrice("long", 0.5, 1)).toBe(0);
    expect(computeLiquidationPrice("short", 0.5, 1)).toBe(1);
    expect(computeBvnJumpRiskPremium("long", 0.5, 0, 5 * 86_400)).toBe(0);

    const liq2x = computeLiquidationPrice("long", 0.5, 2);
    const liq5x = computeLiquidationPrice("long", 0.5, 5);
    expect(liq5x).toBeGreaterThan(liq2x);
    expect(liq5x).toBeLessThan(0.5);

    const jump2x = computeBvnJumpRiskPremium("long", 0.5, liq2x, 5 * 86_400);
    const jump5x = computeBvnJumpRiskPremium("long", 0.5, liq5x, 5 * 86_400);
    expect(jump5x).toBeGreaterThan(jump2x);
    expect(jump2x).toBeGreaterThanOrEqual(0);
  });

  it("enforces path-independent endpoint pool reserve solvency across both outcomes", () => {
    const res = computeEndpointPoolReserve({
      sumLongMaxProfit: 50,
      sumShortMargin: 15,
      sumShortMaxProfit: 30,
      sumLongMargin: 10,
      accruedFundingReserve: 2,
    });
    expect(res.worstCaseYesReserve).toBe(50);
    expect(res.worstCaseNoReserve).toBe(30);
    expect(res.requiredPoolReserve).toBe(82);
  });

  it("demonstrates Gaussian-score funding retains tail force where linear basis collapses", () => {
    const curve = computeFundingTrilemmaCurve(0.25, 25);
    const tailPt = curve[0]!; // P = 2%
    const midPt = curve[Math.floor(curve.length / 2)]!; // P = 50%
    // Linear basis collapses near 2% vs 50%
    expect(tailPt.linearBasisForce).toBeLessThan(midPt.linearBasisForce * 0.25);
    // Gaussian score force remains strong and constant (~0.25σ)
    expect(tailPt.gaussianScoreForce).toBeCloseTo(midPt.gaussianScoreForce, 2);
  });
});
