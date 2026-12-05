import type { NetworkMode } from "../../lib/constants";

/**
 * Network-aware Capability Contract (Section 6.2 of Master_Design_Specification.md).
 * Drives all UI controls without hard-coded conditionals.
 */
export type AppCapabilities = {
  network: NetworkMode;
  isPaused: boolean;
  isDevnetSandbox: boolean;
  maxNotionalUsdc: number | null; // 25 on Mainnet Beta, null if uncapped on Devnet
  supportedMarketSources: Array<"predict-pm-amm" | "dflow-kalshi">;
  supportedStrategies: Array<
    "protected-bet" | "buy-call" | "buy-put" | "covered-call" | "cash-secured-put"
  >;
  canUseYield: boolean; // false in V3.1 core (locked 9-instruction program)
};

export interface AskView {
  slotId: string;
  maker: string;
  pricePerUnitRaw: string;
  remainingQtyRaw: string;
  lockedCollateralRaw: string;
}

export interface WriterSlotView {
  writer: string;
  unassignedContractsRaw: string;
  assignedContractsRaw: string;
  entryEpoch: number;
  settleable: boolean;
}

export interface SeriesSolvencyView {
  allSolvent: boolean;
  coveredCalls: {
    applicable: boolean;
    lockedYes: string;
    requiredYes: string;
    solvent: boolean;
  };
  cashSecuredPuts: {
    applicable: boolean;
    lockedUsdc: string;
    requiredUsdcFloor: string;
    solvent: boolean;
  };
  assignedCallProceeds: {
    applicable: boolean;
    settlementUsdc: string;
    solvent: boolean;
  };
  assignedPutProceeds: {
    applicable: boolean;
    settlementYes: string;
    solvent: boolean;
  };
}

export interface SeriesView {
  seriesPda: string;
  side: "call" | "put";
  strikeBps: number;
  strike: number;
  optionExpiryTs: number;
  eventExpiryTs: number;
  positionMint: string;
  collateralVault: string;
  settlementVault: string;
  openInterestRaw: string;
  unsettledAssignedRaw: string;
  assignmentEpoch: number;
  bvnFairUsdc: number | null;
  earlyTakeProfitBidUsdc: number | null;
  greeks: {
    deltaCall: number;
    deltaPut: number;
    catalystVega: number;
    gamma: number;
  } | null;
  bestAskPriceRaw: string | null;
  asks: AskView[];
  writers: WriterSlotView[];
  solvency: SeriesSolvencyView | null;
}

export interface MarketView {
  id: string;
  cluster: "devnet" | "mainnet-beta";
  source: "predict-pm-amm" | "dflow-kalshi";
  marketPda: string;
  marketId?: number;
  question: string;
  category: "Crypto" | "Macro" | "Tech" | "Sports";
  resolutionAuthority: string;
  resolutionAuthorityLabel: string;
  resolutionSource: string;
  resolutionDisclosure: string;
  yesMint: string | null;
  noMint: string | null;
  spotYes: number | null;
  spotNo: number | null;
  lEff?: number | null;
  secondsLeft: number;
  expired: boolean;
  resolved: boolean;
  winner: "yes" | "no" | null;
  series: SeriesView[];
}

export interface KalshiVenueMarketPreview {
  id: string;
  ticker: string;
  eventTicker: string;
  question: string;
  subtitle: string;
  category: "Crypto" | "Macro" | "Tech" | "Sports";
  rawCategory: string;
  spotYes: number;
  spotNo: number;
  yesBid: number | null;
  yesAsk: number | null;
  volume24h: number;
  closeTimeUnix: number;
  secondsLeft: number;
  indicativeChain: Array<{
    strikeBps: number;
    strike: number;
    bvnCallUsdc: number;
    bvnPutUsdc: number;
  }>;
}

export interface DiscoveredPredictMarketItem {
  marketPda: string;
  marketId: number;
  question: string;
  category: "Crypto" | "Macro" | "Tech" | "Sports";
  authority: string;
  yesMint: string;
  noMint: string;
  spotYes: number;
  spotNo: number;
  lEff: number;
  secondsLeft: number;
  endTs: number;
  existingSeriesCount: number;
}

export interface PositionView {
  seriesPda: string;
  marketPda: string;
  positionMint: string;
  side: "call" | "put";
  strikeBps: number;
  optionExpiryTs: number;
  qtyRaw: string;
  bvnValueUsdcRaw: string;
  earlyTakeProfitUsdcRaw: string;
  executableIntrinsicUsdcRaw: string;
  forfeitedTimeValueUsdcRaw: string;
  pmAmmFeeUsdcRaw: string;
}

export interface ActivityItem {
  signature: string;
  cluster: "devnet" | "mainnet-beta";
  slot: number;
  blockTime: number;
  txType: string;
  segment: string;
  isPmAmmSwap: boolean;
  pmAmmVolumeUsdcRaw: string;
  pmAmmFeeUsdcRaw: string;
  notionalUsdcRaw: string;
  seriesPda: string | null;
  marketPda: string | null;
  commitment: string;
}

export interface SegmentMetricsView {
  segment: "external_organic" | "incentivized" | "team_test";
  uniqueWallets: number;
  totalTxs: number;
  realPmAmmSwaps: number;
  pmAmmVolumeUsdcRaw: string;
  pmAmmFeesUsdcRaw: string;
  optionNotionalUsdcRaw: string;
}

export interface MainnetScorecardView {
  cluster: "mainnet-beta";
  devnetStrictlyExcluded: true;
  segments: {
    external_organic: SegmentMetricsView;
    incentivized: SegmentMetricsView;
    team_test: SegmentMetricsView;
  };
  recentMainnetTxs: Array<{
    signature: string;
    slot: number;
    blockTime: number;
    wallet: string;
    txType: string;
    segment: string;
    isPmAmmSwap: boolean;
    pmAmmVolumeUsdcRaw: string;
    pmAmmFeeUsdcRaw: string;
  }>;
}

/**
 * Deterministic Quote & Transaction Lifecycle State Machine
 * (Section 5.2 of Master_Design_Specification.md).
 */
export type TxLifecyclePhase =
  | "idle"
  | "requesting_quote"
  | "quote_ready"
  | "simulating"
  | "awaiting_signature"
  | "confirming"
  | "finalized"
  | "quote_error"
  | "quote_expired"
  | "simulation_failed"
  | "wallet_rejected"
  | "tx_failed"
  | "confirmation_timeout";

export interface TxLifecycleState {
  phase: TxLifecyclePhase;
  label: string;
  signature?: string;
  error?: string;
}

export interface ToastMessage {
  id: string;
  tone: "brand" | "danger" | "warning" | "info";
  title: string;
  description?: string;
  signature?: string;
  network?: NetworkMode;
}
