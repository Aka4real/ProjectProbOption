import { NextResponse, type NextRequest } from "next/server";
import { getRoomsStore } from "../../../../../lib/rooms/db";
import { readSessionFromRequest } from "../../../../../lib/rooms/siws";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_ACTIONS = new Set(["hide_post", "restore_post", "lock_room", "unlock_room"] as const);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const session = readSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const { slug } = await context.params;
    const store = getRoomsStore();
    const room = await store.getRoomBySlug(slug);
    if (!room) return NextResponse.json({ error: "Room not found" }, { status: 404 });

    const [user, memberRole] = await Promise.all([
      store.getUser(session.walletPubkey),
      store.getRoomMemberRole(room.id, session.walletPubkey),
    ]);

    const authorized =
      user?.globalRole === "admin" ||
      user?.globalRole === "moderator" ||
      memberRole === "moderator" ||
      memberRole === "owner";

    if (!authorized) {
      return NextResponse.json({ error: "Moderator privileges required" }, { status: 403 });
    }

    const body = (await req.json()) as {
      action?: "hide_post" | "restore_post" | "lock_room" | "unlock_room";
      postId?: string;
      reason?: string;
    };

    if (!body.action || !VALID_ACTIONS.has(body.action)) {
      return NextResponse.json({ error: "Invalid moderation action" }, { status: 400 });
    }

    await store.moderateRoomOrPost({
      roomId: room.id,
      moderatorWallet: session.walletPubkey,
      action: body.action,
      postId: body.postId,
      reason: body.reason?.trim().slice(0, 300),
    });

    return NextResponse.json({ ok: true, action: body.action });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Moderation failed" },
      { status: 400 },
    );
  }
}
