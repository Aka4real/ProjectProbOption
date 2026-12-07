"use client";

import type { MarketCategory } from "../../features/markets/venueAdapters";

/**
 * Original ProbOption architectural contour artwork.
 * Renders layered Gaussian probability & option-convexity curves in subtle Electric Blue
 * and Warm Sand strokes so hero & ticket surfaces have refined tactile depth.
 */
export function GaussianContourArt({ className = "" }: { className?: string }) {
  const curves = [0, 1, 2, 3, 4, 5, 6, 7];
  return (
    <svg
      viewBox="0 0 320 220"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
    >
      <defs>
        <radialGradient id="po-contour-fade" cx="72%" cy="28%" r="72%">
          <stop offset="0%" stopColor="currentColor" stopOpacity="1" />
          <stop offset="70%" stopColor="currentColor" stopOpacity="0.38" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
        <mask id="po-contour-mask">
          <rect width="320" height="220" fill="url(#po-contour-fade)" />
        </mask>
      </defs>

      <g mask="url(#po-contour-mask)">
        {/* Parametric Gaussian pm-AMM iso-probability curves */}
        {curves.map((idx) => {
          const offset = idx * 14;
          const peakY = 22 + idx * 13;
          const stroke = idx % 2 === 0 ? "var(--color-accent)" : "var(--color-ink-sand)";
          const opacity = idx % 2 === 0 ? 0.24 - idx * 0.018 : 0.16 - idx * 0.012;
          return (
            <path
              key={`bell-${idx}`}
              d={`M ${-20 + offset * 0.6} ${195 - offset * 0.3} C ${70 + offset * 0.5} ${190 - offset * 0.35}, ${135 + offset * 0.4} ${peakY}, ${210 + offset * 0.3} ${peakY} C ${265 + offset * 0.2} ${peakY}, ${295} ${120 + offset * 0.6}, ${350} ${175 + offset * 0.2}`}
              stroke={stroke}
              strokeOpacity={Math.max(0.05, opacity)}
              strokeWidth={1.1}
            />
          );
        })}

        {/* Concentric orbital probability arcs anchored at top-right */}
        {[46, 68, 92, 118, 146, 176].map((r, i) => (
          <circle
            key={`arc-${r}`}
            cx="268"
            cy="34"
            r={r}
            stroke={i % 2 === 0 ? "var(--color-accent)" : "var(--color-ink-sand)"}
            strokeOpacity={i % 2 === 0 ? 0.16 : 0.1}
            strokeWidth={0.95}
            strokeDasharray={i === 2 ? "4 5" : undefined}
          />
        ))}
      </g>
    </svg>
  );
}

type AssetIdentity =
  | "btc"
  | "eth"
  | "sol"
  | "gold"
  | "fed"
  | "macro"
  | "tech"
  | "sports"
  | "generic";

export function detectMarketAsset(question: string, category: MarketCategory): AssetIdentity {
  const q = question.toLowerCase();
  if (/\b(btc|bitcoin)\b/.test(q)) return "btc";
  if (/\b(eth|ethereum)\b/.test(q)) return "eth";
  if (/\b(sol|solana)\b/.test(q)) return "sol";
  if (/\b(gold|xau|silver|oil|wti)\b/.test(q)) return "gold";
  if (/\b(fed|fomc|cpi|rate|inflation|gdp|recession|treasury)\b/.test(q)) return "fed";
  if (category === "Sports" || /\b(nba|nfl|nhl|ucl|f1|premier league|champions|ufc|tennis|match)\b/.test(q)) {
    return "sports";
  }
  if (category === "Tech" || /\b(ai|openai|tesla|tsla|nvda|nvidia|apple|google|spacex|gpt|claude)\b/.test(q)) {
    return "tech";
  }
  if (category === "Macro") return "macro";
  return "generic";
}

export function getShortMarketTicker(question: string, category: MarketCategory): string {
  const asset = detectMarketAsset(question, category);
  if (asset === "btc") return "BTC";
  if (asset === "eth") return "ETH";
  if (asset === "sol") return "SOL";
  if (asset === "gold") return "GOLD";
  if (asset === "fed") return "FED";
  if (asset === "tech") return "TECH";
  if (asset === "sports") return "SPORTS";
  if (asset === "macro") return "MACRO";
  return category.toUpperCase();
}

