"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { computeMaxLeverage, DEFAULT_RAMP_SECS, type PerpSide } from "@prob-option/math";
import { formatProbPct, formatSignedUsdc, formatUsdc } from "../../lib/format";

export interface PerpPayoffPreviewModel {
  side: PerpSide;
  spotYes: number;
  entryMark: number;
  marginUsdc: number;
  qtyContracts: number;
  leverage: number;
  liqPrice: number;
  maxProfitUsdc: number;
  secsToCutoff: number;
  rampSecs?: number;
  baseMaxLeverage?: number;
}

export function PerpPayoffAndEnvelopeChart({
  model,
  idPrefix = "perp-chart",
}: {
  model: PerpPayoffPreviewModel | null;
  idPrefix?: string;
}) {
  const [tab, setTab] = useState<"payoff" | "envelope">("payoff");
  const [hoverProb, setHoverProb] = useState<number | null>(null);
  const [simHoursToCutoff, setSimHoursToCutoff] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const W = 560;
  const H = 228;
  const padL = 48;
  const padR = 18;
  const padT = 18;
  const padB = 30;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const updateHoverFromClientX = useCallback(
    (clientX: number) => {
      const el = svgRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const svgX = ((clientX - rect.left) / Math.max(1, rect.width)) * W;
      const p = Math.min(1, Math.max(0, (svgX - padL) / innerW));
      setHoverProb(p);
    },
    [innerW],
  );

  const evalPnl = useCallback(
    (p: number) => {
      if (!model) return { perpPnl: 0, spotPnl: 0 };
      const diff = model.side === "long" ? p - model.entryMark : model.entryMark - p;
      const rawPerp = model.qtyContracts * diff;
      const knockedOut =
        model.leverage > 1.001 &&
        (model.side === "long" ? p <= model.liqPrice : p >= model.liqPrice);
      const perpPnl = knockedOut
        ? -model.marginUsdc
        : Math.max(-model.marginUsdc, Math.min(model.maxProfitUsdc, rawPerp));

      const unit1x = model.side === "long" ? model.entryMark : 1 - model.entryMark;
      const spotQty = unit1x > 0 ? model.marginUsdc / unit1x : 0;
      const spotPnl = spotQty * diff;
      return { perpPnl, spotPnl };
    },
    [model],
  );

  const payoffData = useMemo(() => {
    if (!model) return null;
    const pts: Array<{ p: number; perp: number; spot: number }> = [];
    for (let i = 0; i <= 100; i++) {
      const p = i / 100;
      const { perpPnl, spotPnl } = evalPnl(p);
      pts.push({ p, perp: perpPnl, spot: spotPnl });
    }
    const vals = pts.flatMap((d) => [d.perp, d.spot, 0]);
    const yMin = Math.min(...vals, -Math.max(1, model.marginUsdc));
    const yMax = Math.max(...vals, Math.max(1, model.marginUsdc));
    const yPad = (yMax - yMin) * 0.12 || 1;
    return { pts, yLo: yMin - yPad, yHi: yMax + yPad };
  }, [evalPnl, model]);

  const effectiveTauSecs =
    simHoursToCutoff != null
      ? Math.max(0, simHoursToCutoff * 3_600)
      : (model?.secsToCutoff ?? DEFAULT_RAMP_SECS);

  const envelopeData = useMemo(() => {
    const ramp = model?.rampSecs ?? DEFAULT_RAMP_SECS;
    const baseMax = model?.baseMaxLeverage ?? 5.0;
    const mkCurve = (tau: number) => {
      const arr: Array<{ p: number; lev: number }> = [];
      for (let i = 0; i <= 100; i++) {
        const p = i / 100;
        arr.push({ p, lev: computeMaxLeverage(p, tau, ramp, baseMax).maxLeverage });
      }
      return arr;
    };
    return {
      full48h: mkCurve(ramp),
      mid12h: mkCurve(ramp * 0.25),
      live: mkCurve(effectiveTauSecs),
      baseMax,
    };
  }, [effectiveTauSecs, model]);

  if (!model || !payoffData) {
    return (
      <section className="editorial-card rounded-2xl p-5">
        <p className="text-[13px] font-semibold text-ink-secondary">
          Select a market to preview your potential profit, liquidation price, and max leverage.
        </p>
      </section>
    );
  }

  const xOf = (p: number) => padL + p * innerW;

  const inspectP = hoverProb ?? model.entryMark;
  const inspectPayoff = evalPnl(inspectP);
  const inspectEnv = computeMaxLeverage(
    inspectP,
    effectiveTauSecs,
    model.rampSecs ?? DEFAULT_RAMP_SECS,
    model.baseMaxLeverage ?? 5.0,
  );
  const sliderTauHours =
    simHoursToCutoff != null
      ? simHoursToCutoff
      : Math.min(48, Math.round((model.secsToCutoff / 3_600) * 10) / 10);

  const yOfPnl = (v: number) =>
    padT + ((payoffData.yHi - v) / Math.max(0.0001, payoffData.yHi - payoffData.yLo)) * innerH;
  const zeroY = yOfPnl(0);
  const perpPath = payoffData.pts
    .map((d, i) => `${i === 0 ? "M" : "L"}${xOf(d.p).toFixed(1)},${yOfPnl(d.perp).toFixed(1)}`)
    .join(" ");
  const spotPath = payoffData.pts
    .map((d, i) => `${i === 0 ? "M" : "L"}${xOf(d.p).toFixed(1)},${yOfPnl(d.spot).toFixed(1)}`)
    .join(" ");
  const areaPath = `${perpPath} L${xOf(1).toFixed(1)},${zeroY.toFixed(1)} L${xOf(0).toFixed(1)},${zeroY.toFixed(1)} Z`;

  const yOfLev = (lev: number) =>
    padT + ((envelopeData.baseMax + 0.3 - lev) / (envelopeData.baseMax - 0.5)) * innerH;
  const toEnvPath = (arr: Array<{ p: number; lev: number }>) =>
    arr.map((d, i) => `${i === 0 ? "M" : "L"}${xOf(d.p).toFixed(1)},${yOfLev(d.lev).toFixed(1)}`).join(" ");

  const gradId = `${idPrefix}-electric-fill`;

  return (
    <section className="editorial-card space-y-3 rounded-2xl p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold tracking-[-0.01em] text-ink">
            {tab === "payoff"
              ? "Perpetual Payoff vs. 1x Trade"
              : "Max Leverage by Market Odds"}
          </h2>
          <p className="text-[12px] text-ink-secondary">
            {tab === "payoff"
              ? "Hover or drag across 0%–100% · Your max loss is capped at posted margin"
              : "Adjust hours remaining to see how max leverage tapers down near close"}
          </p>
        </div>

        <div className="editorial-well inline-flex rounded-xl border border-border p-0.5 text-[11px] font-semibold">
          <button
            id={`${idPrefix}-tab-payoff`}
            type="button"
            onClick={() => setTab("payoff")}
            className={`min-h-[32px] rounded-lg px-2.5 transition-all ${
              tab === "payoff"
                ? "bg-surface-elevated text-ink shadow-2xs"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            Payoff Preview
          </button>
          <button
            id={`${idPrefix}-tab-envelope`}
            type="button"
            onClick={() => setTab("envelope")}
            className={`min-h-[32px] rounded-lg px-2.5 transition-all ${
              tab === "envelope"
                ? "bg-surface-elevated text-ink shadow-2xs"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            Max Leverage
          </button>
        </div>
      </div>

      {/* Time-Remaining Preview Slider */}
      {tab === "envelope" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-elevated/60 px-3.5 py-2 text-[12px]">
          <label htmlFor={`${idPrefix}-tau-slider`} className="font-semibold text-ink">
            Hours Before Close
          </label>
          <div className="flex min-w-[180px] flex-1 items-center gap-2.5">
            <span className="font-mono text-[10.5px] text-ink-muted">0h</span>
            <input
              id={`${idPrefix}-tau-slider`}
              type="range"
              min="0"
              max="48"
              step="1"
              value={sliderTauHours}
              onChange={(e) => setSimHoursToCutoff(Number(e.target.value))}
              className="editorial-range flex-1"
            />
            <span className="font-mono text-[10.5px] text-ink-muted">48h+</span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11.5px] tabular-nums">
            <span className="font-bold text-accent-text">
              {simHoursToCutoff == null ? "Live" : `${simHoursToCutoff}h left`}
            </span>
            {simHoursToCutoff != null ? (
              <button
                type="button"
                onClick={() => setSimHoursToCutoff(null)}
                className="font-sans text-[11px] font-semibold text-ink-sand hover:underline"
              >
                Reset
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Scenario Readout Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-muted/75 px-3 py-2 font-mono text-[12px] tabular-nums">
        <span className="font-semibold text-ink">
          {hoverProb != null ? "If YES is" : "Entry YES"} {formatProbPct(inspectP, 1)}
        </span>
        {tab === "payoff" ? (
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Perp ({model.leverage.toFixed(1)}x):{" "}
              <strong className={inspectPayoff.perpPnl >= 0 ? "text-call" : "text-put"}>
                {formatSignedUsdc(inspectPayoff.perpPnl)}
              </strong>
            </span>
            <span className="text-ink-secondary">
              1x Trade:{" "}
              <strong className="text-ink-sand">{formatSignedUsdc(inspectPayoff.spotPnl)}</strong>
            </span>
            {model.leverage > 1.001 ? (
              <span className="text-put">
                Liq: <strong>{formatProbPct(model.liqPrice, 1)}</strong>
              </span>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-accent-text">
              Max Leverage: <strong>{inspectEnv.maxLeverage.toFixed(2)}x</strong>
            </span>
          </div>
        )}
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full touch-none select-none overflow-visible"
        role="img"
        aria-label={
          tab === "payoff"
            ? "Interactive perpetual payoff preview chart"
            : "Max leverage by market odds chart"
        }
        onMouseMove={(e) => updateHoverFromClientX(e.clientX)}
        onMouseLeave={() => setHoverProb(null)}
        onTouchMove={(e) => {
          if (e.touches[0]) updateHoverFromClientX(e.touches[0].clientX);
        }}
        onTouchEnd={() => setHoverProb(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2F6BFF" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#2F6BFF" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {tab === "payoff" ? (
          <>
            {/* Zero PnL axis */}
            <line
              x1={padL}
              y1={zeroY}
              x2={W - padR}
              y2={zeroY}
              stroke="var(--color-border-strong)"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <text
              x={padL - 6}
              y={zeroY + 4}
              textAnchor="end"
              fill="var(--color-ink-muted)"
              className="font-mono text-[10px]"
            >
              $0
            </text>
            <text
              x={padL - 6}
              y={yOfPnl(payoffData.yHi * 0.9) + 4}
              textAnchor="end"
              fill="var(--color-call)"
              className="font-mono text-[10px]"
            >
              +{formatUsdc(payoffData.yHi * 0.9, 1)}
            </text>
            <text
              x={padL - 6}
              y={yOfPnl(-model.marginUsdc) + 4}
              textAnchor="end"
              fill="var(--color-put)"
              className="font-mono text-[10px]"
            >
              -{formatUsdc(model.marginUsdc, 1)}
            </text>

            {/* Liquidation vertical marker */}
            {model.leverage > 1.001 && model.liqPrice > 0.01 && model.liqPrice < 0.99 ? (
              <g>
                <line
                  x1={xOf(model.liqPrice)}
                  y1={padT}
                  x2={xOf(model.liqPrice)}
                  y2={H - padB}
                  stroke="var(--color-put)"
                  strokeWidth="1.25"
                  strokeDasharray="4 3"
                />
                <text
                  x={xOf(model.liqPrice)}
                  y={padT + 10}
                  textAnchor={model.liqPrice > 0.78 ? "end" : "start"}
                  dx={model.liqPrice > 0.78 ? -4 : 4}
                  fill="var(--color-put)"
                  className="font-mono text-[9.5px] font-semibold"
                >
                  Liq {formatProbPct(model.liqPrice, 0)}
                </text>
              </g>
            ) : null}

            {/* Area + Curves (Electric Blue hero line + Sand baseline) */}
            <path d={areaPath} fill={`url(#${gradId})`} />
            <path
              d={spotPath}
              fill="none"
              stroke="var(--color-ink-muted)"
              strokeWidth="1.6"
              strokeDasharray="5 4"
            />
            <path d={perpPath} fill="none" stroke="var(--color-accent)" strokeWidth="2.6" />

            {/* Entry dot */}
            <circle
              cx={xOf(model.entryMark)}
              cy={yOfPnl(0)}
              r="4"
              fill="var(--color-surface)"
              stroke="var(--color-ink-sand)"
              strokeWidth="2"
            />

            {/* Interactive Hover Crosshair */}
            {hoverProb != null ? (
              <g>
                <line
                  x1={xOf(hoverProb)}
                  y1={padT}
                  x2={xOf(hoverProb)}
                  y2={H - padB}
                  stroke="var(--color-ink-sand)"
                  strokeWidth="1"
                  strokeOpacity="0.4"
                />
                <circle
                  cx={xOf(hoverProb)}
                  cy={yOfPnl(inspectPayoff.perpPnl)}
                  r="4.5"
                  fill="var(--color-accent)"
                  stroke="var(--color-surface)"
                  strokeWidth="1.5"
                />
                <circle
                  cx={xOf(hoverProb)}
                  cy={yOfPnl(inspectPayoff.spotPnl)}
                  r="3.5"
                  fill="var(--color-ink-muted)"
                  stroke="var(--color-surface)"
                  strokeWidth="1.5"
                />
              </g>
            ) : null}
          </>
        ) : (
          <>
            {/* Horizontal grid lines for 1x..5x */}
            {[1, 2, 3, 4, 5].map((lv) => (
              <g key={lv}>
                <line
                  x1={padL}
                  y1={yOfLev(lv)}
                  x2={W - padR}
                  y2={yOfLev(lv)}
                  stroke="var(--color-border)"
                  strokeWidth="1"
                  strokeDasharray={lv === 1 ? undefined : "3 3"}
                />
                <text
                  x={padL - 6}
                  y={yOfLev(lv) + 3.5}
                  textAnchor="end"
                  fill="var(--color-ink-muted)"
                  className="font-mono text-[10px]"
                >
                  {lv}x
                </text>
              </g>
            ))}

            {/* 48h+ ceiling curve, 12h curve, and Electric Blue live curve */}
            <path
              d={toEnvPath(envelopeData.full48h)}
              fill="none"
              stroke="var(--color-ink-muted)"
              strokeOpacity={0.55}
              strokeWidth="1.4"
              strokeDasharray="4 4"
            />
            <path
              d={toEnvPath(envelopeData.mid12h)}
              fill="none"
              stroke="var(--color-ink-sand)"
              strokeOpacity={0.75}
              strokeWidth="1.5"
              strokeDasharray="6 3"
            />
            <path
              d={toEnvPath(envelopeData.live)}
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth="2.6"
            />

            {/* Active Market Dot */}
            <circle
              cx={xOf(model.spotYes)}
              cy={yOfLev(
                computeMaxLeverage(
                  model.spotYes,
                  model.secsToCutoff,
                  model.rampSecs ?? DEFAULT_RAMP_SECS,
                  model.baseMaxLeverage ?? 5.0,
                ).maxLeverage,
              )}
              r="5"
              fill="var(--color-accent)"
              stroke="var(--color-surface)"
              strokeWidth="2"
            />

            {hoverProb != null ? (
              <g>
                <line
                  x1={xOf(hoverProb)}
                  y1={padT}
                  x2={xOf(hoverProb)}
                  y2={H - padB}
                  stroke="var(--color-ink-sand)"
                  strokeWidth="1"
                  strokeOpacity="0.4"
                />
                <circle
                  cx={xOf(hoverProb)}
                  cy={yOfLev(inspectEnv.maxLeverage)}
                  r="4.5"
                  fill="var(--color-accent)"
                  stroke="var(--color-surface)"
                  strokeWidth="1.5"
                />
              </g>
            ) : null}
          </>
        )}

        {/* X-Axis probability ticks */}
        {[0, 0.25, 0.5, 0.75, 1].map((p) => (
          <text
            key={p}
            x={xOf(p)}
            y={H - 8}
            textAnchor="middle"
            fill="var(--color-ink-muted)"
            className="font-mono text-[10px]"
          >
            {Math.round(p * 100)}¢
          </text>
        ))}
      </svg>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 border-t border-border pt-2.5 text-[11px] text-ink-secondary">
        {tab === "payoff" ? (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-accent" />
              Perpetual ({model.leverage.toFixed(1)}x)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 border-t-2 border-dashed border-ink-muted" />
              1x Trade
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 border-t-2 border-dashed border-put" />
              Liquidation Price
            </span>
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-accent" />
              Current Limit
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 border-t-2 border-dashed border-ink-sand" />
              12h Before Close
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 border-t-2 border-dashed border-ink-muted" />
              48h+ Before Close (5x)
            </span>
          </>
        )}
      </div>
    </section>
  );
}
