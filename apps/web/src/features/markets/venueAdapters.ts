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
    shortLabel: "Predict Markets",
    badgeLabel: "LIVE",
    status: "live_execution",
    collateralSpec: "Backed 1:1 by YES shares and USDC",
    settlementSpec: "Direct settlement into YES shares or USDC",
    feeModel: "2.00% market swap fee · 0.50% option fee",
    description:
      "Trade protected bets, options, and perpetuals on live prediction markets.",
  },
  "dflow-kalshi": {
    id: "dflow-kalshi",
    shortLabel: "Kalshi Markets",
    badgeLabel: "LIVE FEED",
    status: "live_oracle_v3_2_adapter",
    collateralSpec: "Backed 1:1 by outcome shares and USDC",
    settlementSpec: "Direct settlement into outcome shares or USDC",
    feeModel: "Market spread · 0.50% option fee",
    description:
      "Live regulated event probabilities from Kalshi with indicative option pricing.",
  },
};

/**
 * Both Devnet and Mainnet markets are discovered 100% dynamically on-chain with live
 * freshness and real-time spot-price sanity checks — zero stale hardcoded seeds.
 */
export const CURATED_DEVNET_MARKETS_META: CuratedMarketSeedMeta[] = [];

export const CURATED_MAINNET_MARKETS_META: CuratedMarketSeedMeta[] = [];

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
