import { NextResponse, type NextRequest } from "next/server";
import { getRoomsStore } from "../../../../lib/rooms/db";
import { isValidHandle, readSessionFromRequest } from "../../../../lib/rooms/siws";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest) {
  const session = readSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Sign in with your wallet first" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as { handle?: string | null; bio?: string | null };
    let handle: string | null | undefined = undefined;
    if (body.handle !== undefined) {
      const trimmed = body.handle?.trim() ?? "";
      if (trimmed === "") {
        handle = null;
      } else {
        if (!isValidHandle(trimmed)) {
          return NextResponse.json(
            { error: "Handle must be 3–24 characters using letters, numbers, or underscores." },
            { status: 400 },
          );
        }
        handle = trimmed;
      }
    }

    let bio: string | null | undefined = undefined;
    if (body.bio !== undefined) {
      const trimmedBio = body.bio?.trim() ?? "";
      if (trimmedBio.length > 160) {
        return NextResponse.json({ error: "Bio must be 160 characters or fewer." }, { status: 400 });
      }
      bio = trimmedBio || null;
    }

    const store = getRoomsStore();
    const user = await store.updateUserProfile({
      walletPubkey: session.walletPubkey,
      handle,
      bio,
    });

    return NextResponse.json({ user });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to update profile";
    const status = /unique|taken/i.test(msg) ? 409 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