const ASSET_STYLES: Record<AssetIdentity, { bg: string; fg: string; ring: string }> = {
  btc: { bg: "rgba(247, 147, 26, 0.16)", fg: "#F7931A", ring: "rgba(247, 147, 26, 0.34)" },
  eth: { bg: "rgba(98, 126, 234, 0.16)", fg: "#7D9BFF", ring: "rgba(98, 126, 234, 0.34)" },
  sol: { bg: "rgba(20, 212, 165, 0.15)", fg: "#20DFAC", ring: "rgba(20, 212, 165, 0.32)" },
  gold: { bg: "rgba(216, 179, 86, 0.16)", fg: "#DFB857", ring: "rgba(216, 179, 86, 0.34)" },
  fed: { bg: "rgba(47, 107, 255, 0.15)", fg: "#6B98FF", ring: "rgba(47, 107, 255, 0.32)" },
  macro: { bg: "rgba(216, 203, 179, 0.15)", fg: "var(--color-ink-sand)", ring: "rgba(216, 203, 179, 0.28)" },
  tech: { bg: "rgba(56, 189, 248, 0.15)", fg: "#38BDF8", ring: "rgba(56, 189, 248, 0.32)" },
  sports: { bg: "rgba(30, 209, 132, 0.15)", fg: "#22D083", ring: "rgba(30, 209, 132, 0.32)" },
  generic: { bg: "rgba(47, 107, 255, 0.14)", fg: "var(--color-accent-text)", ring: "rgba(47, 107, 255, 0.28)" },
};

/**
 * Crisp subject-aware circular emblem for every prediction market.
 */
