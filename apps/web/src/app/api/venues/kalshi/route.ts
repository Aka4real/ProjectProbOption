import { NextResponse } from "next/server";
import { computeAlpha, priceCall, pricePut } from "@prob-option/math";
import { inferMarketCategory, type MarketCategory } from "@prob-option/sdk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface KalshiVenueMarketItem {
  id: string;
  ticker: string;
  eventTicker: string;
  question: string;
  subtitle: string;
  category: MarketCategory;
  rawCategory: string;
  spotYes: number;
  spotNo: number;
  yesBid: number | null;
  yesAsk: number | null;
  volume24h: number;
  closeTimeUnix: number;
  secondsLeft: number;
  indicativeChain: Array<{
    strikeBps: number;
    strike: number;
    bvnCallUsdc: number;
    bvnPutUsdc: number;
  }>;
}

let cachedKalshi: { expiresAtMs: number; items: KalshiVenueMarketItem[] } | null = null;
const KALSHI_CACHE_TTL_MS = 45_000;

/**
 * High-liquidity regulated Kalshi series spanning Crypto, Macro, Tech, and Sports.
 * Querying active liquid series directly avoids far-future zero-volume novelty contracts.
 */
const LIQUID_KALSHI_SERIES: Array<{ series: string; categoryOverride?: MarketCategory }> = [
  { series: "KXBTCD", categoryOverride: "Crypto" },
  { series: "KXETHD", categoryOverride: "Crypto" },
  { series: "KXSOLD", categoryOverride: "Crypto" },
  { series: "KXFED", categoryOverride: "Macro" },
  { series: "KXCPI", categoryOverride: "Macro" },
  { series: "KXBTCY", categoryOverride: "Crypto" },
  { series: "KXTSLA", categoryOverride: "Tech" },
  { series: "KXNBA", categoryOverride: "Sports" },
  { series: "KXUCL", categoryOverride: "Sports" },
  { series: "KXNHL", categoryOverride: "Sports" },
];

function mapKalshiCategory(kalshiCat: string, title: string): MarketCategory {
  const c = kalshiCat.toLowerCase();
  const t = title.toLowerCase();
  if (c.includes("crypto") || /\b(btc|bitcoin|eth|ethereum|sol|solana|crypto|xrp|doge)\b/.test(t)) {
    return "Crypto";
  }
  if (c.includes("sports")) return "Sports";
  if (
    c.includes("science") ||
    c.includes("tech") ||
    /\b(ai|openai|spacex|mars|apple|google|tesla|nvidia)\b/.test(t)
  ) {
    return "Tech";
  }
  if (
    c.includes("economics") ||
    c.includes("financial") ||
    c.includes("fed") ||
    c.includes("politic") ||
    c.includes("world") ||
    c.includes("election") ||
    c.includes("climate") ||
    c.includes("companies") ||
    c.includes("social") ||
    c.includes("entertainment")
  ) {
    return "Macro";
  }
  return inferMarketCategory(title);
}

interface RawKalshiMarket {
  ticker?: string;
  title?: string;
  yes_sub_title?: string;
  market_type?: string;
  status?: string;
  mve_collection_ticker?: string;
  last_price_dollars?: string;
  yes_bid_dollars?: string;
  yes_ask_dollars?: string;
  volume_24h_fp?: string;
  close_time?: string;
  expected_expiration_time?: string;
}

interface RawKalshiEvent {
  event_ticker?: string;
  title?: string;
  category?: string;
  markets?: RawKalshiMarket[];
}

function buildKalshiItem(
  ev: RawKalshiEvent,
  chosen: RawKalshiMarket,
  chosenSpot: number,
  nowSec: number,
  nestedCount: number,
  categoryOverride?: MarketCategory,
): KalshiVenueMarketItem | null {
  const closeIso = chosen.expected_expiration_time || chosen.close_time;
  const closeTimeUnix = closeIso ? Math.floor(Date.parse(closeIso) / 1000) : 0;
  if (!Number.isFinite(closeTimeUnix) || closeTimeUnix <= nowSec + 1_800) return null;

  const secondsLeft = closeTimeUnix - nowSec;
  const optionExpiryTs = Math.max(
    nowSec + 900,
    closeTimeUnix - Math.min(21_600, Math.floor(secondsLeft * 0.2)),
  );
  if (optionExpiryTs >= closeTimeUnix) return null;

  const alpha = computeAlpha(nowSec, optionExpiryTs, closeTimeUnix);
  const baseTitle = (ev.title ?? chosen.title ?? "").trim();
  if (!baseTitle) return null;

  const sub = (chosen.yes_sub_title ?? "").trim();
  const fullQuestion =
    nestedCount > 1 && sub && !baseTitle.toLowerCase().includes(sub.toLowerCase())
      ? `${baseTitle} — ${sub}`
      : baseTitle;

  const yesBid = chosen.yes_bid_dollars != null ? Number(chosen.yes_bid_dollars) : null;
  const yesAsk = chosen.yes_ask_dollars != null ? Number(chosen.yes_ask_dollars) : null;
  const vol24h = chosen.volume_24h_fp != null ? Number(chosen.volume_24h_fp) : 0;

  return {
    id: `kalshi-${chosen.ticker ?? baseTitle.slice(0, 12)}`,
    ticker: chosen.ticker ?? "KALSHI",
    eventTicker: ev.event_ticker ?? "",
    question: fullQuestion,
    subtitle: sub,
    category: categoryOverride ?? mapKalshiCategory(ev.category ?? "", fullQuestion),
    rawCategory: ev.category ?? "Regulated Event",
    spotYes: chosenSpot,
    spotNo: 1 - chosenSpot,
    yesBid: yesBid != null && Number.isFinite(yesBid) ? yesBid : null,
    yesAsk: yesAsk != null && Number.isFinite(yesAsk) ? yesAsk : null,
    volume24h: Number.isFinite(vol24h) ? vol24h : 0,
    closeTimeUnix,
    secondsLeft,
    indicativeChain: [3500, 5000, 6500].map((strikeBps) => {
      const k = strikeBps / 10_000;
      return {
        strikeBps,
        strike: k,
        bvnCallUsdc: priceCall(chosenSpot, k, alpha),
        bvnPutUsdc: pricePut(chosenSpot, k, alpha),
      };
    }),
  };
}

