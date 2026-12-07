"use client";

import { useId, useMemo, useState } from "react";

const ENTRY = 0.62;
const FLOOR = 0.5;
const PREMIUM = 0.01;
const STAKES = [50, 100, 250] as const;

/** Illustrative per-share P&L: plain YES vs YES + a put struck at the floor (premium paid upfront). */
export function payoffAt(exit: number, stake: number) {
  const shares = stake / ENTRY;
  const plain = shares * (exit - ENTRY);
  const protectedPnl = shares * (exit - ENTRY + Math.max(FLOOR - exit, 0) - PREMIUM);
  return { plain, protectedPnl, shares };
}

function usd(v: number): string {
  const sign = v < 0 ? "−" : "+";
  return `${sign}$${Math.abs(v).toFixed(0)}`;
}

export function PayoffExplainer() {
  const [stake, setStake] = useState<(typeof STAKES)[number]>(100);
  const [exitCents, setExitCents] = useState(30);
  const sliderId = useId();
  const exit = exitCents / 100;

  const { plain, protectedPnl } = payoffAt(exit, stake);

  const W = 520;
  const H = 230;
  const PADX = 12;
  const PADY = 20;
  const maxY = payoffAt(1, stake).plain;
  const minY = payoffAt(0, stake).plain;
  const sx = (c: number) => PADX + (c / 100) * (W - PADX * 2);
  const sy = (v: number) => PADY + ((maxY - v) / (maxY - minY)) * (H - PADY * 2);

  const lines = useMemo(() => {
    const pts = (f: (e: number) => number) =>
      [0, FLOOR * 100, 100].map((c) => `${sx(c)},${sy(f(c / 100))}`).join(" ");
    return {
      plain: pts((e) => payoffAt(e, stake).plain),
      prot: pts((e) => payoffAt(e, stake).protectedPnl),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stake]);

  return (
    <div className="editorial-card rounded-3xl p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] font-semibold text-ink">
          Buy YES at <span className="font-mono tabular-nums">62¢</span> · 50¢ floor · 1¢ premium
        </p>
        <div className="inline-flex rounded-full border border-border bg-surface-muted p-0.5" role="group" aria-label="Stake size">
          {STAKES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={stake === s}
              onClick={() => setStake(s)}
              className={`h-8 rounded-full px-3.5 font-mono text-[12px] font-semibold tabular-nums transition-colors ${stake === s ? "bg-surface-elevated text-ink shadow-2xs" : "text-ink-muted hover:text-ink"}`}
            >
              ${s}
            </button>
          ))}
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="mt-5 w-full" role="img" aria-label="Profit and loss of a plain YES position versus a protected one">
        <line x1={PADX} x2={W - PADX} y1={sy(0)} y2={sy(0)} stroke="var(--color-border-strong)" strokeDasharray="3 4" />
        <polyline points={lines.plain} fill="none" stroke="var(--color-put)" strokeWidth="2" strokeLinejoin="round" opacity="0.85" />
        <polyline points={lines.prot} fill="none" stroke="var(--color-call)" strokeWidth="2.5" strokeLinejoin="round" />
        <line x1={sx(exitCents)} x2={sx(exitCents)} y1={PADY - 6} y2={H - PADY + 6} stroke="var(--color-ink)" strokeOpacity="0.35" />
        <circle cx={sx(exitCents)} cy={sy(plain)} r="4.5" fill="var(--color-put)" />
        <circle cx={sx(exitCents)} cy={sy(protectedPnl)} r="4.5" fill="var(--color-call)" />
        <text x={PADX} y={H - 2} fontSize="11" fill="var(--color-ink-muted)">0¢ (NO)</text>
        <text x={W - PADX} y={H - 2} fontSize="11" textAnchor="end" fill="var(--color-ink-muted)">100¢ (YES)</text>
      </svg>

      <div className="mt-3 flex items-center gap-5 text-[12px] text-ink-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-3.5 rounded-full bg-call" aria-hidden="true" />
          Protected bet
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-3.5 rounded-full bg-put opacity-85" aria-hidden="true" />
          Plain YES
        </span>
      </div>

      <div className="mt-4">
        <label htmlFor={sliderId} className="flex items-center justify-between text-[12.5px] font-semibold">
          <span>Where the market ends up</span>
          <span className="font-mono tabular-nums text-ink">{exitCents}¢</span>
        </label>
        <input id={sliderId} type="range" min={0} max={100} step={1} value={exitCents} onChange={(e) => setExitCents(Number(e.target.value))} className="mt-2 w-full" />
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3">
        <div className={`rounded-2xl p-4 transition-colors ${plain >= 0 ? "bg-call-soft" : "bg-put-soft"}`}>
          <p className="text-[12px] font-medium text-ink-secondary">Plain YES</p>
          <p className={`mt-1 font-mono text-[26px] font-semibold tabular-nums ${plain >= 0 ? "text-call" : "text-put"}`}>{usd(plain)}</p>
        </div>
        <div className={`rounded-2xl p-4 transition-colors ${protectedPnl >= 0 ? "bg-call-soft" : "bg-put-soft"}`}>
          <p className="text-[12px] font-medium text-ink-secondary">Protected bet</p>
          <p className={`mt-1 font-mono text-[26px] font-semibold tabular-nums ${protectedPnl >= 0 ? "text-call" : "text-put"}`}>{usd(protectedPnl)}</p>
        </div>
      </div>
      <p className="mt-4 text-[11.5px] leading-5 text-ink-muted">
        Illustrative model, not a quote. Live option prices come from ProbOption&apos;s bounded-outcome pricer and change with the market.
      </p>
    </div>
  );
}
