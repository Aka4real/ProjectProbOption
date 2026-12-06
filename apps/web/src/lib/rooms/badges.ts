import { AccountLayout, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { type AccountInfo, type Connection, PublicKey } from "@solana/web3.js";
import {
  derivePerpMarketPda,
  derivePerpPositionPda,
  derivePmAmmNoMintPda,
  derivePmAmmYesMintPda,
  PERP_SIDE_LONG,
  PERP_SIDE_SHORT,
  ProbOptionClient,
  SIDE_CALL,
} from "@prob-option/sdk";
import { getServerConnection, getServerProgramIds, getServerQuoteMint } from "../server-signer";
import type { PositionBadge, RoomCapitalSplit, RoomCluster } from "./types";

const BADGE_CACHE_TTL_MS = 30_000;

interface CachedBadgeEntry {
  expiresAtMs: number;
  badge: PositionBadge;
}

const badgeCache = new Map<string, CachedBadgeEntry>();

// Cache discovered OptionSeries per (cluster, marketPda) for 45s to avoid repeated gPA scans
const seriesByMarketCache = new Map<
  string,
  {
    expiresAtMs: number;
    series: Array<{ positionMint: PublicKey; side: 0 | 1; strikeBps: number }>;
  }
>();

async function getMultipleAccountsChunked(
  connection: Connection,
  keys: PublicKey[],
  chunkSize = 90,
): Promise<Array<AccountInfo<Buffer> | null>> {
  if (keys.length === 0) return [];
  const chunks: PublicKey[][] = [];
  for (let i = 0; i < keys.length; i += chunkSize) {
    chunks.push(keys.slice(i, i + chunkSize));
  }
  const results = await Promise.all(
    chunks.map((chunk) =>
      connection.getMultipleAccountsInfo(chunk, "confirmed").catch(() => chunk.map(() => null)),
    ),
  );
  return results.flat();
}

function decodeSplAmount(info: AccountInfo<Buffer> | null): bigint {
  if (!info || info.data.length < AccountLayout.span) return 0n;
  try {
    return AccountLayout.decode(info.data).amount;
  } catch {
    return 0n;
  }
}

/**
 * Decodes `qty` (u64) and `margin_usdc` (u64) from a `PerpPosition` Anchor account:
 *  - 8-byte Anchor discriminator
 *  - 32-byte trader Pubkey (offset 8..40)
 *  - 32-byte perp_market Pubkey (offset 40..72)
 *  - 8-byte qty u64 LE (offset 72..80)
 *  - 8-byte margin_usdc u64 LE (offset 80..88)
 */
function decodePerpPositionSummary(info: AccountInfo<Buffer> | null): {
  qty: bigint;
  marginUsdc: bigint;
} {
  if (!info || info.data.length < 88) return { qty: 0n, marginUsdc: 0n };
  try {
    const qty = info.data.readBigUInt64LE(72);
    const marginUsdc = info.data.readBigUInt64LE(80);
    return { qty, marginUsdc };
  } catch {
    return { qty: 0n, marginUsdc: 0n };
  }
}

function formatCompactQty(qty: number): string {
  if (qty >= 1000) return `${(qty / 1000).toFixed(1)}k`;
  if (qty >= 10) return Math.round(qty).toString();
  return qty.toFixed(1);
}

/**
 * Resolves live on-chain "Skin in the Game" badges for a batch of wallets on a `$PREDICT` market.
 * Batches YES/NO ATAs + active OptionSeries position_mint ATAs + Long/Short PerpPosition PDAs
 * into chunked `getMultipleAccountsInfo` RPC calls with a 30s server cache.
 */
export async function resolveMarketPositionBadges(params: {
  cluster: RoomCluster;
  marketPda: string;
  wallets: string[];
  spotYes?: number | null;
  pastTraderWallets?: Set<string>;
}): Promise<{
  badges: Map<string, PositionBadge>;
  capitalSplit: RoomCapitalSplit;
}> {
  const uniqueWallets = [...new Set(params.wallets.filter(Boolean))];
  const badges = new Map<string, PositionBadge>();
  const nowMs = Date.now();
  const spotYes = params.spotYes != null && Number.isFinite(params.spotYes) ? params.spotYes : 0.5;
  const spotNo = 1 - spotYes;

  if (uniqueWallets.length === 0 || !params.marketPda) {
    return {
      badges,
      capitalSplit: {
        yesExposureUsdc: 0,
        noExposureUsdc: 0,
        protectedExposureUsdc: 0,
        perpExposureUsdc: 0,
        totalTrackedExposureUsdc: 0,
        verifiedHolderCount: 0,
      },
    };
  }

  let marketPk: PublicKey;
  try {
    marketPk = new PublicKey(params.marketPda);
  } catch {
    return {
      badges,
      capitalSplit: {
        yesExposureUsdc: 0,
        noExposureUsdc: 0,
        protectedExposureUsdc: 0,
        perpExposureUsdc: 0,
        totalTrackedExposureUsdc: 0,
        verifiedHolderCount: 0,
      },
    };
  }

  const uncached: string[] = [];
  for (const w of uniqueWallets) {
    const cacheKey = `${params.cluster}:${params.marketPda}:${w}`;
    const hit = badgeCache.get(cacheKey);
    if (hit && hit.expiresAtMs > nowMs) {
      badges.set(w, hit.badge);
    } else {
      uncached.push(w);
    }
  }

  if (uncached.length > 0) {
    const network = params.cluster === "mainnet-beta" ? "mainnet" : "devnet";
    const connection = getServerConnection(network);
    const quoteMint = getServerQuoteMint(network);
    const { programId, perpsProgramId, pmAmmProgramId } = getServerProgramIds(network);

    const yesMint = derivePmAmmYesMintPda(marketPk, pmAmmProgramId);
    const noMint = derivePmAmmNoMintPda(marketPk, pmAmmProgramId);
    const [perpMarketPda] = derivePerpMarketPda(marketPk, perpsProgramId);

    // Fetch OptionSeries for this market (cached 45s)
    const seriesCacheKey = `${params.cluster}:${params.marketPda}`;
    let marketSeries = seriesByMarketCache.get(seriesCacheKey)?.series ?? [];
    if (!seriesByMarketCache.get(seriesCacheKey) || (seriesByMarketCache.get(seriesCacheKey)?.expiresAtMs ?? 0) <= nowMs) {
      try {
        const sdk = new ProbOptionClient({ connection, quoteMint, programId });
        const all = await sdk.fetchAllSeries();
        marketSeries = all
          .filter((s) => s.pmAmmMarket.equals(marketPk))
          .map((s) => ({
            positionMint: s.positionMint,
            side: s.side,
            strikeBps: s.strikeBps,
          }));
      } catch {
        marketSeries = [];
      }
      seriesByMarketCache.set(seriesCacheKey, {
        expiresAtMs: nowMs + 45_000,
        series: marketSeries,
      });
    }

    // Build chunked account keys: for each wallet -> [yesAta, noAta, longPerpPda, shortPerpPda, ...seriesPositionAtas]
    const validWallets: PublicKey[] = [];
    for (const w of uncached) {
      try {
        validWallets.push(new PublicKey(w));
      } catch {
        // skip invalid pubkey
      }
    }

    const stride = 4 + marketSeries.length;
    const keys: PublicKey[] = [];
    for (const wPk of validWallets) {
      keys.push(
        getAssociatedTokenAddressSync(yesMint, wPk, true, TOKEN_PROGRAM_ID),
        getAssociatedTokenAddressSync(noMint, wPk, true, TOKEN_PROGRAM_ID),
        derivePerpPositionPda(perpMarketPda, wPk, PERP_SIDE_LONG, perpsProgramId)[0],
        derivePerpPositionPda(perpMarketPda, wPk, PERP_SIDE_SHORT, perpsProgramId)[0],
      );
      for (const s of marketSeries) {
        keys.push(getAssociatedTokenAddressSync(s.positionMint, wPk, true, TOKEN_PROGRAM_ID));
      }
    }

    const infos = await getMultipleAccountsChunked(connection, keys, 90);

    validWallets.forEach((wPk, idx) => {
      const base = idx * stride;
      const yesQty = Number(decodeSplAmount(infos[base] ?? null)) / 1_000_000;
      const noQty = Number(decodeSplAmount(infos[base + 1] ?? null)) / 1_000_000;
      const longPerp = decodePerpPositionSummary(infos[base + 2] ?? null);
      const shortPerp = decodePerpPositionSummary(infos[base + 3] ?? null);

      const longQty = Number(longPerp.qty) / 1_000_000;
      const longMargin = Number(longPerp.marginUsdc) / 1_000_000;
      const shortQty = Number(shortPerp.qty) / 1_000_000;
      const shortMargin = Number(shortPerp.marginUsdc) / 1_000_000;

      let callQty = 0;
      let callStrikeBps = 0;
      let putQty = 0;
      let putStrikeBps = 0;

      for (let j = 0; j < marketSeries.length; j++) {
        const amt = Number(decodeSplAmount(infos[base + 4 + j] ?? null)) / 1_000_000;
        if (amt <= 0.001) continue;
        const s = marketSeries[j]!;
        if (s.side === SIDE_CALL) {
          callQty += amt;
          callStrikeBps = Math.max(callStrikeBps, s.strikeBps);
        } else {
          putQty += amt;
          putStrikeBps = Math.max(putStrikeBps, s.strikeBps);
        }
      }

      const estimatedExposureUsdc =
        yesQty * spotYes +
        noQty * spotNo +
        callQty * Math.max(0.05, spotYes * 0.2) +
        putQty * Math.max(0.05, spotNo * 0.2) +
        longMargin +
        shortMargin;

      const wStr = wPk.toBase58();
      let badge: PositionBadge;

      if (yesQty >= 0.01 && putQty >= 0.01) {
        const floorCents = Math.round(putStrikeBps / 100);
        badge = {
          kind: "protected_yes",
          label: `Protected YES · ${floorCents}¢ Floor`,
          tone: "brand",
          yesQty,
          noQty,
          optionQty: callQty + putQty,
          perpQty: longQty + shortQty,
          estimatedExposureUsdc,
          verifiedAtMs: nowMs,
        };
      } else if (longQty >= 0.01 && longMargin > 0) {
        const lev = Math.max(1, (longQty * spotYes) / Math.max(0.01, longMargin));
        badge = {
          kind: "perp_long",
          label: `${lev.toFixed(1)}x Long Perp`,
          tone: "call",
          yesQty,
          noQty,
          optionQty: callQty + putQty,
          perpQty: longQty,
          estimatedExposureUsdc,
          verifiedAtMs: nowMs,
        };
      } else if (shortQty >= 0.01 && shortMargin > 0) {
        const lev = Math.max(1, (shortQty * spotNo) / Math.max(0.01, shortMargin));
        badge = {
          kind: "perp_short",
          label: `${lev.toFixed(1)}x Short Perp`,
          tone: "put",
          yesQty,
          noQty,
          optionQty: callQty + putQty,
          perpQty: shortQty,
          estimatedExposureUsdc,
          verifiedAtMs: nowMs,
        };
      } else if (yesQty >= 0.01) {
        badge = {
          kind: "spot_yes",
          label: `Holds ${formatCompactQty(yesQty)} YES`,
          tone: "call",
          yesQty,
          noQty,
          optionQty: callQty + putQty,
          perpQty: 0,
          estimatedExposureUsdc,
          verifiedAtMs: nowMs,
        };
      } else if (noQty >= 0.01) {
        badge = {
          kind: "spot_no",
          label: `Holds ${formatCompactQty(noQty)} NO`,
          tone: "put",
          yesQty,
          noQty,
          optionQty: callQty + putQty,
          perpQty: 0,
          estimatedExposureUsdc,
          verifiedAtMs: nowMs,
        };
      } else if (callQty >= 0.01) {
        badge = {
          kind: "option_call",
          label: `Call ${Math.round(callStrikeBps / 100)}¢ Holder`,
          tone: "call",
          yesQty: 0,
          noQty: 0,
          optionQty: callQty,
          perpQty: 0,
          estimatedExposureUsdc,
          verifiedAtMs: nowMs,
        };
      } else if (putQty >= 0.01) {
        badge = {
          kind: "option_put",
          label: `Put ${Math.round(putStrikeBps / 100)}¢ Holder`,
          tone: "put",
          yesQty: 0,
          noQty: 0,
          optionQty: putQty,
          perpQty: 0,
          estimatedExposureUsdc,
          verifiedAtMs: nowMs,
        };
      } else if (params.pastTraderWallets?.has(wStr)) {
        badge = {
          kind: "past_trader",
          label: "Past Trader",
          tone: "muted",
          yesQty: 0,
          noQty: 0,
          optionQty: 0,
          perpQty: 0,
          estimatedExposureUsdc: 0,
          verifiedAtMs: nowMs,
        };
      } else {
        badge = {
          kind: "observer",
          label: "Observer",
          tone: "muted",
          yesQty: 0,
          noQty: 0,
          optionQty: 0,
          perpQty: 0,
          estimatedExposureUsdc: 0,
          verifiedAtMs: nowMs,
        };
      }

      badges.set(wStr, badge);
      badgeCache.set(`${params.cluster}:${params.marketPda}:${wStr}`, {
        expiresAtMs: nowMs + BADGE_CACHE_TTL_MS,
        badge,
      });
    });
  }

  // Aggregate verified room capital split across unique resolved wallets
  let yesExposureUsdc = 0;
  let noExposureUsdc = 0;
  let protectedExposureUsdc = 0;
  let perpExposureUsdc = 0;
  let verifiedHolderCount = 0;

  for (const badge of badges.values()) {
    if (badge.estimatedExposureUsdc > 0.01) {
      verifiedHolderCount += 1;
    }
    if (badge.kind === "protected_yes") {
      protectedExposureUsdc += badge.estimatedExposureUsdc;
    } else if (badge.kind === "perp_long" || badge.kind === "perp_short") {
      perpExposureUsdc += badge.estimatedExposureUsdc;
    } else if (badge.kind === "spot_yes" || badge.kind === "option_call") {
      yesExposureUsdc += badge.estimatedExposureUsdc;
    } else if (badge.kind === "spot_no" || badge.kind === "option_put") {
      noExposureUsdc += badge.estimatedExposureUsdc;
    }
  }

  return {
    badges,
    capitalSplit: {
      yesExposureUsdc,
      noExposureUsdc,
      protectedExposureUsdc,
      perpExposureUsdc,
      totalTrackedExposureUsdc:
        yesExposureUsdc + noExposureUsdc + protectedExposureUsdc + perpExposureUsdc,
      verifiedHolderCount,
    },
  };
}
