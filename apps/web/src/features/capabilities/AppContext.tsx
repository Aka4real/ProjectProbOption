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
import type { WalletName } from "@solana/wallet-adapter-base";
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
import bs58 from "bs58";
import nacl from "tweetnacl";
import {
  computeAlpha,
  computeGaussianSkewMark,
  computeGreeks,
  computeLiquidationPrice,
  computeMaxLeverage,
  DEFAULT_CUTOFF_SECS,
  DEFAULT_RAMP_SECS,
  priceCall,
  pricePut,
} from "@prob-option/math";
import {
  BPS_DENOM,
  ceilMulDiv,
  decodeMarketQuestion,
  derivePerpLpMintPda,
  derivePerpMarketPda,
  derivePerpVaultPda,
  estimateExecutableIntrinsicUsdc,
  evaluateCryptoMarketSanity,
  floorMulDiv,
  inferResolutionMetadata,
  isSyntheticOrTestMarketQuestion,
  type LiveSpotPrices,
  marketState,
  PERP_FUNDING_SCALE,
  PERP_SIDE_LONG,
  PERP_SIDE_SHORT,
  PRICE_SCALE,
  ProbOptionClient,
  ProbPerpsClient,
  SIDE_CALL,
} from "@prob-option/sdk";
import {
  DEVNET_USDC_MINT_STR,
  MAINNET_MAX_NOTIONAL_USDC,
  MAINNET_USDC_MINT_STR,
  type NetworkMode,
  QUOTE_STALE_MS,
  resolveApiBaseUrl,
  resolveBrowserRpcUrl,
  resolveProbOptionProgramId,
  resolveProbPerpsProgramId,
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
  getBalances,
  loadBurnerIfExists,
  loadOrCreateBurner,
  requestDevnetTestFunds,
  resetBurner,
} from "../wallet/burner";
import { SolanaWalletProvider } from "../wallet/SolanaWalletProvider";
import { useAccount } from "../account/AccountContext";
import { getSavedWalletForNetwork, normalizeSolanaAddress } from "../../lib/auth/account";
import { truncatePubkey } from "../../lib/format";
import type {
  ActivityItem,
  AppCapabilities,
  DiscoveredPredictMarketItem,
  KalshiVenueMarketPreview,
  MainnetScorecardView,
  MarketView,
  PerpMarketView,
  PerpPositionView,
  PositionView,
  SeriesView,
  ToastMessage,
  TxLifecycleState,
} from "./types";

