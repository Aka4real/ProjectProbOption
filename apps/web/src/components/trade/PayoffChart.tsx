"use client";

import { useMemo, useRef, useState } from "react";
import { computeAlpha, priceCall, pricePut } from "@prob-option/math";
import { Crosshair } from "lucide-react";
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
 * Interactive Editorial SVG Payoff & Live BVN Curve Chart with Hover/Touch Scenario Crosshair.
 * Plots terminal payoff at option expiry across P in [0%, 100%] plus either:
 * - Unhedged YES baseline (Protected Bet mode), or
 * - Live BVN mark-to-market curve (10x Options mode).
 */
export function PayoffChart({
  model,
  idPrefix = "option",
}: {
  model: PayoffPreviewModel | null;
  idPrefix?: string;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverProb, setHoverProb] = useState<number | null>(null);
  // Deribit Position Builder-inspired Time-Shift Simulator (0 = Now, 100 = Option Expiry)
  const [timeShiftPct, setTimeShiftPct] = useState<number>(0);

  const chart = useMemo(() => {
    if (!model) return null;

    const W = 600;
    const H = 244;
    const padL = 54;
    const padR = 20;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const N = 80;
    const xs = Array.from({ length: N + 1 }, (_, i) => i / N);

    let primaryYs: number[] = [];
    let secondaryYs: number[] = [];
    let breakevenProb: number | null = null;
    let secondaryLabel = "";

    const nowSec = Math.floor(Date.now() / 1000);
    const simulatedNowSec =
      model.mode === "option" && nowSec < model.optionExpiryTs
        ? Math.min(
            model.optionExpiryTs - 1,
            Math.floor(nowSec + ((model.optionExpiryTs - nowSec) * timeShiftPct) / 100),
          )
        : nowSec;
    const alpha =
      model.mode === "option" && simulatedNowSec < model.optionExpiryTs
        ? computeAlpha(simulatedNowSec, model.optionExpiryTs, model.eventExpiryTs)
        : 0.001;
    const unhedgedQty =
      model.mode === "protected-bet" && model.spotYes > 0.01
        ? (model.budgetUsdc * 0.98) / model.spotYes
        : 0;

    const evalAt = (p: number) => {
      if (model.mode === "protected-bet") {
        const primary = model.qty * Math.max(p, model.strike) - model.budgetUsdc;
        const secondary = unhedgedQty * p - model.budgetUsdc;
        return { primary, secondary };
      }
      const intrinsic =
        model.side === "call" ? Math.max(p - model.strike, 0) : Math.max(model.strike - p, 0);
      const primary = model.qty * intrinsic - model.upfrontCostUsdc;
      const clamped = Math.min(0.999, Math.max(0.001, p));
      const fair =
        timeShiftPct >= 99
          ? intrinsic
          : model.side === "call"
            ? priceCall(clamped, model.strike, alpha)
            : pricePut(clamped, model.strike, alpha);
      const secondary = model.qty * fair - model.upfrontCostUsdc;
      return { primary, secondary };
    };

    for (const p of xs) {
      const { primary, secondary } = evalAt(p);
      primaryYs.push(primary);
      secondaryYs.push(secondary);
    }

    if (model.mode === "protected-bet") {
      secondaryLabel = "Unhedged Spot YES";
      if (model.qty > 0) {
        const be = model.budgetUsdc / model.qty;
        breakevenProb = be >= 0 && be <= 1 ? be : null;
      }
    } else {
      secondaryLabel = timeShiftPct === 0 ? "Live BVN Mark" : `BVN Mark (+${timeShiftPct}% time)`;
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
      const pad = (maxY - minY) * 0.15;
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

    const profitPolygonPoints = [
      ...xs.map((p, i) => `${toX(p).toFixed(1)},${toY(Math.max(0, primaryYs[i])).toFixed(1)}`),
      `${toX(1).toFixed(1)},${zeroY.toFixed(1)}`,
      `${toX(0).toFixed(1)},${zeroY.toFixed(1)}`,
    ].join(" ");

    const lossPolygonPoints = [
      ...xs.map((p, i) => `${toX(p).toFixed(1)},${toY(Math.min(0, primaryYs[i])).toFixed(1)}`),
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
      plotW,
      zeroY,
      spotX,
      strikeX,
      breakevenX,
      breakevenProb,
      primaryPath,
      secondaryPath,
      profitPolygonPoints,
      lossPolygonPoints,
      secondaryLabel,
      yTicks,
      toX,
      toY,
      evalAt,
    };
  }, [model, timeShiftPct]);

  if (!model || !chart) {
    return (
      <div className="editorial-card rounded-2xl p-5">
        <p className="text-[13px] font-medium text-[#57534E]">
          Select an active option strike and enter a size to inspect your bounded payoff curve.
        </p>
      </div>
    );
  }

  const accentColor =
    model.mode === "option" && model.side === "put" ? "#B91C1C" : "#0F766E";

  const updatePointerProb = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * chart.W;
    const rawP = (svgX - chart.padL) / chart.plotW;
    setHoverProb(Math.min(1, Math.max(0, rawP)));
  };

  const activeProb = hoverProb ?? model.spotYes;
  const inspected = chart.evalAt(activeProb);
  const inspectedX = chart.toX(activeProb);
  const inspectedPrimaryY = chart.toY(inspected.primary);
  const inspectedSecondaryY = chart.toY(inspected.secondary);

  return (
    <section className="editorial-card rounded-2xl p-4 md:p-5 space-y-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold tracking-[-0.01em] text-[#141413]">
            {model.mode === "protected-bet"
              ? "Protected Bet Payoff vs. Unhedged Spot"
              : `${model.side === "call" ? "Call" : "Put"} Option Payoff & BVN Scenario Simulator`}
          </h2>
          <p className="inline-flex items-center gap-1.5 text-[12px] text-[#57534E]">
            <Crosshair className="h-3.5 w-3.5 text-[#8A8680]" />
            Drag or hover across <span className="font-mono tabular-nums">[0%, 100%]</span> to
            inspect any outcome scenario
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-[#57534E]">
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

      {/* Deribit-inspired In-Terminal Time-Shift Simulator (Options Mode) */}
      {model.mode === "option" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E7E5E0] bg-white px-3.5 py-2 text-[12px]">
          <label htmlFor={`${idPrefix}-timeshift-slider`} className="font-semibold text-[#141413]">
            Time-Decay Simulator
          </label>
          <div className="flex flex-1 items-center gap-2.5 min-w-[180px]">
            <span className="font-mono text-[10.5px] text-[#8A8680]">Now</span>
            <input
              id={`${idPrefix}-timeshift-slider`}
              type="range"
              min="0"
              max="100"
              step="5"
              value={timeShiftPct}
              onChange={(e) => setTimeShiftPct(Number(e.target.value))}
              className="editorial-range flex-1"
            />
            <span className="font-mono text-[10.5px] text-[#8A8680]">Expiry</span>
          </div>
          <span className="font-mono text-[11.5px] font-bold tabular-nums text-[#425F9B]">
            {timeShiftPct === 0 ? "Live Now" : timeShiftPct >= 99 ? "At Expiry" : `+${timeShiftPct}% elapsed`}
          </span>
        </div>
      ) : null}

      {/* Live Scenario Readout Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3.5 py-2 text-[12px]">
        <div className="flex items-center gap-2">
          <span className="text-[#57534E]">
            {hoverProb != null ? "Scenario YES =" : "At Spot YES ="}
          </span>
          <span className="font-mono font-bold tabular-nums text-[#141413]">
            {formatProbPct(activeProb, 1)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
          <span>
            <span className="font-sans text-[#8A8680]">Expiry PnL: </span>
            <span
              className={`font-bold ${
                inspected.primary >= 0 ? "text-[#0F766E]" : "text-[#B91C1C]"
              }`}
            >
              {formatSignedUsdc(inspected.primary, 2)}
            </span>
          </span>
          <span>
            <span className="font-sans text-[#8A8680]">{chart.secondaryLabel}: </span>
            <span className="font-semibold text-[#425F9B]">
              {formatSignedUsdc(inspected.secondary, 2)}
            </span>
          </span>
        </div>
      </div>

      <div className="w-full overflow-hidden">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${chart.W} ${chart.H}`}
          onMouseMove={(e) => updatePointerProb(e.clientX)}
          onMouseLeave={() => setHoverProb(null)}
          onTouchStart={(e) => {
            if (e.touches[0]) updatePointerProb(e.touches[0].clientX);
          }}
          onTouchMove={(e) => {
            if (e.touches[0]) updatePointerProb(e.touches[0].clientX);
          }}
          className="h-auto w-full cursor-crosshair select-none touch-pan-y"
          role="img"
          aria-label="Interactive probability option payoff chart"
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

          {/* Shaded profit & bounded loss regions */}
          <polygon points={chart.profitPolygonPoints} fill="#0F766E" fillOpacity={0.09} />
          <polygon points={chart.lossPolygonPoints} fill="#B91C1C" fillOpacity={0.045} />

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
            x={Math.min(chart.W - 62, Math.max(chart.padL + 4, chart.spotX + 4))}
            y={chart.padT + 11}
            className="fill-[#425F9B] font-mono text-[10px] font-semibold"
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
          <text
            x={Math.min(chart.W - 50, Math.max(chart.padL + 4, chart.strikeX + 4))}
            y={chart.H - chart.padB - 6}
            className="fill-[#B45309] font-mono text-[10px] font-semibold"
          >
            K={formatCents(model.strike, 0)}
          </text>

          {/* Secondary curve (Unhedged YES or Live BVN value) */}
          <path
            d={chart.secondaryPath}
            fill="none"
            stroke="#425F9B"
            strokeWidth={1.8}
            strokeDasharray="5 4"
          />

          {/* Primary expiry PnL curve */}
          <path
            d={chart.primaryPath}
            fill="none"
            stroke={accentColor}
            strokeWidth={2.6}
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

          {/* Interactive Crosshair Guide & Dots */}
          {hoverProb != null ? (
            <g>
              <line
                x1={inspectedX}
                x2={inspectedX}
                y1={chart.padT}
                y2={chart.H - chart.padB}
                stroke="#141413"
                strokeOpacity={0.35}
                strokeWidth={1}
              />
              <circle
                cx={inspectedX}
                cy={inspectedSecondaryY}
                r={3.5}
                fill="#425F9B"
                stroke="#FFFFFF"
                strokeWidth={1.5}
              />
              <circle
                cx={inspectedX}
                cy={inspectedPrimaryY}
                r={5}
                fill={accentColor}
                stroke="#FFFFFF"
                strokeWidth={2}
              />
            </g>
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
            {model.mode === "protected-bet" ? "Guaranteed Floor" : "Max Upfront Loss"}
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
