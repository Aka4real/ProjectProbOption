import type {
  DualLeaderboardView,
  LeaderboardEntry,
  RoomCluster,
  UserProfileRecord,
  VerifiedTradeRecord,
} from "./types";

export const LEADERBOARD_SCORING_VERSION = "v1.0" as const;
export const MIN_TRADES_FOR_REALIZED_RANK = 2;

const EXIT_INSTRUMENTS = new Set<VerifiedTradeRecord["instrumentType"]>([
  "spot_sell_yes",
  "spot_sell_no",
  "exercise_atomic",
  "exercise_physical",
  "early_take_profit",
  "perp_close",
  "perp_liquidate_or_settle",
]);

interface CostLot {
  qtyRaw: bigint;
  costUsdcRaw: bigint;
}

export interface WalletPnlAccumulator {
  walletPubkey: string;
  tradeCount: number;
  closedLegCount: number;
  realizedPnlUsdcRaw: bigint;
  verifiedVolumeUsdcRaw: bigint;
  pmAmmVolumeUsdcRaw: bigint;
  latestSignature: string | null;
  latestBlockTime: number;
  // FIFO acquisition lots keyed by `${marketPda}:${outcomeMint || programKind}`
  lots: Map<string, CostLot[]>;
  // Fallback indexed net cost for open exposure estimate when live RPC exposure isn't passed
  indexedOpenCostUsdcRaw: bigint;
}

/**
 * Pure, auditable Dual-Tab Leaderboard Scoring Engine (v1.0).
 *
 * Tab 1 — Realized P&L (Performance Ranking):
 *  - Strictly filters by `cluster` and excludes `devnet_sandbox` / `isSandbox` wallets on Mainnet.
 *  - Requires >= 2 RPC-verified trades AND >= 1 closed/exercised/perp-settled exit leg.
 *  - Uses deterministic FIFO cost basis per `(wallet, marketPda, outcomeMint)` strictly from
 *    RPC-verified SPL & USDC balance deltas.
 *  - Separates Open/Unrealized Exposure into its own column (never blended into Realized P&L).
 *
 * Tab 2 — Active Conviction (Participation & Exposure):
 *  - Ranks verified room participants by live verified Open Exposure (USDC) with confirmed trade
 *    count tie-breaker. Explicitly labeled as Participation — NOT a skill ranking.
 */
