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

function mapKalshiCategory(kalshiCat: string, title: string): MarketCategory {
  const c = kalshiCat.toLowerCase();
  const t = title.toLowerCase();
  if (c.includes("crypto") || /\b(btc|bitcoin|eth|ethereum|sol|solana|crypto|xrp|doge)\b/.test(t)) {
    return "Crypto";
  }
  if (c.includes("sports")) return "Sports";
  if (c.includes("science") || c.includes("tech") || /\b(ai|openai|spacex|mars|apple|google|tesla|nvidia)\b/.test(t)) {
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

/**
 * Stateless Read-Only Regulated Venue Adapter Feed (`GET /api/venues/kalshi`).
 *
 * Streams real open binary markets from Kalshi's public v2 REST API and computes
 * indicative bounded BVN Call/Put curves (`35¢ / 50¢ / 65¢`) to demonstrate ProbOption's
 * Post-V3.1 Multi-Source (`DFlow · Kalshi` Solana SPL Outcome Token) adapter architecture.
 * Strictly read-only — zero fabricated prices.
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
  const items: KalshiVenueMarketItem[] = [];

  try {
    const res = await fetch(
      "https://api.elections.kalshi.com/trade-api/v2/events?status=open&limit=100&with_nested_markets=true",
      {
        headers: { accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      },
    );

    if (res.ok) {
      const data = (await res.json()) as {
        events?: Array<{
          event_ticker?: string;
          title?: string;
          category?: string;
          markets?: Array<{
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
          }>;
        }>;
      };

      for (const ev of data.events ?? []) {
        const nested = (ev.markets ?? []).filter(
          (m) =>
            m.market_type === "binary" &&
            !m.mve_collection_ticker &&
            (m.status === "active" || m.status === "open"),
        );
        if (nested.length === 0) continue;

        // Pick the most liquid or near-50% binary leg of the event
        let chosen = nested[0];
        let chosenSpot = 0;

        for (const m of nested) {
          const bid = m.yes_bid_dollars != null ? Number(m.yes_bid_dollars) : NaN;
          const ask = m.yes_ask_dollars != null ? Number(m.yes_ask_dollars) : NaN;
          const last = m.last_price_dollars != null ? Number(m.last_price_dollars) : NaN;
          const mid =
            Number.isFinite(bid) && Number.isFinite(ask) && ask > 0
              ? (bid + ask) / 2
              : Number.isFinite(last) && last > 0
                ? last
                : 0;
          if (mid > 0.03 && mid < 0.97) {
            if (chosenSpot === 0 || Math.abs(mid - 0.5) < Math.abs(chosenSpot - 0.5)) {
              chosen = m;
              chosenSpot = mid;
            }
          }
        }

        if (chosenSpot <= 0.02 || chosenSpot >= 0.98) continue;

        const closeIso = chosen.expected_expiration_time || chosen.close_time;
        const closeTimeUnix = closeIso ? Math.floor(Date.parse(closeIso) / 1000) : 0;
        if (!Number.isFinite(closeTimeUnix) || closeTimeUnix <= nowSec + 3_600) continue;

        const secondsLeft = closeTimeUnix - nowSec;
        const optionExpiryTs = Math.max(nowSec + 1_800, closeTimeUnix - Math.min(21_600, Math.floor(secondsLeft * 0.2)));
        const alpha = computeAlpha(nowSec, optionExpiryTs, closeTimeUnix);
        const baseTitle = (ev.title ?? chosen.title ?? "").trim();
        if (!baseTitle) continue;

        const sub = (chosen.yes_sub_title ?? "").trim();
        const fullQuestion =
          nested.length > 1 && sub && !baseTitle.toLowerCase().includes(sub.toLowerCase())
            ? `${baseTitle} — ${sub}`
            : baseTitle;

        const yesBid = chosen.yes_bid_dollars != null ? Number(chosen.yes_bid_dollars) : null;
        const yesAsk = chosen.yes_ask_dollars != null ? Number(chosen.yes_ask_dollars) : null;
        const vol24h = chosen.volume_24h_fp != null ? Number(chosen.volume_24h_fp) : 0;

        items.push({
          id: `kalshi-${chosen.ticker ?? items.length}`,
          ticker: chosen.ticker ?? "KALSHI",
          eventTicker: ev.event_ticker ?? "",
          question: fullQuestion,
          subtitle: sub,
          category: mapKalshiCategory(ev.category ?? "", fullQuestion),
          rawCategory: ev.category ?? "Regulated Event",
          spotYes: chosenSpot,
          spotNo: 1 - chosenSpot,
          yesBid: Number.isFinite(yesBid) ? yesBid : null,
          yesAsk: Number.isFinite(yesAsk) ? yesAsk : null,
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
        });

        if (items.length >= 24) break;
      }
    }
  } catch {
    // Truthfully return empty list if Kalshi public feed is unreachable (zero fabricated data)
  }

  cachedKalshi = { expiresAtMs: nowMs + KALSHI_CACHE_TTL_MS, items };
  return NextResponse.json({
    venue: "dflow-kalshi",
    adapterPhase: "v3.2-spl-outcome-preview",
    fetchedAtMs: nowMs,
    markets: items,
  });
}
