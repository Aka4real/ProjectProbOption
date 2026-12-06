import type { NetworkMode } from "../../lib/constants";

export type MarketCategory = "Crypto" | "Macro" | "Tech" | "Sports";
export type MarketVenueSource = "predict-pm-amm" | "dflow-kalshi";

export interface CuratedMarketSeedMeta {
  id: string;
  marketPda: string;
  question: string;
  category: MarketCategory;
  resolutionAuthority: string;
  resolutionAuthorityLabel: string;
  resolutionSource: string;
  resolutionDisclosure: string;
}

export interface VenueAdapterDescriptor {
  id: MarketVenueSource;
  shortLabel: string;
  badgeLabel: string;
  status: "live_execution" | "live_oracle_v3_2_adapter";
  collateralSpec: string;
  settlementSpec: string;
  feeModel: string;
  description: string;
}

export const VENUE_ADAPTER_DESCRIPTORS: Record<MarketVenueSource, VenueAdapterDescriptor> = {
  "predict-pm-amm": {
    id: "predict-pm-amm",
    shortLabel: "PREDICT · pm-AMM",
    badgeLabel: "LIVE V3.1 EXECUTION",
    status: "live_execution",
    collateralSpec: "Call locks Spark YES SPL · Put locks USDC SPL",
    settlementSpec: "Oracle-free physical settlement + atomic 1-tx pm-AMM swap",
    feeModel: "2.00% $PREDICT USDC-leg swap fee · 0.50% ProbOption buyer fee",
    description:
      "Native Gaussian-score options layer over all 756+ Spark $PREDICT pm-AMM markets on Solana with 100% permissionless create_series deployment.",
  },
  "dflow-kalshi": {
    id: "dflow-kalshi",
    shortLabel: "DFlow · Kalshi",
    badgeLabel: "V3.2 SPL OUTCOME ADAPTER",
    status: "live_oracle_v3_2_adapter",
    collateralSpec: "Call locks DFlow-wrapped Kalshi YES SPL · Put locks USDC SPL",
    settlementSpec: "Identical 9-instruction physical vault settlement (zero oracle dependency)",
    feeModel: "DFlow CLOB execution spread · 0.50% ProbOption buyer fee",
    description:
      "Multi-venue adapter streaming regulated CFTC binary event probabilities from Kalshi and mapping them to bounded BVN Call & Put chains for Solana SPL outcome tokens.",
  },
};

export const CURATED_DEVNET_MARKETS_META: CuratedMarketSeedMeta[] = [
  {
    id: "devnet-btc-120k",
    marketPda: "9Sq3xbJtbywrZSkCvSm4T9XFHSVQ2YUAqmu7K3dpfkbE",
    question: "Will BTC trade above $120k before Dec 15, 2026?",
    category: "Crypto",
    resolutionAuthority: "9mazR9FsNuQQJPR7eDuyRVeDq1RpNBVyXHn3pRD3V2hw",
    resolutionAuthorityLabel: "Manual Resolver: ProbOption Devnet Sandbox Authority",
    resolutionSource: "Pyth BTC/USD Reference Feed",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real value.",
  },
  {
    id: "devnet-sol-200",
    marketPda: "GLkCR2fchLd9rarjxUB3wiM14s42QCWDhj2CMQoKV56D",
    question: "Will SOL close above $200 before Hackathon Judging Ends?",
    category: "Crypto",
    resolutionAuthority: "9mazR9FsNuQQJPR7eDuyRVeDq1RpNBVyXHn3pRD3V2hw",
    resolutionAuthorityLabel: "Manual Resolver: ProbOption Devnet Sandbox Authority",
    resolutionSource: "Pyth SOL/USD Reference Feed",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real value.",
  },
  {
    id: "devnet-eth-4000",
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
    id: "devnet-macro-fomc",
    marketPda: "AjNF6Ta7M2gVBJSST5RFpR3LPrZepzgFLwQ7fdkQ75oa",
    question: "Will the Fed cut rates in December 2026?",
    category: "Macro",
    resolutionAuthority: "FLj2hrK9YXj8XyWKZ6NX4Fk38tnFsNLq6dJMokvNewQw",
    resolutionAuthorityLabel: "Manual Resolver: Spark $PREDICT Creator (FLj2…ewQw)",
    resolutionSource: "Federal Reserve FOMC Official Policy Statement",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real value.",
  },
  {
    id: "devnet-tech-openai",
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
    marketPda: "58Bnid8insFVAQrNZe2AAzE44wf7WjjfdcvkxEjg22RB",
    question: "Apple releases iOS 26.2 by Dec 9?",
    category: "Tech",
    resolutionAuthority: "FLj2hrK9YXj8XyWKZ6NX4Fk38tnFsNLq6dJMokvNewQw",
    resolutionAuthorityLabel: "Manual Resolver: Spark $PREDICT Creator (FLj2…ewQw)",
    resolutionSource: "Official Apple Software Release Feed",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real value.",
  },
  {
    id: "devnet-sports-ucl",
    marketPda: "Gz4fv2TjFDzBrATjYA4PuFN871jyMurbNiJ77beGBeVG",
    question: "Real Madrid finish top 8 in the UCL league phase?",
    category: "Sports",
    resolutionAuthority: "BKPteB48wbbRRmpcKEfjwkNbMhuHgozSG5T31m4vP8Rd",
    resolutionAuthorityLabel: "Manual Resolver: Spark $PREDICT Creator (BKPt…P8Rd)",
    resolutionSource: "UEFA Champions League Official Standings",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real value.",
  },
  {
    id: "devnet-sports-arsenal",
    marketPda: "4P3RWCuh7s9rwWiYjuKmfLThDqpPZP4SuSAGBcXdkTrZ",
    question: "Arsenal beat Tottenham?",
    category: "Sports",
    resolutionAuthority: "FLj2hrK9YXj8XyWKZ6NX4Fk38tnFsNLq6dJMokvNewQw",
    resolutionAuthorityLabel: "Manual Resolver: Spark $PREDICT Creator (FLj2…ewQw)",
    resolutionSource: "Premier League Official Full-Time Result",
    resolutionDisclosure:
      "Spark $PREDICT markets use manual authority resolution after event_expiry_ts. Devnet sandbox markets use play mUSDC with zero real value.",
  },
];

export const CURATED_MAINNET_MARKETS_META: CuratedMarketSeedMeta[] = [
  {
    id: "mainnet-sol-up-5pct",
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

const CUSTOM_META_STORAGE_KEY = "prob-option-listed-markets-v1";

export interface CustomListedMarketMeta {
  network: NetworkMode;
  marketPda: string;
  question?: string;
  category?: MarketCategory;
  addedAtMs: number;
}

export function loadCustomListedMarkets(network: NetworkMode): CustomListedMarketMeta[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_META_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CustomListedMarketMeta[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && item.network === network && typeof item.marketPda === "string");
  } catch {
    return [];
  }
}

export function saveCustomListedMarket(entry: CustomListedMarketMeta): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(CUSTOM_META_STORAGE_KEY);
    const existing = raw ? (JSON.parse(raw) as CustomListedMarketMeta[]) : [];
    const list = Array.isArray(existing) ? existing : [];
    const filtered = list.filter(
      (x) => !(x.network === entry.network && x.marketPda === entry.marketPda),
    );
    filtered.unshift(entry);
    window.localStorage.setItem(CUSTOM_META_STORAGE_KEY, JSON.stringify(filtered.slice(0, 60)));
  } catch {
    // ignore storage quota errors
  }
}
