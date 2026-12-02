#!/usr/bin/env python3
"""
ProbOption V3.1 — BVN Pricing Verification Oracle against SciPy.

Evaluates the compiled TypeScript `@prob-option/math` engine across a 500-point
boundary grid:
  - P0 in [0.02, 0.98] (10 points, including both endpoints)
  - K  in [0.02, 0.98] (10 points, including both endpoints)
  - alpha in {0.01, 0.25, 0.50, 0.90, 0.99} (5 points covering both |rho| < 0.925 and |rho| >= 0.925)

Asserts:
  1. max_abs_err <= 1e-8 vs scipy.stats.multivariate_normal (Call, Put, and raw bvnCdf)
  2. Put-Call parity |(C - P) - (P0 - K)| < 1e-12 across all 500 points
  3. Bounded-outcome superhedging ceilings:
       C <= P0 * (1 - K)   and   P <= K * (1 - P0)
  4. Intrinsic lower bounds:
       C >= max(0, P0 - K) and   P >= max(0, K - P0)
"""

from __future__ import annotations

import json
import math
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.stats import multivariate_normal, norm


REPO_ROOT = Path(__file__).resolve().parent.parent


def build_grid() -> list[dict[str, float]]:
    p0_vals = np.linspace(0.02, 0.98, 10)
    k_vals = np.linspace(0.02, 0.98, 10)
    # 0.90 -> rho = 0.94868 >= 0.925; 0.99 -> rho = 0.99499 >= 0.925
    alpha_vals = [0.01, 0.25, 0.50, 0.90, 0.99]

    points: list[dict[str, float]] = []
    for p0 in p0_vals:
        for k in k_vals:
            for alpha in alpha_vals:
                points.append({
                    "p0": float(round(p0, 12)),
                    "k": float(round(k, 12)),
                    "alpha": float(alpha),
                })
    assert len(points) == 500, f"Expected 500 grid points, got {len(points)}"
    return points


def eval_ts_math(points: list[dict[str, float]]) -> list[dict[str, float]]:
    node_script = r"""
import { bvnCdf, normInv, priceCall, pricePut, callCeiling, putCeiling } from "./packages/math/dist/index.js";

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  const pts = JSON.parse(raw);
  const out = pts.map(({ p0, k, alpha }) => {
    const x0 = normInv(p0);
    const xk = normInv(k);
    const rho = Math.sqrt(alpha);
    const d2 = (x0 - Math.sqrt(1 - alpha) * xk) / rho;
    return {
      call: priceCall(p0, k, alpha),
      put: pricePut(p0, k, alpha),
      bvnPos: bvnCdf(x0, d2, rho),
      bvnNeg: bvnCdf(x0, -d2, -rho),
      callCap: callCeiling(p0, k),
      putCap: putCeiling(p0, k),
    };
  });
  process.stdout.write(JSON.stringify(out));
});
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", node_script],
        input=json.dumps(points),
        text=True,
        capture_output=True,
        cwd=str(REPO_ROOT),
        check=True,
    )
    return json.loads(proc.stdout)


def main() -> int:
    dist_entry = REPO_ROOT / "packages" / "math" / "dist" / "index.js"
    if not dist_entry.exists():
        print("Building @prob-option/math first...", file=sys.stderr)
        subprocess.run(
            ["npm", "run", "build", "--workspace=@prob-option/math"],
            cwd=str(REPO_ROOT),
            check=True,
        )

    points = build_grid()
    ts_results = eval_ts_math(points)

    max_err_call = 0.0
    max_err_put = 0.0
    max_err_bvn = 0.0
    max_parity_err = 0.0
    worst_case: dict[str, float] = {}

    for pt, res in zip(points, ts_results):
        p0 = pt["p0"]
        k = pt["k"]
        alpha = pt["alpha"]

        x0 = float(norm.ppf(p0))
        xk = float(norm.ppf(k))
        rho = math.sqrt(alpha)
        d2 = (x0 - math.sqrt(1.0 - alpha) * xk) / rho

        scipy_bvn_pos = float(
            multivariate_normal.cdf([x0, d2], mean=[0.0, 0.0], cov=[[1.0, rho], [rho, 1.0]])
        )
        scipy_bvn_neg = float(
            multivariate_normal.cdf([x0, -d2], mean=[0.0, 0.0], cov=[[1.0, -rho], [-rho, 1.0]])
        )
        scipy_call = scipy_bvn_pos - k * float(norm.cdf(d2))
        scipy_put = k * float(norm.cdf(-d2)) - scipy_bvn_neg

        err_call = abs(res["call"] - scipy_call)
        err_put = abs(res["put"] - scipy_put)
        err_bvn = max(abs(res["bvnPos"] - scipy_bvn_pos), abs(res["bvnNeg"] - scipy_bvn_neg))
        parity_err = abs((res["call"] - res["put"]) - (p0 - k))

        if err_call > max_err_call:
            max_err_call = err_call
            worst_case = {"p0": p0, "k": k, "alpha": alpha, "rho": rho, "err": err_call}
        max_err_put = max(max_err_put, err_put)
        max_err_bvn = max(max_err_bvn, err_bvn)
        max_parity_err = max(max_parity_err, parity_err)

        # Bounded-outcome superhedging ceilings & intrinsic bounds
        c_cap = p0 * (1.0 - k)
        p_cap = k * (1.0 - p0)
        assert res["call"] >= max(0.0, p0 - k) - 1e-15, f"Call below intrinsic at {pt}"
        assert res["call"] <= c_cap + 1e-15, f"Call exceeded ceiling at {pt}: {res['call']} > {c_cap}"
        assert res["put"] >= max(0.0, k - p0) - 1e-15, f"Put below intrinsic at {pt}"
        assert res["put"] <= p_cap + 1e-15, f"Put exceeded ceiling at {pt}: {res['put']} > {p_cap}"

    max_abs_err = max(max_err_call, max_err_put, max_err_bvn)

    print("=== ProbOption V3.1 BVN SciPy Verification (500-pt Boundary Grid) ===")
    print(f"Grid points evaluated : {len(points)}")
    print(f"Max Call abs error    : {max_err_call:.3e}  (limit <= 1.000e-08)")
    print(f"Max Put  abs error    : {max_err_put:.3e}  (limit <= 1.000e-08)")
    print(f"Max BVN  abs error    : {max_err_bvn:.3e}  (limit <= 1.000e-08)")
    print(f"Max Put-Call parity   : {max_parity_err:.3e}  (limit <  1.000e-12)")
    print(f"Worst Call point      : {worst_case}")

    assert max_abs_err <= 1e-8, f"FAILED: max_abs_err {max_abs_err:.3e} > 1e-8"
    assert max_parity_err < 1e-12, f"FAILED: max_parity_err {max_parity_err:.3e} >= 1e-12"
    print("PASS: All 500 boundary points verified against scipy.stats.multivariate_normal.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
