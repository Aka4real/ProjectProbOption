/** Formatting helpers for ProbOption (always paired with `font-mono tabular-nums`). */

export function formatUsdc(amount: number, decimals = 2): string {
  if (!Number.isFinite(amount)) return "$0.00";
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatSignedUsdc(amount: number, decimals = 2): string {
  if (!Number.isFinite(amount)) return "$0.00";
  const prefix = amount > 0 ? "+" : amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  return `${prefix}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatRawUsdc(raw: string | bigint | number, decimals = 2): string {
  const n = typeof raw === "bigint" ? Number(raw) : Number(raw);
  return formatUsdc(n / 1_000_000, decimals);
}

export function formatRawQty(raw: string | bigint | number, decimals = 2): string {
  const n = typeof raw === "bigint" ? Number(raw) : Number(raw);
  return (n / 1_000_000).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatProbPct(prob: number, decimals = 1): string {
  if (!Number.isFinite(prob)) return "--%";
  return `${(prob * 100).toFixed(decimals)}%`;
}

export function formatCents(prob: number, decimals = 1): string {
  if (!Number.isFinite(prob)) return "--¢";
  const cents = prob * 100;
  return decimals === 0 ? `${Math.round(cents)}¢` : `${cents.toFixed(decimals)}¢`;
}

export function formatStrikeCents(strikeBps: number): string {
  const cents = strikeBps / 100;
  return Number.isInteger(cents) ? `${cents}¢` : `${cents.toFixed(1)}¢`;
}

export function truncatePubkey(key: string, chars = 4): string {
  if (!key || key.length <= chars * 2 + 3) return key;
  return `${key.slice(0, chars)}…${key.slice(-chars)}`;
}

export function formatCountdown(targetUnixSec: number, nowSec = Math.floor(Date.now() / 1000)): string {
  const diff = Math.max(0, targetUnixSec - nowSec);
  if (diff === 0) return "Expired";
  const days = Math.floor(diff / 86_400);
  const hours = Math.floor((diff % 86_400) / 3_600);
  const mins = Math.floor((diff % 3_600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  const secs = diff % 60;
  return `${mins}m ${secs}s`;
}

export function formatRelativeTime(unixSec: number): string {
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSec);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86_400)}d ago`;
}

export function formatMultiplier(prob: number | null | undefined): string {
  if (prob == null || !Number.isFinite(prob) || prob <= 0.005) return "—";
  const mult = 1 / Math.min(0.995, Math.max(0.01, prob));
  return mult >= 10 ? `${mult.toFixed(0)}x` : `${mult.toFixed(1)}x`;
}

export function formatPayoutOn100(prob: number | null | undefined): string {
  if (prob == null || !Number.isFinite(prob) || prob <= 0.005) return "—";
  const payout = Math.round(100 / Math.min(0.995, Math.max(0.01, prob)));
  return `$${payout.toLocaleString("en-US")}`;
}

export function formatCompactUsdc(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "$0";
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(2)}M`;
  if (amount >= 1_000) return `$${(amount / 1_000).toFixed(1)}K`;
  return `$${Math.round(amount).toLocaleString("en-US")}`;
}

/** Converts 6-decimal raw USDC base units (e.g. pm-AMM `lEff`) into compact USD (`$5.3K`). */
export function formatRawCompactUsdc(raw: number | bigint | string | null | undefined): string {
  if (raw == null) return "$0";
  const usdc = Number(raw) / 1_000_000;
  return formatCompactUsdc(usdc);
}

export function formatShortEndDate(secondsLeft: number): string {
  if (!Number.isFinite(secondsLeft) || secondsLeft <= 0) return "Ended";
  const dt = new Date(Date.now() + secondsLeft * 1000);
  return dt.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }) + " UTC";
}

export function formatCountdownVerbose(secondsLeft: number): string {
  const diff = Math.max(0, Math.floor(secondsLeft));
  if (diff === 0) return "Settling";
  const days = Math.floor(diff / 86_400);
  const hours = Math.floor((diff % 86_400) / 3_600);
  const mins = Math.floor((diff % 3_600) / 60);
  if (days > 0) return `${days}d, ${hours}h`;
  if (hours > 0) return `${hours}h, ${mins}m`;
  return `${mins}m`;
}
