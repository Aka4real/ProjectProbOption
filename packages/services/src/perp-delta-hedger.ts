/**
 * Resolution-Aware Event Perps Keeper & Spark `$PREDICT` pm-AMM Delta-Hedger.
 *
 * 1. Cranks Gaussian-score TWAP & funding (`crank_funding`) across live `PerpMarket` PDAs.
 * 2. Executes permissionless liquidations & penalty-free pre-resolution cutoff settlements
 *    (`liquidate_or_settle`).
 * 3. Neutralizes Perp LP net directional OI skew (`longOi - shortOi`) by routing live
 *    offsetting swaps (`UsdcToYes` / `YesToUsdc`) directly through Spark's `$PREDICT` pm-AMM,
 *    generating verifiable on-chain pm-AMM volume without diluting `usdc_vault` 100% USDC backing.
 */

import { getAccount, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import type { Keypair } from "@solana/web3.js";
import {
  computeGaussianSkewMark,
  computeLiquidationPrice,
  computeMaxLeverage,
} from "@prob-option/math";
import {
  derivePmAmmYesMintPda,
  marketState,
  PERP_FUNDING_SCALE,
  PERP_SIDE_LONG,
  PRICE_SCALE,
  ProbPerpsClient,
  type RpcFailoverManager,
} from "@prob-option/sdk";
import { compileSimulatedV0Tx, sendAndConfirmStakedV0 } from "./tx-builder.js";

export const DEFAULT_DELTA_HEDGE_THRESHOLD_RAW = 5_000_000n; // 5 YES contracts skew trigger

export interface PerpCrankResult {
  crankedMarkets: number;
  settledPositions: number;
  deltaHedgeSwaps: Array<{
    pmAmmMarket: string;
    direction: "usdcToYes" | "yesToUsdc";
    signature: string;
  }>;
}

export async function runPerpKeeperAndDeltaHedgeOnce(params: {
  perpsSdk: ProbPerpsClient;
  rpc: RpcFailoverManager;
  keeper: Keypair;
  deltaHedgeThresholdRaw?: bigint;
  maxHedgeUsdcRaw?: number;
}): Promise<PerpCrankResult> {
  const { perpsSdk, rpc, keeper } = params;
  const threshold = params.deltaHedgeThresholdRaw ?? DEFAULT_DELTA_HEDGE_THRESHOLD_RAW;
  const result: PerpCrankResult = {
    crankedMarkets: 0,
    settledPositions: 0,
    deltaHedgeSwaps: [],
  };

  const markets = await perpsSdk.fetchAllPerpMarkets().catch(() => []);
  if (markets.length === 0) return result;

  const positions = await perpsSdk.fetchAllPositions().catch(() => []);
  const nowSec = Math.floor(Date.now() / 1000);

  for (const mkt of markets) {
    // 1. Crank funding & cutoff lock if stale (> 60s) or past cutoff
    if (!mkt.isCutoffSettled && (nowSec - mkt.lastFundingTs >= 60 || nowSec >= mkt.resolutionCutoffTs)) {
      try {
        const ix = await perpsSdk.buildCrankFundingIx({
          perpMarket: mkt.address,
          pmAmmMarket: mkt.pmAmmMarket,
        });
        const compiled = await compileSimulatedV0Tx({
          rpc,
          payer: keeper.publicKey,
          instructions: [ix],
        });
        await sendAndConfirmStakedV0({
          rpc,
          compiled,
          signers: [keeper],
        });
        result.crankedMarkets++;
      } catch {
        // non-fatal per-market error
      }
    }

    // 2. Permissionless liquidation or penalty-free pre-resolution cutoff settlement
    const mktPositions = positions.filter((p) => p.perpMarket.equals(mkt.address));
    for (const pos of mktPositions) {
      const cumF = pos.side === PERP_SIDE_LONG ? mkt.cumFundingLong : mkt.cumFundingShort;
      const diffBps =
        pos.side === PERP_SIDE_LONG
          ? BigInt(mkt.markPriceBps - pos.entryPriceBps)
          : BigInt(pos.entryPriceBps - mkt.markPriceBps);
      const pnl = (pos.qty * diffBps) / 10_000n;
      const fundOwed = (pos.qty * (cumF - pos.entryCumFunding)) / (PERP_FUNDING_SCALE * PRICE_SCALE);
      const equity = pos.marginUsdc + pnl - fundOwed;
      const cost1x =
        (pos.qty * BigInt(pos.side === PERP_SIDE_LONG ? pos.entryPriceBps : 10_000 - pos.entryPriceBps)) /
        10_000n;
      const maint = (cost1x * 500n) / 10_000n;
      const shouldSettle =
        mkt.isCutoffSettled || nowSec >= mkt.resolutionCutoffTs || equity <= maint;

      if (!shouldSettle) continue;
      try {
        const ixs = await perpsSdk.buildLiquidateOrSettleIxs({
          keeper: keeper.publicKey,
          trader: pos.trader,
          perpMarket: mkt.address,
          pmAmmMarket: mkt.pmAmmMarket,
          side: pos.side,
        });
        const compiled = await compileSimulatedV0Tx({
          rpc,
          payer: keeper.publicKey,
          instructions: ixs,
        });
        await sendAndConfirmStakedV0({
          rpc,
          compiled,
          signers: [keeper],
        });
        result.settledPositions++;
      } catch {
        // race with trader close or healthy on refresh
      }
    }

    // 3. $PREDICT pm-AMM Delta-Hedger for net OI skew (drives real Spark pm-AMM volume!)
    if (mkt.isCutoffSettled || nowSec >= mkt.resolutionCutoffTs) continue;
    const netOiLong = mkt.longOi - mkt.shortOi;
    const yesMint = derivePmAmmYesMintPda(mkt.pmAmmMarket);
    const keeperYesAta = getAssociatedTokenAddressSync(
      yesMint,
      keeper.publicKey,
      true,
      TOKEN_PROGRAM_ID,
    );
    const yesInventory = await rpc
      .withReadFailover((c) => getAccount(c, keeperYesAta, "confirmed", TOKEN_PROGRAM_ID))
      .then((a) => a.amount)
      .catch(() => 0n);

    const unhedged = netOiLong - yesInventory;
    const absUnhedged = unhedged >= 0n ? unhedged : -unhedged;
    if (absUnhedged < threshold) continue;

    try {
      const mAcc = await perpsSdk.pmAmm.fetchMarket(mkt.pmAmmMarket);
      if (!mAcc) continue;
      const st = marketState(mAcc, nowSec);
      if (st.resolved || st.expired || st.lEff <= 0) continue;

      const hedgeSwap = await perpsSdk.buildDeltaHedgePmAmmSwap({
        hedger: keeper.publicKey,
        pmAmmMarketPda: mkt.pmAmmMarket,
        marketAccount: mAcc,
        unhedgedNetLongRaw: unhedged,
        maxHedgeUsdcRaw: params.maxHedgeUsdcRaw ?? 25_000_000,
      });
      if (!hedgeSwap) continue;

      const compiled = await compileSimulatedV0Tx({
        rpc,
        payer: keeper.publicKey,
        instructions: hedgeSwap.instructions,
      });
      const sig = await sendAndConfirmStakedV0({
        rpc,
        compiled,
        signers: [keeper],
      });
      result.deltaHedgeSwaps.push({
        pmAmmMarket: mkt.pmAmmMarket.toBase58(),
        direction: unhedged > 0n ? "usdcToYes" : "yesToUsdc",
        signature: sig,
      });
    } catch {
      // non-fatal delta-hedge skip
    }
  }

  return result;
}

export function buildPerpMarketTelemetry(params: {
  spotYes: number;
  secsToCutoff: number;
  rampSecs: number;
  baseMaxLev: number;
  longOiRaw: bigint;
  shortOiRaw: bigint;
  lpEquityRaw: bigint;
  side: "long" | "short";
  leverage: number;
}) {
  const lev = computeMaxLeverage(params.spotYes, params.secsToCutoff, params.rampSecs, params.baseMaxLev);
  const skew = computeGaussianSkewMark(
    params.spotYes,
    Number(params.longOiRaw - params.shortOiRaw) / 1_000_000,
    Math.max(10, (Number(params.lpEquityRaw) / 1_000_000) * 2),
  );
  const liqPrice = computeLiquidationPrice(params.side, skew.markPrice, params.leverage);
  return { lev, skew, liqPrice };
}
