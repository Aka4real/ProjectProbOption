import { NextResponse, type NextRequest } from "next/server";
import { getRoomsStore } from "../../../../lib/rooms/db";
import { readSessionFromRequest } from "../../../../lib/rooms/siws";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = readSessionFromRequest(req);
  const store = getRoomsStore();
  if (!session) {
    return NextResponse.json({
      authenticated: false,
      user: null,
      storageMode: store.storageMode,
    });
  }

  const user = await store.getUser(session.walletPubkey);
  if (!user) {
    return NextResponse.json({
      authenticated: false,
      user: null,
      storageMode: store.storageMode,
    });
  }

  return NextResponse.json({
    authenticated: true,
    user,
    cluster: session.cluster,
    storageMode: store.storageMode,
  });
}
