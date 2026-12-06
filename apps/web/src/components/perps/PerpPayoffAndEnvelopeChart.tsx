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

/**
 * Dual-mode Institutional SVG Analytics Chart for Event Perps:
 * - Tab 1: Interactive Payoff & Knockout Curve (Perp PnL vs 1x Spot across P in [0%, 100%])
 * - Tab 2: Resolution-Aware Leverage Envelope L_max(P, tau) showing boundary + time compression
 */
export function PerpPayoffAndEnvelopeChart({
  model,
  idPrefix = "perp-chart",
}: {
  model: PerpPayoffPreviewModel | null;
  idPrefix?: string;
}) {
  const [tab, setTab] = useState<"payoff" | "envelope">("payoff");
  const [hoverProb, setHoverProb] = useState<number | null>(null);
  // Deribit-inspired Time-to-Cutoff Stress Simulator (hours before 2h cutoff, 0..48h; null = live)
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

  // Payoff evaluation for any terminal / exit probability P in [0, 1]
  const evalPnl = useCallback(
    (p: number) => {
      if (!model) return { perpPnl: 0, spotPnl: 0 };
      const diff = model.side === "long" ? p - model.entryMark : model.entryMark - p;
      const rawPerp = model.qtyContracts * diff;
      // Zero-bad-debt isolated margin floor: loss strictly capped at -marginUsdc
      const knockedOut =
        model.leverage > 1.001 &&
        (model.side === "long" ? p <= model.liqPrice : p >= model.liqPrice);
      const perpPnl = knockedOut
        ? -model.marginUsdc
        : Math.max(-model.marginUsdc, Math.min(model.maxProfitUsdc, rawPerp));

      // 1x unlevered spot benchmark using the exact same margin capital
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
        <p className="text-[13px] font-semibold text-[#57534E]">
          Select an Event Perp market to inspect live payoff, knockout floor, and leverage compression.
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

  // Payoff SVG paths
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

  // Envelope SVG paths
  const yOfLev = (lev: number) =>
    padT + ((envelopeData.baseMax + 0.3 - lev) / (envelopeData.baseMax - 0.5)) * innerH;
  const toEnvPath = (arr: Array<{ p: number; lev: number }>) =>
    arr.map((d, i) => `${i === 0 ? "M" : "L"}${xOf(d.p).toFixed(1)},${yOfLev(d.lev).toFixed(1)}`).join(" ");

  return (
    <section className="editorial-card rounded-2xl p-4 md:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold tracking-[-0.01em] text-[#141413]">
            {tab === "payoff"
              ? "Event Perp Payoff vs. 1x Spot"
              : "Resolution-Aware Leverage Envelope L_max(P, τ)"}
          </h2>
          <p className="text-[12px] text-[#57534E]">
            {tab === "payoff"
              ? "Hover or drag across [0%, 100%] · Loss strictly capped at isolated margin (zero bad debt)"
              : "Drag τ hours to cutoff below to simulate automatic leverage compression toward 1x"}
          </p>
        </div>

        <div className="editorial-well inline-flex rounded-xl p-0.5 text-[11px] font-semibold">
          <button
            id={`${idPrefix}-tab-payoff`}
            type="button"
            onClick={() => setTab("payoff")}
            className={`min-h-[32px] rounded-lg px-2.5 transition-all ${
              tab === "payoff" ? "bg-white text-[#141413] shadow-2xs" : "text-[#57534E]"
            }`}
          >
            Payoff &amp; Knockout
          </button>
          <button
            id={`${idPrefix}-tab-envelope`}
            type="button"
            onClick={() => setTab("envelope")}
            className={`min-h-[32px] rounded-lg px-2.5 transition-all ${
              tab === "envelope" ? "bg-white text-[#141413] shadow-2xs" : "text-[#57534E]"
            }`}
          >
            L_max Envelope
          </button>
        </div>
      </div>

      {/* Deribit-inspired Time-to-Cutoff Stress Simulator */}
      {tab === "envelope" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E7E5E0] bg-white px-3.5 py-2 text-[12px]">
          <label htmlFor={`${idPrefix}-tau-slider`} className="font-semibold text-[#141413]">
            Time-to-Cutoff Stress (τ)
          </label>
          <div className="flex flex-1 items-center gap-2.5 min-w-[180px]">
            <span className="font-mono text-[10.5px] text-[#8A8680]">0h</span>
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
            <span className="font-mono text-[10.5px] text-[#8A8680]">48h+</span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11.5px] tabular-nums">
            <span className="font-bold text-[#0F766E]">
              {simHoursToCutoff == null ? "Live τ" : `τ = ${simHoursToCutoff}h`}
            </span>
            {simHoursToCutoff != null ? (
              <button
                type="button"
                onClick={() => setSimHoursToCutoff(null)}
                className="font-sans text-[11px] font-semibold text-[#425F9B] hover:underline"
              >
                Reset
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Live Scenario Telemetry Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2 font-mono text-[12px] tabular-nums">
        <span className="font-semibold text-[#141413]">
          {hoverProb != null ? "Scenario" : "Entry"} YES = {formatProbPct(inspectP, 1)}
        </span>
        {tab === "payoff" ? (
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Perp ({model.leverage.toFixed(1)}x):{" "}
              <strong
                className={inspectPayoff.perpPnl >= 0 ? "text-[#0F766E]" : "text-[#B91C1C]"}
              >
                {formatSignedUsdc(inspectPayoff.perpPnl)}
              </strong>
            </span>
            <span className="text-[#57534E]">
              1x Spot:{" "}
              <strong className="text-[#425F9B]">{formatSignedUsdc(inspectPayoff.spotPnl)}</strong>
            </span>
            {model.leverage > 1.001 ? (
              <span className="text-[#B45309]">
                Knockout: <strong>{formatProbPct(model.liqPrice, 1)}</strong>
              </span>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[#0F766E]">
              {simHoursToCutoff == null ? "Live" : "Sim"} L_max:{" "}
              <strong>{inspectEnv.maxLeverage.toFixed(2)}x</strong>
            </span>
            <span className="text-[#57534E]">
              4P(1−P) = <strong>{(inspectEnv.boundaryFactor * 100).toFixed(0)}%</strong>
            </span>
            <span className="text-[#425F9B]">
              √(τ/48h) = <strong>{(inspectEnv.timeFactor * 100).toFixed(0)}%</strong>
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
            ? "Interactive Event Perp Payoff vs 1x Spot chart"
            : "Resolution-Aware Dynamic Leverage Envelope chart"
        }
        onMouseMove={(e) => updateHoverFromClientX(e.clientX)}
        onMouseLeave={() => setHoverProb(null)}
        onTouchMove={(e) => {
          if (e.touches[0]) updateHoverFromClientX(e.touches[0].clientX);
        }}
        onTouchEnd={() => setHoverProb(null)}
      >
        <defs>
          <linearGradient id="perpFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0F766E" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#0F766E" stopOpacity="0.01" />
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
              stroke="#D6D3CD"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <text
              x={padL - 6}
              y={zeroY + 4}
              textAnchor="end"
              className="fill-[#8A8680] font-mono text-[10px]"
            >
              $0
            </text>
            <text
              x={padL - 6}
              y={yOfPnl(payoffData.yHi * 0.9) + 4}
              textAnchor="end"
              className="fill-[#0F766E] font-mono text-[10px]"
            >
              +{formatUsdc(payoffData.yHi * 0.9, 1)}
            </text>
            <text
              x={padL - 6}
              y={yOfPnl(-model.marginUsdc) + 4}
              textAnchor="end"
              className="fill-[#B91C1C] font-mono text-[10px]"
            >
              -{formatUsdc(model.marginUsdc, 1)}
            </text>

            {/* Knockout barrier vertical marker */}
            {model.leverage > 1.001 && model.liqPrice > 0.01 && model.liqPrice < 0.99 ? (
              <g>
                <line
                  x1={xOf(model.liqPrice)}
                  y1={padT}
                  x2={xOf(model.liqPrice)}
                  y2={H - padB}
                  stroke="#B91C1C"
                  strokeWidth="1.25"
                  strokeDasharray="4 3"
                />
                <text
                  x={xOf(model.liqPrice)}
                  y={padT + 10}
                  textAnchor={model.liqPrice > 0.78 ? "end" : "start"}
                  dx={model.liqPrice > 0.78 ? -4 : 4}
                  className="fill-[#B91C1C] font-mono text-[9.5px] font-semibold"
                >
                  Liq {formatProbPct(model.liqPrice, 0)}
                </text>
              </g>
            ) : null}

            {/* Area + Curves */}
            <path d={areaPath} fill="url(#perpFill)" />
            <path
              d={spotPath}
              fill="none"
              stroke="#425F9B"
              strokeWidth="1.6"
              strokeDasharray="5 4"
            />
            <path d={perpPath} fill="none" stroke="#0F766E" strokeWidth="2.4" />

            {/* Entry dot */}
            <circle
              cx={xOf(model.entryMark)}
              cy={yOfPnl(0)}
              r="4"
              fill="#FFFFFF"
              stroke="#141413"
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
                  stroke="#141413"
                  strokeWidth="1"
                  strokeOpacity="0.4"
                />
                <circle
                  cx={xOf(hoverProb)}
                  cy={yOfPnl(inspectPayoff.perpPnl)}
                  r="4.5"
                  fill="#0F766E"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
                <circle
                  cx={xOf(hoverProb)}
                  cy={yOfPnl(inspectPayoff.spotPnl)}
                  r="3.5"
                  fill="#425F9B"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
              </g>
            ) : null}
          </>
        ) : (
          <>
            {/* Horizontal grid lines for 1x, 3x, 5x */}
            {[1, 2, 3, 4, 5].map((lv) => (
              <g key={lv}>
                <line
                  x1={padL}
                  y1={yOfLev(lv)}
                  x2={W - padR}
                  y2={yOfLev(lv)}
                  stroke="#E7E5E0"
                  strokeWidth="1"
                  strokeDasharray={lv === 1 ? undefined : "3 3"}
                />
                <text
                  x={padL - 6}
                  y={yOfLev(lv) + 3.5}
                  textAnchor="end"
                  className="fill-[#8A8680] font-mono text-[10px]"
                >
                  {lv}x
                </text>
              </g>
            ))}

            {/* 48h+ ceiling curve, 12h compressed curve, and live market curve */}
            <path
              d={toEnvPath(envelopeData.full48h)}
              fill="none"
              stroke="#C5C1B8"
              strokeWidth="1.4"
              strokeDasharray="4 4"
            />
            <path
              d={toEnvPath(envelopeData.mid12h)}
              fill="none"
              stroke="#425F9B"
              strokeWidth="1.5"
              strokeDasharray="6 3"
            />
            <path d={toEnvPath(envelopeData.live)} fill="none" stroke="#0F766E" strokeWidth="2.5" />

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
              fill="#0F766E"
              stroke="#FFFFFF"
              strokeWidth="2"
            />

            {hoverProb != null ? (
              <g>
                <line
                  x1={xOf(hoverProb)}
                  y1={padT}
                  x2={xOf(hoverProb)}
                  y2={H - padB}
                  stroke="#141413"
                  strokeWidth="1"
                  strokeOpacity="0.4"
                />
                <circle
                  cx={xOf(hoverProb)}
                  cy={yOfLev(inspectEnv.maxLeverage)}
                  r="4.5"
                  fill="#0F766E"
                  stroke="#FFFFFF"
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
            className="fill-[#8A8680] font-mono text-[10px]"
          >
            {Math.round(p * 100)}¢
          </text>
        ))}
      </svg>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 border-t border-[#E7E5E0]/70 pt-2.5 text-[11px] text-[#57534E]">
        {tab === "payoff" ? (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#0F766E]" />
              Event Perp ({model.leverage.toFixed(1)}x Isolated)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 border-t-2 border-dashed border-[#425F9B]" />
              1x Spot Benchmark
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 border-t-2 border-dashed border-[#B91C1C]" />
              Knockout / Liquidation Floor
            </span>
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#0F766E]" />
              Live Market L_max(P, τ)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 border-t-2 border-dashed border-[#425F9B]" />
              12h Remaining
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 border-t-2 border-dashed border-[#C5C1B8]" />
              ≥48h Full Ceiling (5x)
            </span>
          </>
        )}
      </div>
    </section>
  );
}
