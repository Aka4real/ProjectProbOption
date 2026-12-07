import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { inferMarketCategory, inferResolutionMetadata } from "@prob-option/sdk";

export type ClusterName = "devnet" | "mainnet-beta";

export interface CuratedMarketConfig {
  id: string;
  cluster: ClusterName;
  source: "predict-pm-amm";
  marketPda: string;
  marketId?: number;
  question: string;
  category: "Crypto" | "Macro" | "Tech" | "Sports";
  /** Explicit disclosure of $PREDICT's manual resolution authority & public reference source. */
  resolutionAuthority: string;
  resolutionAuthorityLabel: string;
  resolutionSource: string;
  resolutionDisclosure: string;
  seriesPdas?: string[];
}

/**
 * Both Devnet and Mainnet markets are discovered dynamically on-chain with live freshness
 * and spot-price sanity checks — zero stale hardcoded market PDAs.
 */
export const DEFAULT_DEVNET_MARKETS: CuratedMarketConfig[] = [];

export const DEFAULT_MAINNET_MARKETS: CuratedMarketConfig[] = [];

interface SeedManifestFile {
  cluster: ClusterName;
  markets: Array<{
    name: string;
    marketId?: number;
    marketPda: string;
    category?: "Crypto" | "Macro" | "Tech" | "Sports";
    resolutionAuthority?: string;
    resolutionSource?: string;
    callSeriesPda?: string;
    putSeriesPda?: string;
    seriesPdas?: string[];
  }>;
}

/**
 * Loads curated market metadata for the active cluster, merging any local
 * `data/devnet-seed.json` or `data/mainnet-seed.json` manifest alongside defaults.
 */
export function loadCuratedMarkets(
  cluster: ClusterName,
  repoRoot: string = process.cwd(),
): CuratedMarketConfig[] {
  const manifestPath = path.resolve(
    repoRoot,
    "data",
    cluster === "devnet" ? "devnet-seed.json" : "mainnet-seed.json",
  );
  const defaults = cluster === "devnet" ? DEFAULT_DEVNET_MARKETS : DEFAULT_MAINNET_MARKETS;

  if (!existsSync(manifestPath)) {
    return defaults;
  }

  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as SeedManifestFile;
    if (!Array.isArray(manifest.markets) || manifest.markets.length === 0) {
      return defaults;
    }

    const mergedByPda = new Map<string, CuratedMarketConfig>();
    for (const d of defaults) {
      mergedByPda.set(d.marketPda, d);
    }

    manifest.markets.forEach((m, idx) => {
      const existing = mergedByPda.get(m.marketPda);
      const seriesPdas = [
        ...(m.seriesPdas ?? []),
        ...(m.callSeriesPda ? [m.callSeriesPda] : []),
        ...(m.putSeriesPda ? [m.putSeriesPda] : []),
      ].filter((v): v is string => typeof v === "string" && v.length > 0);

      if (existing) {
        mergedByPda.set(m.marketPda, {
          ...existing,
          question: m.name || existing.question,
          marketId: m.marketId ?? existing.marketId,
          category: m.category ?? existing.category,
          seriesPdas: seriesPdas.length > 0 ? seriesPdas : existing.seriesPdas,
        });
        return;
      }

      const inferred = inferResolutionMetadata(
        m.name,
        m.resolutionAuthority ??
          (cluster === "devnet"
            ? "9mazR9FsNuQQJPR7eDuyRVeDq1RpNBVyXHn3pRD3V2hw"
            : "Spark $PREDICT Market Creator Authority"),
        cluster,
      );

      mergedByPda.set(m.marketPda, {
        id: `${cluster}-market-${idx + 1}-${m.marketPda.slice(0, 6)}`,
        cluster,
        source: "predict-pm-amm",
        marketPda: m.marketPda,
        marketId: m.marketId,
        question: m.name,
        category: m.category ?? inferMarketCategory(m.name),
        resolutionAuthority: inferred.resolutionAuthority,
        resolutionAuthorityLabel: inferred.resolutionAuthorityLabel,
        resolutionSource: m.resolutionSource ?? inferred.resolutionSource,
        resolutionDisclosure: inferred.resolutionDisclosure,
        seriesPdas,
      });
    });

    return [...mergedByPda.values()];
  } catch {
    return defaults;
  }
}
