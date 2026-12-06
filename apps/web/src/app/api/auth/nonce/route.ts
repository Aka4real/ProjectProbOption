import { NextResponse, type NextRequest } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { getRoomsStore } from "../../../../lib/rooms/db";
import {
  buildSiwsMessage,
  generateNonce,
  NONCE_TTL_MS,
  normalizeClusterParam,
} from "../../../../lib/rooms/siws";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { walletPubkey?: string; cluster?: string };
    const rawWallet = body.walletPubkey?.trim();
    if (!rawWallet) {
      return NextResponse.json({ error: "walletPubkey is required" }, { status: 400 });
    }

    let walletPubkey: string;
    try {
      walletPubkey = new PublicKey(rawWallet).toBase58();
    } catch {
      return NextResponse.json({ error: "Invalid Solana wallet address" }, { status: 400 });
    }

    const cluster = normalizeClusterParam(body.cluster);
    const nonce = generateNonce();
    const issuedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + NONCE_TTL_MS).toISOString();
    const domain = req.headers.get("host") || "project-prob-option.vercel.app";

    const message = buildSiwsMessage({
      domain,
      walletPubkey,
      cluster,
      nonce,
      issuedAt,
      expiresAt,
    });

    const store = getRoomsStore();
    await store.createNonce({ nonce, walletPubkey, cluster, expiresAt });

    return NextResponse.json({
      nonce,
      walletPubkey,
      cluster,
      domain,
      issuedAt,
      expiresAt,
      message,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate sign-in challenge" },
      { status: 500 },
    );
  }
}
