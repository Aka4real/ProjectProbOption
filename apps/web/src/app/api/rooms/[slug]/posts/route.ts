import { NextResponse, type NextRequest } from "next/server";
import { resolveMarketPositionBadges } from "../../../../../lib/rooms/badges";
import {
  getRoomsStore,
  POST_RATE_LIMIT_MAX,
  POST_RATE_LIMIT_WINDOW_MS,
} from "../../../../../lib/rooms/db";
import { readSessionFromRequest, sanitizeEvidenceUrls } from "../../../../../lib/rooms/siws";
import type { PostType } from "../../../../../lib/rooms/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_POST_TYPES = new Set<PostType>(["bull", "bear", "evidence", "question", "update"]);

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params;
    const store = getRoomsStore();
    const room = await store.getRoomBySlug(slug);
    if (!room) return NextResponse.json({ error: "Room not found" }, { status: 404 });
    const marketPda = req.nextUrl.searchParams.get("marketPda") ?? undefined;
    const posts = await store.listRoomPosts({ roomId: room.id, marketPda, limit: 60 });
    return NextResponse.json({ posts });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load posts" },
      { status: 500 },
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const session = readSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { error: "Verify your wallet with a gasless sign-in before posting." },
      { status: 401 },
    );
  }

  try {
    const { slug } = await context.params;
    const store = getRoomsStore();
    const room = await store.getRoomBySlug(slug);
    if (!room) {
      return NextResponse.json({ error: "Room not found" }, { status: 404 });
    }
    if (room.locked) {
      return NextResponse.json(
        { error: "This room is currently locked by a moderator." },
        { status: 403 },
      );
    }

    // Strict per-wallet anti-spam rate limit: max 5 posts per 5 minutes
    const recentCount = await store.countRecentPostsByAuthor(
      session.walletPubkey,
      POST_RATE_LIMIT_WINDOW_MS,
    );
    if (recentCount >= POST_RATE_LIMIT_MAX) {
      return NextResponse.json(
        {
          error: `Rate limit reached: max ${POST_RATE_LIMIT_MAX} posts per 5 minutes. Please wait briefly.`,
        },
        { status: 429 },
      );
    }

    const raw = (await req.json()) as {
      postType?: string;
      body?: string;
      evidenceUrls?: unknown;
      marketPda?: string | null;
      parentPostId?: string | null;
    };

    const postType = raw.postType as PostType;
    if (!ALLOWED_POST_TYPES.has(postType)) {
      return NextResponse.json(
        { error: "postType must be one of: bull, bear, evidence, question, update" },
        { status: 400 },
      );
    }

    const bodyText = (raw.body ?? "").trim();
    if (bodyText.length < 3 || bodyText.length > 1200) {
      return NextResponse.json(
        { error: "Post must be between 3 and 1,200 characters." },
        { status: 400 },
      );
    }

    const evidenceUrls = sanitizeEvidenceUrls(raw.evidenceUrls);
    const targetMarketPda =
      raw.marketPda?.trim() || room.primaryMarketPda || room.pinnedMarketPdas[0] || null;

    // Snapshot author's verified live on-chain position at post time
    let positionSnapshot = null;
    if (targetMarketPda) {
      try {
        const pastTrades = await store.listVerifiedTrades({
          cluster: room.cluster,
          walletPubkey: session.walletPubkey,
          marketPda: targetMarketPda,
          limit: 1,
        });
        const resolved = await resolveMarketPositionBadges({
          cluster: room.cluster,
          marketPda: targetMarketPda,
          wallets: [session.walletPubkey],
          pastTraderWallets: pastTrades.length > 0 ? new Set([session.walletPubkey]) : undefined,
        });
        positionSnapshot = resolved.badges.get(session.walletPubkey) ?? null;
      } catch {
        positionSnapshot = null;
      }
    }

    const post = await store.createPost({
      roomId: room.id,
      marketPda: targetMarketPda,
      authorWallet: session.walletPubkey,
      parentPostId: raw.parentPostId ?? null,
      postType,
      body: bodyText,
      evidenceUrls,
      positionSnapshot,
    });

    return NextResponse.json({
      post: { ...post, liveBadge: positionSnapshot },
    }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to publish post" },
      { status: 500 },
    );
  }
}
