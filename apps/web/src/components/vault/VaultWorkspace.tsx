"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { computeAlpha, priceCall, pricePut } from "@prob-option/math";
import {
  ArrowRight,
  Clock,
  ExternalLink,
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { PerpPositionsPanel } from "../perps/PerpPositionsPanel";
import { HonestExerciseDrawer } from "../positions/HonestExerciseDrawer";
import {
  ActivityList,
  PositionCard,
  useTakeProfitAction,
} from "../positions/PositionsDrawer";
import {
  GaussianContourArt,
  MarketAssetIcon,
  getShortMarketTicker,
} from "../ui/MarketVisuals";
import { Badge } from "../ui/Primitives";
import { useAccount } from "../../features/account/AccountContext";
import { useApp } from "../../features/capabilities/AppContext";
import type { PositionView } from "../../features/capabilities/types";
import {
  resolveProbOptionProgramId,
  resolveProbPerpsProgramId,
  solscanAccountUrl,
} from "../../lib/constants";
import {
  formatCountdownVerbose,
  formatMultiplier,
  formatProbPct,
  formatRawQty,
  formatRawUsdc,
  formatUsdc,
  truncatePubkey,
} from "../../lib/format";

const STAKE_PRESETS = [25, 100, 250, 1000] as const;
const FLOOR_PRESETS = [0.35, 0.5, 0.65] as const;

export function VaultWorkspace() {
  const router = useRouter();
  const {
    network,
    setNetwork,
    capabilities,
    activePubkey,
    activeWalletKind,
    balances,
    burnerStatus,
    activateBurnerWallet,
    fundActiveWallet,
    setWalletModalOpen,
    markets,
    perpMarkets,
    positions,
    perpPositions,
    activity,
    setSelectedMarketId,
  } = useApp();

  const { configured: accountsEnabled, loading: accountLoading, user: accountUser } = useAccount();
  const [deskTab, setDeskTab] = useState<"positions" | "lp" | "activity" | "solvency">("positions");
  const [exerciseTarget, setExerciseTarget] = useState<PositionView | null>(null);
  const { busySeriesPda, lifecycle, executeTakeProfit } = useTakeProfitAction();

  // Interactive Risk & Floor Simulator state (powered by real live on-chain markets & BVN pricing)
  const [simMarketId, setSimMarketId] = useState<string>("");
  const [simStake, setSimStake] = useState<number>(100);
  const [simFloor, setSimFloor] = useState<number>(0.5);

  const marketTitleByPda = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of markets) map.set(m.marketPda, m.question);
    return map;
  }, [markets]);

  // Top 5 balanced/liquid live markets for the Risk Simulator
  const simulatorCandidates = useMemo(() => {
    return [...markets]
      .filter((m) => !m.resolved && m.spotYes != null && m.spotYes > 0.05 && m.spotYes < 0.95)
      .sort((a, b) => {
        const distA = Math.abs((a.spotYes ?? 0.5) - 0.5);
        const distB = Math.abs((b.spotYes ?? 0.5) - 0.5);
        return distA - distB;
      })
      .slice(0, 5);
  }, [markets]);

  const activeSimMarket = useMemo(() => {
    if (simulatorCandidates.length === 0) return markets[0] ?? null;
    return simulatorCandidates.find((m) => m.id === simMarketId) ?? simulatorCandidates[0]!;
  }, [markets, simMarketId, simulatorCandidates]);

  // Real BVN math comparison: Raw YES vs Protected Bet vs 10x Call Option on the live pool
  const simNumbers = useMemo(() => {
    const p = Math.min(0.95, Math.max(0.05, activeSimMarket?.spotYes ?? 0.5));
    const secs = Math.max(3_600, activeSimMarket?.secondsLeft ?? 86_400);
    const nowSec = Math.floor(Date.now() / 1000);
    const eventExpiry = nowSec + secs;
    const optionExpiry = nowSec + Math.floor(secs * 0.78);
    const alpha = computeAlpha(nowSec, optionExpiry, eventExpiry);

    // 1. Raw YES bet (no floor)
    const rawQty = simStake / p;
    const rawWin = rawQty * 1.0;

    // 2. Protected Bet (YES + Put at simFloor)
    const putFair = Math.max(0.015, pricePut(p, simFloor, alpha));
    const unitProtectedCost = p + putFair;
    const protectedQty = simStake / unitProtectedCost;
    const protectedWin = protectedQty * 1.0;
    const protectedFloor = protectedQty * simFloor;
    const protectedMaxLoss = Math.max(0, simStake - protectedFloor);
    const floorPct = simStake > 0 ? Math.min(99, (protectedFloor / simStake) * 100) : 0;

    // 3. Call Option (strike at simFloor or nearest OTM)
    const callStrike = Math.min(0.75, Math.max(0.35, Math.round((p + 0.1) * 20) / 20));
    const callFair = Math.max(0.02, priceCall(p, callStrike, alpha));
    const callContracts = simStake / callFair;
    const callMaxPayout = callContracts * (1 - callStrike);
    const callMult = simStake > 0 ? callMaxPayout / simStake : 0;

    return {
      spotYes: p,
      rawWin,
      rawMult: rawWin / simStake,
      protectedWin,
      protectedFloor,
      protectedMaxLoss,
      floorPct,
      putFair,
      callStrike,
      callFair,
      callMaxPayout,
      callMult,
    };
  }, [activeSimMarket, simFloor, simStake]);

  // Connected wallet real metrics (guaranteed floor, max upside, equity split, writer/LP exposure)
  const walletMetrics = useMemo(() => {
    const liquidUsdc = balances?.usdc ?? 0;
    let optionMarkUsdc = 0;
    let guaranteedFloorUsdc = 0;
    let maxUpsideUsdc = 0;

    for (const pos of positions) {
      const qty = Number(pos.qtyRaw) / 1_000_000;
      const strike = pos.strikeBps / 10_000;
      optionMarkUsdc += Number(pos.bvnValueUsdcRaw) / 1_000_000;
      if (pos.side === "put") {
        guaranteedFloorUsdc += qty * strike;
        maxUpsideUsdc += qty * strike;
      } else {
        maxUpsideUsdc += qty * (1 - strike);
      }
    }

    const perpEquityUsdc = perpPositions.reduce(
      (sum, p) => sum + Math.max(0, Number(p.netEquityUsdcRaw) / 1_000_000),
      0,
    );
    const totalEquity = liquidUsdc + optionMarkUsdc + perpEquityUsdc;
    const liquidPct = totalEquity > 0 ? (liquidUsdc / totalEquity) * 100 : 100;
    const optPct = totalEquity > 0 ? (optionMarkUsdc / totalEquity) * 100 : 0;
    const perpPct = totalEquity > 0 ? (perpEquityUsdc / totalEquity) * 100 : 0;

    return {
      liquidUsdc,
      optionMarkUsdc,
      perpEquityUsdc,
      totalEquity,
      guaranteedFloorUsdc,
      maxUpsideUsdc,
      liquidPct,
      optPct,
      perpPct,
    };
  }, [balances, perpPositions, positions]);

  // Active underwriting offers + Perp LP exposure for connected wallet
  const userUnderwriting = useMemo(() => {
    if (!activePubkey) return { asks: [] as Array<{ question: string; side: "call" | "put"; strikeBps: number; priceRaw: string; qtyRaw: string }>, lpMarkets: [] as typeof perpMarkets };
    const pubStr = activePubkey.toBase58();
    const asks: Array<{ question: string; side: "call" | "put"; strikeBps: number; priceRaw: string; qtyRaw: string }> = [];
    for (const m of markets) {
      for (const s of m.series) {
        for (const a of s.asks) {
          if (a.maker === pubStr) {
            asks.push({
              question: m.question,
              side: s.side,
              strikeBps: s.strikeBps,
              priceRaw: a.pricePerUnitRaw,
              qtyRaw: a.remainingQtyRaw,
            });
          }
        }
      }
    }
    const lpMarkets = perpMarkets.filter((pm) => BigInt(pm.userLpSharesRaw || "0") > 0n);
    return { asks, lpMarkets };
  }, [activePubkey, markets, perpMarkets]);

  const upcomingSettlements = useMemo(() => {
    return [...markets]
      .filter((m) => !m.resolved && m.secondsLeft > 0)
      .sort((a, b) => a.secondsLeft - b.secondsLeft)
      .slice(0, 4);
  }, [markets]);

  const totalSeriesCount = useMemo(
    () => markets.reduce((sum, m) => sum + m.series.length, 0),
    [markets],
  );
  const totalOpenCount = positions.length + perpPositions.length;
  const totalLpCount = userUnderwriting.asks.length + userUnderwriting.lpMarkets.length;

  return (
    <div className="space-y-6">
      {/* 1. TOP VAULT COMMAND BAR */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-[26px] font-bold tracking-[-0.03em] text-ink sm:text-[30px]">
            Vault
          </h1>
          <Badge tone="call">100% BACKED</Badge>
          <button
            type="button"
            id="vault-network-toggle"
            onClick={() => setNetwork(network === "devnet" ? "mainnet" : "devnet")}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                network === "mainnet" ? "bg-call" : "bg-accent"
              }`}
            />
            {network === "mainnet" ? "Solana Mainnet" : "Solana Testnet"}
          </button>
        </div>

        {activePubkey ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setWalletModalOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 font-mono text-[12px] font-semibold text-ink transition-colors hover:border-accent"
            >
              <Wallet className="h-3.5 w-3.5 text-accent-text" />
              {activeWalletKind === "burner"
                ? "Demo Wallet"
                : activeWalletKind === "saved"
                  ? `Saved · ${truncatePubkey(activePubkey.toBase58(), 4)}`
                  : truncatePubkey(activePubkey.toBase58(), 4)}
            </button>
            {capabilities.isDevnetSandbox ? (
              <button
                type="button"
                onClick={() => void fundActiveWallet()}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-accent-border bg-accent-soft px-3.5 text-[12px] font-semibold text-accent-text transition-colors hover:bg-accent hover:text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Top Up</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {!activePubkey && accountsEnabled && !accountLoading ? (
        <div className="editorial-card flex flex-col items-start justify-between gap-3 rounded-2xl p-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-[14px] font-semibold text-ink">
              {accountUser ? "Connect a wallet to see your positions" : "Sign in to access your portfolio"}
            </p>
            <p className="mt-0.5 text-[13px] text-ink-secondary">
              {accountUser
                ? "Your account is active. Connect a Solana wallet (or the Testnet Practice Wallet) to trade and track live positions."
                : "Create an account to save your profile and link a wallet, or connect a wallet directly to trade."}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {accountUser ? (
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                className="btn-electric inline-flex h-10 items-center rounded-xl px-4 text-[13px] font-semibold"
              >
                Connect wallet
              </button>
            ) : (
              <>
                <Link
                  href="/login?next=/vault"
                  className="inline-flex h-10 items-center rounded-xl border border-border px-4 text-[13px] font-semibold text-ink hover:border-border-strong"
                >
                  Log in
                </Link>
                <Link
                  href="/signup?next=/vault"
                  className="btn-electric inline-flex h-10 items-center rounded-xl px-4 text-[13px] font-semibold"
                >
                  Sign up
                </Link>
              </>
            )}
          </div>
        </div>
      ) : null}

      {/* 2. CORE WORKSPACE: CONNECTED RISK LEDGER OR DISCONNECTED LIVE RISK & FLOOR SIMULATOR */}
      {activePubkey ? (
        <section className="hero-surface relative overflow-hidden rounded-[26px] p-5 sm:p-6">
          <GaussianContourArt className="absolute -top-4 -right-6 h-[220px] w-[300px] opacity-80" />

          <div className="relative z-10 space-y-5">
            {/* Headline Equity + Primary CTA */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  Non-Custodial Vault Equity
                </p>
                <p className="mt-1 font-mono text-[38px] font-bold leading-none tracking-[-0.03em] tabular-nums text-ink sm:text-[44px]">
                  {formatUsdc(walletMetrics.totalEquity)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/trade"
                  className="btn-electric inline-flex min-h-[42px] items-center gap-1.5 rounded-full px-5 text-[13.5px] font-semibold"
                >
                  <ShieldCheck className="h-4 w-4" />
                  New Protected Bet
                </Link>
                <Link
                  href="/earn"
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-border bg-surface/90 px-4 text-[13px] font-semibold text-ink hover:border-border-strong"
                >
                  Earn Yield
                </Link>
              </div>
            </div>

            {/* 4-Tile Risk Engine Readout */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-2xl border border-border bg-surface/85 p-3.5">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.05em] text-ink-muted">
                  Liquid USDC
                </p>
                <p className="mt-1 font-mono text-[20px] font-bold tabular-nums text-ink">
                  {formatUsdc(walletMetrics.liquidUsdc)}
                </p>
                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
                  {balances ? `${balances.sol.toFixed(3)} SOL gas` : "—"}
                </p>
              </div>

              <div className="rounded-2xl border border-border bg-surface/85 p-3.5">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.05em] text-ink-muted">
                  Guaranteed Floor
                </p>
                <p className="mt-1 font-mono text-[20px] font-bold tabular-nums text-accent-text">
                  {formatUsdc(walletMetrics.guaranteedFloorUsdc)}
                </p>
                <p className="mt-0.5 text-[11px] text-ink-muted">Put-protected min payout</p>
              </div>

              <div className="rounded-2xl border border-border bg-surface/85 p-3.5">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.05em] text-ink-muted">
                  Max Upside Payout
                </p>
                <p className="mt-1 font-mono text-[20px] font-bold tabular-nums text-call">
                  {formatUsdc(walletMetrics.maxUpsideUsdc)}
                </p>
                <p className="mt-0.5 text-[11px] text-ink-muted">If held calls/puts settle ITM</p>
              </div>

              <div className="rounded-2xl border border-border bg-surface/85 p-3.5">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.05em] text-ink-muted">
                  Active Exposure
                </p>
                <p className="mt-1 font-mono text-[20px] font-bold tabular-nums text-ink">
                  {totalOpenCount}
                  <span className="text-[13px] font-semibold text-ink-muted">
                    {" "}
                    pos · {totalLpCount} LP
                  </span>
                </p>
                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
                  Mark {formatUsdc(walletMetrics.optionMarkUsdc + walletMetrics.perpEquityUsdc)}
                </p>
              </div>
            </div>

            {/* Capital Allocation Bar */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-ink-secondary">
                <span>Capital Split</span>
                <span>
                  USDC {walletMetrics.liquidPct.toFixed(0)}% · Options{" "}
                  {walletMetrics.optPct.toFixed(0)}% · Perps {walletMetrics.perpPct.toFixed(0)}%
                </span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                <div
                  className="bg-accent transition-all duration-300"
                  style={{ width: `${Math.max(2, walletMetrics.liquidPct)}%` }}
                />
                {walletMetrics.optPct > 0 ? (
                  <div
                    className="bg-call transition-all duration-300"
                    style={{ width: `${walletMetrics.optPct}%` }}
                  />
                ) : null}
                {walletMetrics.perpPct > 0 ? (
                  <div
                    className="bg-put transition-all duration-300"
                    style={{ width: `${walletMetrics.perpPct}%` }}
                  />
                ) : null}
              </div>
            </div>
          </div>
        </section>
      ) : (
        /* DISCONNECTED: LIVE PROTECTED-RISK & FLOOR SIMULATOR (100% Original, Powered by Real Odds & BVN Math) */
        <section className="hero-surface relative overflow-hidden rounded-[26px] p-5 sm:p-6">
          <GaussianContourArt className="absolute -top-4 -right-6 h-[220px] w-[300px] opacity-85" />

          <div className="relative z-10 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-accent-text">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Live Floor &amp; Payoff Simulator
                </span>
                <h2 className="text-[20px] font-bold leading-6 tracking-[-0.02em] text-ink sm:text-[24px]">
                  Compare unprotected odds vs. a guaranteed floor before connecting
                </h2>
              </div>
            </div>

            {/* Live Pool Picker Pills */}
            {simulatorCandidates.length > 0 ? (
              <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
                {simulatorCandidates.map((m) => {
                  const active = activeSimMarket?.id === m.id;
                  const ticker = getShortMarketTicker(m.question, m.category);
                  const startsWithTicker = m.question.toUpperCase().startsWith(ticker);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSimMarketId(m.id)}
                      className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3 text-[12px] font-semibold transition-all ${
                        active
                          ? "border-accent bg-accent-soft text-accent-text"
                          : "border-border bg-surface/90 text-ink-secondary hover:border-border-strong hover:text-ink"
                      }`}
                    >
                      {!startsWithTicker ? (
                        <span className="font-mono text-[10.5px] opacity-75">{ticker}</span>
                      ) : null}
                      <span className="max-w-[165px] truncate">{m.question}</span>
                      <span className="font-mono text-[11px] font-bold tabular-nums text-call">
                        {formatProbPct(m.spotYes ?? 0.5, 0)}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {/* Interactive Controls: Stake + Floor Strike */}
            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-border bg-surface/85 p-3.5 sm:grid-cols-2">
              <div className="space-y-2">
                <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.05em] text-ink-muted">
                  Simulated Stake (USDC)
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {STAKE_PRESETS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setSimStake(amt)}
                      className={`h-8 rounded-xl font-mono text-[12px] font-bold tabular-nums transition-all ${
                        simStake === amt
                          ? "bg-contrast text-contrast-ink"
                          : "border border-border bg-surface-muted text-ink-secondary hover:text-ink"
                      }`}
                    >
                      ${amt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.05em] text-ink-muted">
                  Protection Floor Strike
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {FLOOR_PRESETS.map((fl) => (
                    <button
                      key={fl}
                      type="button"
                      onClick={() => setSimFloor(fl)}
                      className={`h-8 rounded-xl font-mono text-[12px] font-bold tabular-nums transition-all ${
                        simFloor === fl
                          ? "bg-accent text-white"
                          : "border border-border bg-surface-muted text-ink-secondary hover:text-ink"
                      }`}
                    >
                      {Math.round(fl * 100)}¢ Floor
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 3-Column Real BVN Strategy Matrix */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {/* Strategy 1: Raw Unprotected YES */}
              <div className="rounded-2xl border border-border bg-surface/85 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-bold text-ink-secondary">
                    Raw YES Bet
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-ink-muted">
                    Unprotected
                  </span>
                </div>
                <div className="space-y-1 font-mono tabular-nums">
                  <div className="flex items-baseline justify-between text-[12px]">
                    <span className="font-sans text-ink-muted">If YES wins</span>
                    <span className="text-[16px] font-bold text-ink">
                      {formatUsdc(simNumbers.rawWin, 0)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between text-[12px]">
                    <span className="font-sans text-ink-muted">If YES hits 0¢</span>
                    <span className="font-bold text-put">$0.00 (-100%)</span>
                  </div>
                </div>
              </div>

              {/* Strategy 2: ProbOption Protected Bet */}
              <div className="rounded-2xl border border-accent-border bg-accent-soft/70 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-accent-text">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Protected Bet
                  </span>
                  <span className="rounded-full bg-accent px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                    {simNumbers.floorPct.toFixed(0)}% FLOOR
                  </span>
                </div>
                <div className="space-y-1 font-mono tabular-nums">
                  <div className="flex items-baseline justify-between text-[12px]">
                    <span className="font-sans text-ink-secondary">If YES wins</span>
                    <span className="text-[16px] font-bold text-call">
                      {formatUsdc(simNumbers.protectedWin, 0)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between text-[12px]">
                    <span className="font-sans text-ink-secondary">Guaranteed min</span>
                    <span className="font-bold text-accent-text">
                      {formatUsdc(simNumbers.protectedFloor, 0)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between text-[11.5px]">
                    <span className="font-sans text-ink-muted">Max possible loss</span>
                    <span className="font-semibold text-put">
                      -{formatUsdc(simNumbers.protectedMaxLoss, 0)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Strategy 3: Defined-Risk Call Option */}
              <div className="rounded-2xl border border-border bg-surface/85 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-call">
                    <TrendingUp className="h-3.5 w-3.5" />
                    {Math.round(simNumbers.callStrike * 100)}¢ Call Option
                  </span>
                  <span className="font-mono text-[11px] font-bold text-call">
                    {simNumbers.callMult.toFixed(1)}x
                  </span>
                </div>
                <div className="space-y-1 font-mono tabular-nums">
                  <div className="flex items-baseline justify-between text-[12px]">
                    <span className="font-sans text-ink-muted">Max payout</span>
                    <span className="text-[16px] font-bold text-call">
                      {formatUsdc(simNumbers.callMaxPayout, 0)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between text-[12px]">
                    <span className="font-sans text-ink-muted">Liquidation risk</span>
                    <span className="font-bold text-ink">None (capped)</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Action Bar: Trade Simulated Market / Connect / Instant Demo */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                id="vault-connect-wallet-btn"
                onClick={() => setWalletModalOpen(true)}
                className="btn-electric inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full px-6 text-[14px] font-semibold"
              >
                <Wallet className="h-4 w-4" />
                Connect Wallet
              </button>

              {capabilities.isDevnetSandbox ? (
                <button
                  type="button"
                  id="vault-demo-wallet-btn"
                  disabled={burnerStatus === "funding"}
                  onClick={() => void activateBurnerWallet()}
                  className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full border border-border bg-surface px-5 text-[13.5px] font-semibold text-ink transition-colors hover:border-accent hover:text-accent-text disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4 text-accent-text" />
                  {burnerStatus === "funding" ? "Funding Demo…" : "Instant Demo ($1,000)"}
                </button>
              ) : null}

              {activeSimMarket ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMarketId(activeSimMarket.id);
                    router.push("/trade");
                  }}
                  className="inline-flex min-h-[46px] items-center gap-1.5 rounded-full border border-border bg-surface-muted/80 px-4 text-[13px] font-semibold text-ink-secondary transition-colors hover:border-border-strong hover:text-ink"
                >
                  Trade this pool
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>
        </section>
      )}

      {/* 3. EXPIRY & SETTLEMENT RADAR */}
      {upcomingSettlements.length > 0 ? (
        <section aria-label="Upcoming settlements radar" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-accent-text" />
              <h2 className="text-[16px] font-bold tracking-[-0.015em] text-ink">
                Settlement Radar
              </h2>
            </div>
            <Link
              href="/markets"
              className="text-[12.5px] font-semibold text-ink-secondary hover:text-accent-text"
            >
              All expiries →
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {upcomingSettlements.map((m) => {
              const yes = m.spotYes ?? 0.5;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setSelectedMarketId(m.id);
                    router.push("/trade");
                  }}
                  className="editorial-card editorial-card-interactive flex flex-col justify-between gap-2.5 rounded-[20px] p-3.5 text-left"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <MarketAssetIcon question={m.question} category={m.category} size="sm" />
                      <span className="truncate text-[12px] font-bold text-ink">
                        {getShortMarketTicker(m.question, m.category)}
                      </span>
                    </div>
                    <span className="rounded-full border border-border bg-surface-muted px-2 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-ink-sand">
                      {formatCountdownVerbose(m.secondsLeft)}
                    </span>
                  </div>

                  <p className="line-clamp-2 text-[12.5px] font-semibold leading-[17px] text-ink">
                    {m.question}
                  </p>

                  <div className="flex items-center justify-between font-mono text-[11.5px] tabular-nums">
                    <span className="font-bold text-call">YES {formatProbPct(yes, 0)}</span>
                    <span className="text-ink-muted">{formatMultiplier(yes)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* 4. VAULT DESK TABS: POSITIONS | UNDERWRITING & LP | ACTIVITY | SOLVENCY */}
      <div className="space-y-4">
        <div
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto rounded-full border border-border bg-surface p-1"
          role="tablist"
          aria-label="Vault ledger tabs"
        >
          {(
            [
              { id: "positions", label: `Positions (${totalOpenCount})` },
              { id: "lp", label: `Underwriting & LP (${totalLpCount})` },
              { id: "activity", label: `Receipts (${activity.length})` },
              { id: "solvency", label: "Solvency Proof" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={deskTab === t.id}
              onClick={() => setDeskTab(t.id)}
              className={`min-h-[38px] shrink-0 rounded-full px-4 text-[12.5px] font-semibold transition-all ${
                deskTab === t.id
                  ? "bg-contrast text-contrast-ink shadow-2xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {deskTab === "positions" ? (
          positions.length === 0 && perpPositions.length === 0 ? (
            <div className="editorial-card flex flex-wrap items-center justify-between gap-4 rounded-[24px] p-5">
              <div className="space-y-1">
                <p className="text-[15px] font-bold text-ink">
                  {activePubkey ? "No open positions in this wallet" : "Connect to manage live positions"}
                </p>
                <p className="max-w-lg text-[13px] text-ink-secondary">
                  Every Call, Put, Protected Bet, and Event Perp you open is tracked on-chain here
                  with Instant Sell and Physical Exercise always unlocked.
                </p>
              </div>
              <Link
                href="/trade"
                className="btn-electric inline-flex min-h-[42px] items-center gap-1.5 rounded-full px-5 text-[13px] font-semibold"
              >
                Open Trade Desk
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : (
            <div className="space-y-5">
              {positions.length > 0 ? (
                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                  {positions.map((pos) => (
                    <PositionCard
                      key={pos.seriesPda}
                      position={pos}
                      marketQuestion={
                        marketTitleByPda.get(pos.marketPda) ?? "On-chain prediction market"
                      }
                      onOpenExercise={setExerciseTarget}
                      onInstantTakeProfit={executeTakeProfit}
                      tpBusy={busySeriesPda === pos.seriesPda}
                      tpLabel={busySeriesPda === pos.seriesPda ? lifecycle.label : undefined}
                    />
                  ))}
                </div>
              ) : null}

              {perpPositions.length > 0 ? <PerpPositionsPanel /> : null}
            </div>
          )
        ) : deskTab === "lp" ? (
          totalLpCount === 0 ? (
            <div className="editorial-card flex flex-wrap items-center justify-between gap-4 rounded-[24px] p-5">
              <div className="space-y-1">
                <p className="text-[15px] font-bold text-ink">No active writer offers or LP shares</p>
                <p className="max-w-lg text-[13px] text-ink-secondary">
                  Underwrite fully backed Calls &amp; Puts for upfront USDC premiums or supply USDC
                  to Perpetual LP vaults to capture trading fees.
                </p>
              </div>
              <Link
                href="/earn"
                className="btn-electric inline-flex min-h-[42px] items-center gap-1.5 rounded-full px-5 text-[13px] font-semibold"
              >
                <Layers className="h-4 w-4" />
                Open Earn Desk
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {userUnderwriting.asks.length > 0 ? (
                <div className="editorial-card divide-y divide-border overflow-hidden rounded-[22px]">
                  {userUnderwriting.asks.map((a, idx) => (
                    <div
                      key={`${a.question}-${idx}`}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-ink">{a.question}</p>
                        <p className="font-mono text-[11px] tabular-nums text-ink-muted">
                          {a.side.toUpperCase()} {(a.strikeBps / 100).toFixed(0)}¢ ·{" "}
                          {formatRawQty(a.qtyRaw)} contracts
                        </p>
                      </div>
                      <span className="font-mono font-bold tabular-nums text-accent-text">
                        {formatRawUsdc(a.priceRaw)} / opt
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
              {userUnderwriting.lpMarkets.length > 0 ? (
                <div className="editorial-card divide-y divide-border overflow-hidden rounded-[22px]">
                  {userUnderwriting.lpMarkets.map((pm) => (
                    <div
                      key={pm.perpMarketPda}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]"
                    >
                      <p className="truncate font-semibold text-ink">{pm.question}</p>
                      <span className="font-mono font-bold tabular-nums text-call">
                        {formatRawQty(pm.userLpSharesRaw)} LP
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          )
        ) : deskTab === "activity" ? (
          <ActivityList items={activity} />
        ) : (
          /* Solvency Proof Summary inside Vault */
          <div className="editorial-card space-y-4 rounded-[24px] p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-call" />
                  <h3 className="text-[16px] font-bold text-ink">
                    1:1 On-Chain Reserve Verification
                  </h3>
                </div>
                <p className="max-w-xl text-[13px] leading-5 text-ink-secondary">
                  Calls are backed 1:1 by escrowed YES tokens; Puts and Protected Floors are backed
                  1:1 by escrowed USDC. Closing, exercising, and cancelling remain unpausable at all
                  times.
                </p>
              </div>
              <Link
                href="/proof"
                className="btn-electric inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-[12.5px] font-semibold"
              >
                Full Reserve Audit
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="divide-y divide-border rounded-2xl border border-border bg-surface-muted/55 px-4 text-[12.5px]">
              <div className="flex items-center justify-between py-2.5">
                <span className="text-ink-muted">Verified active pools</span>
                <span className="font-mono font-bold tabular-nums text-ink">
                  {markets.length} pools · {totalSeriesCount} option series
                </span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-ink-muted">Options program</span>
                <a
                  href={solscanAccountUrl(resolveProbOptionProgramId(network), network)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono font-semibold text-accent-text underline"
                >
                  {truncatePubkey(resolveProbOptionProgramId(network), 5)}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-ink-muted">Perpetuals program</span>
                <a
                  href={solscanAccountUrl(resolveProbPerpsProgramId(network), network)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono font-semibold text-accent-text underline"
                >
                  {truncatePubkey(resolveProbPerpsProgramId(network), 5)}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </div>
        )}
      </div>

      <HonestExerciseDrawer
        position={exerciseTarget}
        marketQuestion={
          exerciseTarget
            ? (marketTitleByPda.get(exerciseTarget.marketPda) ?? "On-chain prediction market")
            : ""
        }
        onClose={() => setExerciseTarget(null)}
        onSwitchToTakeProfit={(pos) => {
          setExerciseTarget(null);
          void executeTakeProfit(pos);
        }}
      />
    </div>
  );
}
