import type { MarketCategory } from "../../features/markets/venueAdapters";

export type RoomCluster = "devnet" | "mainnet-beta";
export type GlobalUserRole = "user" | "moderator" | "admin";
export type RoomMemberRole = "member" | "moderator" | "owner";
export type PostType = "bull" | "bear" | "evidence" | "question" | "update";
export type PostStatus = "visible" | "hidden" | "locked";
export type TradeProgramKind = "predict_pm_amm" | "prob_option" | "prob_perps";
export type TradeSegment = "external_organic" | "incentivized" | "team_test" | "devnet_sandbox";

export type TradeInstrumentType =
  | "spot_yes"
  | "spot_no"
  | "spot_sell_yes"
  | "spot_sell_no"
  | "protected_bet"
  | "buy_call"
  | "buy_put"
  | "exercise_atomic"
  | "exercise_physical"
  | "early_take_profit"
  | "earn_write"
  | "perp_open"
  | "perp_close"
  | "perp_liquidate_or_settle";

export interface UserProfileRecord {
  walletPubkey: string;
  handle: string | null;
  bio: string | null;
  isSandbox: boolean;
  globalRole: GlobalUserRole;
  verifiedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface RoomRecord {
  id: string;
  slug: string;
  cluster: RoomCluster;
  title: string;
  topic: string;
  category: MarketCategory;
  description: string;
  rules: string;
  isFlagship: boolean;
  primaryMarketPda: string | null;
  visibility: "public" | "unlisted";
  locked: boolean;
  createdBy: string | null;
  createdAt: string;
  pinnedMarketPdas: string[];
}

export interface PositionBadge {
  kind:
    | "protected_yes"
    | "spot_yes"
    | "spot_no"
    | "option_call"
    | "option_put"
    | "perp_long"
    | "perp_short"
    | "past_trader"
    | "observer";
  label: string;
  tone: "call" | "put" | "brand" | "muted";
  yesQty: number;
  noQty: number;
  optionQty: number;
  perpQty: number;
  estimatedExposureUsdc: number;
  verifiedAtMs: number;
}

export interface RoomPostRecord {
  id: string;
  roomId: string;
  marketPda: string | null;
  authorWallet: string;
  authorHandle: string | null;
  authorIsSandbox: boolean;
  parentPostId: string | null;
  postType: PostType;
  body: string;
  evidenceUrls: string[];
  positionSnapshot: PositionBadge | null;
  liveBadge?: PositionBadge | null;
  status: PostStatus;
  moderatedBy: string | null;
  moderationReason: string | null;
  reportCount: number;
  createdAt: string;
}

export interface VerifiedTradeRecord {
  signature: string;
  cluster: RoomCluster;
  slot: number;
  blockTime: number;
  walletPubkey: string;
  walletHandle?: string | null;
  walletIsSandbox?: boolean;
  roomId: string | null;
  referrerWallet: string | null;
  marketPda: string;
  seriesPda: string | null;
  programKind: TradeProgramKind;
  instrumentType: TradeInstrumentType;
  segment: TradeSegment;
  isPmAmmSwap: boolean;
  usdcDeltaRaw: string; // BigInt serialized string
  notionalUsdcRaw: string;
  pmAmmVolumeUsdcRaw: string;
  pmAmmFeeUsdcRaw: string;
  outcomeMint: string | null;
  outcomeQtyDeltaRaw: string;
  commitment: "confirmed" | "finalized";
  verifiedAt: string;
}

export interface RoomSummaryView extends RoomRecord {
  memberCount: number;
  postCount: number;
  verifiedTradeCount: number;
  verifiedVolumeUsdcRaw: string;
  bullCount: number;
  bearCount: number;
  latestPostPreview: {
    id: string;
    postType: PostType;
    body: string;
    authorWallet: string;
    authorHandle: string | null;
    createdAt: string;
  } | null;
}

export interface LeaderboardEntry {
  rank: number;
  walletPubkey: string;
  handle: string | null;
  isSandbox: boolean;
  tradeCount: number;
  closedLegCount: number;
  realizedPnlUsdcRaw: string;
  openExposureUsdcRaw: string;
  verifiedVolumeUsdcRaw: string;
  latestSignature: string | null;
}

export interface DualLeaderboardView {
  roomId: string | null;
  cluster: RoomCluster;
  period: "7d" | "30d" | "all";
  scoringVersion: "v1.0";
  devnetStrictlyExcludedOnMainnet: true;
  generatedAt: string;
  methodology: {
    realizedPnl: string;
    activeConviction: string;
    minTradesForRealizedRank: number;
    caveat: string;
  };
  realizedPnl: LeaderboardEntry[];
  activeConviction: LeaderboardEntry[];
}

export interface RoomCapitalSplit {
  yesExposureUsdc: number;
  noExposureUsdc: number;
  protectedExposureUsdc: number;
  perpExposureUsdc: number;
  totalTrackedExposureUsdc: number;
  verifiedHolderCount: number;
}

export interface RoomDigestPayload {
  headline: string;
  bullCase: Array<{ summary: string; citedPostIds: string[] }>;
  bearCase: Array<{ summary: string; citedPostIds: string[] }>;
  unansweredQuestions: Array<{ question: string; citedPostIds: string[] }>;
  citedSources: Array<{ url: string; postId: string }>;
  marketContext: string;
  capitalSplit: RoomCapitalSplit;
  disclaimer: string;
}

export interface RoomDigestRecord {
  id: string;
  roomId: string;
  cluster: RoomCluster;
  mode: "llm_grounded" | "deterministic_fallback";
  summary: RoomDigestPayload;
  sourcePostIds: string[];
  spotYesAtGen: number | null;
  generatedAt: string;
  expiresAt: string;
}

export interface TraderProfileView {
  walletPubkey: string;
  handle: string | null;
  bio: string | null;
  isSandbox: boolean;
  cluster: RoomCluster;
  scoringVersion: "v1.0";
  stats: {
    tradeCount: number;
    closedLegCount: number;
    realizedPnlUsdcRaw: string;
    openExposureUsdcRaw: string;
    verifiedVolumeUsdcRaw: string;
    pmAmmVolumeUsdcRaw: string;
    roomsJoinedCount: number;
    postCount: number;
  };
  openHoldings: Array<{
    marketPda: string;
    question: string;
    badge: PositionBadge;
  }>;
  recentTrades: VerifiedTradeRecord[];
  recentPosts: Array<RoomPostRecord & { roomSlug: string; roomTitle: string }>;
  methodologyNote: string;
}