const BURNER_STORAGE_KEY = "prob-option-devnet-burner";
const NETWORK_STORAGE_KEY = "prob-option-network-mode";
type WalletPref = { kind: "adapter"; name: string } | { kind: "burner" };
const WALLET_PREF_KEY = "prob-option-wallet-pref";
function loadPref(network: NetworkMode): WalletPref | null {
  try {
    const all = JSON.parse(localStorage.getItem(WALLET_PREF_KEY) ?? "{}");
    return all?.[network] ?? null;
  } catch {
    return null;
  }
}
function savePref(network: NetworkMode, pref: WalletPref | null) {
  try {
    const all = JSON.parse(localStorage.getItem(WALLET_PREF_KEY) ?? "{}") ?? {};
    if (pref) all[network] = pref;
    else delete all[network];
    localStorage.setItem(WALLET_PREF_KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
}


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
  perpsSdk: ProbPerpsClient;
  apiOnline: boolean;
  programExecutable: boolean;
  perpProgramExecutable: boolean;

  // Active wallet (connected browser wallet, Devnet burner, or account-saved address)
  activePubkey: PublicKey | null;
  activeWalletKind: "none" | "adapter" | "burner" | "saved";
  activeWalletName: string | null;
  isNetworkWalletPaused: boolean;
  balances: Balances | null;
  burnerStatus: "idle" | "funding" | "ready" | "error";
  burnerError: string | null;
  activateBurnerWallet: () => Promise<void>;
  fundActiveWallet: () => Promise<void>;
  fundBurnerWallet: () => Promise<void>;
  resetBurnerWallet: () => void;
  disconnectActiveWallet: () => Promise<void>;
  markWalletConnectIntent: (adapterName: string) => void;
  saveNetworkWallet: (
    targetNetwork: NetworkMode,
    addressInput: string | null,
    adapterName?: string | null,
  ) => Promise<void>;
  resumeSavedWallet: (targetNetwork?: NetworkMode) => void;
  ensureSignerWallet: () => boolean;
  signAuthMessage: (message: string) => Promise<string>;
  setActiveRoomAttribution: (
    ctx: { roomId?: string | null; roomSlug?: string | null; referrerWallet?: string | null } | null,
  ) => void;

  // Live Market, Multi-Venue, Position, Event Perps & Proof Data
  markets: MarketView[];
  perpMarkets: PerpMarketView[];
  perpPositions: PerpPositionView[];
  kalshiMarkets: KalshiVenueMarketPreview[];
  spotPrices: LiveSpotPrices;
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

  // Resolution-Aware Event Perpetuals Actions (Companion prob_perps Program)
  deployPerpMarketWithLp: (params: {
    pmAmmMarketPda: string;
    yesMint: string;
    initialLpUsdc: number;
    onLifecycle?: (s: TxLifecycleState) => void;
  }) => Promise<string>;
  depositPerpLp: (params: {
    perpMarketPda: string;
    usdcAmount: number;
    onLifecycle?: (s: TxLifecycleState) => void;
  }) => Promise<string>;
  withdrawPerpLp: (params: {
    perpMarketPda: string;
    sharesAmount: number;
    onLifecycle?: (s: TxLifecycleState) => void;
  }) => Promise<string>;
  openPerpPosition: (params: {
    perpMarketPda: string;
    pmAmmMarketPda: string;
    side: "long" | "short";
    qtyContracts: number;
    marginUsdc: number;
    markPrice: number;
    onLifecycle?: (s: TxLifecycleState) => void;
  }) => Promise<string>;
  addPerpMargin: (params: {
    perpMarketPda: string;
    side: "long" | "short";
    amountUsdc: number;
    onLifecycle?: (s: TxLifecycleState) => void;
  }) => Promise<string>;
  closePerpPosition: (params: {
    perpMarketPda: string;
    pmAmmMarketPda: string;
    side: "long" | "short";
    qtyRaw: string;
    markPriceBps: number;
    onLifecycle?: (s: TxLifecycleState) => void;
  }) => Promise<string>;
  liquidateOrSettlePerp: (params: {
    perpMarketPda: string;
    pmAmmMarketPda: string;
    trader: string;
    side: "long" | "short";
    onLifecycle?: (s: TxLifecycleState) => void;
  }) => Promise<string>;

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
  const {
    user: accountUser,
    profile: accountProfile,
    loading: accountLoading,
    saveProfile,
  } = useAccount();

  const [burnerKeypair, setBurnerKeypair] = useState<Keypair | null>(null);
  const [burnerStatus, setBurnerStatus] = useState<"idle" | "funding" | "ready" | "error">("idle");
  const [burnerError, setBurnerError] = useState<string | null>(null);
  const [balances, setBalances] = useState<Balances | null>(null);
  const [pausedNetworks, setPausedNetworks] = useState<Record<NetworkMode, boolean>>({
    devnet: false,
    mainnet: false,
  });

  const userConnectIntentRef = useRef<{
    network: NetworkMode;
    kind: "adapter" | "burner";
    adapterName?: string;
    expiresAt: number;
  } | null>(null);
  const prevAccountUserIdRef = useRef<string | null>(null);

  const [apiOnline, setApiOnline] = useState(false);
  const [programExecutable, setProgramExecutable] = useState(true);
  const [perpProgramExecutable, setPerpProgramExecutable] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [maxNotionalUsdc, setMaxNotionalUsdc] = useState<number | null>(
    network === "mainnet" ? MAINNET_MAX_NOTIONAL_USDC : null,
  );

  const [markets, setMarkets] = useState<MarketView[]>([]);
  const [perpMarkets, setPerpMarkets] = useState<PerpMarketView[]>([]);
  const [perpPositions, setPerpPositions] = useState<PerpPositionView[]>([]);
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
  const liveDiscoverCacheRef = useRef<
    Partial<Record<NetworkMode, { expiresAtMs: number; pdas: string[] }>>
  >({});
  const [spotPrices, setSpotPrices] = useState<LiveSpotPrices>({});
  const spotPricesCacheRef = useRef<{ expiresAtMs: number; prices: LiveSpotPrices } | null>(null);

  const getLiveSpotPrices = useCallback(async (): Promise<LiveSpotPrices> => {
    const now = Date.now();
    if (spotPricesCacheRef.current && now < spotPricesCacheRef.current.expiresAtMs) {
      return spotPricesCacheRef.current.prices;
    }
    try {
      const res = await fetch("/api/spot-prices", {
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) {
        const json = (await res.json()) as { prices?: LiveSpotPrices };
        const prices = json.prices ?? {};
        if (Object.keys(prices).length > 0) {
          spotPricesCacheRef.current = { expiresAtMs: now + 30_000, prices };
          setSpotPrices(prices);
          return prices;
        }
      }
    } catch {
      // return last known or empty (never fabricate spot prices)
    }
    return spotPricesCacheRef.current?.prices ?? {};
  }, []);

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
        programId: new PublicKey(resolveProbOptionProgramId(network)),
      }),
    [connection, network, quoteMint],
  );
  const perpsSdk = useMemo(
    () =>
      new ProbPerpsClient({
        connection,
        quoteMint,
        programId: new PublicKey(resolveProbPerpsProgramId(network)),
      }),
    [connection, network, quoteMint],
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
        "event-perp",
      ],
      canUseYield: false, // Locked 9-instruction V3.1 core — no mock YieldVault
    }),
    [network, isPaused, maxNotionalUsdc],
  );

  const savedWalletForNetwork = useMemo(
    () =>
      accountUser && accountProfile
        ? getSavedWalletForNetwork(accountProfile, network)
        : { address: null, adapter: null },
    [accountProfile, accountUser, network],
  );
  const savedAddress = savedWalletForNetwork.address;
  const savedAdapter = savedWalletForNetwork.adapter;
  const isNetworkWalletPaused = pausedNetworks[network];

  const adapterPubStr =
    walletAdapter.connected && walletAdapter.publicKey
      ? walletAdapter.publicKey.toBase58()
      : null;
  const burnerPubStr =
    network === "devnet" && burnerKeypair ? burnerKeypair.publicKey.toBase58() : null;

  const activeUserIntent =
    userConnectIntentRef.current &&
    userConnectIntentRef.current.network === network &&
    userConnectIntentRef.current.expiresAt > Date.now()
      ? userConnectIntentRef.current
      : null;

  const adapterMatchesSaved =
    !savedAddress || !adapterPubStr || adapterPubStr === savedAddress || Boolean(activeUserIntent);
  const burnerMatchesSaved =
    !savedAddress || !burnerPubStr || burnerPubStr === savedAddress || Boolean(activeUserIntent);

  // Active wallet resolution (burner is STRICTLY Devnet-only and never auto-created silently)
  const activeWalletKind: "none" | "adapter" | "burner" | "saved" =
    walletAdapter.connected && adapterPubStr && adapterMatchesSaved
      ? "adapter"
      : network === "devnet" && burnerPubStr && burnerMatchesSaved
        ? "burner"
        : accountUser && savedAddress && !isNetworkWalletPaused
          ? "saved"
          : "none";

  const activePubkeyStr: string | null =
    activeWalletKind === "adapter"
      ? adapterPubStr
      : activeWalletKind === "burner"
        ? burnerPubStr
        : activeWalletKind === "saved"
          ? savedAddress
          : null;

  const activePubkey: PublicKey | null = useMemo(
    () => (activePubkeyStr ? new PublicKey(activePubkeyStr) : null),
    [activePubkeyStr],
  );

  const activeWalletName: string | null =
    activeWalletKind === "adapter"
      ? walletAdapter.wallet?.adapter.name ?? "Wallet"
      : activeWalletKind === "burner"
        ? "Practice Wallet"
        : activeWalletKind === "saved"
          ? savedAdapter === "burner"
            ? "Saved Practice Wallet"
            : savedAdapter
              ? `Saved (${savedAdapter})`
              : "Saved Address"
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

  // Stream live regulated Kalshi markets and refresh every 60s (visibility-aware)
  useEffect(() => {
    let active = true;
    const loadKalshi = (initial: boolean) => {
      if (initial) setLoadingKalshi(true);
      fetch("/api/venues/kalshi", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (active && Array.isArray(j?.markets)) {
            setKalshiMarkets(j.markets);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active && initial) setLoadingKalshi(false);
        });
    };
    loadKalshi(true);
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      loadKalshi(false);
    }, 60_000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  const refreshInFlightRef = useRef(false);
  const fetchEpochRef = useRef(0);
  const networkSnapshotRef = useRef<
    Partial<
      Record<
        NetworkMode,
        { markets: MarketView[]; perpMarkets: PerpMarketView[]; fetchedAtMs: number }
      >
    >
  >({});

  // Invalidate quotes, supersede in-flight fetches, and disable burner immediately on network change
  useEffect(() => {
    fetchEpochRef.current += 1;
    refreshInFlightRef.current = false;
    const snap = networkSnapshotRef.current[network];
    if (snap && Date.now() - snap.fetchedAtMs < 120_000) {
      setMarkets(snap.markets);
      setPerpMarkets(snap.perpMarkets);
      setFetchedAtMs(snap.fetchedAtMs);
    } else {
      setFetchedAtMs(0);
      setMarkets([]);
      setPerpMarkets([]);
    }
    setPerpPositions([]);
    setPositions([]);
    setBalances(null);
    setBurnerError(null);
    predictScanCacheRef.current = null;
    if (network === "mainnet") {
      setBurnerKeypair(null);
      setBurnerStatus("idle");
      setMaxNotionalUsdc(MAINNET_MAX_NOTIONAL_USDC);
    } else {
      setMaxNotionalUsdc(null);
    }
  }, [network]);

  // Remember the wallet chosen per network so switching mainnet/devnet or devices never re-prompts.
  const walletPrefPendingRef = useRef<string | null>(null);
  const {
    select: selectWallet,
    connected: adapterConnected,
    wallet: adapterWallet,
    disconnect: disconnectAdapter,
  } = walletAdapter;
  const adapterName = adapterWallet?.adapter.name ?? null;

  // Reset local wallet state when an account explicitly signs out (so next account doesn't inherit it)
  useEffect(() => {
    const nextUserId = accountUser?.id ?? null;
    const prevUserId = prevAccountUserIdRef.current;
    if (nextUserId !== prevUserId) {
      setPausedNetworks({ devnet: false, mainnet: false });
      userConnectIntentRef.current = null;
      if (prevUserId !== null && nextUserId === null) {
        try {
          localStorage.removeItem(WALLET_PREF_KEY);
        } catch {
          /* ignore */
        }
        if (adapterConnected) {
          void disconnectAdapter().catch(() => {});
        }
        setBurnerKeypair(null);
        setBurnerStatus("idle");
        setBalances(null);
      }
      prevAccountUserIdRef.current = nextUserId;
    }
  }, [accountUser?.id, adapterConnected, disconnectAdapter]);

  // Restore saved wallet on mount, network change, or account profile load
  useEffect(() => {
    if (accountLoading) return;
    if (accountUser && !accountProfile) return;
    walletPrefPendingRef.current = null;

    if (accountUser && accountProfile) {
      if (isNetworkWalletPaused) return;
      if (savedAdapter === "burner" && network === "devnet") {
        const existing = loadBurnerIfExists(BURNER_STORAGE_KEY);
        if (existing && (!savedAddress || existing.publicKey.toBase58() === savedAddress)) {
          setBurnerKeypair((cur) => cur ?? existing);
          setBurnerStatus("ready");
        }
        return;
      }
      if (savedAdapter && savedAdapter !== "burner") {
        if (adapterName !== savedAdapter || !adapterConnected) {
          walletPrefPendingRef.current = savedAdapter;
          if (adapterName !== savedAdapter) selectWallet(savedAdapter as WalletName);
        }
        return;
      }
      if (savedAddress && network === "devnet") {
        const existing = loadBurnerIfExists(BURNER_STORAGE_KEY);
        if (existing && existing.publicKey.toBase58() === savedAddress) {
          setBurnerKeypair((cur) => cur ?? existing);
          setBurnerStatus("ready");
        }
      }
      return;
    }

    // Guest (not signed in): restore per-network localStorage preference
    const pref = loadPref(network);
    if (!pref) return;
    if (pref.kind === "adapter") {
      if (adapterName !== pref.name || !adapterConnected) {
        walletPrefPendingRef.current = pref.name;
        if (adapterName !== pref.name) selectWallet(pref.name as WalletName);
      }
    } else if (pref.kind === "burner" && network === "devnet" && !adapterConnected) {
      const existing = loadBurnerIfExists(BURNER_STORAGE_KEY);
      if (existing) {
        setBurnerKeypair((cur) => cur ?? existing);
        setBurnerStatus("ready");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    network,
    accountLoading,
    accountUser?.id,
    accountProfile?.mainnetWallet,
    accountProfile?.mainnetWalletAdapter,
    accountProfile?.testnetWallet,
    accountProfile?.testnetWalletAdapter,
    isNetworkWalletPaused,
  ]);

  // Persist user-initiated adapter connections both locally and to Supabase profile across devices
  useEffect(() => {
    if (accountLoading) return;
    const intent = userConnectIntentRef.current;
    const hasIntent =
      Boolean(intent) &&
      intent!.network === network &&
      intent!.expiresAt > Date.now();

    if (hasIntent && intent!.kind === "adapter" && adapterConnected && adapterPubStr && adapterName) {
      if (intent!.adapterName && intent!.adapterName !== adapterName) return;
      walletPrefPendingRef.current = null;
      savePref(network, { kind: "adapter", name: adapterName });
      if (accountUser && accountProfile) {
        if (savedAddress !== adapterPubStr || savedAdapter !== adapterName) {
          const patch =
            network === "mainnet"
              ? { mainnetWallet: adapterPubStr, mainnetWalletAdapter: adapterName }
              : { testnetWallet: adapterPubStr, testnetWalletAdapter: adapterName };
          void saveProfile(patch)
            .catch(() => {})
            .finally(() => {
              if (userConnectIntentRef.current === intent) {
                userConnectIntentRef.current = null;
              }
            });
          return;
        }
      }
      userConnectIntentRef.current = null;
      return;
    }

    if (!accountUser) {
      if (adapterConnected && adapterName) {
        if (walletPrefPendingRef.current && walletPrefPendingRef.current !== adapterName) return;
        walletPrefPendingRef.current = null;
        savePref(network, { kind: "adapter", name: adapterName });
      } else if (!adapterConnected && network === "devnet" && burnerKeypair) {
        savePref(network, { kind: "burner" });
      }
    }
  }, [
    accountLoading,
    accountProfile,
    accountUser,
    adapterConnected,
    adapterName,
    adapterPubStr,
    burnerKeypair,
    network,
    saveProfile,
    savedAdapter,
    savedAddress,
  ]);

  const refreshBalances = useCallback(async () => {
    if (!activePubkey) {
      setBalances(null);
      return;
    }
    try {
      const live = await getBalances(connection, activePubkey, quoteMint);
      setBalances(live);
    } catch {
      // Preserve last confirmed balance on transient RPC rate-limits instead of flashing $0.00
    }
  }, [activePubkey, connection, quoteMint]);

  useEffect(() => {
    setBurnerError(null);
    void refreshBalances();
  }, [activePubkeyStr, refreshBalances]);

  /**
   * Fast Dynamic On-Chain Auto-Discovery Loader (Devnet & Mainnet):
   * 1. Reads ProtocolConfig + ALL deployed OptionSeries on-chain (`sdk.fetchAllSeries()`).
   * 2. Dynamically discovers EVERY live `$PREDICT` market that has active ProbOption OptionSeries
   *    AND the top unexpired, liquid `$PREDICT` markets on-chain (cached 60s), merging curated
   *    metadata and user-listed PDAs.
   * 3. Batches `$PREDICT` market reads + chunked SPL vault/position reads (<400ms).
   */
  const fetchOnChainFallback = useCallback(
    async (reqEpoch?: number) => {
      const epoch = reqEpoch ?? fetchEpochRef.current;
      const isStaleEpoch = () => fetchEpochRef.current !== epoch;
      const clusterLabel = network === "mainnet" ? "mainnet-beta" : "devnet";
      const curatedSeeds =
        network === "mainnet" ? CURATED_MAINNET_MARKETS_META : CURATED_DEVNET_MARKETS_META;
      const customListed = loadCustomListedMarkets(network);

      const [progInfo, cfg, allSeries, spotPrices] = await Promise.all([
        connection.getAccountInfo(sdk.programId, "confirmed").catch(() => null),
        sdk.fetchProtocolConfig().catch(() => null),
        sdk.fetchAllSeries().catch(() => []),
        getLiveSpotPrices(),
      ]);
      if (isStaleEpoch()) return;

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

    // Collect every unique live $PREDICT market PDA for batched reads:
    // live verified discovery + custom listed + existing on-chain OptionSeries (needed for position exits)
    const uniqueMarketPdas: string[] = [];
    const seen = new Set<string>();
    const pushUnique = (pdaStr: string) => {
      if (!seen.has(pdaStr)) {
        seen.add(pdaStr);
        uniqueMarketPdas.push(pdaStr);
      }
    };

    // Dynamically auto-discover live, actively-traded, spot-calibrated $PREDICT markets on Devnet & Mainnet
    const nowDiscover = Date.now();
    let discoveredPdas: string[] = [];
    const cachedDiscover = liveDiscoverCacheRef.current[network];
    if (cachedDiscover && cachedDiscover.expiresAtMs > nowDiscover) {
      discoveredPdas = cachedDiscover.pdas;
    } else {
      const liveActive = await sdk.pmAmm
        .fetchActiveMarketsSummary({
          minSecondsLeft: 3_600,
          maxStaleAccrualSecs: network === "devnet" ? 12 * 3_600 : undefined,
          minLiquidityUsdc: network === "devnet" ? 300 : 0.01,
          limit: network === "devnet" ? 20 : 25,
          excludeSyntheticFeeds: true,
          spotPrices,
          excludeUncalibratedAuthorities: true,
        })
        .catch(() => []);
      if (isStaleEpoch()) return;
      discoveredPdas = liveActive.map((m) => m.marketPda.toBase58());
      if (discoveredPdas.length > 0) {
        liveDiscoverCacheRef.current[network] = {
          expiresAtMs: nowDiscover + 60_000,
          pdas: discoveredPdas,
        };
      }
    }

    const discoveredSet = new Set(discoveredPdas);
    for (const pda of discoveredPdas) pushUnique(pda);
    for (const c of curatedSeeds) pushUnique(c.marketPda);
    for (const u of customListed) pushUnique(u.marketPda);
    for (const s of allSeries) pushUnique(s.pmAmmMarket.toBase58());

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

      // Skip missing, expired, or already-resolved markets from the active trading feed
      if (!mAcc) return;
      const st = marketState(mAcc, nowSec);
      if (st.expired || st.resolved || st.lEff <= 0) return;

      const onChainQuestion = decodeMarketQuestion(mAcc.name);
      const question =
        curated?.question ||
        custom?.question ||
        onChainQuestion ||
        `Market ${marketPdaStr.slice(0, 8)}…`;

      const lastTradeTs = mAcc.lastAccrualTs.toNumber();
      const lastTradeAgeSecs = Math.max(0, nowSec - lastTradeTs);
      const spotSanity = evaluateCryptoMarketSanity(question, st.price, st.secondsLeft, spotPrices);

      // Strict live-odds gate: reject stale Devnet play pools, bot noise, and spot-mispriced markets
      // (even if legacy on-chain OptionSeries still reference them; existing user holdings are
      // scanned separately below so exits/exercises always remain open).
      if (!discoveredSet.has(marketPdaStr)) {
        if (!custom && isSyntheticOrTestMarketQuestion(question)) return;
        if (spotSanity.checked && !spotSanity.ok) return;
        if (network === "devnet" && !custom) {
          if (lastTradeAgeSecs > 12 * 3_600) return;
          if (st.lEff < 300_000_000) return;
        }
      } else if (spotSanity.checked && !spotSanity.ok) {
        return;
      }

      const authorityStr =
        curated?.resolutionAuthority ||
        mAcc.authority.toBase58() ||
        "Market Creator";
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
        marketId: mAcc.marketId.bitLength() <= 53 ? mAcc.marketId.toNumber() : undefined,
        question,
        category: custom?.category ?? curated?.category ?? inferred.category,
        resolutionAuthority: curated?.resolutionAuthority ?? inferred.resolutionAuthority,
        resolutionAuthorityLabel:
          curated?.resolutionAuthorityLabel ?? inferred.resolutionAuthorityLabel,
        resolutionSource: curated?.resolutionSource ?? inferred.resolutionSource,
        resolutionDisclosure: curated?.resolutionDisclosure ?? inferred.resolutionDisclosure,
        yesMint: mAcc.yesMint.toBase58(),
        noMint: mAcc.noMint.toBase58(),
        spotYes: st.price,
        spotNo: 1 - st.price,
        lEff: st.lEff,
        lastTradeTs,
        spotReference:
          spotSanity.checked &&
          spotSanity.ok &&
          spotSanity.asset &&
          spotSanity.spotUsd != null &&
          spotSanity.strikeUsd != null &&
          spotSanity.referenceProb != null
            ? {
                asset: spotSanity.asset,
                spotUsd: spotSanity.spotUsd,
                strikeUsd: spotSanity.strikeUsd,
                referenceProb: spotSanity.referenceProb,
              }
            : null,
        secondsLeft: st.secondsLeft,
        expired: st.expired,
        resolved: st.resolved,
        winner: st.winner,
        series: seriesViews,
      });
    });

    // Prioritize verified markets with live OptionSeries & asks, then sort by real liquidity
    builtMarkets.sort((a, b) => {
      const aLiveAsks = a.series.some((s) => s.asks.length > 0) ? 2 : a.series.length > 0 ? 1 : 0;
      const bLiveAsks = b.series.some((s) => s.asks.length > 0) ? 2 : b.series.length > 0 ? 1 : 0;
      if (bLiveAsks !== aLiveAsks) return bLiveAsks - aLiveAsks;
      return (b.lEff ?? 0) - (a.lEff ?? 0);
    });

    const allRpcReadsFailed =
      uniqueMarketPdas.length > 0 &&
      builtMarkets.length === 0 &&
      allSeries.length === 0 &&
      marketAccounts.every((m) => m == null);

    if (isStaleEpoch()) return;

    const loadPerpViews = async (sourceMarkets: MarketView[]) => {
      const nowSecPerp = Math.floor(Date.now() / 1000);
      const perpProgInfo = await connection
        .getAccountInfo(perpsSdk.programId, "confirmed")
        .catch(() => null);
      if (isStaleEpoch()) return;
      const perpExec = Boolean(perpProgInfo?.executable);
      setPerpProgramExecutable(perpExec);

      const deployedAccs = perpExec ? await perpsSdk.fetchAllPerpMarkets().catch(() => []) : [];
      const userPerpAccs =
        perpExec && activePubkey
          ? await perpsSdk.fetchAllPositions(activePubkey).catch(() => [])
          : [];
      if (isStaleEpoch()) return;

      // Chunked SPL reads for deployed perp vaults + active wallet pLP share balances
      const perpSplKeys: PublicKey[] = [];
      for (const p of deployedAccs) perpSplKeys.push(p.usdcVault);
      const lpAtaOffset = perpSplKeys.length;
      if (activePubkey) {
        for (const p of deployedAccs) {
          perpSplKeys.push(
            getAssociatedTokenAddressSync(p.lpMint, activePubkey, true, TOKEN_PROGRAM_ID),
          );
        }
      }
      const perpSplInfos =
        perpSplKeys.length > 0 ? await getMultipleAccountsChunked(connection, perpSplKeys, 90) : [];
      if (isStaleEpoch()) return;
      const decodePerpSpl = (idx: number): bigint => {
        const info = perpSplInfos[idx];
        if (!info || info.data.length < AccountLayout.span) return 0n;
        try {
          return AccountLayout.decode(info.data).amount;
        } catch {
          return 0n;
        }
      };

      const marketViewByPda = new Map(sourceMarkets.map((m) => [m.marketPda, m]));
      const deployedByPmPda = new Map<string, { acc: (typeof deployedAccs)[number]; idx: number }>();
      deployedAccs.forEach((acc, idx) => deployedByPmPda.set(acc.pmAmmMarket.toBase58(), { acc, idx }));

      const builtPerps: PerpMarketView[] = [];
      const seenPmPdas = new Set<string>();

      // 1. Deployed on-chain Event Perp markets first (real vault balances, OI, LP equity, solvency)
      for (let i = 0; i < deployedAccs.length; i++) {
        const p = deployedAccs[i]!;
        const pmPdaStr = p.pmAmmMarket.toBase58();
        seenPmPdas.add(pmPdaStr);
        const mv = marketViewByPda.get(pmPdaStr);
        const vaultBal = decodePerpSpl(i);
        const userShares = activePubkey ? decodePerpSpl(lpAtaOffset + i) : 0n;
        const indexPrice = mv?.spotYes ?? p.indexPriceBps / 10_000;
        const secsToCutoff = Math.max(0, p.resolutionCutoffTs - nowSecPerp);
        const lev = computeMaxLeverage(
          indexPrice,
          secsToCutoff,
          p.rampSecs,
          p.baseMaxLeverageBps / 10_000,
        );
        const skew = computeGaussianSkewMark(
          indexPrice,
          Number(p.longOi - p.shortOi) / 1_000_000,
          Math.max(10, (Number(p.lpEquityUsdc) / 1_000_000) * 2),
          {
            kappaZ: p.skewKZScaled / 1_000_000,
            fundingKBpsHr: p.fundingKBpsHr,
            maxFundingBpsHr: p.maxFundingBpsHr,
          },
        );
        const expectedVault = p.sumLongMargin + p.sumShortMargin + p.lpEquityUsdc;
        const requiredReserve =
          p.sumLongMaxProfit + p.sumShortMaxProfit + p.accruedFundingReserveUsdc;
        const freeLp = p.lpEquityUsdc > requiredReserve ? p.lpEquityUsdc - requiredReserve : 0n;
        const utilizationPct =
          p.lpEquityUsdc > 0n
            ? Math.min(100, Number((requiredReserve * 10_000n) / p.lpEquityUsdc) / 100)
            : 0;

        builtPerps.push({
          perpMarketPda: p.address.toBase58(),
          pmAmmMarketPda: pmPdaStr,
          question: mv?.question ?? `Event Perp ${pmPdaStr.slice(0, 8)}…`,
          category: mv?.category ?? "Crypto",
          yesMint: p.yesMint.toBase58(),
          quoteMint: p.quoteMint.toBase58(),
          usdcVault: p.usdcVault.toBase58(),
          lpMint: p.lpMint.toBase58(),
          eventExpiryTs: p.eventExpiryTs,
          resolutionCutoffTs: p.resolutionCutoffTs,
          rampSecs: p.rampSecs,
          secsToCutoff,
          inCutoffWindow: lev.inCutoffWindow,
          isCutoffSettled: p.isCutoffSettled,
          settledFinalBps: p.isCutoffSettled ? p.settledFinalBps : null,
          indexPrice,
          markPrice: p.isCutoffSettled ? p.settledFinalBps / 10_000 : skew.markPrice,
          indexZ: skew.indexZ,
          hourlyFundingBps: skew.hourlyFundingBps,
          maxLeverage: lev.maxLeverage,
          baseMaxLeverage: p.baseMaxLeverageBps / 10_000,
          longOiRaw: p.longOi.toString(),
          shortOiRaw: p.shortOi.toString(),
          sumLongMarginRaw: p.sumLongMargin.toString(),
          sumShortMarginRaw: p.sumShortMargin.toString(),
          sumLongMaxProfitRaw: p.sumLongMaxProfit.toString(),
          sumShortMaxProfitRaw: p.sumShortMaxProfit.toString(),
          lpEquityUsdcRaw: p.lpEquityUsdc.toString(),
          totalLpSharesRaw: p.totalLpShares.toString(),
          cumulativeFeesToLpRaw: p.cumulativeFeesToLp.toString(),
          accruedFundingReserveRaw: p.accruedFundingReserveUsdc.toString(),
          userLpSharesRaw: userShares.toString(),
          solvency: {
            allSolvent: vaultBal >= expectedVault && p.lpEquityUsdc >= requiredReserve,
            vaultBalanceRaw: vaultBal.toString(),
            expectedVaultBalanceRaw: expectedVault.toString(),
            vaultConserved: vaultBal >= expectedVault,
            lpEquityRaw: p.lpEquityUsdc.toString(),
            requiredReserveRaw: requiredReserve.toString(),
            reserveSolvent: p.lpEquityUsdc >= requiredReserve,
            freeLpUsdcRaw: freeLp.toString(),
            utilizationPct,
          },
          deployedOnChain: true,
        });
      }

      // 2. Live $PREDICT markets without a deployed PerpMarket yet (exact PDAs + live oracle/envelope)
      for (const m of sourceMarkets) {
        if (seenPmPdas.has(m.marketPda) || !m.yesMint || m.spotYes == null || m.expired || m.resolved) {
          continue;
        }
        const pmKey = new PublicKey(m.marketPda);
        const [perpPda] = derivePerpMarketPda(pmKey, perpsSdk.programId);
        const [vaultPda] = derivePerpVaultPda(perpPda, perpsSdk.programId);
        const [lpMintPda] = derivePerpLpMintPda(perpPda, perpsSdk.programId);

        const eventExpiryTs = nowSecPerp + Math.max(0, m.secondsLeft);
        const resolutionCutoffTs = Math.max(nowSecPerp, eventExpiryTs - DEFAULT_CUTOFF_SECS);
        const secsToCutoff = Math.max(0, resolutionCutoffTs - nowSecPerp);
        const indexPrice = m.spotYes;
        const lev = computeMaxLeverage(indexPrice, secsToCutoff, DEFAULT_RAMP_SECS, 5.0);
        const skew = computeGaussianSkewMark(indexPrice, 0, 100);

        builtPerps.push({
          perpMarketPda: perpPda.toBase58(),
          pmAmmMarketPda: m.marketPda,
          question: m.question,
          category: m.category,
          yesMint: m.yesMint,
          quoteMint: quoteMint.toBase58(),
          usdcVault: vaultPda.toBase58(),
          lpMint: lpMintPda.toBase58(),
          eventExpiryTs,
          resolutionCutoffTs,
          rampSecs: DEFAULT_RAMP_SECS,
          secsToCutoff,
          inCutoffWindow: lev.inCutoffWindow,
          isCutoffSettled: false,
          settledFinalBps: null,
          indexPrice,
          markPrice: skew.markPrice,
          indexZ: skew.indexZ,
          hourlyFundingBps: skew.hourlyFundingBps,
          maxLeverage: lev.maxLeverage,
          baseMaxLeverage: 5.0,
          longOiRaw: "0",
          shortOiRaw: "0",
          sumLongMarginRaw: "0",
          sumShortMarginRaw: "0",
          sumLongMaxProfitRaw: "0",
          sumShortMaxProfitRaw: "0",
          lpEquityUsdcRaw: "0",
          totalLpSharesRaw: "0",
          cumulativeFeesToLpRaw: "0",
          accruedFundingReserveRaw: "0",
          userLpSharesRaw: "0",
          solvency: {
            allSolvent: true,
            vaultBalanceRaw: "0",
            expectedVaultBalanceRaw: "0",
            vaultConserved: true,
            lpEquityRaw: "0",
            requiredReserveRaw: "0",
            reserveSolvent: true,
            freeLpUsdcRaw: "0",
            utilizationPct: 0,
          },
          deployedOnChain: false,
        });
      }

      if (isStaleEpoch()) return;
      setPerpMarkets(builtPerps);
      networkSnapshotRef.current[network] = {
        markets: sourceMarkets,
        perpMarkets: builtPerps,
        fetchedAtMs: completedAtMs,
      };

      if (activePubkey) {
        const deployedByPerpPda = new Map(deployedAccs.map((d) => [d.address.toBase58(), d]));
        const builtPos: PerpPositionView[] = userPerpAccs.map((pos) => {
          const mkt = deployedByPerpPda.get(pos.perpMarket.toBase58());
          const pmPdaStr = mkt?.pmAmmMarket.toBase58() ?? "";
          const mv = marketViewByPda.get(pmPdaStr);
          const isLong = pos.side === PERP_SIDE_LONG;
          const markBps = mkt
            ? mkt.isCutoffSettled
              ? mkt.settledFinalBps
              : mkt.markPriceBps
            : pos.entryPriceBps;
          const diffBps = isLong
            ? BigInt(markBps - pos.entryPriceBps)
            : BigInt(pos.entryPriceBps - markBps);
          const unrealizedPnl = (pos.qty * diffBps) / 10_000n;
          const cumF = mkt
            ? isLong
              ? mkt.cumFundingLong
              : mkt.cumFundingShort
            : pos.entryCumFunding;
          const fundingOwed =
            (pos.qty * (cumF - pos.entryCumFunding)) / (PERP_FUNDING_SCALE * PRICE_SCALE);
          const netEquity = pos.marginUsdc + unrealizedPnl - fundingOwed;
          const unitCostBps = isLong ? pos.entryPriceBps : 10_000 - pos.entryPriceBps;
          const cost1x = (pos.qty * BigInt(unitCostBps)) / 10_000n;
          const leverage = pos.marginUsdc > 0n ? Number((cost1x * 100n) / pos.marginUsdc) / 100 : 1;
          const liqPrice = computeLiquidationPrice(
            isLong ? "long" : "short",
            pos.entryPriceBps / 10_000,
            Math.max(1, leverage),
          );
          const maint = (cost1x * 500n) / 10_000n;

          return {
            positionPda: pos.address.toBase58(),
            perpMarketPda: pos.perpMarket.toBase58(),
            pmAmmMarketPda: pmPdaStr,
            question: mv?.question ?? `Event Perp ${pmPdaStr.slice(0, 8)}…`,
            side: isLong ? "long" : "short",
            qtyRaw: pos.qty.toString(),
            marginUsdcRaw: pos.marginUsdc.toString(),
            entryPriceBps: pos.entryPriceBps,
            markPriceBps: markBps,
            maxProfitUsdcRaw: pos.maxProfitUsdc.toString(),
            unrealizedPnlUsdcRaw: unrealizedPnl.toString(),
            fundingOwedUsdcRaw: fundingOwed.toString(),
            netEquityUsdcRaw: netEquity.toString(),
            liquidationPrice: liqPrice,
            leverage: Math.max(1, leverage),
            liquidatable: netEquity <= maint,
            cutoffSettleable: Boolean(
              mkt && (mkt.isCutoffSettled || nowSecPerp >= mkt.resolutionCutoffTs),
            ),
            openedTs: pos.openedTs,
          };
        });
        setPerpPositions(builtPos);
      } else {
        setPerpPositions([]);
      }
    };

    if (!allRpcReadsFailed) {
      setMarkets(builtMarkets);
      setFetchedAtMs(completedAtMs);
      networkSnapshotRef.current[network] = {
        markets: builtMarkets,
        perpMarkets: networkSnapshotRef.current[network]?.perpMarkets ?? [],
        fetchedAtMs: completedAtMs,
      };
      await loadPerpViews(builtMarkets).catch(() => {});
    } else {
      // Preserve previously loaded markets on transient RPC 429 rate-limits so UI never flashes empty,
      // while leaving fetchedAtMs untouched so quoteAgeMs honestly reflects staleness.
      setMarkets((prev) => (prev.length > 0 ? prev : builtMarkets));
    }

    if (isStaleEpoch()) return;

    if (activePubkey) {
      const openPos: PositionView[] = [];
      for (let sIdx = 0; sIdx < allSeries.length; sIdx++) {
        const s = allSeries[sIdx]!;
        const amount = decodeSplAmount(posAtaOffset + sIdx);
        if (amount === 0n) continue;

        const mPdaStr = s.pmAmmMarket.toBase58();
        const mAcc = marketAccountByPda.get(mPdaStr) ?? null;
        const isCall = s.side === SIDE_CALL;
        const stM = mAcc ? marketState(mAcc, nowSec) : null;

        let bvnFairUsdc = 0;
        let tpBidUsdc = 0;
        if (mAcc && stM && !stM.resolved && !stM.expired && nowSec < s.optionExpiryTs) {
          const alpha = computeAlpha(nowSec, s.optionExpiryTs, s.eventExpiryTs);
          const p0 = Math.min(0.9999, Math.max(0.0001, stM.price));
          const k = s.strikeBps / 10_000;
          bvnFairUsdc = isCall ? priceCall(p0, k, alpha) : pricePut(p0, k, alpha);
          tpBidUsdc = Math.max(0, bvnFairUsdc * 0.97);
        }

        const bvnPerUnit = BigInt(Math.round(bvnFairUsdc * 1_000_000));
        const tpPerUnit = BigInt(Math.round(tpBidUsdc * 1_000_000));
        const bvnVal = floorMulDiv(amount, bvnPerUnit, PRICE_SCALE);
        const tpVal = floorMulDiv(amount, tpPerUnit, PRICE_SCALE);
        let execIntr = 0n;
        let feeRaw = 0n;
        if (mAcc && nowSec < s.optionExpiryTs) {
          const intr = estimateExecutableIntrinsicUsdc(
            mAcc,
            s.side,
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
          seriesPda: s.address.toBase58(),
          marketPda: mPdaStr,
          positionMint: s.positionMint.toBase58(),
          side: isCall ? "call" : "put",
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
      setPositions(openPos);
      setActivity(localActivityRef.current);
    }
    },
    [activePubkey, connection, getLiveSpotPrices, network, perpsSdk, quoteMint, sdk],
  );

  const refreshAll = useCallback(async () => {
    const reqEpoch = fetchEpochRef.current;
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    const apiBase = resolveApiBaseUrl();
    if (!apiBase) {
      setApiOnline(false);
      try {
        await Promise.all([
          fetchOnChainFallback(reqEpoch),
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
        if (fetchEpochRef.current === reqEpoch) {
          refreshInFlightRef.current = false;
          setLoadingMarkets(false);
          await refreshBalances();
        }
      }
      return;
    }

    try {
      const healthRes = await fetch(`${apiBase}/api/health`, {
        signal: AbortSignal.timeout(4000),
      });
      if (fetchEpochRef.current !== reqEpoch) return;
      if (!healthRes.ok) throw new Error("API unhealthy");
      const healthJson = await healthRes.json();
      const apiMatchesCluster =
        (network === "mainnet" && healthJson.cluster === "mainnet-beta") ||
        (network === "devnet" && healthJson.cluster === "devnet");

      if (!apiMatchesCluster) {
        setApiOnline(false);
        await fetchOnChainFallback(reqEpoch);
      } else {
        setApiOnline(true);
        setProgramExecutable(true);
        setIsPaused(Boolean(healthJson.capabilities?.isPaused));
        setMaxNotionalUsdc(healthJson.capabilities?.maxNotionalUsdc ?? null);

        const [mktsRes, metRes, posRes, perpMktsRes, perpPosRes] = await Promise.all([
          fetch(`${apiBase}/api/markets`),
          fetch(`${apiBase}/api/metrics`),
          activePubkey ? fetch(`${apiBase}/api/positions/${activePubkey.toBase58()}`) : null,
          fetch(`${apiBase}/api/perps/markets`).catch(() => null),
          activePubkey
            ? fetch(`${apiBase}/api/perps/positions/${activePubkey.toBase58()}`).catch(() => null)
            : null,
        ]);
        if (fetchEpochRef.current !== reqEpoch) return;

        let loadedMarkets: MarketView[] = [];
        if (mktsRes.ok) {
          const mktsJson = await mktsRes.json();
          loadedMarkets = mktsJson.markets ?? [];
          setMarkets(loadedMarkets);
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

        const apiPerps: PerpMarketView[] =
          perpMktsRes && perpMktsRes.ok ? ((await perpMktsRes.json()).markets ?? []) : [];
        if (fetchEpochRef.current !== reqEpoch) return;
        const deployedPmSet = new Set(apiPerps.map((p) => p.pmAmmMarketPda));
        const nowSecApi = Math.floor(Date.now() / 1000);
        const mergedPerps: PerpMarketView[] = [...apiPerps];
        for (const m of loadedMarkets) {
          if (deployedPmSet.has(m.marketPda) || !m.yesMint || m.spotYes == null || m.expired || m.resolved) {
            continue;
          }
          const pmKey = new PublicKey(m.marketPda);
          const [perpPda] = derivePerpMarketPda(pmKey, perpsSdk.programId);
          const [vaultPda] = derivePerpVaultPda(perpPda, perpsSdk.programId);
          const [lpMintPda] = derivePerpLpMintPda(perpPda, perpsSdk.programId);
          const eventExpiryTs = nowSecApi + Math.max(0, m.secondsLeft);
          const resolutionCutoffTs = Math.max(nowSecApi, eventExpiryTs - DEFAULT_CUTOFF_SECS);
          const secsToCutoff = Math.max(0, resolutionCutoffTs - nowSecApi);
          const indexPrice = m.spotYes;
          const lev = computeMaxLeverage(indexPrice, secsToCutoff, DEFAULT_RAMP_SECS, 5.0);
          const skew = computeGaussianSkewMark(indexPrice, 0, 100);
          mergedPerps.push({
            perpMarketPda: perpPda.toBase58(),
            pmAmmMarketPda: m.marketPda,
            question: m.question,
            category: m.category,
            yesMint: m.yesMint,
            quoteMint: quoteMint.toBase58(),
            usdcVault: vaultPda.toBase58(),
            lpMint: lpMintPda.toBase58(),
            eventExpiryTs,
            resolutionCutoffTs,
            rampSecs: DEFAULT_RAMP_SECS,
            secsToCutoff,
            inCutoffWindow: lev.inCutoffWindow,
            isCutoffSettled: false,
            settledFinalBps: null,
            indexPrice,
            markPrice: skew.markPrice,
            indexZ: skew.indexZ,
            hourlyFundingBps: skew.hourlyFundingBps,
            maxLeverage: lev.maxLeverage,
            baseMaxLeverage: 5.0,
            longOiRaw: "0",
            shortOiRaw: "0",
            sumLongMarginRaw: "0",
            sumShortMarginRaw: "0",
            sumLongMaxProfitRaw: "0",
            sumShortMaxProfitRaw: "0",
            lpEquityUsdcRaw: "0",
            totalLpSharesRaw: "0",
            cumulativeFeesToLpRaw: "0",
            accruedFundingReserveRaw: "0",
            userLpSharesRaw: "0",
            solvency: {
              allSolvent: true,
              vaultBalanceRaw: "0",
              expectedVaultBalanceRaw: "0",
              vaultConserved: true,
              lpEquityRaw: "0",
              requiredReserveRaw: "0",
              reserveSolvent: true,
              freeLpUsdcRaw: "0",
              utilizationPct: 0,
            },
            deployedOnChain: false,
          });
        }
        setPerpMarkets(mergedPerps);
        setPerpProgramExecutable(apiPerps.length > 0);
        if (perpPosRes && perpPosRes.ok) {
          const ppJson = await perpPosRes.json();
          setPerpPositions(ppJson.positions ?? []);
        }
      }
    } catch {
      if (fetchEpochRef.current === reqEpoch) {
        setApiOnline(false);
        await fetchOnChainFallback(reqEpoch).catch(() => {});
      }
    } finally {
      if (fetchEpochRef.current === reqEpoch) {
        refreshInFlightRef.current = false;
        setLoadingMarkets(false);
        await refreshBalances();
      }
    }
  }, [activePubkey, fetchOnChainFallback, network, perpsSdk, quoteMint, refreshBalances]);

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

  const markWalletConnectIntent = useCallback(
    (selectedAdapterName: string) => {
      setPausedNetworks((p) => (p[network] ? { ...p, [network]: false } : p));
      userConnectIntentRef.current = {
        network,
        kind: "adapter",
        adapterName: selectedAdapterName,
        expiresAt: Date.now() + 120_000,
      };
    },
    [network],
  );

  const resumeSavedWallet = useCallback(
    (targetNetwork?: NetworkMode) => {
      const target = targetNetwork ?? network;
      setPausedNetworks((p) => (p[target] ? { ...p, [target]: false } : p));
    },
    [network],
  );

  const saveNetworkWallet = useCallback(
    async (
      targetNetwork: NetworkMode,
      addressInput: string | null,
      adapterNameArg?: string | null,
    ) => {
      setPausedNetworks((p) => (p[targetNetwork] ? { ...p, [targetNetwork]: false } : p));
      if (addressInput === null || addressInput.trim() === "") {
        savePref(targetNetwork, null);
        if (accountUser) {
          await saveProfile(
            targetNetwork === "mainnet"
              ? { mainnetWallet: null, mainnetWalletAdapter: null }
              : { testnetWallet: null, testnetWalletAdapter: null },
          );
        }
        if (targetNetwork === network) {
          const currentSaved = getSavedWalletForNetwork(accountProfile, network).address;
          if (adapterConnected && adapterPubStr && currentSaved && adapterPubStr === currentSaved) {
            await walletAdapter.disconnect().catch(() => {});
          }
          if (targetNetwork === "devnet" && burnerKeypair) {
            setBurnerKeypair(null);
            setBurnerStatus("idle");
          }
          setBalances(null);
        }
        return;
      }

      const normalized = normalizeSolanaAddress(addressInput);
      if (!normalized) {
        throw new Error("Enter a valid Solana wallet address.");
      }

      let finalAdapter: string | null;
      if (adapterNameArg !== undefined) {
        finalAdapter = adapterNameArg;
      } else if (adapterConnected && adapterPubStr === normalized && adapterName) {
        finalAdapter = adapterName;
      } else if (
        targetNetwork === "devnet" &&
        burnerKeypair &&
        burnerKeypair.publicKey.toBase58() === normalized
      ) {
        finalAdapter = "burner";
      } else {
        finalAdapter = null;
      }

      if (finalAdapter === "burner" && targetNetwork === "devnet") {
        savePref("devnet", { kind: "burner" });
      } else if (finalAdapter) {
        savePref(targetNetwork, { kind: "adapter", name: finalAdapter });
      } else {
        savePref(targetNetwork, null);
      }

      if (accountUser) {
        await saveProfile(
          targetNetwork === "mainnet"
            ? { mainnetWallet: normalized, mainnetWalletAdapter: finalAdapter }
            : { testnetWallet: normalized, testnetWalletAdapter: finalAdapter },
        );
      }
      if (targetNetwork === network && targetNetwork === "devnet") {
        if (burnerKeypair && burnerKeypair.publicKey.toBase58() !== normalized) {
          setBurnerKeypair(null);
          setBurnerStatus("idle");
        } else if (!burnerKeypair) {
          const existing = loadBurnerIfExists(BURNER_STORAGE_KEY);
          if (existing && existing.publicKey.toBase58() === normalized) {
            setBurnerKeypair(existing);
            setBurnerStatus("ready");
          }
        }
      }
    },
    [
      accountProfile,
      accountUser,
      adapterConnected,
      adapterName,
      adapterPubStr,
      burnerKeypair,
      network,
      saveProfile,
      walletAdapter,
    ],
  );

  const ensureSignerWallet = useCallback((): boolean => {
    if (activePubkey && activeWalletKind !== "saved") return true;
    if (activeWalletKind === "saved" && activePubkey) {
      pushToast({
        tone: "info",
        title: "Connect Wallet to Sign",
        description: `Saved wallet ${truncatePubkey(activePubkey.toBase58(), 4)} is view-only here. Connect your wallet to sign.`,
      });
    }
    setWalletModalOpen(true);
    return false;
  }, [activePubkey, activeWalletKind, pushToast]);

  // Explicit 1-tap Devnet Browser Practice Wallet activation (NEVER called silently)
  const activateBurnerWallet = useCallback(async () => {
    if (network !== "devnet") return;
    setBurnerStatus("funding");
    setBurnerError(null);
    setPausedNetworks((p) => (p.devnet ? { ...p, devnet: false } : p));
    userConnectIntentRef.current = {
      network: "devnet",
      kind: "burner",
      expiresAt: Date.now() + 60_000,
    };
    try {
      // Disconnect any connected browser adapter first so activeWalletKind cleanly resolves to "burner"
      if (walletAdapter.connected) {
        await walletAdapter.disconnect().catch(() => {});
      }
      const kp = loadOrCreateBurner(BURNER_STORAGE_KEY);
      setBurnerKeypair(kp);
      savePref("devnet", { kind: "burner" });
      if (accountUser) {
        const pub = kp.publicKey.toBase58();
        if (savedAddress !== pub || savedAdapter !== "burner") {
          void saveProfile({ testnetWallet: pub, testnetWalletAdapter: "burner" }).catch(() => {});
        }
      }
      userConnectIntentRef.current = null;

      const { balances: finalBal, fund } = await ensureFunded(connection, kp.publicKey);
      setBalances(finalBal);
      setBurnerStatus("ready");
      setWalletModalOpen(false);

      if (finalBal.usdc < 1) {
        const reason =
          fund?.usdcError ??
          fund?.reason ??
          "Testnet play-funds faucet is temporarily rate-limited. Tap Retry Top Up shortly.";
        setBurnerError(reason);
        pushToast({
          tone: "warning",
          title: "Practice Wallet Created — Faucet Rate-Limited",
          description: reason,
        });
      } else if (finalBal.sol < 0.002) {
        const reason =
          fund?.solError ??
          "Practice wallet needs a small amount of test SOL for network fees.";
        setBurnerError(reason);
        pushToast({
          tone: "warning",
          title: "Practice Wallet Ready — Needs Test SOL",
          description: `Balance: $${finalBal.usdc.toFixed(2)} play funds · ${finalBal.sol.toFixed(3)} SOL. Use the top bar to claim test SOL.`,
          signature: fund?.signature,
          network: "devnet",
        });
      } else {
        setBurnerError(null);
        pushToast({
          tone: "brand",
          title: fund?.funded ? "Practice Wallet Funded" : "Practice Wallet Connected",
          description: `Balance: $${finalBal.usdc.toFixed(2)} play funds · ${finalBal.sol.toFixed(3)} SOL. Ready to trade.`,
          signature: fund?.signature,
          network: "devnet",
        });
      }
    } catch (err) {
      userConnectIntentRef.current = null;
      const msg = err instanceof Error ? err.message : String(err);
      setBurnerError(msg);
      setBurnerStatus("error");
      pushToast({ tone: "warning", title: "Practice Wallet Setup Failed", description: msg });
    }
  }, [accountUser, connection, network, pushToast, saveProfile, savedAdapter, savedAddress, walletAdapter]);

  /**
   * Funds the currently active Devnet wallet (Practice Wallet OR connected Phantom/Solflare/Backpack)
   * with $1,000 play funds + SOL gas via `/api/devnet/faucet`, then updates confirmed balances.
   */
  const fundActiveWallet = useCallback(async () => {
    if (network !== "devnet") return;
    if (!activePubkey) {
      await activateBurnerWallet();
      return;
    }
    setBurnerStatus("funding");
    setBurnerError(null);
    try {
      const res = await requestDevnetTestFunds(activePubkey, { forceTopUp: true });
      const liveBal =
        res.balances ??
        (await getBalances(connection, activePubkey, quoteMint).catch(() => balances));
      if (liveBal) setBalances(liveBal);
      setBurnerStatus("ready");

      if (res.usdcFunded || res.solFunded) {
        if (liveBal && liveBal.usdc < 1) {
          const reason =
            res.usdcError ??
            res.reason ??
            "Testnet play-funds faucet is temporarily rate-limited. Try again shortly.";
          setBurnerError(reason);
          pushToast({
            tone: "warning",
            title: res.solFunded ? "Test SOL Added — Play Funds Faucet Busy" : "Top-Up Notice",
            description: reason,
            signature: res.signature,
            network: "devnet",
          });
        } else if (liveBal && liveBal.sol < 0.002) {
          const reason =
            res.solError ?? "Wallet needs a small amount of test SOL for network fees.";
          setBurnerError(reason);
          pushToast({
            tone: "warning",
            title: "Play Funds Added — Needs Test SOL",
            description: `Balance: $${liveBal.usdc.toFixed(2)} play funds · ${liveBal.sol.toFixed(3)} SOL.`,
            signature: res.signature,
            network: "devnet",
          });
        } else {
          setBurnerError(null);
          pushToast({
            tone: "brand",
            title: "Play Funds Added",
            description: liveBal
              ? `Balance: $${liveBal.usdc.toFixed(2)} play funds · ${liveBal.sol.toFixed(3)} SOL`
              : "Testnet play funds added to your wallet.",
            signature: res.signature,
            network: "devnet",
          });
        }
      } else {
        const reason =
          res.usdcError ??
          res.solError ??
          res.reason ??
          "Testnet faucet is temporarily busy. Please try again shortly.";
        setBurnerError(reason);
        pushToast({ tone: "warning", title: "Testnet Faucet Notice", description: reason });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setBurnerError(msg);
      setBurnerStatus("error");
      pushToast({ tone: "warning", title: "Top-Up Failed", description: msg });
    }
  }, [activateBurnerWallet, activePubkey, balances, connection, network, pushToast, quoteMint]);

  const fundBurnerWallet = fundActiveWallet;

  const resetBurnerWallet = useCallback(() => {
    if (network !== "devnet") return;
    resetBurner(BURNER_STORAGE_KEY);
    setBurnerKeypair(null);
    setBurnerStatus("idle");
    setBurnerError(null);
    setBalances(null);
    pushToast({
      tone: "info",
      title: "Practice Wallet Reset",
      description: "Cleared your temporary practice wallet. Tap 'Try with $1,000 Play Funds' to start fresh.",
    });
  }, [network, pushToast]);

  const disconnectActiveWallet = useCallback(async () => {
    savePref(network, null); // explicit disconnect forgets local auto-restore for this network
    if (activeWalletKind === "saved" && accountUser) {
      await saveProfile(
        network === "mainnet"
          ? { mainnetWallet: null, mainnetWalletAdapter: null }
          : { testnetWallet: null, testnetWalletAdapter: null },
      ).catch(() => {});
      setPausedNetworks((p) => (p[network] ? { ...p, [network]: false } : p));
    } else {
      setPausedNetworks((p) => ({ ...p, [network]: true }));
      if (activeWalletKind === "adapter") {
        await walletAdapter.disconnect().catch(() => {});
      } else if (activeWalletKind === "burner") {
        setBurnerKeypair(null);
        setBurnerStatus("idle");
      }
    }
    setBurnerError(null);
    setBalances(null);
  }, [accountUser, activeWalletKind, network, saveProfile, walletAdapter]);

  const activeRoomAttributionRef = useRef<{
    roomId?: string | null;
    roomSlug?: string | null;
    referrerWallet?: string | null;
  } | null>(null);

  const setActiveRoomAttribution = useCallback(
    (
      ctx: {
        roomId?: string | null;
        roomSlug?: string | null;
        referrerWallet?: string | null;
      } | null,
    ) => {
      activeRoomAttributionRef.current = ctx;
    },
    [],
  );

  const signAuthMessage = useCallback(
    async (message: string): Promise<string> => {
      if (!ensureSignerWallet() || !activePubkey) {
        throw new Error("Connect a wallet first to sign in.");
      }
      const msgBytes = new TextEncoder().encode(message);
      if (activeWalletKind === "burner" && burnerKeypair) {
        const sig = nacl.sign.detached(msgBytes, burnerKeypair.secretKey);
        return bs58.encode(sig);
      }
      if (walletAdapter.signMessage) {
        const sig = await walletAdapter.signMessage(msgBytes);
        return bs58.encode(sig);
      }
      throw new Error("Your connected wallet does not support message signing.");
    },
    [activePubkey, activeWalletKind, burnerKeypair, ensureSignerWallet, walletAdapter],
  );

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
      const clusterName = network === "mainnet" ? "mainnet-beta" : "devnet";
      const item: ActivityItem = {
        signature: params.signature,
        cluster: clusterName,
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

      // Zero-trust RPC verification & attribution for Market Rooms, Trader Profiles, and Leaderboards
      if (params.txType !== "devnet_shock") {
        const roomCtx = activeRoomAttributionRef.current;
        void fetch("/api/trades/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            signature: params.signature,
            cluster: clusterName,
            roomId: roomCtx?.roomId ?? null,
            roomSlug: roomCtx?.roomSlug ?? null,
            marketPda: params.marketPda ?? null,
            referrerWallet: roomCtx?.referrerWallet ?? null,
            txTypeHint: params.txType,
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((verified) => {
            if (verified?.verified && typeof window !== "undefined") {
              window.dispatchEvent(
                new CustomEvent("proboption:trade-verified", {
                  detail: {
                    signature: params.signature,
                    marketPda: params.marketPda ?? null,
                    roomSlug: roomCtx?.roomSlug ?? null,
                    trade: verified.trade,
                  },
                }),
              );
            }
          })
          .catch(() => {});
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
      if (!ensureSignerWallet() || !activePubkey) {
        const msg = "Connect your wallet to sign and submit this transaction.";
        params.onLifecycle?.({ phase: "wallet_rejected", label: "Connect wallet to sign", error: msg });
        throw new Error(msg);
      }

      if (Date.now() > params.quoteExpiresAtMs) {
        params.onLifecycle?.({
          phase: "quote_expired",
          label: "Prices updated. Refreshing...",
          error: "Price expired",
        });
        void refreshAll();
        throw new Error("Prices updated while waiting. Please try again.");
      }

      const rawBytes = Uint8Array.from(atob(params.txBase64), (c) => c.charCodeAt(0));
      let tx = VersionedTransaction.deserialize(rawBytes);

      params.onLifecycle?.({
        phase: "awaiting_signature",
        label:
          activeWalletKind === "burner"
            ? "Confirming with Practice Wallet..."
            : `Confirm in ${activeWalletName ?? "Wallet"}...`,
      });

      try {
        if (activeWalletKind === "burner" && burnerKeypair) {
          tx.sign([burnerKeypair]);
        } else if (
          activeWalletKind === "adapter" &&
          walletAdapter.signTransaction &&
          walletAdapter.publicKey?.equals(activePubkey)
        ) {
          tx = await walletAdapter.signTransaction(tx);
        } else {
          throw new Error("Your connected wallet does not support signing this transaction.");
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        params.onLifecycle?.({ phase: "wallet_rejected", label: "Cancelled", error: msg });
        pushToast({ tone: "warning", title: "Approval Cancelled", description: msg });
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
          throw new Error("Transaction could not be completed on Solana.");
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/timeout|expired/i.test(msg)) {
          params.onLifecycle?.({
            phase: "confirmation_timeout",
            label: "Still confirming — check Solscan",
            signature,
            error: msg,
          });
          pushToast({
            tone: "warning",
            title: "Confirmation Pending",
            description: "Check transaction status on Solscan.",
            signature,
            network,
          });
          throw err;
        }
        params.onLifecycle?.({ phase: "tx_failed", label: "Transaction did not go through", signature, error: msg });
        pushToast({
          tone: "danger",
          title: `${params.label} Failed`,
          description: msg,
          signature,
          network,
        });
        throw err;
      }

      params.onLifecycle?.({ phase: "finalized", label: "Confirmed", signature });
      pushToast({
        tone: "brand",
        title: `${params.label} Confirmed`,
        description: "Completed on Solana.",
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
      ensureSignerWallet,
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
      if (!ensureSignerWallet() || !activePubkey) {
        throw new Error("Connect a signing wallet first.");
      }

      const lamports = await connection.getBalance(activePubkey, "confirmed").catch(() => null);
      if (lamports !== null && lamports < 500_000) {
        const msg =
          network === "devnet"
            ? "Not enough test SOL for network fees. Tap 'Top Up' or get free test SOL from the Solana faucet."
            : "Not enough SOL in your wallet for Solana network fees.";
        params.onLifecycle?.({
          phase: "simulation_failed",
          label: "Not enough SOL for network fees",
          error: msg,
        });
        pushToast({
          tone: "danger",
          title: "Not Enough SOL",
          description: msg,
        });
        throw new Error(msg);
      }

      params.onLifecycle?.({ phase: "simulating", label: "Preparing order..." });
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
        const logSummary = errCode.includes("AccountNotFound")
          ? "Your wallet needs a small amount of SOL for network fees."
          : nonEmptyLogs.some((l) => /insufficient/i.test(l))
            ? "Insufficient funds to complete this order."
            : "Unable to complete order. Please check your balance and try again.";
        params.onLifecycle?.({
          phase: "simulation_failed",
          label: "Order check failed",
          error: logSummary,
        });
        pushToast({
          tone: "danger",
          title: "Unable to Place Order",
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
    [activePubkey, connection, ensureSignerWallet, executeSignedV0Base64, network, pushToast],
  );

  /** Scans live, verified `$PREDICT` pm-AMM markets on the active cluster (cached 30s). */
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

      const spotPrices = await getLiveSpotPrices();
      const [allActive, allSeries] = await Promise.all([
        sdk.pmAmm.fetchActiveMarketsSummary({
          minSecondsLeft: 3_600,
          maxStaleAccrualSecs: network === "devnet" ? 12 * 3_600 : undefined,
          minLiquidityUsdc: network === "devnet" ? 200 : 0.01,
          excludeSyntheticFeeds: true,
          spotPrices,
          excludeUncalibratedAuthorities: true,
        }),
        sdk.fetchAllSeries().catch(() => []),
      ]);

      const seriesCountByMkt = new Map<string, number>();
      for (const s of allSeries) {
        const key = s.pmAmmMarket.toBase58();
        seriesCountByMkt.set(key, (seriesCountByMkt.get(key) ?? 0) + 1);
      }

      const cleanItems: DiscoveredPredictMarketItem[] = allActive
        .slice(0, 120)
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
          lastAccrualTs: m.lastAccrualTs,
          existingSeriesCount: seriesCountByMkt.get(m.marketPda.toBase58()) ?? 0,
        }));

      predictScanCacheRef.current = {
        network,
        expiresAtMs: now + 30_000,
        totalActive: cleanItems.length,
        items: cleanItems,
      };
      return { totalActive: cleanItems.length, items: cleanItems };
    },
    [apiOnline, getLiveSpotPrices, network, sdk],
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
          label: "Listing market options...",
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
            const errMsg = sponsorJson.error ?? "Could not list options for this market";
            params.onLifecycle?.({ phase: "tx_failed", label: "Listing failed", error: errMsg });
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
            label: "Market options are live!",
            signature: sponsorJson.signatures?.[0],
          });
          pushToast({
            tone: "brand",
            title: "Market Listed",
            description: `${sponsorJson.totalSeriesCount} Call & Put options live on "${sponsorJson.question}".`,
            signature: sponsorJson.signatures?.[0],
            network: "devnet",
          });
          return { marketPda: finalPda, signatures: sponsorJson.signatures ?? [] };
        }
      }

      // Path B: Direct permissionless client wallet execution
      if (!ensureSignerWallet() || !activePubkey) {
        throw new Error(
          network === "devnet"
            ? "Connect a wallet or enable your Practice Wallet to add options."
            : "Connect Solflare, Phantom, or Backpack to add options.",
        );
      }

      if (!programExecutable) {
        throw new Error(
          "Options listing is not live on Mainnet yet. Switch to Testnet to add markets right now.",
        );
      }

      const walletLamports = await connection.getBalance(activePubkey, "confirmed").catch(() => 0);
      if (walletLamports < Math.floor(estRentSol * LAMPORTS_PER_SOL * 0.9)) {
        const msg = `Listing ${estSeriesCount} options needs ~${estRentSol.toFixed(2)} SOL for Solana account setup (your wallet has ${(walletLamports / LAMPORTS_PER_SOL).toFixed(3)} SOL).${
          network === "devnet"
            ? " Try a smaller strike preset or top up free Testnet SOL at faucet.solana.com."
            : ""
        }`;
        params.onLifecycle?.({ phase: "simulation_failed", label: "Not enough SOL", error: msg });
        pushToast({ tone: "warning", title: "More SOL Needed", description: msg });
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
          label: "Create Market",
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
        throw new Error("Enter an existing market address or create a new market.");
      }

      let mAcc = await sdk.pmAmm.fetchMarket(targetMarketPda);
      if (!mAcc) {
        throw new Error("Market was not found on this network.");
      }
      const nowSec = Math.floor(Date.now() / 1000);
      const st = marketState(mAcc, nowSec);
      if (st.resolved || st.expired) {
        throw new Error("Cannot add options to a market that has already ended.");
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
              ? `List Options (${i + 1}/${chainPlan.batches.length})`
              : "List Call & Put Options",
          instructions: chainPlan.batches[i],
          quoteExpiresAtMs: Date.now() + 60_000,
          txType: "create_series",
          marketPda: targetMarketPda.toBase58(),
          onLifecycle: params.onLifecycle,
        });
        signatures.push(sig);
      }

      // Optional initial offer seeding from connected wallet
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
          const seedQtyRaw = network === "mainnet" ? 8_000_000n : 15_000_000n;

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
              label: `List ${target.strikeBps / 100}¢ Call Offer`,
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
              label: `List ${target.strikeBps / 100}¢ Put Offer`,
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
        label: "Market options listed!",
        signature: signatures[signatures.length - 1],
      });
      return { marketPda: finalPdaStr, signatures };
    },
    [
      activePubkey,
      activeWalletKind,
      balances,
      connection,
      ensureSignerWallet,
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
          if (!res.ok) throw new Error(data.error ?? "Price move failed");
          pushToast({
            tone: "warning",
            title: direction === "pump_yes" ? "YES Odds Moved Up" : "YES Odds Moved Down",
            description: `Market odds moved ${(data.spotBefore * 100).toFixed(1)}% → ${(data.spotAfter * 100).toFixed(1)}%.`,
            signature: data.signature,
            network: "devnet",
          });
          await refreshAll();
          return;
        }

        if (!burnerKeypair) {
          pushToast({
            tone: "warning",
            title: "Enable Practice Wallet First",
            description: "Activate your Practice Wallet to place a testnet market move.",
          });
          return;
        }
        const marketPda = new PublicKey(selectedMarket.marketPda);
        const mAcc = await sdk.pmAmm.fetchMarket(marketPda);
        if (!mAcc) throw new Error("Market not found");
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
          label: "Market Trade",
          instructions: built.instructions,
          quoteExpiresAtMs: Date.now() + QUOTE_STALE_MS,
          txType: "devnet_shock",
          marketPda: selectedMarket.marketPda,
        });
      } catch (err) {
        pushToast({
          tone: "danger",
          title: "Action Failed",
          description: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setShockBusy(false);
      }
    },
    [apiOnline, burnerKeypair, executeInstructionsDirect, network, pushToast, refreshAll, sdk, selectedMarket],
  );

  // ---- Perpetual Markets Client Wallet Actions ----

  const deployPerpMarketWithLp = useCallback(
    async (params: {
      pmAmmMarketPda: string;
      yesMint: string;
      initialLpUsdc: number;
      onLifecycle?: (s: TxLifecycleState) => void;
    }): Promise<string> => {
      if (!ensureSignerWallet() || !activePubkey) {
        throw new Error("Connect a wallet first to activate this perpetual market.");
      }
      if (!perpProgramExecutable) {
        throw new Error("Perpetuals are not live on this network yet.");
      }
      const pmAmmMarket = new PublicKey(params.pmAmmMarketPda);
      const yesMint = new PublicKey(params.yesMint);
      const created = await perpsSdk.buildCreatePerpMarketIx({
        payer: activePubkey,
        pmAmmMarket,
        yesMint,
      });
      const ixs = [created.instruction];
      const lpRaw = BigInt(Math.max(0, Math.round(params.initialLpUsdc * 1_000_000)));
      if (lpRaw > 0n) {
        const depIxs = await perpsSdk.buildDepositLpIxs({
          provider: activePubkey,
          perpMarket: created.perpMarketPda,
          usdcAmountRaw: lpRaw,
        });
        ixs.push(...depIxs);
      }
      return executeInstructionsDirect({
        label: "Activate Perpetual Market",
        instructions: ixs,
        quoteExpiresAtMs: Date.now() + 60_000,
        txType: "perp_create_market",
        notionalUsdcRaw: lpRaw.toString(),
        marketPda: params.pmAmmMarketPda,
        onLifecycle: params.onLifecycle,
      });
    },
    [activePubkey, ensureSignerWallet, executeInstructionsDirect, perpProgramExecutable, perpsSdk],
  );

  const depositPerpLp = useCallback(
    async (params: {
      perpMarketPda: string;
      usdcAmount: number;
      onLifecycle?: (s: TxLifecycleState) => void;
    }): Promise<string> => {
      if (!ensureSignerWallet() || !activePubkey) {
        throw new Error("Connect a wallet first to deposit liquidity.");
      }
      const usdcRaw = BigInt(Math.max(1, Math.round(params.usdcAmount * 1_000_000)));
      const ixs = await perpsSdk.buildDepositLpIxs({
        provider: activePubkey,
        perpMarket: new PublicKey(params.perpMarketPda),
        usdcAmountRaw: usdcRaw,
      });
      return executeInstructionsDirect({
        label: "Deposit Pool Liquidity",
        instructions: ixs,
        quoteExpiresAtMs: Date.now() + 60_000,
        txType: "perp_deposit_lp",
        notionalUsdcRaw: usdcRaw.toString(),
        marketPda: params.perpMarketPda,
        onLifecycle: params.onLifecycle,
      });
    },
    [activePubkey, ensureSignerWallet, executeInstructionsDirect, perpsSdk],
  );

  const withdrawPerpLp = useCallback(
    async (params: {
      perpMarketPda: string;
      sharesAmount: number;
      onLifecycle?: (s: TxLifecycleState) => void;
    }): Promise<string> => {
      if (!ensureSignerWallet() || !activePubkey) {
        throw new Error("Connect a wallet first to withdraw liquidity.");
      }
      const sharesRaw = BigInt(Math.max(1, Math.round(params.sharesAmount * 1_000_000)));
      const ix = await perpsSdk.buildWithdrawLpIx({
        provider: activePubkey,
        perpMarket: new PublicKey(params.perpMarketPda),
        sharesToBurnRaw: sharesRaw,
      });
      return executeInstructionsDirect({
        label: "Withdraw Pool Liquidity",
        instructions: [ix],
        quoteExpiresAtMs: Date.now() + 60_000,
        txType: "perp_withdraw_lp",
        notionalUsdcRaw: sharesRaw.toString(),
        marketPda: params.perpMarketPda,
        onLifecycle: params.onLifecycle,
      });
    },
    [activePubkey, ensureSignerWallet, executeInstructionsDirect, perpsSdk],
  );

  const openPerpPosition = useCallback(
    async (params: {
      perpMarketPda: string;
      pmAmmMarketPda: string;
      side: "long" | "short";
      qtyContracts: number;
      marginUsdc: number;
      markPrice: number;
      onLifecycle?: (s: TxLifecycleState) => void;
    }): Promise<string> => {
      if (!ensureSignerWallet() || !activePubkey) {
        throw new Error("Connect a wallet first to open a perpetual trade.");
      }
      const cfg = await perpsSdk.fetchPerpConfig();
      if (!cfg) {
        throw new Error("Perpetual markets are not active on this network yet.");
      }
      const sideCode = params.side === "long" ? PERP_SIDE_LONG : PERP_SIDE_SHORT;
      const qtyRaw = BigInt(Math.max(1, Math.round(params.qtyContracts * 1_000_000)));
      const marginRaw = BigInt(Math.max(1, Math.round(params.marginUsdc * 1_000_000)));
      const markBps = Math.round(params.markPrice * 10_000);
      // 1.5% slippage band in probability basis points
      const limitPriceBps =
        params.side === "long"
          ? Math.min(9_900, markBps + 150)
          : Math.max(100, markBps - 150);

      const ixs = await perpsSdk.buildOpenPositionIxs({
        trader: activePubkey,
        perpMarket: new PublicKey(params.perpMarketPda),
        pmAmmMarket: new PublicKey(params.pmAmmMarketPda),
        feeRecipient: cfg.feeRecipient,
        side: sideCode,
        qtyRaw,
        marginUsdcRaw: marginRaw,
        limitPriceBps,
      });
      return executeInstructionsDirect({
        label: params.side === "long" ? "Open Long YES Trade" : "Open Short YES Trade",
        instructions: ixs,
        quoteExpiresAtMs: Date.now() + QUOTE_STALE_MS,
        txType: "perp_open_position",
        notionalUsdcRaw: qtyRaw.toString(),
        marketPda: params.pmAmmMarketPda,
        onLifecycle: params.onLifecycle,
      });
    },
    [activePubkey, ensureSignerWallet, executeInstructionsDirect, perpsSdk],
  );

  const addPerpMargin = useCallback(
    async (params: {
      perpMarketPda: string;
      side: "long" | "short";
      amountUsdc: number;
      onLifecycle?: (s: TxLifecycleState) => void;
    }): Promise<string> => {
      if (!ensureSignerWallet() || !activePubkey) {
        throw new Error("Connect a wallet first to add margin.");
      }
      const amountRaw = BigInt(Math.max(1, Math.round(params.amountUsdc * 1_000_000)));
      const ix = await perpsSdk.buildAddMarginIx({
        trader: activePubkey,
        perpMarket: new PublicKey(params.perpMarketPda),
        side: params.side === "long" ? PERP_SIDE_LONG : PERP_SIDE_SHORT,
        amountUsdcRaw: amountRaw,
      });
      return executeInstructionsDirect({
        label: "Add Position Margin",
        instructions: [ix],
        quoteExpiresAtMs: Date.now() + 60_000,
        txType: "perp_add_margin",
        notionalUsdcRaw: amountRaw.toString(),
        marketPda: params.perpMarketPda,
        onLifecycle: params.onLifecycle,
      });
    },
    [activePubkey, ensureSignerWallet, executeInstructionsDirect, perpsSdk],
  );

  const closePerpPosition = useCallback(
    async (params: {
      perpMarketPda: string;
      pmAmmMarketPda: string;
      side: "long" | "short";
      qtyRaw: string;
      markPriceBps: number;
      onLifecycle?: (s: TxLifecycleState) => void;
    }): Promise<string> => {
      if (!ensureSignerWallet() || !activePubkey) {
        throw new Error("Connect a wallet first to close your trade.");
      }
      const limitPriceBps =
        params.side === "long"
          ? Math.max(100, params.markPriceBps - 200)
          : Math.min(9_900, params.markPriceBps + 200);
      const ix = await perpsSdk.buildClosePositionIx({
        trader: activePubkey,
        perpMarket: new PublicKey(params.perpMarketPda),
        pmAmmMarket: new PublicKey(params.pmAmmMarketPda),
        side: params.side === "long" ? PERP_SIDE_LONG : PERP_SIDE_SHORT,
        qtyToCloseRaw: BigInt(params.qtyRaw),
        limitPriceBps,
      });
      return executeInstructionsDirect({
        label: "Close Perpetual Trade",
        instructions: [ix],
        quoteExpiresAtMs: Date.now() + QUOTE_STALE_MS,
        txType: "perp_close_position",
        notionalUsdcRaw: params.qtyRaw,
        marketPda: params.pmAmmMarketPda,
        onLifecycle: params.onLifecycle,
      });
    },
    [activePubkey, ensureSignerWallet, executeInstructionsDirect, perpsSdk],
  );

  const liquidateOrSettlePerp = useCallback(
    async (params: {
      perpMarketPda: string;
      pmAmmMarketPda: string;
      trader: string;
      side: "long" | "short";
      onLifecycle?: (s: TxLifecycleState) => void;
    }): Promise<string> => {
      if (!ensureSignerWallet() || !activePubkey) {
        throw new Error("Connect a wallet first to settle this trade.");
      }
      const ixs = await perpsSdk.buildLiquidateOrSettleIxs({
        keeper: activePubkey,
        trader: new PublicKey(params.trader),
        perpMarket: new PublicKey(params.perpMarketPda),
        pmAmmMarket: new PublicKey(params.pmAmmMarketPda),
        side: params.side === "long" ? PERP_SIDE_LONG : PERP_SIDE_SHORT,
      });
      return executeInstructionsDirect({
        label: "Settle Perpetual Trade",
        instructions: ixs,
        quoteExpiresAtMs: Date.now() + 60_000,
        txType: "perp_cutoff_settle",
        marketPda: params.pmAmmMarketPda,
        onLifecycle: params.onLifecycle,
      });
    },
    [activePubkey, ensureSignerWallet, executeInstructionsDirect, perpsSdk],
  );

  const quoteAgeMs = fetchedAtMs > 0 ? Math.max(0, nowMs - fetchedAtMs) : 0;
  const isQuoteStale = fetchedAtMs > 0 && quoteAgeMs > QUOTE_STALE_MS;

  const value: AppContextValue = {
    network,
    setNetwork,
    capabilities,
    connection,
    sdk,
    perpsSdk,
    apiOnline,
    programExecutable,
    perpProgramExecutable,
    activePubkey,
    activeWalletKind,
    activeWalletName,
    isNetworkWalletPaused,
    balances,
    burnerStatus,
    burnerError,
    activateBurnerWallet,
    fundActiveWallet,
    fundBurnerWallet,
    resetBurnerWallet,
    disconnectActiveWallet,
    markWalletConnectIntent,
    saveNetworkWallet,
    resumeSavedWallet,
    ensureSignerWallet,
    signAuthMessage,
    setActiveRoomAttribution,
    markets,
    perpMarkets,
    perpPositions,
    kalshiMarkets,
    spotPrices,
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
    deployPerpMarketWithLp,
    depositPerpLp,
    withdrawPerpLp,
    openPerpPosition,
    addPerpMargin,
    closePerpPosition,
    liquidateOrSettlePerp,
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
  const [network, setNetworkState] = useState<NetworkMode>(initialCluster);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(NETWORK_STORAGE_KEY);
      if (saved === "mainnet" || saved === "devnet") {
        setNetworkState(saved);
      }
    } catch {
      /* storage unavailable */
    }
  }, []);

  const setNetwork = useCallback((next: NetworkMode) => {
    setNetworkState(next);
    try {
      localStorage.setItem(NETWORK_STORAGE_KEY, next);
    } catch {
      /* storage unavailable */
    }
  }, []);

  return (
    <SolanaWalletProvider network={network}>
      <InnerAppProvider network={network} setNetwork={setNetwork}>
        {children}
      </InnerAppProvider>
    </SolanaWalletProvider>
  );
}
