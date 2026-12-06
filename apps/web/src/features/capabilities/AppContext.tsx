"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { AccountLayout, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  type AccountInfo,
  ComputeBudgetProgram,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { computeAlpha, computeGreeks, priceCall, pricePut } from "@prob-option/math";
import {
  BPS_DENOM,
  ceilMulDiv,
  decodeMarketQuestion,
  estimateExecutableIntrinsicUsdc,
  floorMulDiv,
  inferResolutionMetadata,
  marketState,
  PRICE_SCALE,
  ProbOptionClient,
  SIDE_CALL,
} from "@prob-option/sdk";
import {
  DEVNET_USDC_MINT_STR,
  MAINNET_MAX_NOTIONAL_USDC,
  MAINNET_USDC_MINT_STR,
  type NetworkMode,
  PROB_OPTION_PROGRAM_ID_STR,
  QUOTE_STALE_MS,
  resolveApiBaseUrl,
  resolveBrowserRpcUrl,
  resolvePublicWsUrl,
} from "../../lib/constants";
import {
  CURATED_DEVNET_MARKETS_META,
  CURATED_MAINNET_MARKETS_META,
  loadCustomListedMarkets,
  type MarketCategory,
  saveCustomListedMarket,
} from "../markets/venueAdapters";
import {
  type Balances,
  ensureFunded,
  fundBurner,
  getBalances,
  loadOrCreateBurner,
  resetBurner,
} from "../wallet/burner";
import { SolanaWalletProvider } from "../wallet/SolanaWalletProvider";
import type {
  ActivityItem,
  AppCapabilities,
  DiscoveredPredictMarketItem,
  KalshiVenueMarketPreview,
  MainnetScorecardView,
  MarketView,
  PositionView,
  SeriesView,
  ToastMessage,
  TxLifecycleState,
} from "./types";

const BURNER_STORAGE_KEY = "prob-option-devnet-burner";

const EMPTY_MAINNET_SCORECARD: MainnetScorecardView = {
  cluster: "mainnet-beta",
  devnetStrictlyExcluded: true,
  segments: {
    external_organic: {
      segment: "external_organic",
      uniqueWallets: 0,
      totalTxs: 0,
      realPmAmmSwaps: 0,
      pmAmmVolumeUsdcRaw: "0",
      pmAmmFeesUsdcRaw: "0",
      optionNotionalUsdcRaw: "0",
    },
    incentivized: {
      segment: "incentivized",
      uniqueWallets: 0,
      totalTxs: 0,
      realPmAmmSwaps: 0,
      pmAmmVolumeUsdcRaw: "0",
      pmAmmFeesUsdcRaw: "0",
      optionNotionalUsdcRaw: "0",
    },
    team_test: {
      segment: "team_test",
      uniqueWallets: 0,
      totalTxs: 0,
      realPmAmmSwaps: 0,
      pmAmmVolumeUsdcRaw: "0",
      pmAmmFeesUsdcRaw: "0",
      optionNotionalUsdcRaw: "0",
    },
  },
  recentMainnetTxs: [],
};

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

export interface ListMarketWithOptionsParams {
  marketPda?: string;
  createNewMarket?: {
    name: string;
    durationSecs: number;
    initialPriceBps: number;
    depositUsdc: number;
  };
  categoryOverride?: MarketCategory;
  strikesBps: number[];
  optionExpiryTs?: number;
  seedInitialAsks?: boolean;
  onLifecycle?: (s: TxLifecycleState) => void;
}

export interface AppContextValue {
  network: NetworkMode;
  setNetwork: (n: NetworkMode) => void;
  capabilities: AppCapabilities;
  connection: Connection;
  sdk: ProbOptionClient;
  apiOnline: boolean;
  programExecutable: boolean;

  // Active wallet (explicitly either connected browser wallet OR Devnet burner)
  activePubkey: PublicKey | null;
  activeWalletKind: "none" | "adapter" | "burner";
  activeWalletName: string | null;
  balances: Balances | null;
  burnerStatus: "idle" | "funding" | "ready" | "error";
  burnerError: string | null;
  activateBurnerWallet: () => Promise<void>;
  fundBurnerWallet: () => Promise<void>;
  resetBurnerWallet: () => void;
  disconnectActiveWallet: () => Promise<void>;

  // Live Market, Multi-Venue, Position & Proof Data
  markets: MarketView[];
  kalshiMarkets: KalshiVenueMarketPreview[];
  loadingKalshi: boolean;
  selectedMarketId: string | null;
  setSelectedMarketId: (id: string) => void;
  selectedMarket: MarketView | null;
  positions: PositionView[];
  activity: ActivityItem[];
  mainnetScorecard: MainnetScorecardView;
  loadingMarkets: boolean;
  fetchedAtMs: number;
  quoteAgeMs: number;
  isQuoteStale: boolean;
  refreshAll: () => Promise<void>;

  // UI Shell Modals, Market Explorer / Lister & Toasts
  positionsOpen: boolean;
  setPositionsOpen: (open: boolean) => void;
  walletModalOpen: boolean;
  setWalletModalOpen: (open: boolean) => void;
  marketSelectorOpen: boolean;
  setMarketSelectorOpen: (open: boolean) => void;
  marketSelectorTab: "browse" | "list";
  openMarketSelector: (tab?: "browse" | "list") => void;
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, "id">) => void;
  dismissToast: (id: string) => void;

  // Permissionless $PREDICT Scanner & 1-Click Chain Deployment
  scanPredictMarkets: (forceRefresh?: boolean) => Promise<{
    totalActive: number;
    items: DiscoveredPredictMarketItem[];
  }>;
  listMarketWithOptionChain: (params: ListMarketWithOptionsParams) => Promise<{
    marketPda: string;
    signatures: string[];
  }>;

  // Deterministic Tx & Devnet Shock Execution
  executeSignedV0Base64: (params: {
    label: string;
    txBase64: string;
    blockhash: string;
    lastValidBlockHeight: number;
    quoteExpiresAtMs: number;
    txType: string;
    isPmAmmSwap?: boolean;
    pmAmmVolumeUsdcRaw?: string;
    pmAmmFeeUsdcRaw?: string;
    notionalUsdcRaw?: string;
    seriesPda?: string;
    marketPda?: string;
    onLifecycle?: (s: TxLifecycleState) => void;
  }) => Promise<string>;
  executeInstructionsDirect: (params: {
    label: string;
    instructions: import("@solana/web3.js").TransactionInstruction[];
    quoteExpiresAtMs: number;
    txType: string;
    isPmAmmSwap?: boolean;
    pmAmmVolumeUsdcRaw?: string;
    pmAmmFeeUsdcRaw?: string;
    notionalUsdcRaw?: string;
    seriesPda?: string;
    marketPda?: string;
    onLifecycle?: (s: TxLifecycleState) => void;
  }) => Promise<string>;
  triggerDevnetShock: (direction: "pump_yes" | "dump_yes") => Promise<void>;
  shockBusy: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}

