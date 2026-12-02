"use client";

import { useMemo } from "react";
import { computeAlpha, priceCall, pricePut } from "@prob-option/math";
import { formatCents, formatProbPct, formatSignedUsdc, formatUsdc } from "../../lib/format";

export type PayoffPreviewModel =
  | {
      mode: "protected-bet";
      spotYes: number;
      strike: number;
      budgetUsdc: number;
      qty: number;
      guaranteedFloorUsdc: number;
      maxLossUsdc: number;
      maxUpsideUsdc: number;
    }
  | {
      mode: "option";
      side: "call" | "put";
      spotYes: number;
      strike: number;
      qty: number;
      upfrontCostUsdc: number;
      optionExpiryTs: number;
      eventExpiryTs: number;
    };

/**
 * Editorial SVG Payoff & Live BVN Curve Chart.
 * Plots terminal payoff at option expiry across P in [0%, 100%] plus either:
 * - Unhedged YES baseline (Protected Bet mode), or
 * - Live BVN mark-to-market curve (10x Options mode).
 */
export function PayoffChart({ model }: { model: PayoffPreviewModel | null }) {
  const chart = useMemo(() => {
    if (!model) return null;

    const W = 560;
    const H = 228;
    const padL = 52;
    const padR = 18;
    const padT = 20;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const N = 60;
    const xs = Array.from({ length: N + 1 }, (_, i) => i / N);

    let primaryYs: number[] = [];
    let secondaryYs: number[] = [];
    let breakevenProb: number | null = null;
    let secondaryLabel = "";

    if (model.mode === "protected-bet") {
      // Net PnL at option expiry: qty * max(P, K) - budget
      primaryYs = xs.map((p) => model.qty * Math.max(p, model.strike) - model.budgetUsdc);
      // Unhedged comparison: buying spot YES with full budget (minus 2% fee)
      const unhedgedQty = model.spotYes > 0.01 ? (model.budgetUsdc * 0.98) / model.spotYes : 0;
      secondaryYs = xs.map((p) => unhedgedQty * p - model.budgetUsdc);
      secondaryLabel = "Unhedged YES";
      if (model.qty > 0) {
        const be = model.budgetUsdc / model.qty;
        breakevenProb = be >= 0 && be <= 1 ? be : null;
      }
    } else {
      // Option expiry PnL
      primaryYs = xs.map((p) => {
        const intrinsic =
          model.side === "call" ? Math.max(p - model.strike, 0) : Math.max(model.strike - p, 0);
        return model.qty * intrinsic - model.upfrontCostUsdc;
      });
      // Live BVN curve right now (time value convexity)
      const nowSec = Math.floor(Date.now() / 1000);
      const alpha =
        nowSec < model.optionExpiryTs
          ? computeAlpha(nowSec, model.optionExpiryTs, model.eventExpiryTs)
          : 0.001;
      secondaryYs = xs.map((p) => {
        const clamped = Math.min(0.999, Math.max(0.001, p));
        const fair =
          model.side === "call"
            ? priceCall(clamped, model.strike, alpha)
            : pricePut(clamped, model.strike, alpha);
        return model.qty * fair - model.upfrontCostUsdc;
      });
      secondaryLabel = "Live BVN Value";
      if (model.qty > 0) {
        const costPerUnit = model.upfrontCostUsdc / model.qty;
        const be =
          model.side === "call" ? model.strike + costPerUnit : model.strike - costPerUnit;
        breakevenProb = be >= 0 && be <= 1 ? be : null;
      }
    }

    const allVals = [...primaryYs, ...secondaryYs, 0];
    let minY = Math.min(...allVals);
    let maxY = Math.max(...allVals);
    if (Math.abs(maxY - minY) < 0.01) {
      minY -= 1;
      maxY += 1;
    } else {
      const pad = (maxY - minY) * 0.14;
      minY -= pad;
      maxY += pad;
    }

    const toX = (p: number) => padL + p * plotW;
    const toY = (v: number) => padT + ((maxY - v) / (maxY - minY)) * plotH;

    const primaryPath = xs
      .map((p, i) => `${i === 0 ? "M" : "L"}${toX(p).toFixed(1)},${toY(primaryYs[i]).toFixed(1)}`)
      .join(" ");
    const secondaryPath = xs
      .map((p, i) => `${i === 0 ? "M" : "L"}${toX(p).toFixed(1)},${toY(secondaryYs[i]).toFixed(1)}`)
      .join(" ");

    const zeroY = toY(0);
    const spotX = toX(model.spotYes);
    const strikeX = toX(model.strike);
    const breakevenX = breakevenProb != null ? toX(breakevenProb) : null;

    // Shaded profit area above 0
    const profitPolygonPoints = [
      ...xs.map((p, i) => `${toX(p).toFixed(1)},${toY(Math.max(0, primaryYs[i])).toFixed(1)}`),
      `${toX(1).toFixed(1)},${zeroY.toFixed(1)}`,
      `${toX(0).toFixed(1)},${zeroY.toFixed(1)}`,
    ].join(" ");

    const yTicks = [maxY, 0, minY];

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      zeroY,
      spotX,
      strikeX,
      breakevenX,
      breakevenProb,
      primaryPath,
      secondaryPath,
      profitPolygonPoints,
      secondaryLabel,
      yTicks,
      toX,
      toY,
    };
  }, [model]);

  if (!model || !chart) {
    return (
      <div className="rounded-2xl border border-[#E7E5E0] bg-white p-5">
        <p className="text-[13px] font-medium text-[#57534E]">
          Select a strike and enter an amount to preview your exact bounded payoff profile.
        </p>
      </div>
    );
  }

  const accentColor =
    model.mode === "option" && model.side === "put" ? "#B91C1C" : "#0F766E";

  return (
    <section className="rounded-2xl border border-[#E7E5E0] bg-white p-4 md:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-[#141413]">
            {model.mode === "protected-bet"
              ? "Protected Bet Payoff at Option Expiry"
              : `${model.side === "call" ? "Call" : "Put"} Option Payoff & Live BVN Curve`}
          </h2>
          <p className="text-[12px] text-[#57534E]">
            Bounded on <span className="font-mono tabular-nums">[0%, 100%]</span> YES probability ·
            Zero liquidation cliff
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-[#57534E]">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: accentColor }}
            />
            Expiry PnL
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 border-t-2 border-dashed border-[#425F9B]" />
            {chart.secondaryLabel}
          </span>
        </div>
      </div>

      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${chart.W} ${chart.H}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label="Probability option payoff chart"
        >
          {/* Horizontal grid + Y labels */}
          {chart.yTicks.map((val, idx) => {
            const y = chart.toY(val);
            const isZero = Math.abs(val) < 1e-6;
            return (
              <g key={idx}>
                <line
                  x1={chart.padL}
                  x2={chart.W - chart.padR}
                  y1={y}
                  y2={y}
                  stroke={isZero ? "#8A8680" : "#E7E5E0"}
                  strokeWidth={isZero ? 1.2 : 1}
                  strokeDasharray={isZero ? undefined : "3 3"}
                />
                <text
                  x={chart.padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-[#57534E] font-mono text-[10px]"
                >
                  {formatSignedUsdc(val, Math.abs(val) >= 10 ? 0 : 1)}
                </text>
              </g>
            );
          })}

          {/* Shaded profit region */}
          <polygon
            points={chart.profitPolygonPoints}
            fill={accentColor}
            fillOpacity={0.08}
          />

          {/* Spot P0 vertical marker */}
          <line
            x1={chart.spotX}
            x2={chart.spotX}
            y1={chart.padT}
            y2={chart.H - chart.padB}
            stroke="#425F9B"
            strokeWidth={1.2}
            strokeDasharray="3 3"
          />
          <text
            x={Math.min(chart.W - 58, Math.max(chart.padL + 4, chart.spotX + 4))}
            y={chart.padT + 11}
            className="fill-[#425F9B] font-mono text-[10px] font-medium"
          >
            Spot {formatProbPct(model.spotYes, 0)}
          </text>

          {/* Strike K vertical marker */}
          <line
            x1={chart.strikeX}
            x2={chart.strikeX}
            y1={chart.padT}
            y2={chart.H - chart.padB}
            stroke="#B45309"
            strokeWidth={1}
            strokeDasharray="2 3"
          />

          {/* Secondary curve (Unhedged YES or Live BVN value) */}
          <path
            d={chart.secondaryPath}
            fill="none"
            stroke="#425F9B"
            strokeWidth={1.75}
            strokeDasharray="5 4"
          />

          {/* Primary expiry PnL curve */}
          <path
            d={chart.primaryPath}
            fill="none"
            stroke={accentColor}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Breakeven dot */}
          {chart.breakevenX != null ? (
            <circle
              cx={chart.breakevenX}
              cy={chart.zeroY}
              r={4}
              fill="#FFFFFF"
              stroke={accentColor}
              strokeWidth={2}
            />
          ) : null}

          {/* X-axis labels */}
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

      {/* Bottom Metric Strip */}
      <div className="grid grid-cols-3 gap-2 border-t border-[#E7E5E0] pt-3 text-[12px]">
        <div>
          <p className="text-[#8A8680]">
            {model.mode === "protected-bet" ? "Floor Strike K" : "Strike K"}
          </p>
          <p className="mt-0.5 font-mono font-semibold tabular-nums text-[#141413]">
            {formatCents(model.strike, 0)}
          </p>
        </div>
        <div>
          <p className="text-[#8A8680]">Breakeven YES</p>
          <p className="mt-0.5 font-mono font-semibold tabular-nums text-[#141413]">
            {chart.breakevenProb != null ? formatProbPct(chart.breakevenProb, 1) : "—"}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[#8A8680]">
            {model.mode === "protected-bet" ? "Guaranteed Floor" : "Max Loss"}
          </p>
          <p
            className={`mt-0.5 font-mono font-semibold tabular-nums ${
              model.mode === "protected-bet" ? "text-[#0F766E]" : "text-[#B91C1C]"
            }`}
          >
            {model.mode === "protected-bet"
              ? formatUsdc(model.guaranteedFloorUsdc)
              : formatUsdc(model.upfrontCostUsdc)}
          </p>
        </div>
      </div>
    </section>
  );
}
