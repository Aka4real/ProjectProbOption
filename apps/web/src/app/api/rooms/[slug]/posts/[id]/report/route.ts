import { NextResponse, type NextRequest } from "next/server";
import { getRoomsStore } from "../../../../../../../lib/rooms/db";
import { readSessionFromRequest } from "../../../../../../../lib/rooms/siws";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string; id: string }> },
) {
  const session = readSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Sign in with your wallet to report content." }, { status: 401 });
  }

  try {
    const { slug, id } = await context.params;
    const body = (await req.json()) as { reason?: string };
    const reason = (body.reason ?? "Spam or abusive content").trim().slice(0, 300);
    if (reason.length < 3) {
      return NextResponse.json({ error: "Please include a brief reason." }, { status: 400 });
    }

    const store = getRoomsStore();
    const room = await store.getRoomBySlug(slug);
    if (!room) return NextResponse.json({ error: "Room not found" }, { status: 404 });

    const res = await store.reportPost({
      postId: id,
      reporterWallet: session.walletPubkey,
      reason,
    });

    return NextResponse.json({ reported: true, ...res });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to submit report" },
      { status: 500 },
    );
  }
}