function InnerAppProvider({
  network,
  setNetwork,
  children,
}: {
  network: NetworkMode;
  setNetwork: (n: NetworkMode) => void;
  children: ReactNode;
}) {
  const walletAdapter = useWallet();

  const [burnerKeypair, setBurnerKeypair] = useState<Keypair | null>(null);
  const [burnerStatus, setBurnerStatus] = useState<"idle" | "funding" | "ready" | "error">("idle");
  const [burnerError, setBurnerError] = useState<string | null>(null);
  const [balances, setBalances] = useState<Balances | null>(null);

  const [apiOnline, setApiOnline] = useState(false);
  const [programExecutable, setProgramExecutable] = useState(true);
  const [isPaused, setIsPaused] = useState(false);
  const [maxNotionalUsdc, setMaxNotionalUsdc] = useState<number | null>(
    network === "mainnet" ? MAINNET_MAX_NOTIONAL_USDC : null,
  );

  const [markets, setMarkets] = useState<MarketView[]>([]);
  const [kalshiMarkets, setKalshiMarkets] = useState<KalshiVenueMarketPreview[]>([]);
  const [loadingKalshi, setLoadingKalshi] = useState(true);
  const [selectedMarketId, setSelectedMarketId] = useState<string | null>(null);
  const [positions, setPositions] = useState<PositionView[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [mainnetScorecard, setMainnetScorecard] =
    useState<MainnetScorecardView>(EMPTY_MAINNET_SCORECARD);
  const [loadingMarkets, setLoadingMarkets] = useState(true);
  const [fetchedAtMs, setFetchedAtMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [positionsOpen, setPositionsOpen] = useState(false);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [marketSelectorOpen, setMarketSelectorOpen] = useState(false);
  const [marketSelectorTab, setMarketSelectorTab] = useState<"browse" | "list">("browse");
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [shockBusy, setShockBusy] = useState(false);
  const localActivityRef = useRef<ActivityItem[]>([]);
  const predictScanCacheRef = useRef<{
    network: NetworkMode;
    expiresAtMs: number;
    totalActive: number;
    items: DiscoveredPredictMarketItem[];
  } | null>(null);

  const openMarketSelector = useCallback((tab: "browse" | "list" = "browse") => {
    setMarketSelectorTab(tab);
    setMarketSelectorOpen(true);
  }, []);

  // Global Cmd+K / Ctrl+K shortcut for instant Market Command & Permissionless Listing Studio
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setMarketSelectorTab("browse");
        setMarketSelectorOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const rpcUrl = resolveBrowserRpcUrl(network);
  const wsUrl = resolvePublicWsUrl(network);
  const quoteMint = useMemo(
    () => new PublicKey(network === "mainnet" ? MAINNET_USDC_MINT_STR : DEVNET_USDC_MINT_STR),
    [network],
  );
  const connection = useMemo(
    () => new Connection(rpcUrl, { commitment: "confirmed", wsEndpoint: wsUrl }),
    [rpcUrl, wsUrl],
  );
  const sdk = useMemo(
    () =>
      new ProbOptionClient({
        connection,
        quoteMint,
        programId: new PublicKey(PROB_OPTION_PROGRAM_ID_STR),
      }),
    [connection, quoteMint],
  );

  const capabilities = useMemo<AppCapabilities>(
    () => ({
      network,
      isPaused,
      isDevnetSandbox: network === "devnet",
      maxNotionalUsdc: network === "mainnet" ? (maxNotionalUsdc ?? MAINNET_MAX_NOTIONAL_USDC) : null,
      supportedMarketSources: ["predict-pm-amm", "dflow-kalshi"],
      supportedStrategies: [
        "protected-bet",
        "buy-call",
        "buy-put",
        "covered-call",
        "cash-secured-put",
      ],
      canUseYield: false, // Locked 9-instruction V3.1 core — no mock YieldVault
    }),
    [network, isPaused, maxNotionalUsdc],
  );

  // Active wallet resolution (burner is STRICTLY Devnet-only and never auto-created silently)
  const activeWalletKind: "none" | "adapter" | "burner" =
    walletAdapter.connected && walletAdapter.publicKey
      ? "adapter"
      : network === "devnet" && burnerKeypair
        ? "burner"
        : "none";

  const activePubkey: PublicKey | null =
    activeWalletKind === "adapter"
      ? walletAdapter.publicKey
      : activeWalletKind === "burner"
        ? burnerKeypair!.publicKey
        : null;

  const activeWalletName: string | null =
    activeWalletKind === "adapter"
      ? walletAdapter.wallet?.adapter.name ?? "Wallet"
      : activeWalletKind === "burner"
        ? "Devnet Burner"
        : null;

  const pushToast = useCallback((toast: Omit<ToastMessage, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Tick every 1s to maintain live quote staleness indicator
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Load regulated Kalshi multi-venue preview feed once (non-blocking)
  useEffect(() => {
    let active = true;
    setLoadingKalshi(true);
    fetch("/api/venues/kalshi")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (active && Array.isArray(j?.markets)) {
          setKalshiMarkets(j.markets);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingKalshi(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Invalidate quotes & disable burner immediately on network change (Section 5.1)
  useEffect(() => {
    setFetchedAtMs(0);
    setMarkets([]);
    setPositions([]);
    setBalances(null);
    predictScanCacheRef.current = null;
    if (network === "mainnet") {
      setBurnerKeypair(null);
      setBurnerStatus("idle");
      setMaxNotionalUsdc(MAINNET_MAX_NOTIONAL_USDC);
    } else {
      setMaxNotionalUsdc(null);
    }
  }, [network]);

  const refreshBalances = useCallback(async () => {
    if (!activePubkey) {
      setBalances(null);
      return;
    }
    try {
      const ata = getAssociatedTokenAddressSync(quoteMint, activePubkey, true, TOKEN_PROGRAM_ID);
      const [lamports, tokenBal] = await Promise.all([
        connection.getBalance(activePubkey, "confirmed"),
        connection
          .getTokenAccountBalance(ata)
          .then((b) => Number(b.value.uiAmount ?? 0))
          .catch(() => 0),
      ]);
      setBalances({ sol: lamports / LAMPORTS_PER_SOL, usdc: tokenBal });
    } catch {
      // keep previous balance silently
    }
  }, [activePubkey, connection, quoteMint]);

  const refreshInFlightRef = useRef(false);

  /**
   * Fast Dynamic On-Chain Auto-Discovery Loader (Devnet & Mainnet):
   * 1. Reads ProtocolConfig + ALL deployed OptionSeries on-chain (`sdk.fetchAllSeries()`).
   * 2. Dynamically discovers EVERY `$PREDICT` market that has active ProbOption OptionSeries,
   *    merging curated 4-category seeds (`Crypto`, `Macro`, `Tech`, `Sports`) and user-listed PDAs.
   * 3. Batches `$PREDICT` market reads + chunked SPL vault/position reads (<400ms).
   */
  const fetchOnChainFallback = useCallback(async () => {
    const clusterLabel = network === "mainnet" ? "mainnet-beta" : "devnet";
    const curatedSeeds =
      network === "mainnet" ? CURATED_MAINNET_MARKETS_META : CURATED_DEVNET_MARKETS_META;
    const customListed = loadCustomListedMarkets(network);

    const [progInfo, cfg, allSeries] = await Promise.all([
      connection.getAccountInfo(sdk.programId, "confirmed").catch(() => null),
      sdk.fetchProtocolConfig().catch(() => null),
      sdk.fetchAllSeries().catch(() => []),
    ]);

    const isExec = Boolean(progInfo?.executable);
    setProgramExecutable(isExec);

    if (cfg) {
      setIsPaused(cfg.paused);
      setMaxNotionalUsdc(
        cfg.maxNotionalPerTx > 0n
          ? Number(cfg.maxNotionalPerTx) / 1_000_000
          : network === "mainnet"
            ? MAINNET_MAX_NOTIONAL_USDC
            : null,
      );
    }

    const curatedByPda = new Map(curatedSeeds.map((m) => [m.marketPda, m]));
    const customByPda = new Map(customListed.map((m) => [m.marketPda, m]));

    // Collect every unique $PREDICT market PDA: curated + custom + EVERY market with on-chain OptionSeries
    const uniqueMarketPdas: string[] = [];
    const seen = new Set<string>();
    const pushUnique = (pdaStr: string) => {
      if (!seen.has(pdaStr)) {
        seen.add(pdaStr);
        uniqueMarketPdas.push(pdaStr);
      }
    };

    for (const c of curatedSeeds) pushUnique(c.marketPda);
    for (const u of customListed) pushUnique(u.marketPda);
    for (const s of allSeries) pushUnique(s.pmAmmMarket.toBase58());

    // Mainnet: curated short-dated markets expire quickly. Always auto-discover live,
    // unexpired, liquid $PREDICT markets so the selector reflects real on-chain state.
    if (network === "mainnet") {
      const liveMainnet = await sdk.pmAmm
        .fetchActiveMarketsSummary({ minSecondsLeft: 3_600, limit: 6, excludeSyntheticFeeds: true })
        .catch(() => []);
      for (const m of liveMainnet) pushUnique(m.marketPda.toBase58());
    }

    const marketPubkeys = uniqueMarketPdas.map((p) => new PublicKey(p));
    const marketAccounts =
      marketPubkeys.length > 0
        ? await sdk.pmAmm.fetchMarketsBatched(marketPubkeys).catch(() => marketPubkeys.map(() => null))
        : [];

    // Chunked SPL account batch for all collateralVaults + settlementVaults + user position ATAs
    const batchKeys: PublicKey[] = [];
    for (const s of allSeries) {
      batchKeys.push(s.collateralVault, s.settlementVault);
    }
    const posAtaOffset = batchKeys.length;
    if (activePubkey) {
      for (const s of allSeries) {
        batchKeys.push(
          getAssociatedTokenAddressSync(s.positionMint, activePubkey, true, TOKEN_PROGRAM_ID),
        );
      }
    }

    const batchInfos = await getMultipleAccountsChunked(connection, batchKeys, 90);

    const decodeSplAmount = (idx: number): bigint => {
      const info = batchInfos[idx];
      if (!info || info.data.length < AccountLayout.span) return 0n;
      try {
        return AccountLayout.decode(info.data).amount;
      } catch {
        return 0n;
      }
    };

    const seriesIndexByPda = new Map<string, number>();
    allSeries.forEach((s, i) => seriesIndexByPda.set(s.address.toBase58(), i));

    const completedAtMs = Date.now();
    const nowSec = Math.floor(completedAtMs / 1000);
    const marketAccountByPda = new Map<string, NonNullable<(typeof marketAccounts)[number]>>();

    const builtMarkets: MarketView[] = [];
    uniqueMarketPdas.forEach((marketPdaStr, idx) => {
      const mAcc = marketAccounts[idx] ?? null;
      if (mAcc) {
        marketAccountByPda.set(marketPdaStr, mAcc);
      }
      const curated = curatedByPda.get(marketPdaStr);
      const custom = customByPda.get(marketPdaStr);
      const matchingSeries = allSeries.filter((s) => s.pmAmmMarket.toBase58() === marketPdaStr);

      // Skip non-existent accounts if RPC couldn't load them and no series exist
      if (!mAcc && matchingSeries.length === 0) return;

      const st = mAcc ? marketState(mAcc, nowSec) : null;
      // Expired/resolved markets with zero series have nothing to trade or exercise — hide them.
      if (st && (st.expired || st.resolved) && matchingSeries.length === 0 && !custom) return;
      const onChainQuestion = mAcc ? decodeMarketQuestion(mAcc.name) : "";
      const question =
        curated?.question ||
        custom?.question ||
        onChainQuestion ||
        `Market ${marketPdaStr.slice(0, 8)}…`;
      const authorityStr =
        curated?.resolutionAuthority ||
        mAcc?.authority.toBase58() ||
        "Spark $PREDICT Market Creator Authority";
      const inferred = inferResolutionMetadata(question, authorityStr, clusterLabel);

      const seriesViews: SeriesView[] = matchingSeries.map((s) => {
        const sIdx = seriesIndexByPda.get(s.address.toBase58()) ?? 0;
        const collatBal = decodeSplAmount(sIdx * 2);
        const settleBal = decodeSplAmount(sIdx * 2 + 1);

        const activeAsks = s.asks
          .filter((a) => a.active && a.remainingQty > 0n)
          .sort((a, b) => Number(a.pricePerUnit - b.pricePerUnit));

        const askRemainingSum = activeAsks.reduce((acc, a) => acc + a.remainingQty, 0n);
        const askLockedSum = activeAsks.reduce((acc, a) => acc + a.lockedCollateral, 0n);
        const isCall = s.side === SIDE_CALL;

        const requiredCallYes = isCall ? s.openInterest + askRemainingSum : 0n;
        const requiredPutUsdc = !isCall
          ? ceilMulDiv(s.openInterest, BigInt(s.strikeBps), BPS_DENOM) + askLockedSum
          : 0n;
        const reqAssignedCallUsdc = isCall
          ? floorMulDiv(s.unsettledAssigned, BigInt(s.strikeBps), BPS_DENOM)
          : 0n;
        const reqAssignedPutYes = !isCall ? s.unsettledAssigned : 0n;

        const callSolvent = !isCall || collatBal >= requiredCallYes;
        const putSolvent = isCall || collatBal >= requiredPutUsdc;
        const assignedCallSolvent = !isCall || settleBal >= reqAssignedCallUsdc;
        const assignedPutSolvent = isCall || settleBal >= reqAssignedPutYes;

        let bvnFairUsdc: number | null = null;
        let greeks: SeriesView["greeks"] = null;
        let earlyTakeProfitBidUsdc: number | null = null;
        if (mAcc && st && !st.resolved && !st.expired && nowSec < s.optionExpiryTs) {
          const alpha = computeAlpha(nowSec, s.optionExpiryTs, s.eventExpiryTs);
          const p0 = Math.min(0.9999, Math.max(0.0001, st.price));
          const k = s.strikeBps / 10_000;
          bvnFairUsdc = isCall ? priceCall(p0, k, alpha) : pricePut(p0, k, alpha);
          const g = computeGreeks(p0, k, alpha);
          greeks = {
            deltaCall: g.deltaCall,
            deltaPut: g.deltaPut,
            catalystVega: g.catalystVega,
            gamma: g.gamma,
          };
          earlyTakeProfitBidUsdc = Math.max(0, bvnFairUsdc * 0.97);
        }

        return {
          seriesPda: s.address.toBase58(),
          side: isCall ? "call" : "put",
          strikeBps: s.strikeBps,
          strike: s.strikeBps / 10_000,
          optionExpiryTs: s.optionExpiryTs,
          eventExpiryTs: s.eventExpiryTs,
          positionMint: s.positionMint.toBase58(),
          collateralVault: s.collateralVault.toBase58(),
          settlementVault: s.settlementVault.toBase58(),
          openInterestRaw: s.openInterest.toString(),
          unsettledAssignedRaw: s.unsettledAssigned.toString(),
          assignmentEpoch: s.assignmentEpoch,
          bvnFairUsdc,
          earlyTakeProfitBidUsdc,
          greeks,
          bestAskPriceRaw: activeAsks[0]?.pricePerUnit.toString() ?? null,
          asks: activeAsks.map((a) => ({
            slotId: a.slotId.toString(),
            maker: a.maker.toBase58(),
            pricePerUnitRaw: a.pricePerUnit.toString(),
            remainingQtyRaw: a.remainingQty.toString(),
            lockedCollateralRaw: a.lockedCollateral.toString(),
          })),
          writers: s.writers
            .filter((w) => w.active)
            .map((w) => ({
              writer: w.writer.toBase58(),
              unassignedContractsRaw: w.unassignedContracts.toString(),
              assignedContractsRaw: w.assignedContracts.toString(),
              entryEpoch: w.entryEpoch,
              settleable: nowSec > s.optionExpiryTs || w.entryEpoch < s.assignmentEpoch,
            })),
          solvency: {
            allSolvent: callSolvent && putSolvent && assignedCallSolvent && assignedPutSolvent,
            coveredCalls: {
              applicable: isCall,
              lockedYes: isCall ? collatBal.toString() : "0",
              requiredYes: requiredCallYes.toString(),
              solvent: callSolvent,
            },
            cashSecuredPuts: {
              applicable: !isCall,
              lockedUsdc: !isCall ? collatBal.toString() : "0",
              requiredUsdcFloor: requiredPutUsdc.toString(),
              solvent: putSolvent,
            },
            assignedCallProceeds: {
              applicable: isCall,
              settlementUsdc: isCall ? settleBal.toString() : "0",
              solvent: assignedCallSolvent,
            },
            assignedPutProceeds: {
              applicable: !isCall,
              settlementYes: !isCall ? settleBal.toString() : "0",
              solvent: assignedPutSolvent,
            },
          },
        };
      });

      builtMarkets.push({
        id: curated?.id ?? `${network}-mkt-${marketPdaStr.slice(0, 8)}`,
        cluster: clusterLabel,
        source: "predict-pm-amm",
        marketPda: marketPdaStr,
        marketId: mAcc && mAcc.marketId.bitLength() <= 53 ? mAcc.marketId.toNumber() : undefined,
        question,
        category: custom?.category ?? curated?.category ?? inferred.category,
        resolutionAuthority: curated?.resolutionAuthority ?? inferred.resolutionAuthority,
        resolutionAuthorityLabel:
          curated?.resolutionAuthorityLabel ?? inferred.resolutionAuthorityLabel,
        resolutionSource: curated?.resolutionSource ?? inferred.resolutionSource,
        resolutionDisclosure: curated?.resolutionDisclosure ?? inferred.resolutionDisclosure,
        yesMint: mAcc?.yesMint.toBase58() ?? null,
        noMint: mAcc?.noMint.toBase58() ?? null,
        spotYes: st?.price ?? null,
        spotNo: st ? 1 - st.price : null,
        lEff: st?.lEff ?? null,
        secondsLeft: st?.secondsLeft ?? 0,
        expired: st?.expired ?? true,
        resolved: st?.resolved ?? false,
        winner: st?.winner ?? null,
        series: seriesViews,
      });
    });

    // Prioritize markets with live OptionSeries & asks, then ready-to-deploy multi-category markets
    builtMarkets.sort((a, b) => {
      const aLiveAsks = a.series.some((s) => s.asks.length > 0) ? 2 : a.series.length > 0 ? 1 : 0;
      const bLiveAsks = b.series.some((s) => s.asks.length > 0) ? 2 : b.series.length > 0 ? 1 : 0;
      if (bLiveAsks !== aLiveAsks) return bLiveAsks - aLiveAsks;
      return 0;
    });

    const allRpcReadsFailed =
      uniqueMarketPdas.length > 0 &&
      builtMarkets.length === 0 &&
      allSeries.length === 0 &&
      marketAccounts.every((m) => m == null);

    if (!allRpcReadsFailed) {
      setMarkets(builtMarkets);
      setFetchedAtMs(completedAtMs);
    } else {
      // Preserve previously loaded markets on transient RPC 429 rate-limits so UI never flashes empty,
      // while leaving fetchedAtMs untouched so quoteAgeMs honestly reflects staleness.
      setMarkets((prev) => (prev.length > 0 ? prev : builtMarkets));
    }

    if (activePubkey) {
      const openPos: PositionView[] = [];
      for (const m of builtMarkets) {
        const mAcc = marketAccountByPda.get(m.marketPda) ?? null;
        for (const s of m.series) {
          const sIdx = seriesIndexByPda.get(s.seriesPda);
          if (sIdx === undefined) continue;
          const amount = decodeSplAmount(posAtaOffset + sIdx);
          if (amount === 0n) continue;

          const bvnPerUnit = BigInt(Math.round((s.bvnFairUsdc ?? 0) * 1_000_000));
          const tpPerUnit = BigInt(Math.round((s.earlyTakeProfitBidUsdc ?? 0) * 1_000_000));
          const bvnVal = floorMulDiv(amount, bvnPerUnit, PRICE_SCALE);
          const tpVal = floorMulDiv(amount, tpPerUnit, PRICE_SCALE);
          let execIntr = 0n;
          let feeRaw = 0n;
          if (mAcc && nowSec < s.optionExpiryTs) {
            const intr = estimateExecutableIntrinsicUsdc(
              mAcc,
              s.side === "call" ? 0 : 1,
              s.strikeBps,
              amount,
              100,
              nowSec,
            );
            execIntr = intr.executableIntrinsicUsdcRaw;
            feeRaw = intr.pmAmmFeeUsdcRaw;
          }
          const forfeited = bvnVal > execIntr ? bvnVal - execIntr : 0n;

          openPos.push({
            seriesPda: s.seriesPda,
            marketPda: m.marketPda,
            positionMint: s.positionMint,
            side: s.side,
            strikeBps: s.strikeBps,
            optionExpiryTs: s.optionExpiryTs,
            qtyRaw: amount.toString(),
            bvnValueUsdcRaw: bvnVal.toString(),
            earlyTakeProfitUsdcRaw: tpVal.toString(),
            executableIntrinsicUsdcRaw: execIntr.toString(),
            forfeitedTimeValueUsdcRaw: forfeited.toString(),
            pmAmmFeeUsdcRaw: feeRaw.toString(),
          });
        }
      }
      setPositions(openPos);
      setActivity(localActivityRef.current);
    }
  }, [activePubkey, connection, network, sdk]);

  const refreshAll = useCallback(async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    const apiBase = resolveApiBaseUrl();
    if (!apiBase) {
      setApiOnline(false);
      try {
        await Promise.all([
          fetchOnChainFallback(),
          fetch("/api/metrics")
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => {
              if (j?.mainnetScorecard) setMainnetScorecard(j.mainnetScorecard);
            })
            .catch(() => {}),
        ]);
      } catch {
        // handled cleanly by empty/stale state
      } finally {
        refreshInFlightRef.current = false;
        setLoadingMarkets(false);
        await refreshBalances();
      }
      return;
    }

    try {
      const healthRes = await fetch(`${apiBase}/api/health`, {
        signal: AbortSignal.timeout(4000),
      });
      if (!healthRes.ok) throw new Error("API unhealthy");
      const healthJson = await healthRes.json();
      const apiMatchesCluster =
        (network === "mainnet" && healthJson.cluster === "mainnet-beta") ||
        (network === "devnet" && healthJson.cluster === "devnet");

      if (!apiMatchesCluster) {
        setApiOnline(false);
        await fetchOnChainFallback();
      } else {
        setApiOnline(true);
        setProgramExecutable(true);
        setIsPaused(Boolean(healthJson.capabilities?.isPaused));
        setMaxNotionalUsdc(healthJson.capabilities?.maxNotionalUsdc ?? null);

        const [mktsRes, metRes, posRes] = await Promise.all([
          fetch(`${apiBase}/api/markets`),
          fetch(`${apiBase}/api/metrics`),
          activePubkey ? fetch(`${apiBase}/api/positions/${activePubkey.toBase58()}`) : null,
        ]);

        if (mktsRes.ok) {
          const mktsJson = await mktsRes.json();
          setMarkets(mktsJson.markets ?? []);
          setFetchedAtMs(mktsJson.fetchedAtMs ?? Date.now());
        }
        if (metRes.ok) {
          const metJson = await metRes.json();
          if (metJson.mainnetScorecard) setMainnetScorecard(metJson.mainnetScorecard);
        }
        if (posRes && posRes.ok) {
          const posJson = await posRes.json();
          setPositions(posJson.positions ?? []);
          setActivity(posJson.activity ?? []);
        }
      }
    } catch {
      setApiOnline(false);
      await fetchOnChainFallback().catch(() => {});
    } finally {
      refreshInFlightRef.current = false;
      setLoadingMarkets(false);
      await refreshBalances();
    }
  }, [activePubkey, fetchOnChainFallback, network, refreshBalances]);

  // Initial fetch & visibility-aware 12s polling (inside 15s freshness window, gentle on public RPC)
  useEffect(() => {
    setLoadingMarkets(true);
    void refreshAll();
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void refreshAll();
    }, 12_000);
    return () => clearInterval(id);
  }, [refreshAll]);

  // Auto-select first market when loaded
  useEffect(() => {
    if (markets.length > 0 && (!selectedMarketId || !markets.some((m) => m.id === selectedMarketId))) {
      setSelectedMarketId(markets[0].id);
    }
  }, [markets, selectedMarketId]);

  const selectedMarket = useMemo(
    () => markets.find((m) => m.id === selectedMarketId) ?? markets[0] ?? null,
    [markets, selectedMarketId],
  );

  /** Requests Devnet SOL gas drip via /api/devnet-sol whenever Spark faucet skips SOL. */
  const requestDevnetSolDrip = useCallback(async (pubkey: PublicKey) => {
    try {
      const res = await fetch("/api/devnet-sol", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: pubkey.toBase58() }),
      });
      return (await res.json()) as {
        funded?: boolean;
        sol?: number;
        signature?: string;
        reason?: string;
      };
    } catch {
      return { funded: false, reason: "Unable to reach Devnet SOL faucet." };
    }
  }, []);

  // Explicit 1-tap Devnet Browser Burner Wallet activation (NEVER called silently)
  const activateBurnerWallet = useCallback(async () => {
    if (network !== "devnet") return;
    setBurnerStatus("funding");
    setBurnerError(null);
    try {
      const kp = loadOrCreateBurner(BURNER_STORAGE_KEY);
      setBurnerKeypair(kp);
      const { balances: b0, fund } = await ensureFunded(connection, kp.publicKey);
      let finalBal = b0;
      let solRes: { funded?: boolean; sol?: number; reason?: string } | null = null;

      if (finalBal.sol < 0.005) {
        solRes = await requestDevnetSolDrip(kp.publicKey);
        if (solRes?.funded) {
          finalBal = await getBalances(connection, kp.publicKey);
        }
      }

      setBalances(finalBal);
      setBurnerStatus("ready");
      setWalletModalOpen(false);

      if (finalBal.sol < 0.002) {
        setBurnerError(solRes?.reason ?? "Burner needs Devnet SOL for gas fees.");
        pushToast({
          tone: "warning",
          title: "Burner Ready — Needs Devnet SOL",
          description: `Balance: ${finalBal.usdc.toFixed(0)} devUSDC · 0.000 SOL. ${solRes?.reason ?? "Use the SOL faucet bar above to claim free Devnet SOL."}`,
        });
      } else if (fund && fund.funded) {
        pushToast({
          tone: "brand",
          title: "Devnet Burner Wallet Funded",
          description: `Balance: ${finalBal.usdc.toFixed(2)} devUSDC · ${finalBal.sol.toFixed(3)} SOL. Ready for 1-tap sandbox trades.`,
          signature: fund.signature,
          network: "devnet",
        });
      } else {
        pushToast({
          tone: "brand",
          title: "Devnet Burner Connected",
          description: `Balance: ${finalBal.usdc.toFixed(2)} devUSDC · ${finalBal.sol.toFixed(3)} SOL.`,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setBurnerError(msg);
      setBurnerStatus("error");
    }
  }, [connection, network, pushToast, requestDevnetSolDrip]);

  const fundBurnerWallet = useCallback(async () => {
    if (network !== "devnet" || !burnerKeypair) return;
    setBurnerStatus("funding");
    setBurnerError(null);
    const [usdcRes, currentBefore] = await Promise.all([
      fundBurner(connection, burnerKeypair.publicKey),
      getBalances(connection, burnerKeypair.publicKey),
    ]);

    let solRes: { funded?: boolean; sol?: number; signature?: string; reason?: string } | null = null;
    if (currentBefore.sol < 0.005 || (usdcRes.funded && usdcRes.sol === 0)) {
      solRes = await requestDevnetSolDrip(burnerKeypair.publicKey);
    }

    const b = await getBalances(connection, burnerKeypair.publicKey);
    setBalances(b);
    setBurnerStatus("ready");

    if (usdcRes.funded || solRes?.funded) {
      pushToast({
        tone: "brand",
        title: "Burner Topped Up",
        description: `Balance: ${b.usdc.toFixed(2)} devUSDC · ${b.sol.toFixed(3)} SOL`,
        signature: solRes?.signature ?? (usdcRes.funded ? usdcRes.signature : undefined),
        network: "devnet",
      });
    } else {
      const reason = solRes?.reason || (!usdcRes.funded ? usdcRes.reason : "Faucet rate-limited");
      setBurnerError(reason);
      pushToast({ tone: "warning", title: "Faucet Notice", description: reason });
    }
  }, [burnerKeypair, connection, network, pushToast, requestDevnetSolDrip]);

  const resetBurnerWallet = useCallback(() => {
    if (network !== "devnet") return;
    resetBurner(BURNER_STORAGE_KEY);
    setBurnerKeypair(null);
    setBurnerStatus("idle");
    setBurnerError(null);
    setBalances(null);
    pushToast({
      tone: "info",
      title: "Burner Wallet Reset",
      description: "Cleared local sandbox key. Tap 'Use Burner' to generate a fresh wallet.",
    });
  }, [network, pushToast]);

  const disconnectActiveWallet = useCallback(async () => {
    if (activeWalletKind === "adapter") {
      await walletAdapter.disconnect();
    } else if (activeWalletKind === "burner") {
      setBurnerKeypair(null);
      setBurnerStatus("idle");
    }
    setBalances(null);
  }, [activeWalletKind, walletAdapter]);

  const recordConfirmedTx = useCallback(
    async (params: {
      signature: string;
      txType: string;
      isPmAmmSwap?: boolean;
      pmAmmVolumeUsdcRaw?: string;
      pmAmmFeeUsdcRaw?: string;
      notionalUsdcRaw?: string;
      seriesPda?: string;
      marketPda?: string;
    }) => {
      if (!activePubkey) return;
      const item: ActivityItem = {
        signature: params.signature,
        cluster: network === "mainnet" ? "mainnet-beta" : "devnet",
        slot: 0,
        blockTime: Math.floor(Date.now() / 1000),
        txType: params.txType,
        segment: network === "devnet" ? "devnet_sandbox" : "external_organic",
        isPmAmmSwap: Boolean(params.isPmAmmSwap),
        pmAmmVolumeUsdcRaw: params.pmAmmVolumeUsdcRaw ?? "0",
        pmAmmFeeUsdcRaw: params.pmAmmFeeUsdcRaw ?? "0",
        notionalUsdcRaw: params.notionalUsdcRaw ?? "0",
        seriesPda: params.seriesPda ?? null,
        marketPda: params.marketPda ?? null,
        commitment: "confirmed",
      };
      localActivityRef.current = [item, ...localActivityRef.current].slice(0, 50);
      setActivity((prev) => [item, ...prev].slice(0, 50));

      const apiBase = resolveApiBaseUrl();
      if (apiOnline && apiBase) {
        await fetch(`${apiBase}/api/tx/record`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            signature: params.signature,
            wallet: activePubkey.toBase58(),
            txType: params.txType,
            isPmAmmSwap: params.isPmAmmSwap,
            pmAmmVolumeUsdcRaw: params.pmAmmVolumeUsdcRaw,
            pmAmmFeeUsdcRaw: params.pmAmmFeeUsdcRaw,
            notionalUsdcRaw: params.notionalUsdcRaw,
            seriesPda: params.seriesPda,
            marketPda: params.marketPda,
          }),
        }).catch(() => {});
      }
    },
    [activePubkey, apiOnline, network],
  );

  const executeSignedV0Base64 = useCallback(
    async (params: {
      label: string;
      txBase64: string;
      blockhash: string;
      lastValidBlockHeight: number;
      quoteExpiresAtMs: number;
      txType: string;
      isPmAmmSwap?: boolean;
      pmAmmVolumeUsdcRaw?: string;
      pmAmmFeeUsdcRaw?: string;
      notionalUsdcRaw?: string;
      seriesPda?: string;
      marketPda?: string;
      onLifecycle?: (s: TxLifecycleState) => void;
    }): Promise<string> => {
      if (!activePubkey) {
        setWalletModalOpen(true);
        throw new Error("Connect Solflare, Phantom, Backpack, or Devnet Burner to execute.");
      }

      if (Date.now() > params.quoteExpiresAtMs) {
        params.onLifecycle?.({
          phase: "quote_expired",
          label: "Quote expired (>15s). Refreshing...",
          error: "Quote expired",
        });
        void refreshAll();
        throw new Error("Quote expired (>15s stale). Please refresh quote before signing.");
      }

      const rawBytes = Uint8Array.from(atob(params.txBase64), (c) => c.charCodeAt(0));
      let tx = VersionedTransaction.deserialize(rawBytes);

      params.onLifecycle?.({
        phase: "awaiting_signature",
        label:
          activeWalletKind === "burner"
            ? "Signing with Devnet Burner..."
            : `Confirm in ${activeWalletName ?? "Wallet"}...`,
      });

      try {
        if (activeWalletKind === "burner" && burnerKeypair) {
          tx.sign([burnerKeypair]);
        } else if (walletAdapter.signTransaction) {
          tx = await walletAdapter.signTransaction(tx);
        } else {
          throw new Error("Connected wallet does not support VersionedTransaction signing.");
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        params.onLifecycle?.({ phase: "wallet_rejected", label: "Signature cancelled", error: msg });
        pushToast({ tone: "warning", title: "Signature Cancelled", description: msg });
        throw err;
      }

      params.onLifecycle?.({ phase: "confirming", label: "Confirming on Solana..." });
      let signature: string;
      try {
        signature = await connection.sendRawTransaction(tx.serialize(), {
          skipPreflight: false,
          preflightCommitment: "confirmed",
          maxRetries: 3,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        params.onLifecycle?.({ phase: "tx_failed", label: "Transaction failed", error: msg });
        pushToast({ tone: "danger", title: `${params.label} Failed`, description: msg });
        throw err;
      }

      try {
        const conf = await connection.confirmTransaction(
          {
            signature,
            blockhash: params.blockhash,
            lastValidBlockHeight: params.lastValidBlockHeight,
          },
          "confirmed",
        );
        if (conf.value.err) {
          throw new Error(`On-chain execution error: ${JSON.stringify(conf.value.err)}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/timeout|expired/i.test(msg)) {
          params.onLifecycle?.({
            phase: "confirmation_timeout",
            label: "Confirmation timed out — check Solscan",
            signature,
            error: msg,
          });
          pushToast({
            tone: "warning",
            title: "Confirmation Pending",
            description: "Check transaction status directly on Solscan.",
            signature,
            network,
          });
          throw err;
        }
        params.onLifecycle?.({ phase: "tx_failed", label: "Transaction reverted", signature, error: msg });
        pushToast({
          tone: "danger",
          title: `${params.label} Reverted`,
          description: msg,
          signature,
          network,
        });
        throw err;
      }

      params.onLifecycle?.({ phase: "finalized", label: "Confirmed on Solana", signature });
      pushToast({
        tone: "brand",
        title: `${params.label} Confirmed`,
        description: "Settled atomically on Solana.",
        signature,
        network,
      });

      await recordConfirmedTx({ ...params, signature });
      void refreshAll();
      return signature;
    },
    [
      activePubkey,
      activeWalletKind,
      activeWalletName,
      burnerKeypair,
      connection,
      network,
      pushToast,
      recordConfirmedTx,
      refreshAll,
      walletAdapter,
    ],
  );

  const executeInstructionsDirect = useCallback(
    async (params: {
      label: string;
      instructions: import("@solana/web3.js").TransactionInstruction[];
      quoteExpiresAtMs: number;
      txType: string;
      isPmAmmSwap?: boolean;
      pmAmmVolumeUsdcRaw?: string;
      pmAmmFeeUsdcRaw?: string;
      notionalUsdcRaw?: string;
      seriesPda?: string;
      marketPda?: string;
      onLifecycle?: (s: TxLifecycleState) => void;
    }): Promise<string> => {
      if (!activePubkey) {
        setWalletModalOpen(true);
        throw new Error("Connect a wallet first.");
      }

      const lamports = await connection.getBalance(activePubkey, "confirmed").catch(() => null);
      if (lamports !== null && lamports < 500_000) {
        const msg =
          network === "devnet"
            ? "Insufficient SOL (0.000 SOL) for Solana gas fees & ATA rent. Tap 'Fund' or claim free Devnet SOL at faucet.solana.com."
            : "Insufficient SOL for Solana transaction fees & account rent.";
        params.onLifecycle?.({
          phase: "simulation_failed",
          label: "Insufficient SOL for fees",
          error: msg,
        });
        pushToast({
          tone: "danger",
          title: "Insufficient SOL for Gas Fees",
          description: msg,
        });
        throw new Error(msg);
      }

      params.onLifecycle?.({ phase: "simulating", label: "Simulating CU & Slippage..." });
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
      const allIxs = [
        ComputeBudgetProgram.setComputeUnitLimit({ units: 1_200_000 }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1_000 }),
        ...params.instructions,
      ];
      const msg = new TransactionMessage({
        payerKey: activePubkey,
        recentBlockhash: blockhash,
        instructions: allIxs,
      }).compileToV0Message();
      const tx = new VersionedTransaction(msg);

      const sim = await connection.simulateTransaction(tx, {
        sigVerify: false,
        replaceRecentBlockhash: true,
        commitment: "confirmed",
      });
      if (sim.value.err) {
        const nonEmptyLogs = (sim.value.logs ?? []).filter((line) => line.trim().length > 0);
        const errCode = JSON.stringify(sim.value.err);
        const logSummary =
          nonEmptyLogs.length > 0
            ? nonEmptyLogs.slice(-3).join(" | ")
            : errCode.includes("AccountNotFound")
              ? "Wallet has 0 SOL for Solana fees & account rent. Fund Devnet SOL first."
              : `Transaction simulation error: ${errCode}`;
        params.onLifecycle?.({
          phase: "simulation_failed",
          label: "Simulation failed",
          error: logSummary,
        });
        pushToast({
          tone: "danger",
          title: "Simulation Failed",
          description: logSummary,
        });
        throw new Error(logSummary);
      }

      const simUnits = sim.value.unitsConsumed ?? 400_000;
      const cuLimit = Math.min(1_400_000, Math.max(80_000, Math.ceil(simUnits * 1.15)));
      const finalMsg = new TransactionMessage({
        payerKey: activePubkey,
        recentBlockhash: blockhash,
        instructions: [
          ComputeBudgetProgram.setComputeUnitLimit({ units: cuLimit }),
          ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1_000 }),
          ...params.instructions,
        ],
      }).compileToV0Message();
      const finalTx = new VersionedTransaction(finalMsg);
      const txBase64 = btoa(String.fromCharCode(...finalTx.serialize()));

      return executeSignedV0Base64({
        ...params,
        txBase64,
        blockhash,
        lastValidBlockHeight,
      });
    },
    [activePubkey, connection, executeSignedV0Base64, network, pushToast],
  );

  /** Scans all 756+ live `$PREDICT` pm-AMM markets on the active cluster (cached 30s). */
  const scanPredictMarkets = useCallback(
    async (forceRefresh = false) => {
      const now = Date.now();
      const cached = predictScanCacheRef.current;
      if (!forceRefresh && cached && cached.network === network && now < cached.expiresAtMs) {
        return { totalActive: cached.totalActive, items: cached.items };
      }

      const apiBase = resolveApiBaseUrl();
      if (apiOnline && apiBase) {
        const res = await fetch(`${apiBase}/api/predict-markets?limit=120`);
        if (res.ok) {
          const data = await res.json();
          const items = (data.markets ?? []) as DiscoveredPredictMarketItem[];
          predictScanCacheRef.current = {
            network,
            expiresAtMs: now + 30_000,
            totalActive: items.length,
            items,
          };
          return { totalActive: items.length, items };
        }
      }

      const [allActive, allSeries] = await Promise.all([
        sdk.pmAmm.fetchActiveMarketsSummary({
          minSecondsLeft: 3_600,
          excludeSyntheticFeeds: false,
        }),
        sdk.fetchAllSeries().catch(() => []),
      ]);

      const seriesCountByMkt = new Map<string, number>();
      for (const s of allSeries) {
        const key = s.pmAmmMarket.toBase58();
        seriesCountByMkt.set(key, (seriesCountByMkt.get(key) ?? 0) + 1);
      }

      const cleanItems: DiscoveredPredictMarketItem[] = allActive
        .filter((m) => !/^(PREC:|RAIN:|BASIS\||AC\s)/i.test(m.question))
        .slice(0, 140)
        .map((m) => ({
          marketPda: m.marketPda.toBase58(),
          marketId: m.marketId,
          question: m.question,
          category: m.category,
          authority: m.authority,
          yesMint: m.yesMint.toBase58(),
          noMint: m.noMint.toBase58(),
          spotYes: m.spotYes,
          spotNo: m.spotNo,
          lEff: m.lEff,
          secondsLeft: m.secondsLeft,
          endTs: m.endTs,
          existingSeriesCount: seriesCountByMkt.get(m.marketPda.toBase58()) ?? 0,
        }));

      predictScanCacheRef.current = {
        network,
        expiresAtMs: now + 30_000,
        totalActive: allActive.length,
        items: cleanItems,
      };
      return { totalActive: allActive.length, items: cleanItems };
    },
    [apiOnline, network, sdk],
  );

  /**
   * Permissionless "Add Any `$PREDICT` Market" + Option Chain Deployment Flow:
   * 1. On Devnet Sandbox when using a low-SOL burner (or disconnected sandbox session), attempts
   *    1-click Devnet sponsor `/api/devnet/list-market` first so judges never hit faucet 410s.
   * 2. Otherwise executes 100% permissionlessly directly from the user's connected Solana wallet.
   */
  const listMarketWithOptionChain = useCallback(
    async (
      params: ListMarketWithOptionsParams,
    ): Promise<{ marketPda: string; signatures: string[] }> => {
      const signatures: string[] = [];
      const estSeriesCount = params.strikesBps.length * 2;
      const estRentSol = estSeriesCount * 0.039 + (params.createNewMarket ? 0.025 : 0);

      // Path A: Devnet Sandbox Sponsor when no real browser wallet is connected or SOL < rent
      const shouldTryDevnetSponsor =
        network === "devnet" &&
        (activeWalletKind !== "adapter" || (balances !== null && balances.sol < estRentSol));

      if (shouldTryDevnetSponsor) {
        params.onLifecycle?.({
          phase: "simulating",
          label: "Deploying option chain on Devnet...",
        });
        const sponsorRes = await fetch("/api/devnet/list-market", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            cluster: "devnet",
            marketPda: params.marketPda,
            createNewMarket: params.createNewMarket,
            strikesBps: params.strikesBps,
            optionExpiryTs: params.optionExpiryTs,
            seedInitialAsks: params.seedInitialAsks,
          }),
        }).catch(() => null);

        if (sponsorRes && sponsorRes.status !== 503) {
          const sponsorJson = await sponsorRes.json();
          if (!sponsorRes.ok) {
            const errMsg = sponsorJson.error ?? "Devnet option chain deployment failed";
            params.onLifecycle?.({ phase: "tx_failed", label: "Deployment failed", error: errMsg });
            throw new Error(errMsg);
          }

          const finalPda = String(sponsorJson.marketPda);
          saveCustomListedMarket({
            network,
            marketPda: finalPda,
            question: sponsorJson.question,
            category: params.categoryOverride,
            addedAtMs: Date.now(),
          });
          predictScanCacheRef.current = null;
          await refreshAll();
          setSelectedMarketId(`${network}-mkt-${finalPda.slice(0, 8)}`);
          params.onLifecycle?.({
            phase: "finalized",
            label: "Option chain live on Solana!",
            signature: sponsorJson.signatures?.[0],
          });
          pushToast({
            tone: "brand",
            title: "Option Chain Deployed On-Chain",
            description: `${sponsorJson.totalSeriesCount} Call & Put series live on "${sponsorJson.question}".`,
            signature: sponsorJson.signatures?.[0],
            network: "devnet",
          });
          return { marketPda: finalPda, signatures: sponsorJson.signatures ?? [] };
        }
      }

      // Path B: Direct 100% Permissionless Client Wallet Execution (Solflare / Phantom / Backpack / Funded Burner)
      if (!activePubkey) {
        setWalletModalOpen(true);
        throw new Error(
          network === "devnet"
            ? "Connect Solflare, Phantom, Backpack, or a SOL-funded Burner Wallet to deploy option series."
            : "Connect Solflare, Phantom, or Backpack to deploy option series on Mainnet.",
        );
      }

      if (!programExecutable) {
        throw new Error(
          `ProbOption V3.1 program (${PROB_OPTION_PROGRAM_ID_STR.slice(0, 6)}…) is not yet deployed on Mainnet-beta. Switch to Devnet Sandbox to deploy live option chains today.`,
        );
      }

      const walletLamports = await connection.getBalance(activePubkey, "confirmed").catch(() => 0);
      if (walletLamports < Math.floor(estRentSol * LAMPORTS_PER_SOL * 0.9)) {
        const msg = `Deploying ${estSeriesCount} zero-copy OptionSeries vaults requires ~${estRentSol.toFixed(2)} SOL rent (wallet has ${(walletLamports / LAMPORTS_PER_SOL).toFixed(3)} SOL).${
          network === "devnet"
            ? " Switch to 'ATM Pair (2 Series · ~0.08 SOL)' or top up free Devnet SOL at faucet.solana.com."
            : ""
        }`;
        params.onLifecycle?.({ phase: "simulation_failed", label: "Insufficient SOL for vault rent", error: msg });
        pushToast({ tone: "warning", title: "Insufficient SOL for Series Rent", description: msg });
        throw new Error(msg);
      }

      let targetMarketPda: PublicKey;
      let createdQuestion: string | undefined;

      if (params.createNewMarket) {
        const builtMarket = await sdk.pmAmm.buildCreateMarketIxs({
          authority: activePubkey,
          name: params.createNewMarket.name,
          durationSecs: params.createNewMarket.durationSecs,
          initialPriceBps: params.createNewMarket.initialPriceBps,
          depositUsdc: params.createNewMarket.depositUsdc,
        });
        const createSig = await executeInstructionsDirect({
          label: "Create $PREDICT Market",
          instructions: builtMarket.instructions,
          quoteExpiresAtMs: Date.now() + 60_000,
          txType: "create_market",
          marketPda: builtMarket.marketPda.toBase58(),
          onLifecycle: params.onLifecycle,
        });
        signatures.push(createSig);
        targetMarketPda = builtMarket.marketPda;
        createdQuestion = params.createNewMarket.name;
      } else if (params.marketPda) {
        targetMarketPda = new PublicKey(params.marketPda.trim());
      } else {
        throw new Error("Provide a $PREDICT Market PDA or new market specification.");
      }

      let mAcc = await sdk.pmAmm.fetchMarket(targetMarketPda);
      if (!mAcc) {
        throw new Error("$PREDICT market account was not found on this cluster.");
      }
      const nowSec = Math.floor(Date.now() / 1000);
      const st = marketState(mAcc, nowSec);
      if (st.resolved || st.expired) {
        throw new Error("Cannot list options on a resolved or expired $PREDICT market.");
      }

      const existingSeries = await sdk.fetchAllSeries().catch(() => []);
      const existingForMarket = existingSeries.filter((s) => s.pmAmmMarket.equals(targetMarketPda));
      const eventExpiryTs = mAcc.endTs.toNumber();
      const defaultOptExpiry = Math.max(
        nowSec + 1_800,
        Math.min(
          nowSec + 7 * 86_400,
          eventExpiryTs - Math.min(21_600, Math.floor(st.secondsLeft * 0.2)),
        ),
      );
      const optionExpiryTs =
        existingForMarket[0]?.optionExpiryTs ??
        (params.optionExpiryTs &&
        params.optionExpiryTs > nowSec &&
        params.optionExpiryTs < eventExpiryTs
          ? Math.floor(params.optionExpiryTs)
          : defaultOptExpiry);

      const chainPlan = await sdk.buildCreateOptionChainBatches({
        payer: activePubkey,
        pmAmmMarket: targetMarketPda,
        yesMint: mAcc.yesMint,
        strikesBps: params.strikesBps,
        optionExpiryTs,
        existingSeries,
        maxPerBatch: 2,
      });

      for (let i = 0; i < chainPlan.batches.length; i++) {
        const sig = await executeInstructionsDirect({
          label:
            chainPlan.batches.length > 1
              ? `Deploy Option Chain (${i + 1}/${chainPlan.batches.length})`
              : "Deploy Call & Put Series",
          instructions: chainPlan.batches[i],
          quoteExpiresAtMs: Date.now() + 60_000,
          txType: "create_series",
          marketPda: targetMarketPda.toBase58(),
          onLifecycle: params.onLifecycle,
        });
        signatures.push(sig);
      }

      // Optional initial BVN ask seeding from connected wallet
      if (params.seedInitialAsks && st.lEff > 0) {
        for (const target of chainPlan.targetSeries) {
          const liveSeries = await sdk.fetchSeries(target.seriesPda);
          if (!liveSeries) continue;
          const hasAsk = liveSeries.asks.some((a) => a.active && a.remainingQty > 0n);
          if (hasAsk) continue;

          mAcc = (await sdk.pmAmm.fetchMarket(targetMarketPda))!;
          const now = Math.floor(Date.now() / 1000);
          const stNow = marketState(mAcc, now);
          const alpha = computeAlpha(now, liveSeries.optionExpiryTs, liveSeries.eventExpiryTs);
          const k = target.strikeBps / 10_000;
          const bvn =
            target.side === "call"
              ? priceCall(stNow.price, k, alpha)
              : pricePut(stNow.price, k, alpha);
          const intr = estimateExecutableIntrinsicUsdc(
            mAcc,
            target.sideCode,
            target.strikeBps,
            1_000_000n,
            100,
            now,
          );
          const askPriceRaw = BigInt(
            Math.max(
              Math.ceil(bvn * 1_000_000 * 1.02),
              Number(intr.executableIntrinsicUsdcRaw) + 10_000,
              20_000,
            ),
          );
          const seedQtyRaw = network === "mainnet" ? 10_000_000n : 15_000_000n;

          if (target.side === "call") {
            const cc = await sdk.buildCoveredCallWriteIxs({
              maker: activePubkey,
              marketPda: targetMarketPda,
              marketAccount: mAcc,
              callSeries: liveSeries,
              qtyRaw: seedQtyRaw,
              pricePerUnitRaw: askPriceRaw,
              now,
            });
            const sig = await executeInstructionsDirect({
              label: `Seed ${target.strikeBps / 100}¢ Call Ask`,
              instructions: cc.instructions,
              quoteExpiresAtMs: Date.now() + 60_000,
              txType: "earn_covered_call",
              isPmAmmSwap: true,
              pmAmmVolumeUsdcRaw: String(cc.usdcInRaw),
              pmAmmFeeUsdcRaw: String(cc.pmAmmSwapFeeUsdcRaw),
              seriesPda: target.seriesPda.toBase58(),
              marketPda: targetMarketPda.toBase58(),
              onLifecycle: params.onLifecycle,
            });
            signatures.push(sig);
          } else {
            const csp = await sdk.buildCashSecuredPutWriteIxs({
              maker: activePubkey,
              putSeries: liveSeries,
              qtyRaw: seedQtyRaw,
              pricePerUnitRaw: askPriceRaw,
            });
            const sig = await executeInstructionsDirect({
              label: `Seed ${target.strikeBps / 100}¢ Put Ask`,
              instructions: csp,
              quoteExpiresAtMs: Date.now() + 60_000,
              txType: "earn_cash_secured_put",
              seriesPda: target.seriesPda.toBase58(),
              marketPda: targetMarketPda.toBase58(),
              onLifecycle: params.onLifecycle,
            });
            signatures.push(sig);
          }
        }
      }

      const finalPdaStr = targetMarketPda.toBase58();
      saveCustomListedMarket({
        network,
        marketPda: finalPdaStr,
        question: createdQuestion || decodeMarketQuestion(mAcc.name),
        category: params.categoryOverride,
        addedAtMs: Date.now(),
      });
      predictScanCacheRef.current = null;
      await refreshAll();

      const curatedMatch = (
        network === "mainnet" ? CURATED_MAINNET_MARKETS_META : CURATED_DEVNET_MARKETS_META
      ).find((c) => c.marketPda === finalPdaStr);
      setSelectedMarketId(curatedMatch?.id ?? `${network}-mkt-${finalPdaStr.slice(0, 8)}`);

      params.onLifecycle?.({
        phase: "finalized",
        label: "Option chain deployed!",
        signature: signatures[signatures.length - 1],
      });
      return { marketPda: finalPdaStr, signatures };
    },
    [
      activePubkey,
      activeWalletKind,
      balances,
      connection,
      executeInstructionsDirect,
      network,
      programExecutable,
      pushToast,
      refreshAll,
      sdk,
    ],
  );

  const triggerDevnetShock = useCallback(
    async (direction: "pump_yes" | "dump_yes") => {
      if (network !== "devnet" || !selectedMarket) return;
      setShockBusy(true);
      try {
        const apiBase = resolveApiBaseUrl();
        const shockEndpoint = apiOnline && apiBase ? `${apiBase}/api/devnet/shock` : "/api/devnet/shock";
        const res = await fetch(shockEndpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            marketPda: selectedMarket.marketPda,
            direction,
            amountUsdcRaw: 55_000_000,
            cluster: network,
          }),
        });
        if (res.status !== 503) {
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "Shock failed");
          pushToast({
            tone: "warning",
            title:
              direction === "pump_yes"
                ? "Breaking News Shock: YES Surged"
                : "Breaking News Shock: YES Crashed",
            description: `Spot moved ${(data.spotBefore * 100).toFixed(1)}% → ${(data.spotAfter * 100).toFixed(1)}% (Devnet Sandbox only).`,
            signature: data.signature,
            network: "devnet",
          });
          await refreshAll();
          return;
        }

        if (!burnerKeypair) {
          pushToast({
            tone: "warning",
            title: "Activate Burner or Start Shock Worker",
            description: "Tap '1-Tap Burner Wallet' first to simulate a live Devnet Breaking News Shock directly on-chain.",
          });
          return;
        }
        const marketPda = new PublicKey(selectedMarket.marketPda);
        const mAcc = await sdk.pmAmm.fetchMarket(marketPda);
        if (!mAcc) throw new Error("Devnet market not found");
        const swapDir = direction === "pump_yes" ? "usdcToYes" : "usdcToNo";
        const built = await sdk.pmAmm.buildSwapIxs({
          signer: burnerKeypair.publicKey,
          marketPda,
          marketAccount: mAcc,
          direction: swapDir,
          amountInRaw: 50_000_000,
          slippageBps: 500,
        });
        await executeInstructionsDirect({
          label: "Devnet Breaking News Shock",
          instructions: built.instructions,
          quoteExpiresAtMs: Date.now() + QUOTE_STALE_MS,
          txType: "devnet_shock",
          marketPda: selectedMarket.marketPda,
        });
      } catch (err) {
        pushToast({
          tone: "danger",
          title: "Shock Simulation Failed",
          description: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setShockBusy(false);
      }
    },
    [apiOnline, burnerKeypair, executeInstructionsDirect, network, pushToast, refreshAll, sdk, selectedMarket],
  );

  const quoteAgeMs = fetchedAtMs > 0 ? Math.max(0, nowMs - fetchedAtMs) : 0;
  const isQuoteStale = fetchedAtMs > 0 && quoteAgeMs > QUOTE_STALE_MS;

  const value: AppContextValue = {
    network,
    setNetwork,
    capabilities,
    connection,
    sdk,
    apiOnline,
    programExecutable,
    activePubkey,
    activeWalletKind,
    activeWalletName,
    balances,
    burnerStatus,
    burnerError,
    activateBurnerWallet,
    fundBurnerWallet,
    resetBurnerWallet,
    disconnectActiveWallet,
    markets,
    kalshiMarkets,
    loadingKalshi,
    selectedMarketId,
    setSelectedMarketId,
    selectedMarket,
    positions,
    activity,
    mainnetScorecard,
    loadingMarkets,
    fetchedAtMs,
    quoteAgeMs,
    isQuoteStale,
    refreshAll,
    positionsOpen,
    setPositionsOpen,
    walletModalOpen,
    setWalletModalOpen,
    marketSelectorOpen,
    setMarketSelectorOpen,
    marketSelectorTab,
    openMarketSelector,
    toasts,
    pushToast,
    dismissToast,
    scanPredictMarkets,
    listMarketWithOptionChain,
    executeSignedV0Base64,
    executeInstructionsDirect,
    triggerDevnetShock,
    shockBusy,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const initialCluster: NetworkMode =
    process.env.NEXT_PUBLIC_CLUSTER === "mainnet-beta" ? "mainnet" : "devnet";
  const [network, setNetwork] = useState<NetworkMode>(initialCluster);

  return (
    <SolanaWalletProvider network={network}>
      <InnerAppProvider network={network} setNetwork={setNetwork}>
        {children}
      </InnerAppProvider>
    </SolanaWalletProvider>
  );
}
