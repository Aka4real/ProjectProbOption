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

export function PayoffChart({
  model,
  idPrefix = "option",
}: {
  model: PayoffPreviewModel | null;
  idPrefix?: string;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverProb, setHoverProb] = useState<number | null>(null);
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

    const primaryYs: number[] = [];
    const secondaryYs: number[] = [];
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
      secondaryLabel = "Unprotected YES";
      if (model.qty > 0) {
        const be = model.budgetUsdc / model.qty;
        breakevenProb = be >= 0 && be <= 1 ? be : null;
      }
    } else {
      secondaryLabel =
        timeShiftPct === 0 ? "Est. Value Today" : `Est. Value (+${timeShiftPct}% time)`;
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
        <p className="text-[13px] font-medium text-ink-secondary">
          Choose a strike and amount to preview your potential profit and loss.
        </p>
      </div>
    );
  }

  // Primary curve uses Electric Blue for Protected Bet, Call Emerald for Calls, Put Crimson for Puts
  const primaryStroke =
    model.mode === "protected-bet"
      ? "var(--color-accent)"
      : model.side === "call"
        ? "var(--color-call)"
        : "var(--color-put)";

  const secondaryStroke =
    model.mode === "protected-bet" ? "var(--color-ink-muted)" : "var(--color-accent-text)";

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
    <section className="editorial-card space-y-3.5 rounded-[24px] p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold tracking-[-0.015em] text-ink">
            {model.mode === "protected-bet"
              ? "Protected Bet vs. Unprotected YES"
              : `${model.side === "call" ? "Call" : "Put"} Payoff Curve`}
          </h2>
          <p className="inline-flex items-center gap-1.5 text-[12px] text-ink-muted">
            <Crosshair className="h-3.5 w-3.5" />
            Drag across <span className="font-mono tabular-nums">0%–100%</span> to inspect payout
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-ink-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: primaryStroke }}
            />
            At Expiry
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-0.5 w-3.5 border-t-2 border-dashed"
              style={{ borderColor: secondaryStroke }}
            />
            {chart.secondaryLabel}
          </span>
        </div>
      </div>

      {/* Live Scenario Readout Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface-muted/85 px-3.5 py-2.5 text-[12px]">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: primaryStroke }} />
          <span className="text-ink-secondary">
            {hoverProb != null ? "If YES settles at" : "Live YES odds"}
          </span>
          <span className="font-mono text-[13px] font-bold tabular-nums text-ink">
            {formatProbPct(activeProb, 1)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
          <span>
            <span className="font-sans text-ink-muted">Expiry P&amp;L: </span>
            <span
              className={`font-bold ${
                inspected.primary >= 0 ? "text-call" : "text-put"
              }`}
            >
              {formatSignedUsdc(inspected.primary, 2)}
            </span>
          </span>
          <span>
            <span className="font-sans text-ink-muted">{chart.secondaryLabel}: </span>
            <span className="font-semibold text-accent-text">
              {formatSignedUsdc(inspected.secondary, 2)}
            </span>
          </span>
        </div>
      </div>

      {/* Recessed Chart Stage */}
      <div className="w-full overflow-hidden rounded-2xl border border-border/80 bg-surface-muted/60 px-1.5 py-2">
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
          aria-label="Interactive option payoff preview chart"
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
                  stroke={isZero ? "var(--color-border-strong)" : "var(--color-border)"}
                  strokeWidth={isZero ? 1.25 : 1}
                  strokeDasharray={isZero ? "5 4" : "2 4"}
                />
                <text
                  x={chart.padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="var(--color-ink-muted)"
                  className="font-mono text-[10px]"
                >
                  {formatSignedUsdc(val, Math.abs(val) >= 10 ? 0 : 1)}
                </text>
              </g>
            );
          })}

          {/* Shaded profit & loss regions */}
          <polygon points={chart.profitPolygonPoints} fill="var(--color-call)" fillOpacity={0.12} />
          <polygon points={chart.lossPolygonPoints} fill="var(--color-put)" fillOpacity={0.07} />

          {/* Current YES vertical marker */}
          <line
            x1={chart.spotX}
            x2={chart.spotX}
            y1={chart.padT}
            y2={chart.H - chart.padB}
            stroke="var(--color-accent-text)"
            strokeOpacity={0.65}
            strokeWidth={1.2}
            strokeDasharray="3 3"
          />

          {/* Right/Spot pill badge */}
          <g transform={`translate(${Math.min(chart.W - 86, Math.max(chart.padL + 4, chart.spotX - 30))}, ${chart.padT - 12})`}>
            <rect
              x="0"
              y="0"
              width="66"
              height="18"
              rx="9"
              fill="var(--color-surface-elevated)"
              stroke="var(--color-accent-border)"
              strokeWidth="1"
            />
            <text
              x="33"
              y="12.5"
              textAnchor="middle"
              fill="var(--color-accent-text)"
              className="font-mono text-[9.5px] font-bold"
            >
              NOW {formatProbPct(model.spotYes, 0)}
            </text>
          </g>

          {/* Strike vertical marker */}
          <line
            x1={chart.strikeX}
            x2={chart.strikeX}
            y1={chart.padT}
            y2={chart.H - chart.padB}
            stroke="var(--color-ink-sand)"
            strokeOpacity={0.5}
            strokeWidth={1}
            strokeDasharray="2 3"
          />
          <text
            x={Math.min(chart.W - 66, Math.max(chart.padL + 4, chart.strikeX + 4))}
            y={chart.H - chart.padB - 6}
            fill="var(--color-ink-sand)"
            className="font-mono text-[10px] font-semibold"
          >
            {model.mode === "protected-bet" ? "Floor" : "Strike"} {formatCents(model.strike, 0)}
          </text>

          {/* Secondary curve */}
          <path
            d={chart.secondaryPath}
            fill="none"
            stroke={secondaryStroke}
            strokeWidth={1.75}
            strokeDasharray="5 4"
          />

          {/* Primary expiry PnL curve */}
          <path
            d={chart.primaryPath}
            fill="none"
            stroke={primaryStroke}
            strokeWidth={2.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Glowing live spot point on curve */}
          <circle
            cx={chart.spotX}
            cy={chart.toY(chart.evalAt(model.spotYes).primary)}
            r={8}
            fill={primaryStroke}
            fillOpacity={0.22}
          />
          <circle
            cx={chart.spotX}
            cy={chart.toY(chart.evalAt(model.spotYes).primary)}
            r={4}
            fill={primaryStroke}
            stroke="var(--color-surface)"
            strokeWidth={1.8}
          />

          {/* Break-even ring */}
          {chart.breakevenX != null ? (
            <circle
              cx={chart.breakevenX}
              cy={chart.zeroY}
              r={4}
              fill="var(--color-surface)"
              stroke={primaryStroke}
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
                stroke="var(--color-ink-sand)"
                strokeOpacity={0.45}
                strokeWidth={1}
              />
              <circle
                cx={inspectedX}
                cy={inspectedSecondaryY}
                r={3.5}
                fill={secondaryStroke}
                stroke="var(--color-surface)"
                strokeWidth={1.5}
              />
              <circle
                cx={inspectedX}
                cy={inspectedPrimaryY}
                r={5.2}
                fill={primaryStroke}
                stroke="var(--color-surface)"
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
              fill="var(--color-ink-muted)"
              className="font-mono text-[10px]"
            >
              {Math.round(p * 100)}%
            </text>
          ))}
        </svg>
      </div>

      {/* Compact Time-Shift Pills (Options Mode) */}
      {model.mode === "option" ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-full border border-border bg-surface-muted p-1">
            {[
              { label: "• LIVE", val: 0 },
              { label: "+25%", val: 25 },
              { label: "+50%", val: 50 },
              { label: "+75%", val: 75 },
              { label: "EXPIRY", val: 100 },
            ].map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => setTimeShiftPct(opt.val)}
                className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold transition-all ${
                  timeShiftPct === opt.val
                    ? "bg-contrast text-contrast-ink"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <input
            id={`${idPrefix}-timeshift-slider`}
            type="range"
            min="0"
            max="100"
            step="5"
            aria-label="Time elapsed preview"
            value={timeShiftPct}
            onChange={(e) => setTimeShiftPct(Number(e.target.value))}
            className="editorial-range hidden w-32 sm:block"
          />
        </div>
      ) : null}

      {/* Clean Bottom Metric Row */}
      <div className="grid grid-cols-3 gap-2 border-t border-border pt-3 text-[12px]">
        <div>
          <p className="text-ink-muted">
            {model.mode === "protected-bet" ? "Floor Strike" : "Strike"}
          </p>
          <p className="mt-0.5 font-mono font-bold tabular-nums text-ink-sand">
            {formatCents(model.strike, 0)}
          </p>
        </div>
        <div>
          <p className="text-ink-muted">Break-Even</p>
          <p className="mt-0.5 font-mono font-bold tabular-nums text-ink">
            {chart.breakevenProb != null ? formatProbPct(chart.breakevenProb, 1) : "—"}
          </p>
        </div>
        <div className="text-right">
          <p className="text-ink-muted">
            {model.mode === "protected-bet" ? "Guaranteed Floor" : "Max Loss"}
          </p>
          <p
            className={`mt-0.5 font-mono font-bold tabular-nums ${
              model.mode === "protected-bet" ? "text-accent-text" : "text-put"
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
