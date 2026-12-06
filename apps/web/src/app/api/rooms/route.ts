import { NextResponse, type NextRequest } from "next/server";
import { getRoomsStore } from "../../../lib/rooms/db";
import { normalizeClusterParam } from "../../../lib/rooms/siws";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const cluster = normalizeClusterParam(req.nextUrl.searchParams.get("cluster"));
    const category = req.nextUrl.searchParams.get("category")?.trim();
    const store = getRoomsStore();
    const allRooms = await store.listRooms(cluster);
    const rooms =
      category && category !== "All"
        ? allRooms.filter((r) => r.category.toLowerCase() === category.toLowerCase())
        : allRooms;

    return NextResponse.json({
      cluster,
      storageMode: store.storageMode,
      rooms,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load Market Rooms" },
      { status: 500 },
    );
  }
}
