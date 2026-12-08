import { NextResponse, type NextRequest } from "next/server";
import { readSessionFromRequest } from "../../../../lib/rooms/siws";
import { createSupabaseAdminClient, createSupabaseServerClient } from "../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Link a wallet to the signed-in account. Ownership is proven by the existing SIWS session cookie
 * (Ed25519 signature verified in /api/auth/verify); the write uses the service role because clients have
 * no privilege on profiles.linked_wallet.
 */
export async function POST(req: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Accounts are not configured." }, { status: 501 });
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return NextResponse.json({ error: "Log in first." }, { status: 401 });

  const wallet = readSessionFromRequest(req);
  if (!wallet) return NextResponse.json({ error: "Verify your wallet signature first." }, { status: 400 });
  if (wallet.isSandbox) {
    return NextResponse.json({ error: "The Practice Wallet can't be linked to an account." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Wallet linking isn't enabled on this deployment yet. You can still trade with your connected wallet." },
      { status: 501 },
    );
  }

  const networkField = wallet.cluster === "mainnet-beta" ? "mainnet_wallet" : "testnet_wallet";
  const { error } = await admin
    .from("profiles")
    .update({
      linked_wallet: wallet.walletPubkey,
      linked_wallet_at: new Date().toISOString(),
      [networkField]: wallet.walletPubkey,
    })
    .eq("id", userId);
  if (error) {
    const taken = error.code === "23505";
    return NextResponse.json(
      { error: taken ? "That wallet is already linked to another account." : error.message },
      { status: taken ? 409 : 500 },
    );
  }
  return NextResponse.json({ linkedWallet: wallet.walletPubkey });
}
