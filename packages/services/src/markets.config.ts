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
  {
    id: "devnet-eth-4000",
    cluster: "devnet",
    source: "predict-pm-amm",
    marketPda: "BnL3uNdGcbcXaCngomtChbfTntK76F7CUFkQqPnZ3T5k",
    question: "Will ETH close the month above $4,000?",
    category: "Crypto",
    resolutionAuthority: "EWTDesMX98LrTS5LgtRtnQfi1YPoFoC2WDXLgJEb9F8f",
    resolutionAuthorityLabel: "Manual Resolver: Spark $PREDICT Creator (EWTD…9F8f)",
    resolutionSource: "Pyth ETH/USD Reference Feed",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real value.",
  },
  {
    id: "devnet-fed-dec-fomc",
    cluster: "devnet",
    source: "predict-pm-amm",
    marketPda: "AjNF6Ta7M2gVBJSST5RFpR3LPrZepzgFLwQ7fdkQ75oa",
    question: "Will the Fed cut rates in December 2026?",
    category: "Macro",
    resolutionAuthority: "FLj2hrK9YXj8XyWKZ6NX4Fk38tnFsNLq6dJMokvNewQw",
    resolutionAuthorityLabel: "Manual Resolver: Spark $PREDICT Creator (FLj2…ewQw)",
    resolutionSource: "Federal Reserve FOMC Official Rate Statement",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real value.",
  },
  {
    id: "devnet-tech-openai",
    cluster: "devnet",
    source: "predict-pm-amm",
    marketPda: "GKDNtp2iYtbxUxRhTHXMhgN4sZoPt24zMugEsEg1Ztrn",
    question: "OpenAI ships a new frontier model this month",
    category: "Tech",
    resolutionAuthority: "EaVMsvjjKQs7qT1uqv4K2vimnpA625XGRxtZg33BgNXd",
    resolutionAuthorityLabel: "Manual Resolver: Spark $PREDICT Creator (EaVM…gNXd)",
    resolutionSource: "Official OpenAI Release Announcements",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real value.",
  },
  {
    id: "devnet-tech-apple-ios",
    cluster: "devnet",
    source: "predict-pm-amm",
    marketPda: "58Bnid8insFVAQrNZe2AAzE44wf7WjjfdcvkxEjg22RB",
    question: "Apple releases iOS 26.2 by Dec 9?",
    category: "Tech",
    resolutionAuthority: "FLj2hrK9YXj8XyWKZ6NX4Fk38tnFsNLq6dJMokvNewQw",
    resolutionAuthorityLabel: "Manual Resolver: Spark $PREDICT Creator (FLj2…ewQw)",
    resolutionSource: "Official Apple Developer & Release Notes",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real value.",
  },
  {
    id: "devnet-sports-ucl-top8",
    cluster: "devnet",
    source: "predict-pm-amm",
    marketPda: "Gz4fv2TjFDzBrATjYA4PuFN871jyMurbNiJ77beGBeVG",
    question: "Real Madrid finish top 8 in the UCL league phase?",
    category: "Sports",
    resolutionAuthority: "BKPteB48wbbRRmpcKEfjwkNbMhuHgozSG5T31m4vP8Rd",
    resolutionAuthorityLabel: "Manual Resolver: Spark $PREDICT Creator (BKPt…P8Rd)",
    resolutionSource: "UEFA Champions League Official League Phase Standings",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real value.",
  },
  {
    id: "devnet-sports-arsenal",
    cluster: "devnet",
    source: "predict-pm-amm",
    marketPda: "4P3RWCuh7s9rwWiYjuKmfLThDqpPZP4SuSAGBcXdkTrZ",
    question: "Arsenal beat Tottenham?",
    category: "Sports",
    resolutionAuthority: "FLj2hrK9YXj8XyWKZ6NX4Fk38tnFsNLq6dJMokvNewQw",
    resolutionAuthorityLabel: "Manual Resolver: Spark $PREDICT Creator (FLj2…ewQw)",
    resolutionSource: "Premier League Official Match Result",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real value.",
  },
];

/**
 * Curated fast-settling (24h-72h) Mainnet Beta $PREDICT markets.
 * Augmented dynamically on-chain via `scripts/seed_mainnet.ts` and `OptionSeries` auto-discovery.
 */
export const DEFAULT_MAINNET_MARKETS: CuratedMarketConfig[] = [
  {
    id: "mainnet-sol-up-5pct",
    cluster: "mainnet-beta",
    source: "predict-pm-amm",
    marketPda: "1hT4RUt8n2sawvHii5oKb1w2CuiYghenc5saioTFpHo",
    question: "SOL +5% by Dec 4 16:00 UTC",
    category: "Crypto",
    resolutionAuthority: "Spark $PREDICT Market Creator Authority",
    resolutionAuthorityLabel: "Manual Resolver: Spark $PREDICT Mainnet Authority",
    resolutionSource: "Pyth Network SOL/USD Reference Feed",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Mainnet Beta enforces a $25 USDC max contractual liability cap per transaction.",
  },
];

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
