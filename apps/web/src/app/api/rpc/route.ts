import { NextResponse, type NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Strict allowlist of standard Solana JSON-RPC 2.0 methods permitted through
 * the server-side Helius proxy (keeps Helius API keys strictly server-side on Vercel;
 * ZERO private signing keys ever exist here).
 */
const ALLOWED_METHODS = new Set([
  "getAccountInfo",
  "getMultipleAccounts",
  "getProgramAccounts",
  "getTokenAccountBalance",
  "getTokenAccountsByOwner",
  "getBalance",
  "getLatestBlockhash",
  "getBlockHeight",
  "getSlot",
  "getSignatureStatuses",
  "getTransaction",
  "simulateTransaction",
  "sendTransaction",
  "getMinimumBalanceForRentExemption",
  "getFeeForMessage",
  "getEpochInfo",
  "getHealth",
  "getVersion",
]);

function resolveUpstreamRpc(cluster: string): string {
  if (cluster === "mainnet" || cluster === "mainnet-beta") {
    return (
      process.env.HELIUS_RPC_URL ||
      process.env.NEXT_PUBLIC_MAINNET_RPC_URL ||
      "https://api.mainnet-beta.solana.com"
    );
  }
  return (
    process.env.HELIUS_DEVNET_RPC_URL ||
    process.env.NEXT_PUBLIC_PUBLIC_RPC_URL ||
    "https://api.devnet.solana.com"
  );
}

function isAllowedPayload(body: unknown): boolean {
  const items = Array.isArray(body) ? body : [body];
  if (items.length === 0 || items.length > 25) return false;
  return items.every(
    (item) =>
      typeof item === "object" &&
      item !== null &&
      "method" in item &&
      typeof (item as { method?: unknown }).method === "string" &&
      ALLOWED_METHODS.has((item as { method: string }).method),
  );
}

export async function POST(req: NextRequest) {
  const cluster = req.nextUrl.searchParams.get("cluster") ?? "devnet";
  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON-RPC payload" }, { status: 400 });
  }

  if (!isAllowedPayload(parsed)) {
    return NextResponse.json({ error: "RPC method not permitted" }, { status: 403 });
  }

  const upstream = resolveUpstreamRpc(cluster);
  try {
    const res = await fetch(upstream, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(parsed),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    return new NextResponse(text, {
      status: res.status,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Upstream RPC unavailable" },
      { status: 502 },
    );
  }
}
