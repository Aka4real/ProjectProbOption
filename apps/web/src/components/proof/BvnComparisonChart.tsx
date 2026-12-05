"use client";

import { useMemo, useState } from "react";
import { callCeiling, normCdf, priceCall } from "@prob-option/math";
import { Badge } from "../ui/Primitives";

/**
 * Naive unbounded Black-Scholes call price on S = P0 with volatility sigma,
 * shown solely to contrast against ProbOption's bounded BVN model.
 */
function naiveBlackScholesCall(p0: number, k: number, sigmaSqrtT: number): number {
  if (p0 <= 1e-6) return 0;
  const d1 = (Math.log(p0 / k) + 0.5 * sigmaSqrtT * sigmaSqrtT) / sigmaSqrtT;
  const d2 = d1 - sigmaSqrtT;
  return p0 * normCdf(d1) - k * normCdf(d2);
}

/**
 * "Why $PREDICT pm-AMM?" & Interactive BVN Bounded vs Unbounded Black-Scholes Explorer
 * (Section 4.4.3 of Master_Design_Specification.md), computed live via @prob-option/math.
 */
export function BvnComparisonChart() {
  const [strike, setStrike] = useState(0.5);
  const [alpha, setAlpha] = useState(0.72); // √((T_opt - t) / (T_event - t))
  const naiveSigmaSqrtT = 1.45;

  const chart = useMemo(() => {
    const W = 560;
    const H = 236;
    const padL = 48;
    const padR = 18;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const N = 64;
    const ps = Array.from({ length: N + 1 }, (_, i) => 0.01 + (0.98 * i) / N);
    const bvnYs = ps.map((p) => priceCall(p, strike, alpha));
    const ceilYs = ps.map((p) => callCeiling(p, strike));
    const bsYs = ps.map((p) => naiveBlackScholesCall(p, strike, naiveSigmaSqrtT));

    const maxY = Math.max(0.65, ...bsYs, ...ceilYs) * 1.08;
    const toX = (p: number) => padL + p * plotW;
    const toY = (v: number) => padT + ((maxY - v) / maxY) * plotH;

    const buildPath = (ys: number[]) =>
      ps
        .map((p, i) => `${i === 0 ? "M" : "L"}${toX(p).toFixed(1)},${toY(ys[i]).toFixed(1)}`)
        .join(" ");

    const violationPoints = ps
      .map((p, i) => ({ p, bs: bsYs[i], ceil: ceilYs[i] }))
      .filter((pt) => pt.bs > pt.ceil + 1e-4);

    let violationPoly = "";
    if (violationPoints.length > 1) {
      const upper = violationPoints.map((pt) => `${toX(pt.p).toFixed(1)},${toY(pt.bs).toFixed(1)}`);
      const lower = [...violationPoints]
        .reverse()
        .map((pt) => `${toX(pt.p).toFixed(1)},${toY(pt.ceil).toFixed(1)}`);
      violationPoly = [...upper, ...lower].join(" ");
    }

    const maxViolation = Math.max(0, ...ps.map((_, i) => bsYs[i] - ceilYs[i]));

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      maxY,
      toX,
      toY,
      bvnPath: buildPath(bvnYs),
      ceilPath: buildPath(ceilYs),
      bsPath: buildPath(bsYs),
      violationPoly,
      maxViolation,
      atmBvn: priceCall(0.5, strike, alpha),
      yTicks: [0, 0.25, 0.5, Math.min(0.75, Math.floor(maxY * 4) / 4)],
    };
  }, [alpha, strike]);

  return (
    <section className="space-y-6">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Editorial Math Explanation */}
        <div className="editorial-card rounded-2xl p-5 space-y-4 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[18px] font-bold tracking-[-0.015em] text-[#141413]">
              Why $PREDICT pm-AMM &amp; BVN?
            </h2>
            <Badge tone="info">GAUSSIAN SCORE DNA</Badge>
          </div>

          <p className="text-[13px] leading-6 text-[#57534E]">
            Spark&apos;s <span className="font-mono font-medium text-[#141413]">$PREDICT</span>{" "}
            pm-AMM models event probabilities via a Gaussian score process{" "}
            <span className="font-mono text-[#141413]">Pₜ = Φ(Zₜ / (σ√(T − t)))</span>. ProbOption
            shares the exact same probability dynamics, pricing options via closed-form Bivariate
            Normal (BVN) integration so quotes never breach binary outcome bounds.
          </p>

          <div className="rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] p-3.5 space-y-2 text-[12px]">
            <p className="font-bold text-[#141413]">Bounded-Outcome Superhedging Ceilings</p>
            <div className="flex items-center justify-between font-mono text-[#0F766E]">
              <span>Call Ceiling</span>
              <span>C ≤ P₀ · (1 − K)</span>
            </div>
            <div className="flex items-center justify-between font-mono text-[#0F766E]">
              <span>Put Ceiling</span>
              <span>P ≤ K · (1 − P₀)</span>
            </div>
          </div>

          {/* Interactive Alpha Time-Ratio Slider */}
          <div className="rounded-xl border border-[#E7E5E0] bg-white p-3.5 space-y-2">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-semibold text-[#141413]">
                Time Ratio α = √((T_opt − t)/(T_ev − t))
              </span>
              <span className="font-mono font-bold tabular-nums text-[#0F766E]">
                {alpha.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0.2}
              max={0.95}
              step={0.05}
              value={alpha}
              onChange={(e) => setAlpha(Number(e.target.value))}
              aria-label="BVN time ratio alpha"
              className="editorial-range w-full"
            />
            <div className="flex justify-between font-mono text-[10px] text-[#8A8680]">
              <span>0.20 (Near Expiry)</span>
              <span>P₀=50% Fair: ${chart.atmBvn.toFixed(3)}</span>
              <span>0.95 (Full Catalyst)</span>
            </div>
          </div>

          <p className="text-[12px] leading-5 text-[#57534E]">
            Naive Black-Scholes assumes log-normal prices on{" "}
            <span className="font-mono">[0, ∞)</span>, assigning non-zero probability to YES &gt;
            $1.00 and breaking no-arbitrage ceilings by up to{" "}
            <span className="font-mono font-semibold tabular-nums text-[#B91C1C]">
              +${chart.maxViolation.toFixed(3)}
            </span>{" "}
            at K = {(strike * 100).toFixed(0)}¢.
          </p>
        </div>

        {/* Right: Live BVN vs Unbounded Black-Scholes SVG Chart */}
        <div className="editorial-card rounded-2xl p-5 space-y-3 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[15px] font-bold text-[#141413]">
                BVN Bounded Call vs. Unbounded Black-Scholes
              </h3>
              <p className="text-[12px] text-[#57534E]">
                Computed live in-browser with{" "}
                <span className="font-mono">@prob-option/math</span> (α = {alpha.toFixed(2)})
              </p>
            </div>
            <div className="editorial-well inline-flex rounded-full border border-[#E7E5E0] p-0.5">
              {[0.35, 0.5, 0.65].map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setStrike(k)}
                  className={`min-h-[30px] rounded-full px-2.5 font-mono text-[11px] font-semibold tabular-nums transition-colors ${
                    strike === k
                      ? "bg-white text-[#141413] shadow-2xs"
                      : "text-[#57534E] hover:text-[#141413]"
                  }`}
                >
                  K={(k * 100).toFixed(0)}¢
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-[#57534E]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#0F766E]" />
              BVN Bounded Price
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 border-t-2 border-dashed border-[#425F9B]" />
              No-Arb Ceiling P₀(1−K)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#B91C1C]" />
              Unbounded Black-Scholes (Violates Bound)
            </span>
          </div>

          <svg
            viewBox={`0 0 ${chart.W} ${chart.H}`}
            className="h-auto w-full select-none"
            role="img"
            aria-label="BVN bounded call price vs unbounded Black-Scholes chart"
          >
            {chart.yTicks.map((v, idx) => {
              const y = chart.toY(v);
              return (
                <g key={idx}>
                  <line
                    x1={chart.padL}
                    x2={chart.W - chart.padR}
                    y1={y}
                    y2={y}
                    stroke="#E7E5E0"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={chart.padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-[#57534E] font-mono text-[10px]"
                  >
                    ${v.toFixed(2)}
                  </text>
                </g>
              );
            })}

            {/* Shaded No-Arb Violation Zone */}
            {chart.violationPoly ? (
              <polygon points={chart.violationPoly} fill="#B91C1C" fillOpacity={0.12} />
            ) : null}

            {/* Superhedging Ceiling */}
            <path
              d={chart.ceilPath}
              fill="none"
              stroke="#425F9B"
              strokeWidth={1.6}
              strokeDasharray="5 4"
            />

            {/* Unbounded Black-Scholes */}
            <path
              d={chart.bsPath}
              fill="none"
              stroke="#B91C1C"
              strokeWidth={2}
              strokeLinecap="round"
            />

            {/* BVN Bounded Call */}
            <path
              d={chart.bvnPath}
              fill="none"
              stroke="#0F766E"
              strokeWidth={2.6}
              strokeLinecap="round"
            />

            {[0, 0.25, 0.5, 0.75, 1].map((p) => (
              <text
                key={p}
                x={chart.toX(p)}
                y={chart.H - 10}
                textAnchor="middle"
                className="fill-[#8A8680] font-mono text-[10px]"
              >
                {Math.round(p * 100)}%
              </text>
            ))}
          </svg>
        </div>
      </div>

      {/* Security & OSS Disclosures Anchor Section */}
      <section
        id="disclosures"
        className="editorial-card rounded-2xl p-5 space-y-2.5 text-[13px] leading-5 text-[#57534E]"
      >
        <h3 className="text-[15px] font-bold text-[#141413]">
          Security &amp; Open-Source Disclosures
        </h3>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong className="text-[#141413]">Unaudited Beta Software:</strong> ProbOption V3.1
            smart contracts are open-source and unaudited. Mainnet Beta enforces a strict{" "}
            <span className="font-mono font-medium text-[#141413]">$25 USDC</span> worst-case
            contractual liability cap per transaction (<span className="font-mono">max_notional_per_tx</span>).
          </li>
          <li>
            <strong className="text-[#141413]">Non-Blocking Emergency Pause:</strong> Admin pause
            can only halt new series creation, new asks, and new purchases. Exits, exercises, ask
            cancellations, and writer settlements remain 100% live on-chain.
          </li>
          <li>
            <strong className="text-[#141413]">Zero Margin Liquidation ≠ Risk-Free:</strong> Option
            buyers can lose up to 100% of upfront premium; writers accept physical settlement
            assignment risk at strike K.
          </li>
          <li>
            <strong className="text-[#141413]">Key Isolation:</strong> Public API servers hold
            zero private keys; all transactions are simulated (+15% CU buffer) and signed locally
            by your Solana wallet.
          </li>
        </ul>
      </section>
    </section>
  );
}