/**
 * Stateless Read-Only Regulated Venue Adapter Feed (`GET /api/venues/kalshi`).
 *
 * Streams actively traded, high-volume open binary markets from Kalshi's public v2 REST API
 * across Crypto, Macro, Tech, and Sports, and computes indicative bounded BVN Call/Put curves
 * (`35¢ / 50¢ / 65¢`). Strictly real orderbook odds — zero fabricated or zero-volume stale data.
 */
export async function GET() {
  const nowMs = Date.now();
  if (cachedKalshi && nowMs < cachedKalshi.expiresAtMs) {
    return NextResponse.json({
      venue: "dflow-kalshi",
      adapterPhase: "v3.2-spl-outcome-preview",
      fetchedAtMs: nowMs,
      markets: cachedKalshi.items,
    });
  }

  const nowSec = Math.floor(nowMs / 1000);
  const byTicker = new Map<string, KalshiVenueMarketItem>();

  const fetchSeries = async ({
    series,
    categoryOverride,
  }: {
    series: string;
    categoryOverride?: MarketCategory;
  }) => {
    try {
      const res = await fetch(
        `https://api.elections.kalshi.com/trade-api/v2/events?status=open&series_ticker=${encodeURIComponent(series)}&limit=5&with_nested_markets=true`,
        {
          headers: { accept: "application/json" },
          cache: "no-store",
          signal: AbortSignal.timeout(7_000),
        },
      );
      if (!res.ok) return;
      const data = (await res.json()) as { events?: RawKalshiEvent[] };

      for (const ev of data.events ?? []) {
        const nested = (ev.markets ?? []).filter(
          (m) =>
            m.market_type === "binary" &&
            !m.mve_collection_ticker &&
            (m.status === "active" || m.status === "open"),
        );
        if (nested.length === 0) continue;

        // Select up to 2 highest-volume, tightly-quoted binary contracts per event
        const scored: Array<{ m: RawKalshiMarket; mid: number; vol: number }> = [];
        for (const m of nested) {
          const bid = m.yes_bid_dollars != null ? Number(m.yes_bid_dollars) : NaN;
          const ask = m.yes_ask_dollars != null ? Number(m.yes_ask_dollars) : NaN;
          const vol = m.volume_24h_fp != null ? Number(m.volume_24h_fp) : 0;
          if (!Number.isFinite(vol) || vol <= 0) continue;

          const hasTightBook =
            Number.isFinite(bid) &&
            Number.isFinite(ask) &&
            ask > 0 &&
            bid >= 0 &&
            ask >= bid &&
            ask - bid <= 0.15;
          if (!hasTightBook) continue;

          const mid = (bid + ask) / 2;
          if (mid < 0.04 || mid > 0.96) continue;
          scored.push({ m, mid, vol });
        }

        scored.sort((a, b) => b.vol - a.vol);
        for (const pick of scored.slice(0, 2)) {
          const item = buildKalshiItem(
            ev,
            pick.m,
            pick.mid,
            nowSec,
            nested.length,
            categoryOverride,
          );
          if (item && !byTicker.has(item.ticker)) {
            byTicker.set(item.ticker, item);
          }
        }
      }
    } catch {
      // ignore individual series timeouts; other series still populate live odds
    }
  };

  // Run in two gentle batches of 5 to avoid public Kalshi burst rate limits
  await Promise.all(LIQUID_KALSHI_SERIES.slice(0, 5).map(fetchSeries));
  await Promise.all(LIQUID_KALSHI_SERIES.slice(5).map(fetchSeries));

  const items = [...byTicker.values()]
    .sort((a, b) => b.volume24h - a.volume24h)
    .slice(0, 24);

  cachedKalshi = { expiresAtMs: nowMs + KALSHI_CACHE_TTL_MS, items };
  return NextResponse.json({
    venue: "dflow-kalshi",
    adapterPhase: "v3.2-spl-outcome-preview",
    fetchedAtMs: nowMs,
    markets: items,
  });
}
