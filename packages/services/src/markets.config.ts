import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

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

export const DEFAULT_DEVNET_MARKETS: CuratedMarketConfig[] = [
  {
    id: "devnet-btc-120k",
    cluster: "devnet",
    source: "predict-pm-amm",
    marketPda: "9Sq3xbJtbywrZSkCvSm4T9XFHSVQ2YUAqmu7K3dpfkbE",
    marketId: 125622451864564,
    question: "Will BTC trade above $120k before Dec 15, 2026?",
    category: "Crypto",
    resolutionAuthority: "9mazR9FsNuQQJPR7eDuyRVeDq1RpNBVyXHn3pRD3V2hw",
    resolutionAuthorityLabel: "Manual Resolver: ProbOption Devnet Sandbox Authority",
    resolutionSource: "Pyth BTC/USD Reference Feed",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real value.",
    seriesPdas: [
      "AwUt9LiyKmjZHo5sDZ7975ySSqidj8wDzuCqVmKNw4Qd",
      "4zX794hJwenWfXBF2gEqhFXqZGHtizgXsmSw4txVarws",
    ],
  },
  {
    id: "devnet-sol-200",
    cluster: "devnet",
    source: "predict-pm-amm",
    marketPda: "GLkCR2fchLd9rarjxUB3wiM14s42QCWDhj2CMQoKV56D",
    marketId: 183814022397212,
    question: "Will SOL close above $200 before Hackathon Judging Ends?",
    category: "Crypto",
    resolutionAuthority: "9mazR9FsNuQQJPR7eDuyRVeDq1RpNBVyXHn3pRD3V2hw",
    resolutionAuthorityLabel: "Manual Resolver: ProbOption Devnet Sandbox Authority",
    resolutionSource: "Pyth SOL/USD Reference Feed",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real value.",
    seriesPdas: [
      "CwcJxf9vRLCBh9NS9GqY61S62k2unndUKkRct7CPCejL",
      "62JBCx6TAt2numADw2SGQ1mQ4zbeGCgio6xFT6C6Gwnc",
    ],
  },
];

/**
 * Curated fast-settling (24h-72h) Mainnet Beta $PREDICT markets.
 * Populated via `scripts/seed_mainnet.ts` during Phase 6 Mainnet Beta launch.
 */
export const DEFAULT_MAINNET_MARKETS: CuratedMarketConfig[] = [];

interface SeedManifestFile {
  cluster: ClusterName;
  markets: Array<{
    name: string;
    marketId?: number;
    marketPda: string;
    callSeriesPda?: string;
    putSeriesPda?: string;
  }>;
}

/**
 * Loads curated market metadata for the active cluster, merging any local
 * `data/devnet-seed.json` or `data/mainnet-seed.json` manifest if present.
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

    const byPda = new Map(defaults.map((m) => [m.marketPda, m]));
    return manifest.markets.map((m, idx) => {
      const existing = byPda.get(m.marketPda);
      const seriesPdas = [m.callSeriesPda, m.putSeriesPda].filter(
        (v): v is string => typeof v === "string" && v.length > 0,
      );
      if (existing) {
        return {
          ...existing,
          question: m.name || existing.question,
          marketId: m.marketId ?? existing.marketId,
          seriesPdas: seriesPdas.length > 0 ? seriesPdas : existing.seriesPdas,
        };
      }
      return {
        id: `${cluster}-market-${idx + 1}`,
        cluster,
        source: "predict-pm-amm",
        marketPda: m.marketPda,
        marketId: m.marketId,
        question: m.name,
        category: "Crypto",
        resolutionAuthority:
          cluster === "devnet"
            ? "9mazR9FsNuQQJPR7eDuyRVeDq1RpNBVyXHn3pRD3V2hw"
            : "Spark $PREDICT Market Creator Authority",
        resolutionAuthorityLabel:
          cluster === "devnet"
            ? "Manual Resolver: ProbOption Devnet Sandbox Authority"
            : "Manual Resolver: Spark $PREDICT Market Authority",
        resolutionSource: "Public Exchange / Pyth Reference Feed",
        resolutionDisclosure:
          "Spark $PREDICT markets are resolved manually by the market authority after event expiry. Verify resolution criteria before trading.",
        seriesPdas,
      };
    });
  } catch {
    return defaults;
  }
}
