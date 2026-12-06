import { NextResponse, type NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Strict allowlist of standard Solana JSON-RPC 2.0 methods permitted through
 * the server-side RPC proxy (keeps private API keys strictly server-side).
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

function resolveUpstreamRpcCandidates(cluster: string): string[] {
  const raw =
    cluster === "mainnet" || cluster === "mainnet-beta"
      ? [
          process.env.HELIUS_RPC_URL,
          process.env.ORBITFLARE_RPC_URL,
          process.env.NEXT_PUBLIC_MAINNET_RPC_URL,
          "https://api.mainnet-beta.solana.com",
        ]
      : [
          process.env.HELIUS_DEVNET_RPC_URL,
          process.env.ORBITFLARE_DEVNET_RPC_URL,
          process.env.NEXT_PUBLIC_PUBLIC_RPC_URL,
          "https://api.devnet.solana.com",
        ];

  const out: string[] = [];
  for (const url of raw) {
    const trimmed = url?.trim();
    if (trimmed && !out.includes(trimmed)) out.push(trimmed);
  }
  return out;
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

  const candidates = resolveUpstreamRpcCandidates(cluster);
  const bodyStr = JSON.stringify(parsed);

  let lastStatus = 502;
  let lastText = JSON.stringify({ error: "Upstream RPC unavailable" });

  for (let i = 0; i < candidates.length; i++) {
    const upstream = candidates[i]!;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(upstream, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: bodyStr,
          cache: "no-store",
          signal: AbortSignal.timeout(15_000),
        });
        const text = await res.text();
        if (res.ok) {
          return new NextResponse(text, {
            status: res.status,
            headers: {
              "content-type": "application/json",
              "cache-control": "no-store",
            },
          });
        }
        lastStatus = res.status;
        lastText = text;
        if (res.status === 429 || res.status >= 500) {
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, attempt === 0 ? 400 : 900));
            continue;
          }
          break; // try next upstream candidate
        }
        // Non-retryable 4xx from upstream
        return new NextResponse(text, {
          status: res.status,
          headers: {
            "content-type": "application/json",
            "cache-control": "no-store",
          },
        });
      } catch (err) {
        lastStatus = 502;
        lastText = JSON.stringify({
          error: err instanceof Error ? err.message : "Upstream RPC unavailable",
        });
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, attempt === 0 ? 350 : 800));
          continue;
        }
        break;
      }
    }
  }

  return new NextResponse(lastText, {
    status: lastStatus,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });
}
