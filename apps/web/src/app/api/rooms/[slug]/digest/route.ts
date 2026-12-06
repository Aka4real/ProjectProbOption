import { NextResponse, type NextRequest } from "next/server";
import { decodeMarketQuestion, marketState, PmAmmWrapper } from "@prob-option/sdk";
import { PublicKey } from "@solana/web3.js";
import { resolveMarketPositionBadges } from "../../../../../lib/rooms/badges";
import { getRoomsStore } from "../../../../../lib/rooms/db";
import { generateGroundedRoomDigest } from "../../../../../lib/rooms/digest";
import { getServerConnection, getServerProgramIds, getServerQuoteMint } from "../../../../../lib/server-signer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DIGEST_TTL_MINUTES = 15;

async function buildOrLoadDigest(slug: string, forceRefresh: boolean) {
  const store = getRoomsStore();
  const room = await store.getRoomBySlug(slug);
  if (!room) return null;

  if (!forceRefresh) {
    const cached = await store.getLatestValidDigest(room.id);
    if (cached) return { room, digest: cached, cached: true };
  }

  const posts = await store.listRoomPosts({ roomId: room.id, limit: 30 });
  const targetMarketPda = room.primaryMarketPda || room.pinnedMarketPdas[0] || null;
  let spotYes: number | null = null;
  let marketQuestion: string | null = null;

  if (targetMarketPda) {
    try {
      const net = room.cluster === "mainnet-beta" ? "mainnet" : "devnet";
      const pm = new PmAmmWrapper(
        getServerConnection(net),
        getServerQuoteMint(net),
        getServerProgramIds(net).pmAmmProgramId,
      );
      const mAcc = await pm.fetchMarket(new PublicKey(targetMarketPda));
      if (mAcc) {
        spotYes = marketState(mAcc).price;
        marketQuestion = decodeMarketQuestion(mAcc.name) || null;
      }
    } catch {
      // ignore transient RPC errors
    }
  }

  const { badges, capitalSplit } = targetMarketPda
    ? await resolveMarketPositionBadges({
        cluster: room.cluster,
        marketPda: targetMarketPda,
        wallets: [...new Set(posts.map((p) => p.authorWallet))],
        spotYes,
      })
    : {
        badges: new Map(),
        capitalSplit: {
          yesExposureUsdc: 0,
          noExposureUsdc: 0,
          protectedExposureUsdc: 0,
          perpExposureUsdc: 0,
          totalTrackedExposureUsdc: 0,
          verifiedHolderCount: 0,
        },
      };

  const enrichedPosts = posts.map((p) => ({
    ...p,
    liveBadge: badges.get(p.authorWallet) ?? p.positionSnapshot ?? null,
  }));

  const generated = await generateGroundedRoomDigest({
    roomTitle: room.title,
    marketQuestion,
    spotYes,
    posts: enrichedPosts,
    capitalSplit,
  });

  const saved = await store.saveRoomDigest({
    roomId: room.id,
    cluster: room.cluster,
    mode: generated.mode,
    summary: generated.summary,
    sourcePostIds: generated.sourcePostIds,
    spotYesAtGen: spotYes,
    ttlMinutes: DIGEST_TTL_MINUTES,
  });

  return { room, digest: saved, cached: false };
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params;
    const result = await buildOrLoadDigest(slug, false);
    if (!result) return NextResponse.json({ error: "Room not found" }, { status: 404 });
    return NextResponse.json({ digest: result.digest, cached: result.cached });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load room digest" },
      { status: 500 },
    );
  }
}

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params;
    const result = await buildOrLoadDigest(slug, true);
    if (!result) return NextResponse.json({ error: "Room not found" }, { status: 404 });
    return NextResponse.json({ digest: result.digest, cached: false });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate room digest" },
      { status: 500 },
    );
  }
}
