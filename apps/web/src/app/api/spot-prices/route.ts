import { NextResponse } from "next/server";
import { fetchLiveCryptoSpotPrices, type LiveSpotPrices } from "@prob-option/sdk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cachedSpot: { expiresAtMs: number; fetchedAtMs: number; prices: LiveSpotPrices } | null = null;
const SPOT_CACHE_TTL_MS = 30_000;

/**
 * Live Crypto Spot Reference Feed (`GET /api/spot-prices`).
 *
 * Fetches real-time BTC/USD, ETH/USD, and SOL/USD spot prices server-side with multi-exchange
 * failover (Kraken -> Coinbase -> CoinGecko). Used by the client to verify on-chain `$PREDICT`
 * odds against live spot and exclude stale/mispriced sandbox pools. Zero fabricated defaults.
 */
export async function GET() {
  const nowMs = Date.now();
  if (cachedSpot && nowMs < cachedSpot.expiresAtMs) {
    return NextResponse.json(
      {
        fetchedAtMs: cachedSpot.fetchedAtMs,
        prices: cachedSpot.prices,
      },
      { headers: { "cache-control": "no-store" } },
    );
  }

  const prices = await fetchLiveCryptoSpotPrices();
  if (Object.keys(prices).length > 0) {
    cachedSpot = {
      expiresAtMs: nowMs + SPOT_CACHE_TTL_MS,
      fetchedAtMs: nowMs,
      prices,
    };
  }

  return NextResponse.json(
    {
      fetchedAtMs: cachedSpot?.fetchedAtMs ?? nowMs,
      prices: Object.keys(prices).length > 0 ? prices : (cachedSpot?.prices ?? {}),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