export function computeDualLeaderboard(params: {
  roomId: string | null;
  cluster: RoomCluster;
  period: "7d" | "30d" | "all";
  trades: VerifiedTradeRecord[];
  usersByWallet: Map<string, UserProfileRecord>;
  liveOpenExposureUsdcRawByWallet?: Map<string, bigint>;
}): DualLeaderboardView {
  const sortedTrades = [...params.trades].sort(
    (a, b) => a.blockTime - b.blockTime || a.slot - b.slot,
  );

  const accMap = new Map<string, WalletPnlAccumulator>();

  for (const t of sortedTrades) {
    if (t.cluster !== params.cluster) continue;
    // Hard compliance guard: Devnet sandbox rows can NEVER enter Mainnet rankings
    if (params.cluster === "mainnet-beta" && t.segment === "devnet_sandbox") continue;

    const user = params.usersByWallet.get(t.walletPubkey);
    const isSandbox = user?.isSandbox ?? t.walletIsSandbox ?? params.cluster === "devnet";
    if (params.cluster === "mainnet-beta" && isSandbox) continue;

    let acc = accMap.get(t.walletPubkey);
    if (!acc) {
      acc = {
        walletPubkey: t.walletPubkey,
        tradeCount: 0,
        closedLegCount: 0,
        realizedPnlUsdcRaw: 0n,
        verifiedVolumeUsdcRaw: 0n,
        pmAmmVolumeUsdcRaw: 0n,
        latestSignature: null,
        latestBlockTime: 0,
        lots: new Map(),
        indexedOpenCostUsdcRaw: 0n,
      };
      accMap.set(t.walletPubkey, acc);
    }

    acc.tradeCount += 1;
    acc.verifiedVolumeUsdcRaw += BigInt(t.notionalUsdcRaw);
    acc.pmAmmVolumeUsdcRaw += BigInt(t.pmAmmVolumeUsdcRaw);
    if (t.blockTime >= acc.latestBlockTime) {
      acc.latestBlockTime = t.blockTime;
      acc.latestSignature = t.signature;
    }

    const usdcDelta = BigInt(t.usdcDeltaRaw);
    const qtyDelta = BigInt(t.outcomeQtyDeltaRaw);
    const lotKey = `${t.marketPda}:${t.outcomeMint ?? t.programKind}`;

    if (EXIT_INSTRUMENTS.has(t.instrumentType)) {
      acc.closedLegCount += 1;
      const proceedsUsdc = usdcDelta > 0n ? usdcDelta : 0n;
      const lots = acc.lots.get(lotKey) ?? [];
      let qtyToMatch = qtyDelta < 0n ? -qtyDelta : BigInt(t.notionalUsdcRaw);
      let matchedCost = 0n;

      while (qtyToMatch > 0n && lots.length > 0) {
        const head = lots[0]!;
        if (head.qtyRaw <= qtyToMatch) {
          matchedCost += head.costUsdcRaw;
          qtyToMatch -= head.qtyRaw;
          lots.shift();
        } else {
          // Pro-rata partial lot consumption (conservative rounding up of cost basis)
          const partialCost = (head.costUsdcRaw * qtyToMatch + head.qtyRaw - 1n) / head.qtyRaw;
          matchedCost += partialCost;
          head.qtyRaw -= qtyToMatch;
          head.costUsdcRaw = head.costUsdcRaw > partialCost ? head.costUsdcRaw - partialCost : 0n;
          qtyToMatch = 0n;
        }
      }
      acc.lots.set(lotKey, lots);

      // Only count realized P&L against matched indexed basis (if user transferred in tokens externally
      // without an indexed entry lot, we conservatively treat unmatched proceeds as 0 realized alpha).
      if (matchedCost > 0n) {
        acc.realizedPnlUsdcRaw += proceedsUsdc - matchedCost;
      }
    } else {
      // Acquisition / open leg (Spot YES/NO, Protected Bet, Buy Call/Put, Perp Open, Earn Write)
      const costUsdc = usdcDelta < 0n ? -usdcDelta : BigInt(t.notionalUsdcRaw);
      const qtyAcquired = qtyDelta > 0n ? qtyDelta : BigInt(t.notionalUsdcRaw);
      if (qtyAcquired > 0n && costUsdc > 0n) {
        const lots = acc.lots.get(lotKey) ?? [];
        lots.push({ qtyRaw: qtyAcquired, costUsdcRaw: costUsdc });
        acc.lots.set(lotKey, lots);
      }
    }
  }

  // Recompute remaining indexed open cost basis per wallet
  for (const acc of accMap.values()) {
    let openCost = 0n;
    for (const lots of acc.lots.values()) {
      for (const lot of lots) openCost += lot.costUsdcRaw;
    }
    acc.indexedOpenCostUsdcRaw = openCost;
  }

  const allWallets = [...accMap.values()];

  const buildEntry = (acc: WalletPnlAccumulator, rank: number): LeaderboardEntry => {
    const user = params.usersByWallet.get(acc.walletPubkey);
    const liveOpen = params.liveOpenExposureUsdcRawByWallet?.get(acc.walletPubkey);
    const openExposure = liveOpen !== undefined ? liveOpen : acc.indexedOpenCostUsdcRaw;
    return {
      rank,
      walletPubkey: acc.walletPubkey,
      handle: user?.handle ?? null,
      isSandbox: user?.isSandbox ?? params.cluster === "devnet",
      tradeCount: acc.tradeCount,
      closedLegCount: acc.closedLegCount,
      realizedPnlUsdcRaw: acc.realizedPnlUsdcRaw.toString(),
      openExposureUsdcRaw: openExposure.toString(),
      verifiedVolumeUsdcRaw: acc.verifiedVolumeUsdcRaw.toString(),
      latestSignature: acc.latestSignature,
    };
  };

  // Tab 1: Realized P&L (strict eligibility: >= 2 verified trades AND >= 1 closed/settled leg)
  const realizedEligible = allWallets
    .filter(
      (a) => a.tradeCount >= MIN_TRADES_FOR_REALIZED_RANK && a.closedLegCount >= 1,
    )
    .sort((a, b) => {
      if (b.realizedPnlUsdcRaw !== a.realizedPnlUsdcRaw) {
        return b.realizedPnlUsdcRaw > a.realizedPnlUsdcRaw ? 1 : -1;
      }
      if (b.tradeCount !== a.tradeCount) return b.tradeCount - a.tradeCount;
      return b.verifiedVolumeUsdcRaw > a.verifiedVolumeUsdcRaw ? 1 : -1;
    })
    .map((acc, idx) => buildEntry(acc, idx + 1));

  // Tab 2: Active Conviction (participation & verified open exposure — NOT skill ranking)
  const activeConviction = allWallets
    .filter((a) => a.tradeCount >= 1)
    .sort((a, b) => {
      const aExp =
        params.liveOpenExposureUsdcRawByWallet?.get(a.walletPubkey) ?? a.indexedOpenCostUsdcRaw;
      const bExp =
        params.liveOpenExposureUsdcRawByWallet?.get(b.walletPubkey) ?? b.indexedOpenCostUsdcRaw;
      if (bExp !== aExp) return bExp > aExp ? 1 : -1;
      if (b.tradeCount !== a.tradeCount) return b.tradeCount - a.tradeCount;
      return b.verifiedVolumeUsdcRaw > a.verifiedVolumeUsdcRaw ? 1 : -1;
    })
    .map((acc, idx) => buildEntry(acc, idx + 1));

  return {
    roomId: params.roomId,
    cluster: params.cluster,
    period: params.period,
    scoringVersion: LEADERBOARD_SCORING_VERSION,
    devnetStrictlyExcludedOnMainnet: true,
    generatedAt: new Date().toISOString(),
    methodology: {
      realizedPnl:
        "FIFO realized USDC P&L computed strictly server-side from RPC-verified exits (sells, exercises, instant take-profit, perp closes) matched against indexed entry cost basis. Minimum 2 verified trades and 1 closed leg required. Open exposure is shown separately.",
      activeConviction:
        "Participation and live verified on-chain exposure ranking across Spot YES/NO, Protected Bets, Options, and Event Perps. Ranked for community visibility — NOT a skill or alpha guarantee.",
      minTradesForRealizedRank: MIN_TRADES_FOR_REALIZED_RANK,
      caveat:
        "Metrics derive solely from indexed RPC-verified Solana transactions and exclude off-platform SPL transfers. Past realized P&L does not predict future outcomes.",
    },
    realizedPnl: realizedEligible,
    activeConviction,
  };
}
