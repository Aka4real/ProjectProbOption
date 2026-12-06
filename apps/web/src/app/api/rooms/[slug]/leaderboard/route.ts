import { NextResponse, type NextRequest } from "next/server";
import { resolveMarketPositionBadges } from "../../../../../lib/rooms/badges";
import { getRoomsStore } from "../../../../../lib/rooms/db";
import { computeDualLeaderboard } from "../../../../../lib/rooms/leaderboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params;
    const rawPeriod = req.nextUrl.searchParams.get("period") ?? "30d";
    const period: "7d" | "30d" | "all" =
      rawPeriod === "7d" || rawPeriod === "all" ? rawPeriod : "30d";

    const store = getRoomsStore();
    const room = await store.getRoomBySlug(slug);
    if (!room) {
      return NextResponse.json({ error: "Room not found" }, { status: 404 });
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const sinceUnixSec =
      period === "7d"
        ? nowSec - 7 * 86_400
        : period === "30d"
          ? nowSec - 30 * 86_400
          : undefined;

    const marketPdas = [
      ...new Set(
        [room.primaryMarketPda, ...room.pinnedMarketPdas].filter(
          (v): v is string => typeof v === "string" && v.length > 0,
        ),
      ),
    ];

    const trades = await store.listTradesForLeaderboard({
      cluster: room.cluster,
      roomId: room.id,
      marketPdas,
      sinceUnixSec,
    });

    const uniqueWallets = [...new Set(trades.map((t) => t.walletPubkey))];
    const usersByWallet = await store.getUsersBatch(uniqueWallets);

    // Enrich with live on-chain open exposure on the room's primary market when available
    const liveOpenExposureUsdcRawByWallet = new Map<string, bigint>();
    if (room.primaryMarketPda && uniqueWallets.length > 0) {
      try {
        const resolved = await resolveMarketPositionBadges({
          cluster: room.cluster,
          marketPda: room.primaryMarketPda,
          wallets: uniqueWallets,
        });
        for (const [wallet, badge] of resolved.badges.entries()) {
          if (badge.estimatedExposureUsdc > 0) {
            liveOpenExposureUsdcRawByWallet.set(
              wallet,
              BigInt(Math.round(badge.estimatedExposureUsdc * 1_000_000)),
            );
          }
        }
      } catch {
        // fallback cleanly to indexed cost basis
      }
    }

    const leaderboard = computeDualLeaderboard({
      roomId: room.id,
      cluster: room.cluster,
      period,
      trades,
      usersByWallet,
      liveOpenExposureUsdcRawByWallet:
        liveOpenExposureUsdcRawByWallet.size > 0 ? liveOpenExposureUsdcRawByWallet : undefined,
    });

    // Persist snapshot asynchronously (non-blocking)
    void store.saveLeaderboardSnapshot(leaderboard).catch(() => {});

    return NextResponse.json({ leaderboard });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to compute leaderboard" },
      { status: 500 },
    );
  }
}
