import { NextResponse, type NextRequest } from "next/server";
import { decodeMarketQuestion, inferMarketCategory, marketState, PmAmmWrapper } from "@prob-option/sdk";
import { PublicKey } from "@solana/web3.js";
import { resolveMarketPositionBadges } from "../../../../lib/rooms/badges";
import { getRoomsStore, parseMarketAutoRoomSlug } from "../../../../lib/rooms/db";
import { readSessionFromRequest } from "../../../../lib/rooms/siws";
import { getServerConnection, getServerProgramIds, getServerQuoteMint } from "../../../../lib/server-signer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params;
    const store = getRoomsStore();
    let room = await store.getRoomBySlug(slug);

    // Seamless auto-room provisioning for any live $PREDICT market (`mkt-<pda>` or `devnet-mkt-<pda>`)
    if (!room) {
      const parsedAuto = parseMarketAutoRoomSlug(slug);
      if (parsedAuto) {
        const net = parsedAuto.cluster === "mainnet-beta" ? "mainnet" : "devnet";
        let question = `Market ${parsedAuto.marketPda.slice(0, 8)}…`;
        let category: "Crypto" | "Macro" | "Tech" | "Sports" = "Crypto";
        try {
          const conn = getServerConnection(net);
          const { pmAmmProgramId } = getServerProgramIds(net);
          const pm = new PmAmmWrapper(conn, getServerQuoteMint(net), pmAmmProgramId);
          const mAcc = await pm.fetchMarket(new PublicKey(parsedAuto.marketPda));
          if (mAcc) {
            const decoded = decodeMarketQuestion(mAcc.name);
            if (decoded) {
              question = decoded;
              category = inferMarketCategory(decoded);
            }
          }
        } catch {
          // fallback to short PDA label if RPC temporarily unavailable
        }
        room = await store.getOrCreateMarketRoom({
          cluster: parsedAuto.cluster,
          marketPda: parsedAuto.marketPda,
          question,
          category,
        });
      }
    }

    if (!room) {
      return NextResponse.json({ error: "Room not found" }, { status: 404 });
    }

    const session = readSessionFromRequest(req);
    let canModerate = false;
    let isMember = false;
    if (session) {
      const [user, memberRole] = await Promise.all([
        store.getUser(session.walletPubkey),
        store.getRoomMemberRole(room.id, session.walletPubkey),
      ]);
      isMember = memberRole !== null;
      canModerate =
        user?.globalRole === "admin" ||
        user?.globalRole === "moderator" ||
        memberRole === "moderator" ||
        memberRole === "owner";
    }

    const requestedMarketPda =
      req.nextUrl.searchParams.get("marketPda")?.trim() ||
      room.primaryMarketPda ||
      room.pinnedMarketPdas[0] ||
      null;

    const [posts, trades] = await Promise.all([
      store.listRoomPosts({
        roomId: room.id,
        includeHidden: canModerate,
        limit: 60,
      }),
      store.listVerifiedTrades({
        cluster: room.cluster,
        roomId: room.id,
        limit: 40,
      }),
    ]);

    // Also include verified trades directly on the active market PDA (even if placed from / or /perps)
    let mergedTrades = trades;
    if (requestedMarketPda) {
      const marketTrades = await store.listVerifiedTrades({
        cluster: room.cluster,
        marketPda: requestedMarketPda,
        limit: 40,
      });
      const bySig = new Map(trades.map((t) => [t.signature, t]));
      for (const mt of marketTrades) {
        if (!bySig.has(mt.signature)) bySig.set(mt.signature, mt);
      }
      mergedTrades = [...bySig.values()]
        .sort((a, b) => b.blockTime - a.blockTime || b.slot - a.slot)
        .slice(0, 40);
    }

    // Resolve live Skin-in-the-Game badges across post authors & recent traders for the active market
    let spotYes: number | null = null;
    if (requestedMarketPda) {
      try {
        const net = room.cluster === "mainnet-beta" ? "mainnet" : "devnet";
        const pm = new PmAmmWrapper(
          getServerConnection(net),
          getServerQuoteMint(net),
          getServerProgramIds(net).pmAmmProgramId,
        );
        const mAcc = await pm.fetchMarket(new PublicKey(requestedMarketPda));
        if (mAcc) spotYes = marketState(mAcc).price;
      } catch {
        // leave spotYes null on transient RPC error
      }
    }

    const pastTraderWallets = new Set(mergedTrades.map((t) => t.walletPubkey));
    const uniqueWallets = [
      ...new Set([
        ...posts.map((p) => p.authorWallet),
        ...mergedTrades.map((t) => t.walletPubkey),
      ]),
    ];

    const { badges, capitalSplit } = requestedMarketPda
      ? await resolveMarketPositionBadges({
          cluster: room.cluster,
          marketPda: requestedMarketPda,
          wallets: uniqueWallets,
          spotYes,
          pastTraderWallets,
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

    return NextResponse.json({
      room,
      activeMarketPda: requestedMarketPda,
      spotYes,
      isMember,
      canModerate,
      storageMode: store.storageMode,
      capitalSplit,
      posts: enrichedPosts,
      verifiedTrades: mergedTrades,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load room" },
      { status: 500 },
    );
  }
}
