import { NextResponse, type NextRequest } from "next/server";
import { getRoomsStore } from "../../../../../lib/rooms/db";
import { readSessionFromRequest } from "../../../../../lib/rooms/siws";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const session = readSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Sign in with your wallet to join this room" }, { status: 401 });
  }

  try {
    const { slug } = await context.params;
    const store = getRoomsStore();
    const room = await store.getRoomBySlug(slug);
    if (!room) {
      return NextResponse.json({ error: "Room not found" }, { status: 404 });
    }
    await store.joinRoom(room.id, session.walletPubkey, "member");
    return NextResponse.json({ joined: true, roomId: room.id, walletPubkey: session.walletPubkey });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to join room" },
      { status: 500 },
    );
  }
}