export function MarketAssetIcon({
  question,
  category,
  size = "md",
}: {
  question: string;
  category: MarketCategory;
  size?: "sm" | "md" | "lg";
}) {
  const asset = detectMarketAsset(question, category);
  const style = ASSET_STYLES[asset];
  const dims =
    size === "sm"
      ? "h-8 w-8"
      : size === "lg"
        ? "h-11 w-11"
        : "h-9 w-9";
  const iconDims =
    size === "sm"
      ? "h-4 w-4"
      : size === "lg"
        ? "h-5 w-5"
        : "h-[18px] w-[18px]";

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full ${dims}`}
      style={{
        backgroundColor: style.bg,
        color: style.fg,
        boxShadow: `inset 0 0 0 1px ${style.ring}`,
      }}
      aria-hidden="true"
    >
      {asset === "btc" ? (
        <svg viewBox="0 0 24 24" className={iconDims} fill="currentColor">
          <path d="M15.4 11.4c.9-.5 1.5-1.3 1.5-2.5 0-1.9-1.4-3-3.6-3.2V4h-1.5v1.6h-1.3V4H9v1.6H6.8v1.5h1.1c.5 0 .7.2.7.7v8.4c0 .5-.2.7-.7.7H6.8v1.5H9V20h1.5v-1.6h1.3V20h1.5v-1.6c2.6-.1 4.2-1.3 4.2-3.5 0-1.6-.9-2.8-2.1-3.5zm-4.9-4.1h1.9c1.3 0 2.1.6 2.1 1.7s-.8 1.7-2.1 1.7h-1.9V7.3zm2.3 9.4h-2.3v-3.8h2.3c1.6 0 2.5.7 2.5 1.9 0 1.2-.9 1.9-2.5 1.9z" />
        </svg>
      ) : asset === "eth" ? (
        <svg viewBox="0 0 24 24" className={iconDims} fill="currentColor">
          <path d="M12 2.8 6.4 12.1 12 15.4l5.6-3.3L12 2.8zm0 14.1-5.6-3.3L12 21.2l5.6-7.6L12 16.9z" />
        </svg>
      ) : asset === "sol" ? (
        <svg viewBox="0 0 24 24" className={iconDims} fill="currentColor">
          <path d="M6.3 7.6c.2-.2.5-.3.8-.3h11.3c.5 0 .7.6.4.9l-2.1 2.2c-.2.2-.5.3-.8.3H4.6c-.5 0-.7-.6-.4-.9l2.1-2.2zm0 8.5c.2-.2.5-.3.8-.3h11.3c.5 0 .7.6.4.9l-2.1 2.2c-.2.2-.5.3-.8.3H4.6c-.5 0-.7-.6-.4-.9l2.1-2.2zm10.4-4.3c-.2-.2-.5-.3-.8-.3H4.6c-.5 0-.7.6-.4.9l2.1 2.2c.2.2.5.3.8.3h11.3c.5 0 .7-.6.4-.9l-2.1-2.2z" />
        </svg>
      ) : asset === "gold" ? (
        <svg viewBox="0 0 24 24" className={iconDims} fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M5 17h14l-2-6H7l-2 6Z" fill="currentColor" fillOpacity="0.24" />
          <path d="M8 11h8l-1.5-4.5h-5L8 11Z" />
        </svg>
      ) : asset === "fed" || asset === "macro" ? (
        <svg viewBox="0 0 24 24" className={iconDims} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 10h18M5 10v7M9.5 10v7M14.5 10v7M19 10v7M3 20h18M12 4l8 4H4l8-4Z" />
        </svg>
      ) : asset === "sports" ? (
        <svg viewBox="0 0 24 24" className={iconDims} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" />
          <path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v5M8 20h8" />
        </svg>
      ) : asset === "tech" ? (
        <svg viewBox="0 0 24 24" className={iconDims} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <rect x="7" y="7" width="10" height="10" rx="2" />
          <path d="M9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className={iconDims} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 17h5l5-10h6" />
          <circle cx="14" cy="7" r="1.5" fill="currentColor" stroke="none" />
        </svg>
      )}
    </span>
  );
}

/**
 * Tapered split YES/NO probability bar with crisp contrast divider.
 */
export function OutcomeSplitBar({
  spotYes,
  height = "md",
}: {
  spotYes: number | null;
  height?: "sm" | "md";
}) {
  const yesPct = spotYes != null ? Math.min(97, Math.max(3, spotYes * 100)) : 50;
  const hClass = height === "sm" ? "h-[6px]" : "h-[8px]";

  return (
    <div
      className={`flex w-full items-center gap-[3px] overflow-hidden rounded-full ${hClass}`}
      role="img"
      aria-label={
        spotYes != null
          ? `${yesPct.toFixed(1)}% YES versus ${(100 - yesPct).toFixed(1)}% NO`
          : "Probability unavailable"
      }
    >
      <div
        className="h-full rounded-l-full rounded-r-[2px] bg-call transition-all duration-300"
        style={{ width: `${yesPct}%` }}
      />
      <div className="h-full flex-1 rounded-l-[2px] rounded-r-full bg-put/85 transition-all duration-300" />
    </div>
  );
}

/**
 * Truthful Gaussian pm-AMM implied probability density curve `φ(z)` centered on the live `spotYes`.
 * Never fabricates historical candles — strictly visualizes the live pm-AMM probability balance.
 */
export function LiveProbabilityCurve({
  spotYes,
  className = "",
}: {
  spotYes: number;
  className?: string;
}) {
  const p = Math.min(0.96, Math.max(0.04, spotYes));
  const W = 240;
  const H = 64;
  const padX = 10;
  const padY = 8;
  const plotW = W - padX * 2;
  const plotH = H - padY * 2;
  const sigma = 0.16;

  const pts = Array.from({ length: 48 }, (_, i) => {
    const xNorm = i / 47;
    const z = (xNorm - p) / sigma;
    const density = Math.exp(-0.5 * z * z);
    return {
      x: padX + xNorm * plotW,
      y: padY + plotH - density * (plotH - 6),
    };
  });

  const linePath = pts
    .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(" ");
  const areaPath = `${linePath} L${(padX + plotW).toFixed(1)},${(padY + plotH).toFixed(1)} L${padX.toFixed(1)},${(padY + plotH).toFixed(1)} Z`;

  const dotX = padX + p * plotW;
  const dotY = padY + 6;
  const isBull = p >= 0.5;
  const strokeVar = isBull ? "var(--color-call)" : "var(--color-put)";

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      fill="none"
      className={`w-full overflow-visible ${className}`}
      aria-hidden="true"
    >
      {/* 50% midpoint guide */}
      <line
        x1={padX + plotW * 0.5}
        x2={padX + plotW * 0.5}
        y1={padY}
        y2={padY + plotH}
        stroke="var(--color-border-strong)"
        strokeWidth="1"
        strokeDasharray="3 3"
      />
      <path d={areaPath} fill={strokeVar} fillOpacity="0.11" />
      <path
        d={linePath}
        stroke={strokeVar}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={dotX} cy={dotY} r="6.5" fill={strokeVar} fillOpacity="0.22" />
      <circle cx={dotX} cy={dotY} r="3.2" fill={strokeVar} stroke="var(--color-surface)" strokeWidth="1.5" />
    </svg>
  );
}
