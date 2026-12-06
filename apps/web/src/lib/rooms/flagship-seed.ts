import type { MarketCategory } from "../../features/markets/venueAdapters";
import type { PostType, RoomCluster } from "./types";

export interface FlagshipRoomSeedSpec {
  slug: string;
  cluster: RoomCluster;
  title: string;
  topic: string;
  category: MarketCategory;
  description: string;
  rules: string;
  primaryMarketPda: string | null;
  pinnedMarketPdas: string[];
  starterPosts: Array<{
    authorWallet: string;
    authorHandle: string;
    postType: PostType;
    body: string;
    evidenceUrls: string[];
  }>;
}

const DEFAULT_RULES =
  "Debate odds with concrete reasoning and public sources. Position badges reflect live on-chain Solana balances. No spam, no financial advice claims, and verify each market's official resolution rules before trading.";

// Deterministic display addresses for clearly labeled editorial starter context on Devnet/Mainnet.
// NOTE: Starter context posts are NOT counted as verified trades or leaderboard entries — they have zero fake trades.
export const CURATOR_WALLET_A = "9mazR9FsNuQQJPR7eDuyRVeDq1RpNBVyXHn3pRD3V2hw";
export const CURATOR_WALLET_B = "EWTDesMX98LrTS5LgtRtnQfi1YPoFoC2WDXLgJEb9F8f";

