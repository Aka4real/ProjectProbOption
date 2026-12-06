import { NextResponse, type NextRequest } from "next/server";
import { decodeMarketQuestion, marketState, PmAmmWrapper } from "@prob-option/sdk";
import { PublicKey } from "@solana/web3.js";
import { resolveMarketPositionBadges } from "../../../../lib/rooms/badges";
import { getRoomsStore } from "../../../../lib/rooms/db";
import { computeDualLeaderboard, LEADERBOARD_SCORING_VERSION } from "../../../../lib/rooms/leaderboard";
import { normalizeClusterParam } from "../../../../lib/rooms/siws";
import type { TraderProfileView } from "../../../../lib/rooms/types";
import { getServerConnection, getServerProgramIds, getServerQuoteMint } from "../../../../lib/server-signer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ wallet: string }> },
) {
  try {
    const { wallet: rawWallet } = await context.params;
    let walletPubkey: string;
    try {
      walletPubkey = new PublicKey(rawWallet).toBase58();
    } catch {
      return NextResponse.json({ error: "Invalid Solana wallet address" }, { status: 400 });
    }

    const cluster = normalizeClusterParam(req.nextUrl.searchParams.get("cluster"));
    const store = getRoomsStore();

    const [user, trades, posts, roomsJoinedCount] = await Promise.all([
      store.getUser(walletPubkey),
      store.listVerifiedTrades({ cluster, walletPubkey, limit: 100 }),
      store.listPostsByAuthor(walletPubkey, cluster, 30),
      store.countUserJoinedRooms(walletPubkey, cluster),
    ]);

    const usersMap = new Map();
    if (user) usersMap.set(walletPubkey, user);

    // Resolve live open holdings across the trader's most recently traded markets (up to 6)
    const uniqueMarkets = [...new Set(trades.map((t) => t.marketPda))].slice(0, 6);
    const openHoldings: TraderProfileView["openHoldings"] = [];
    let totalLiveOpenUsdc = 0;

    if (uniqueMarkets.length > 0) {
      const net = cluster === "mainnet-beta" ? "mainnet" : "devnet";
      const pm = new PmAmmWrapper(
        getServerConnection(net),
        getServerQuoteMint(net),
        getServerProgramIds(net).pmAmmProgramId,
      );
      await Promise.all(
        uniqueMarkets.map(async (mPda) => {
          try {
            const mPk = new PublicKey(mPda);
            const mAcc = await pm.fetchMarket(mPk).catch(() => null);
            const spotYes = mAcc ? marketState(mAcc).price : 0.5;
            const question = mAcc
              ? decodeMarketQuestion(mAcc.name) || `Market ${mPda.slice(0, 8)}…`
              : `Market ${mPda.slice(0, 8)}…`;
            const { badges } = await resolveMarketPositionBadges({
              cluster,
              marketPda: mPda,
              wallets: [walletPubkey],
              spotYes,
              pastTraderWallets: new Set([walletPubkey]),
            });
            const badge = badges.get(walletPubkey);
            if (badge && badge.estimatedExposureUsdc > 0.01) {
              totalLiveOpenUsdc += badge.estimatedExposureUsdc;
              openHoldings.push({ marketPda: mPda, question, badge });
            }
          } catch {
            // skip unreadable markets
          }
        }),
      );
    }

    const liveOpenRaw = BigInt(Math.round(totalLiveOpenUsdc * 1_000_000));
    const lb = computeDualLeaderboard({
      roomId: null,
      cluster,
      period: "all",
      trades,
      usersByWallet: usersMap,
      liveOpenExposureUsdcRawByWallet:
        liveOpenRaw > 0n ? new Map([[walletPubkey, liveOpenRaw]]) : undefined,
    });

    const entry = lb.activeConviction.find((e) => e.walletPubkey === walletPubkey);
    const pmAmmVolumeRaw = trades.reduce((acc, t) => acc + BigInt(t.pmAmmVolumeUsdcRaw), 0n);

    const profile: TraderProfileView = {
      walletPubkey,
      handle: user?.handle ?? null,
      bio: user?.bio ?? null,
      isSandbox: user?.isSandbox ?? cluster === "devnet",
      cluster,
      scoringVersion: LEADERBOARD_SCORING_VERSION,
      stats: {
        tradeCount: entry?.tradeCount ?? trades.length,
        closedLegCount: entry?.closedLegCount ?? 0,
        realizedPnlUsdcRaw: entry?.realizedPnlUsdcRaw ?? "0",
        openExposureUsdcRaw: entry?.openExposureUsdcRaw ?? liveOpenRaw.toString(),
        verifiedVolumeUsdcRaw: entry?.verifiedVolumeUsdcRaw ?? "0",
        pmAmmVolumeUsdcRaw: pmAmmVolumeRaw.toString(),
        roomsJoinedCount,
        postCount: posts.length,
      },
      openHoldings,
      recentTrades: trades.slice(0, 40),
      recentPosts: posts,
      methodologyNote: lb.methodology.realizedPnl,
    };

    return NextResponse.json({ profile, storageMode: store.storageMode });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load trader profile" },
      { status: 500 },
    );
  }
}
