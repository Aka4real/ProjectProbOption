import { NextResponse, type NextRequest } from "next/server";
import { getRoomsStore } from "../../../../lib/rooms/db";
import { normalizeClusterParam } from "../../../../lib/rooms/siws";
import { verifyTransactionOnRpc } from "../../../../lib/rooms/trade-verifier";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Zero-Trust Trade Verification & Attribution Endpoint (`POST /api/trades/verify`).
 *
 * SECURITY INVARIANT:
 *   - NEVER trusts client-submitted amounts, prices, or P&L.
 *   - Accepts only `{ signature, cluster, roomId?, roomSlug?, marketPda?, referrerWallet?, txTypeHint? }`.
 *   - Fetches the confirmed transaction directly from Helius/OrbitFlare Solana RPC, verifies
 *     `meta.err === null`, confirms invoked program ownership ($PREDICT / prob_option / prob_perps),
 *     extracts exact SPL/USDC token balance deltas, and idempotently persists to `verified_trades`.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      signature?: string;
      cluster?: string;
      roomId?: string | null;
      roomSlug?: string | null;
      marketPda?: string | null;
      referrerWallet?: string | null;
      txTypeHint?: string | null;
    };

    const signature = body.signature?.trim();
    if (!signature || signature.length < 64 || signature.length > 100) {
      return NextResponse.json({ error: "Valid Solana transaction signature required" }, { status: 400 });
    }

    const cluster = normalizeClusterParam(body.cluster);
    const store = getRoomsStore();

    let resolvedRoomId: string | null = body.roomId?.trim() || null;
    if (!resolvedRoomId && body.roomSlug?.trim()) {
      const room = await store.getRoomBySlug(body.roomSlug.trim());
      if (room && room.cluster === cluster) {
        resolvedRoomId = room.id;
      }
    }

    const verified = await verifyTransactionOnRpc({
      signature,
      cluster,
      roomId: resolvedRoomId,
      marketPdaHint: body.marketPda ?? null,
      referrerWallet: body.referrerWallet ?? null,
      txTypeHint: body.txTypeHint ?? null,
    });

    // Ensure user record exists for trader wallet (without falsely overwriting sandbox status)
    const existingUser = await store.getUser(verified.walletPubkey);
    if (!existingUser) {
      await store.upsertUser({
        walletPubkey: verified.walletPubkey,
        isSandbox: cluster === "devnet",
      });
    }
    if (resolvedRoomId) {
      await store.joinRoom(resolvedRoomId, verified.walletPubkey, "member");
    }

    const saved = await store.upsertVerifiedTrade(verified);

    return NextResponse.json({
      verified: true,
      inserted: saved.inserted,
      trade: saved.trade,
      storageMode: store.storageMode,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Trade verification failed";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