export const FLAGSHIP_ROOM_SEEDS: FlagshipRoomSeedSpec[] = [
  // ============================ DEVNET FLAGSHIP ROOMS ============================
  {
    slug: "crypto-majors-devnet",
    cluster: "devnet",
    title: "Crypto Majors Desk",
    topic: "Live spot-calibrated BTC, SOL & ETH milestone markets",
    category: "Crypto",
    description:
      "Debate spot momentum, volatility catalysts, and downside-protected YES entries across live BTC, SOL, and ETH prediction markets on Solana.",
    rules: DEFAULT_RULES,
    primaryMarketPda: null,
    pinnedMarketPdas: [],
    starterPosts: [
      {
        authorWallet: CURATOR_WALLET_A,
        authorHandle: "proboption_desk",
        postType: "bull",
        body: "Bull case for Crypto majors: live momentum and Alpenglow 150ms finality keep spot activity strong. Buying YES with a guaranteed Put floor (Protected Bet) keeps full upside while capping downside if macro prints disappoint.",
        evidenceUrls: ["https://pyth.network/price-feeds"],
      },
      {
        authorWallet: CURATOR_WALLET_B,
        authorHandle: "macro_hedger",
        postType: "bear",
        body: "Bear case: short-dated expiry leaves tight runway against funding resets. Instead of overpaying spot YES near resistance, check OTM Calls for capped-cost asymmetry or buy NO directly on the $PREDICT pool.",
        evidenceUrls: ["https://predict-pm-amm.dev"],
      },
    ],
  },
  {
    slug: "macro-fomc-devnet",
    cluster: "devnet",
    title: "Macro & FOMC Watch",
    topic: "Federal Reserve rate decisions & Treasury yields",
    category: "Macro",
    description:
      "Track CPI releases, FOMC rate paths, and bond market odds. Compare raw Spot YES/NO pricing against downside-protected bets ahead of scheduled announcements.",
    rules: DEFAULT_RULES,
    primaryMarketPda: null,
    pinnedMarketPdas: [],
    starterPosts: [
      {
        authorWallet: CURATOR_WALLET_A,
        authorHandle: "proboption_desk",
        postType: "evidence",
        body: "Scheduled FOMC statements create binary jump risk: odds can gap 30+ cents in one block. Standard leveraged perps risk instant liquidation on headline whipsaws — Protected Bets and zero-liquidation Calls eliminate forced margin exits.",
        evidenceUrls: ["https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm"],
      },
      {
        authorWallet: CURATOR_WALLET_B,
        authorHandle: "macro_hedger",
        postType: "question",
        body: "Are room traders pricing the next rate decision as consensus or hedging sticky inflation via NO shares and protective Puts?",
        evidenceUrls: [],
      },
    ],
  },
  {
    slug: "ai-tech-releases-devnet",
    cluster: "devnet",
    title: "AI & Tech Catalysts",
    topic: "Frontier model launches, Apple releases & AI equities",
    category: "Tech",
    description:
      "Follow official vendor release notes, shipping milestones, and developer leaks to debate real-world Tech & AI launch timelines.",
    rules: DEFAULT_RULES,
    primaryMarketPda: null,
    pinnedMarketPdas: [],
    starterPosts: [
      {
        authorWallet: CURATOR_WALLET_A,
        authorHandle: "proboption_desk",
        postType: "bull",
        body: "Vendor release cadence historically clusters before mid-December developer freezes. Watch official changelogs and API model-list diffs before chasing late-stage YES spikes.",
        evidenceUrls: ["https://openai.com/news"],
      },
    ],
  },
  {
    slug: "matchday-sports-devnet",
    cluster: "devnet",
    title: "Matchday Sports Arena",
    topic: "Champions League & Premier League fixtures",
    category: "Sports",
    description:
      "Lineup news, injury reports, and live matchday probability swings across football and major sports events.",
    rules: DEFAULT_RULES,
    primaryMarketPda: null,
    pinnedMarketPdas: [],
    starterPosts: [
      {
        authorWallet: CURATOR_WALLET_B,
        authorHandle: "macro_hedger",
        postType: "evidence",
        body: "League-phase goal difference and fixture congestion matter as much as points. Post confirmed squad sheets and rotation updates before kickoff.",
        evidenceUrls: ["https://www.uefa.com/uefachampionsleague/standings/"],
      },
    ],
  },

  // ============================ MAINNET FLAGSHIP ROOMS ============================
  {
    slug: "crypto-majors",
    cluster: "mainnet-beta",
    title: "Crypto Majors Desk",
    topic: "Live Solana Mainnet BTC, SOL & ETH prediction markets",
    category: "Crypto",
    description:
      "Mainnet Beta community room for live Crypto prediction markets on Spark $PREDICT pm-AMM ($25 max per trade cap on ProbOption).",
    rules: DEFAULT_RULES,
    primaryMarketPda: null,
    pinnedMarketPdas: [],
    starterPosts: [
      {
        authorWallet: CURATOR_WALLET_A,
        authorHandle: "proboption_desk",
        postType: "update",
        body: "Welcome to the Mainnet Crypto Majors Desk. Every Spot YES/NO swap, Protected Bet, Option, and Event Perp executed here settles non-custodially on Solana Mainnet ($25 beta cap) with live Solscan receipts.",
        evidenceUrls: ["https://predict-pm-amm.dev"],
      },
    ],
  },
  {
    slug: "macro-fomc",
    cluster: "mainnet-beta",
    title: "Macro & FOMC Watch",
    topic: "Live Mainnet Fed policy, yields & macro events",
    category: "Macro",
    description:
      "Mainnet Beta room for macroeconomic releases, central bank decisions, and yield markets backed 1:1 on Solana.",
    rules: DEFAULT_RULES,
    primaryMarketPda: null,
    pinnedMarketPdas: [],
    starterPosts: [
      {
        authorWallet: CURATOR_WALLET_A,
        authorHandle: "proboption_desk",
        postType: "update",
        body: "Share official BLS/Fed source links and compare implied odds before placing Mainnet Spot YES/NO or Protected Bet orders.",
        evidenceUrls: ["https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm"],
      },
    ],
  },
  {
    slug: "ai-tech-releases",
    cluster: "mainnet-beta",
    title: "AI & Tech Catalysts",
    topic: "Live Mainnet frontier AI & tech milestone markets",
    category: "Tech",
    description:
      "Mainnet Beta room tracking major AI launches, semiconductor benchmarks, and big-tech catalysts on Solana.",
    rules: DEFAULT_RULES,
    primaryMarketPda: null,
    pinnedMarketPdas: [],
    starterPosts: [
      {
        authorWallet: CURATOR_WALLET_A,
        authorHandle: "proboption_desk",
        postType: "update",
        body: "Post primary-source launch evidence and verify official market resolution rules before trading.",
        evidenceUrls: [],
      },
    ],
  },
  {
    slug: "matchday-sports",
    cluster: "mainnet-beta",
    title: "Matchday Sports Arena",
    topic: "Live Mainnet football & global sports markets",
    category: "Sports",
    description:
      "Mainnet Beta room for live matchday debates, injury updates, and verifiable on-chain sports predictions.",
    rules: DEFAULT_RULES,
    primaryMarketPda: null,
    pinnedMarketPdas: [],
    starterPosts: [
      {
        authorWallet: CURATOR_WALLET_A,
        authorHandle: "proboption_desk",
        postType: "update",
        body: "Bring confirmed team news and matchday stats. Every confirmed trade appears in the live room tape with a Solscan verification link.",
        evidenceUrls: [],
      },
    ],
  },
];

export function marketAutoRoomSlug(cluster: RoomCluster, marketPda: string): string {
  const prefix = cluster === "devnet" ? "devnet-mkt" : "mkt";
  return `${prefix}-${marketPda}`;
}

export function parseMarketAutoRoomSlug(
  slug: string,
): { cluster: RoomCluster; marketPda: string } | null {
  if (slug.startsWith("devnet-mkt-")) {
    const pda = slug.slice("devnet-mkt-".length);
    if (pda.length >= 32 && pda.length <= 50) return { cluster: "devnet", marketPda: pda };
  }
  if (slug.startsWith("mkt-")) {
    const pda = slug.slice("mkt-".length);
    if (pda.length >= 32 && pda.length <= 50) return { cluster: "mainnet-beta", marketPda: pda };
  }
  return null;
}

export function flagshipSlugForCategory(cluster: RoomCluster, category: MarketCategory): string {
  const suffix = cluster === "devnet" ? "-devnet" : "";
  switch (category) {
    case "Crypto":
      return `crypto-majors${suffix}`;
    case "Macro":
      return `macro-fomc${suffix}`;
    case "Tech":
      return `ai-tech-releases${suffix}`;
    case "Sports":
      return `matchday-sports${suffix}`;
  }
}
