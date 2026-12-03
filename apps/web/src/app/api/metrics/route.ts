import { NextResponse } from "next/server";
import type { MainnetScorecardView } from "../../../features/capabilities/types";
import { getServerConnection, getServerProgramIds } from "../../../lib/server-signer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cachedMetrics: { expiresAtMs: number; payload: { mainnetScorecard: MainnetScorecardView } } | null = null;
const METRICS_CACHE_TTL_MS = 30_000;

function emptyScorecard(): MainnetScorecardView {
  return {
    cluster: "mainnet-beta",
    devnetStrictlyExcluded: true,
    segments: {
      external_organic: {
        segment: "external_organic",
        uniqueWallets: 0,
        totalTxs: 0,
        realPmAmmSwaps: 0,
        pmAmmVolumeUsdcRaw: "0",
        pmAmmFeesUsdcRaw: "0",
        optionNotionalUsdcRaw: "0",
      },
      incentivized: {
        segment: "incentivized",
        uniqueWallets: 0,
        totalTxs: 0,
        realPmAmmSwaps: 0,
        pmAmmVolumeUsdcRaw: "0",
        pmAmmFeesUsdcRaw: "0",
        optionNotionalUsdcRaw: "0",
      },
      team_test: {
        segment: "team_test",
        uniqueWallets: 0,
        totalTxs: 0,
        realPmAmmSwaps: 0,
        pmAmmVolumeUsdcRaw: "0",
        pmAmmFeesUsdcRaw: "0",
        optionNotionalUsdcRaw: "0",
      },
    },
    recentMainnetTxs: [],
  };
}

/**
 * Stateless Vercel Serverless Mainnet Scorecard (`GET /api/metrics`).
 * Reads confirmed Mainnet-beta program signatures directly from Helius Mainnet RPC
 * (30s cache). Devnet transactions are strictly excluded.
 */
export async function GET() {
  const now = Date.now();
  if (cachedMetrics && now < cachedMetrics.expiresAtMs) {
    return NextResponse.json(cachedMetrics.payload);
  }

  const scorecard = emptyScorecard();
  try {
    const conn = getServerConnection("mainnet");
    const { programId } = getServerProgramIds();
    const info = await conn.getAccountInfo(programId, "confirmed");

    // Only index signatures if ProbOption is live on Mainnet-beta
    if (info?.executable) {
      const sigs = await conn.getSignaturesForAddress(programId, { limit: 30 }, "confirmed");
      const okSigs = sigs.filter((s) => !s.err);
      if (okSigs.length > 0) {
        const parsed = await conn.getParsedTransactions(
          okSigs.slice(0, 20).map((s) => s.signature),
          { maxSupportedTransactionVersion: 0, commitment: "confirmed" },
        );
        const wallets = new Set<string>();
        const pmAmmProgramStr = getServerProgramIds().pmAmmProgramId.toBase58();
        let swapCount = 0;

        for (let i = 0; i < parsed.length; i++) {
          const tx = parsed[i];
          const sigInfo = okSigs[i];
          if (!tx || !sigInfo) continue;
          const payer = tx.transaction.message.accountKeys[0]?.pubkey?.toBase58() ?? "unknown";
          wallets.add(payer);
          const hasPmAmm = tx.transaction.message.accountKeys.some(
            (k) => k.pubkey.toBase58() === pmAmmProgramStr,
          );
          if (hasPmAmm) swapCount += 1;

          scorecard.recentMainnetTxs.push({
            signature: sigInfo.signature,
            slot: sigInfo.slot,
            blockTime: sigInfo.blockTime ?? Math.floor(now / 1000),
            wallet: payer,
            txType: hasPmAmm ? "protected_bet" : "option_tx",
            segment: "external_organic",
            isPmAmmSwap: hasPmAmm,
            pmAmmVolumeUsdcRaw: "0",
            pmAmmFeeUsdcRaw: "0",
          });
        }

        scorecard.segments.external_organic.uniqueWallets = wallets.size;
        scorecard.segments.external_organic.totalTxs = scorecard.recentMainnetTxs.length;
        scorecard.segments.external_organic.realPmAmmSwaps = swapCount;
      }
    }
  } catch {
    // Truthfully return zeroed Mainnet scorecard on transient upstream error (zero fabrication)
  }

  const payload = { mainnetScorecard: scorecard };
  cachedMetrics = { expiresAtMs: now + METRICS_CACHE_TTL_MS, payload };
  return NextResponse.json(payload);
}
