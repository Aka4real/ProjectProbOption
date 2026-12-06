import { NextResponse, type NextRequest } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { getRoomsStore } from "../../../../lib/rooms/db";
import {
  buildSessionCookieHeader,
  normalizeClusterParam,
  signSessionToken,
  verifySolanaSignature,
} from "../../../../lib/rooms/siws";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      walletPubkey?: string;
      cluster?: string;
      nonce?: string;
      message?: string;
      signature?: string;
      isSandbox?: boolean;
    };

    const rawWallet = body.walletPubkey?.trim();
    const nonce = body.nonce?.trim();
    const message = body.message;
    const signature = body.signature?.trim();

    if (!rawWallet || !nonce || !message || !signature) {
      return NextResponse.json(
        { error: "walletPubkey, nonce, message, and signature are required" },
        { status: 400 },
      );
    }

    let walletPubkey: string;
    try {
      walletPubkey = new PublicKey(rawWallet).toBase58();
    } catch {
      return NextResponse.json({ error: "Invalid Solana wallet address" }, { status: 400 });
    }

    const cluster = normalizeClusterParam(body.cluster);

    // Ensure message explicitly binds the wallet, cluster, and nonce
    if (
      !message.includes(walletPubkey) ||
      !message.includes(`Nonce: ${nonce}`) ||
      !message.includes(`Cluster: ${cluster}`)
    ) {
      return NextResponse.json(
        { error: "SIWS message does not match wallet, cluster, or nonce" },
        { status: 400 },
      );
    }

    // Cryptographic Ed25519 signature check BEFORE consuming nonce
    const sigValid = verifySolanaSignature({
      walletPubkey,
      message,
      signatureBase58: signature,
    });
    if (!sigValid) {
      return NextResponse.json({ error: "Invalid wallet signature" }, { status: 401 });
    }

    const store = getRoomsStore();
    const consumed = await store.consumeNonce(nonce, walletPubkey, cluster);
    if (!consumed) {
      return NextResponse.json(
        { error: "Sign-in challenge expired or already used. Please try again." },
        { status: 401 },
      );
    }

    // Hard compliance guard: only Devnet practice wallets may be sandbox; Mainnet never uses burner
    const isSandbox = cluster === "devnet" && Boolean(body.isSandbox);
    const user = await store.upsertUser({ walletPubkey, isSandbox });

    const token = signSessionToken({
      walletPubkey: user.walletPubkey,
      isSandbox: user.isSandbox,
      cluster,
    });

    const res = NextResponse.json({
      authenticated: true,
      user,
      storageMode: store.storageMode,
    });
    res.cookies.set(buildSessionCookieHeader(token));
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to verify wallet signature" },
      { status: 500 },
    );
  }
}
