/**
 * Process 1: Public Keyless API & Indexer (`api-indexer.ts`, default `:8787`).
 *
 * SECURITY INVARIANT: ZERO signing keys are ever loaded or held by this process.
 * - Compiles unsigned simulated-CU (+15%) v0 transactions for client wallet signing.
 * - Proxies Atomic Early Take-Profit co-signing over 127.0.0.1 to `keeper-worker`.
 * - Proxies Devnet Breaking News Shock over 127.0.0.1 HMAC to `devnet-shock` (HTTP 403 on Mainnet).
 * - Serves strictly segmented Mainnet traction metrics (Devnet & shock trades strictly excluded).
 */

import Fastify, { type FastifyInstance } from "fastify";
import {
  createTransferInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import {
  computeAlpha,
  computeGaussianSkewMark,
  computeGreeks,
  computeLiquidationPrice,
  computeMaxLeverage,
  priceCall,
  pricePut,
} from "@prob-option/math";
import {
  BPS_DENOM,
  ceilMulDiv,
  createRpcFailoverFromEnv,
  decodeMarketQuestion,
  DEVNET_USDC_MINT,
  estimateExecutableIntrinsicUsdc,
  evaluateCryptoMarketSanity,
  fetchLiveCryptoSpotPrices,
  floorMulDiv,
  inferResolutionMetadata,
  isSyntheticOrTestMarketQuestion,
  type LiveSpotPrices,
  MAINNET_USDC_MINT,
  marketState,
  PERP_FUNDING_SCALE,
  PERP_SIDE_LONG,
  PRICE_SCALE,
  PROB_OPTION_PROGRAM_ID,
  PROB_PERPS_PROGRAM_ID,
  ProbOptionClient,
  ProbPerpsClient,
  type RpcFailoverManager,
  SIDE_CALL,
  SIDE_PUT,
} from "@prob-option/sdk";
import { type IndexedTxType, ProbOptionDb, type TractionSegment } from "./db.js";
import { signShockRequest } from "./devnet-shock.js";
import { computeKeeperQuote, MAX_QUOTE_AGE_MS } from "./keeper-worker.js";
import { type ClusterName, type CuratedMarketConfig, loadCuratedMarkets } from "./markets.config.js";
import { compileSimulatedV0Tx } from "./tx-builder.js";

export interface ApiIndexerConfig {
  cluster: ClusterName;
  rpc: RpcFailoverManager;
  sdk: ProbOptionClient;
  perpsSdk?: ProbPerpsClient;
  db: ProbOptionDb;
  quoteMint: PublicKey;
  markets: CuratedMarketConfig[];
  keeperPubkey?: PublicKey;
  keeperInternalUrl?: string;
  devnetShockUrl?: string;
  devnetShockHmacSecret?: string;
  /** Optional custom fetch for testing internal proxy calls without network. */
  fetchFn?: typeof fetch;
}

export function createApiIndexerApp(cfg: ApiIndexerConfig): FastifyInstance {
  const app = Fastify({ logger: false });
  const fetchFn = cfg.fetchFn ?? fetch;

  // Clean CORS headers for apps/web without extra dependencies
  app.addHook("onRequest", async (req, reply) => {
    reply.header("Access-Control-Allow-Origin", "*");
    reply.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    reply.header("Access-Control-Allow-Headers", "Content-Type,Authorization");
    if (req.method === "OPTIONS") {
      return reply.code(204).send();
    }
  });

  app.get("/api/health", async () => {
    const config = await cfg.sdk.fetchProtocolConfig().catch(() => null);
    return {
      status: "ok",
      cluster: cfg.cluster,
      programId: cfg.sdk.programId.toBase58(),
      perpsProgramId: (cfg.perpsSdk?.programId ?? PROB_PERPS_PROGRAM_ID).toBase58(),
      pmAmmProgramId: cfg.sdk.pmAmm.programId.toBase58(),
      quoteMint: cfg.quoteMint.toBase58(),
      rpc: cfg.rpc.getStatus(),
      capabilities: {
        network: cfg.cluster === "mainnet-beta" ? "mainnet" : "devnet",
        isPaused: config?.paused ?? false,
        isDevnetSandbox: cfg.cluster === "devnet",
        maxNotionalUsdc:
          config && config.maxNotionalPerTx > 0n
            ? Number(config.maxNotionalPerTx) / 1_000_000
            : null,
        supportedMarketSources: ["predict-pm-amm", "dflow-kalshi"],
        supportedStrategies: [
          "protected-bet",
          "buy-call",
          "buy-put",
          "covered-call",
          "cash-secured-put",
          "event-perp",
        ],
        canUseYield: false,
      },
    };
  });

  let marketsCache: { expiresAtMs: number; payload: unknown } | null = null;
  let marketsInFlight: Promise<unknown> | null = null;
  let spotPricesCache: { expiresAtMs: number; prices: LiveSpotPrices } | null = null;
  const MARKETS_CACHE_TTL_MS = 8_000;
  const SPOT_PRICES_CACHE_TTL_MS = 30_000;

  const getSpotPrices = async (): Promise<LiveSpotPrices> => {
    const nowMs = Date.now();
    if (spotPricesCache && nowMs < spotPricesCache.expiresAtMs) {
      return spotPricesCache.prices;
    }
    const prices = await fetchLiveCryptoSpotPrices(fetchFn);
    if (Object.keys(prices).length > 0) {
      spotPricesCache = { expiresAtMs: nowMs + SPOT_PRICES_CACHE_TTL_MS, prices };
      return prices;
    }
    return spotPricesCache?.prices ?? {};
  };

  /**
   * GET /api/markets — Dynamically discovers live, actively-traded, spot-calibrated `$PREDICT`
   * markets alongside verified `OptionSeries`, returning live accrued `marketState()`,
   * Resolution Authority metadata, BVN fair values + Greeks, and 4-Check Solvency.
   */
  app.get("/api/markets", async (_req, reply) => {
    try {
      const now = Date.now();
      if (marketsCache && now < marketsCache.expiresAtMs) {
        return reply.send(marketsCache.payload);
      }
      if (marketsInFlight) {
        const shared = await marketsInFlight;
        return reply.send(shared);
      }

      const fetchJob = (async () => {
        const fetchedAtMs = Date.now();
        const nowSec = Math.floor(fetchedAtMs / 1000);
        const spotPrices = await getSpotPrices();
        const [allSeries, liveActive] = await Promise.all([
          cfg.sdk.fetchAllSeries().catch(() => []),
          cfg.sdk.pmAmm
            .fetchActiveMarketsSummary({
              now: nowSec,
              minSecondsLeft: 3_600,
              maxStaleAccrualSecs: cfg.cluster === "devnet" ? 12 * 3_600 : undefined,
              minLiquidityUsdc: cfg.cluster === "devnet" ? 300 : 0.01,
              limit: cfg.cluster === "devnet" ? 20 : 25,
              excludeSyntheticFeeds: true,
              spotPrices,
              excludeUncalibratedAuthorities: true,
            })
            .catch(() => []),
        ]);

        const curatedByPda = new Map<string, CuratedMarketConfig>();
        for (const m of cfg.markets) {
          curatedByPda.set(m.marketPda, m);
        }

        const discoveredSet = new Set(liveActive.map((m) => m.marketPda.toBase58()));
        const uniqueMarketPdas: string[] = [];
        const seenPdas = new Set<string>();
        const pushPda = (pda: string) => {
          if (!seenPdas.has(pda)) {
            seenPdas.add(pda);
            uniqueMarketPdas.push(pda);
          }
        };

        for (const m of liveActive) pushPda(m.marketPda.toBase58());
        for (const pda of curatedByPda.keys()) pushPda(pda);
        for (const s of allSeries) pushPda(s.pmAmmMarket.toBase58());

        const marketPubkeys = uniqueMarketPdas.map((p) => new PublicKey(p));
        const marketAccounts =
          marketPubkeys.length > 0
            ? await cfg.sdk.pmAmm.fetchMarketsBatched(marketPubkeys)
            : [];

        const marketsPayload = (
          await Promise.all(
            uniqueMarketPdas.map(async (marketPdaStr, idx) => {
              const mAcc = marketAccounts[idx] ?? null;
              const curated = curatedByPda.get(marketPdaStr);
              const matchingSeries = allSeries.filter(
                (s) => s.pmAmmMarket.toBase58() === marketPdaStr,
              );

              if (!mAcc) return null;
              const st = marketState(mAcc, nowSec);
              if (st.expired || st.resolved || st.lEff <= 0) return null;

              const decodedQuestion = decodeMarketQuestion(mAcc.name);
              const question = curated?.question || decodedQuestion || `Market ${marketPdaStr.slice(0, 8)}…`;
              const lastTradeTs = mAcc.lastAccrualTs.toNumber();
              const lastTradeAgeSecs = Math.max(0, nowSec - lastTradeTs);
              const spotSanity = evaluateCryptoMarketSanity(
                question,
                st.price,
                st.secondsLeft,
                spotPrices,
              );

              if (!discoveredSet.has(marketPdaStr)) {
                if (isSyntheticOrTestMarketQuestion(question)) return null;
                if (spotSanity.checked && !spotSanity.ok) return null;
                if (cfg.cluster === "devnet") {
                  if (lastTradeAgeSecs > 12 * 3_600 || st.lEff < 300_000_000) return null;
                }
              } else if (spotSanity.checked && !spotSanity.ok) {
                return null;
              }

              const authorityStr =
                curated?.resolutionAuthority ||
                mAcc.authority.toBase58() ||
                "Spark $PREDICT Market Creator Authority";
              const inferred = inferResolutionMetadata(question, authorityStr, cfg.cluster);

              const meta: CuratedMarketConfig = curated ?? {
                id: `${cfg.cluster}-discovered-${marketPdaStr.slice(0, 8)}`,
                cluster: cfg.cluster,
                source: "predict-pm-amm",
                marketPda: marketPdaStr,
                marketId:
                  mAcc.marketId.bitLength() <= 53 ? mAcc.marketId.toNumber() : undefined,
                question,
                category: inferred.category,
                resolutionAuthority: inferred.resolutionAuthority,
                resolutionAuthorityLabel: inferred.resolutionAuthorityLabel,
                resolutionSource: inferred.resolutionSource,
                resolutionDisclosure: inferred.resolutionDisclosure,
              };

              const enrichedSeries = await Promise.all(
                matchingSeries.map(async (s) => {
                  const solvency = await cfg.sdk.fetchSeriesSolvency(s.address).catch(() => null);
                  const activeAsks = s.asks
                    .filter((a) => a.active && a.remainingQty > 0n)
                    .sort((a, b) => Number(a.pricePerUnit - b.pricePerUnit));

                  let bvnFairUsdc: number | null = null;
                  let greeks = null;
                  let earlyTakeProfitBidUsdc: number | null = null;
                  if (mAcc && st && !st.resolved && !st.expired && nowSec < s.optionExpiryTs) {
                    const alpha = computeAlpha(nowSec, s.optionExpiryTs, s.eventExpiryTs);
                    const p0 = Math.min(0.9999, Math.max(0.0001, st.price));
                    const k = s.strikeBps / 10_000;
                    bvnFairUsdc =
                      s.side === SIDE_CALL ? priceCall(p0, k, alpha) : pricePut(p0, k, alpha);
                    greeks = computeGreeks(p0, k, alpha);
                    const kq = computeKeeperQuote({
                      market: mAcc,
                      side: s.side,
                      strikeBps: s.strikeBps,
                      optionExpiryTs: s.optionExpiryTs,
                      eventExpiryTs: s.eventExpiryTs,
                      marketFetchedAtMs: fetchedAtMs,
                      nowMs: fetchedAtMs,
                    });
                    earlyTakeProfitBidUsdc = Number(kq.earlyTakeProfitBidPerUnitRaw) / 1_000_000;
                  }

                  return {
                    seriesPda: s.address.toBase58(),
                    side: s.side === SIDE_CALL ? "call" : "put",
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
                    solvency: solvency
                      ? {
                          allSolvent: solvency.allSolvent,
                          coveredCalls: {
                            applicable: solvency.coveredCallsCheck.applicable,
                            lockedYes: solvency.coveredCallsCheck.lockedYes.toString(),
                            requiredYes: solvency.coveredCallsCheck.requiredYes.toString(),
                            solvent: solvency.coveredCallsCheck.solvent,
                          },
                          cashSecuredPuts: {
                            applicable: solvency.cashSecuredPutsCheck.applicable,
                            lockedUsdc: solvency.cashSecuredPutsCheck.lockedUsdc.toString(),
                            requiredUsdcFloor:
                              solvency.cashSecuredPutsCheck.requiredUsdcFloor.toString(),
                            solvent: solvency.cashSecuredPutsCheck.solvent,
                          },
                          assignedCallProceeds: {
                            applicable: solvency.assignedCallProceedsCheck.applicable,
                            settlementUsdc:
                              solvency.assignedCallProceedsCheck.settlementUsdc.toString(),
                            solvent: solvency.assignedCallProceedsCheck.solvent,
                          },
                          assignedPutProceeds: {
                            applicable: solvency.assignedPutProceedsCheck.applicable,
                            settlementYes:
                              solvency.assignedPutProceedsCheck.settlementYes.toString(),
                            solvent: solvency.assignedPutProceedsCheck.solvent,
                          },
                        }
                      : null,
                  };
                }),
              );

              return {
                ...meta,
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
                series: enrichedSeries,
              };
            }),
          )
        ).filter((m): m is NonNullable<typeof m> => m !== null);

        // Sort verified markets with active OptionSeries first, then by live liquidity
        marketsPayload.sort((a, b) => {
          const aHas = a.series.length > 0 ? 1 : 0;
          const bHas = b.series.length > 0 ? 1 : 0;
          if (bHas !== aHas) return bHas - aHas;
          return (b.lEff ?? 0) - (a.lEff ?? 0);
        });

        const responsePayload = {
          cluster: cfg.cluster,
          fetchedAtMs,
          expiresAtMs: fetchedAtMs + MAX_QUOTE_AGE_MS,
          markets: marketsPayload,
        };
        marketsCache = {
          expiresAtMs: fetchedAtMs + MARKETS_CACHE_TTL_MS,
          payload: responsePayload,
        };
        return responsePayload;
      })();

      marketsInFlight = fetchJob;
      try {
        const result = await fetchJob;
        return reply.send(result);
      } catch (err) {
        if (marketsCache) {
          return reply.send(marketsCache.payload);
        }
        throw err;
      } finally {
        if (marketsInFlight === fetchJob) marketsInFlight = null;
      }
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /**
   * GET /api/metrics — Strictly segmented Mainnet scorecard.
   * Devnet & shock trades are NEVER mixed into Mainnet traction.
   */
  app.get("/api/metrics", async () => {
    const mainnetScorecard = cfg.db.getMainnetScorecard();
    const devnetSandbox = cfg.db.getDevnetSandboxStats();
    return {
      mainnetScorecard,
      devnetSandbox,
    };
  });

  /** GET /api/positions/:wallet — Wallet SPL option holdings + activity timeline. */
  app.get<{ Params: { wallet: string } }>("/api/positions/:wallet", async (req, reply) => {
    try {
      const owner = new PublicKey(req.params.wallet);
      const fetchedAtMs = Date.now();
      const nowSec = Math.floor(fetchedAtMs / 1000);
      const allSeries = await cfg.sdk.fetchAllSeries();

      const positions = [];
      for (const s of allSeries) {
        const ata = getAssociatedTokenAddressSync(s.positionMint, owner, true, TOKEN_PROGRAM_ID);
        const acc = await cfg.rpc
          .withReadFailover((conn) => getAccount(conn, ata, "confirmed", TOKEN_PROGRAM_ID))
          .catch(() => null);
        if (!acc || acc.amount === 0n) continue;

        const mAcc = await cfg.sdk.pmAmm.fetchMarket(s.pmAmmMarket).catch(() => null);
        let bvnValueUsdcRaw = "0";
        let earlyTakeProfitUsdcRaw = "0";
        let executableIntrinsicUsdcRaw = "0";
        let forfeitedTimeValueUsdcRaw = "0";
        let pmAmmFeeUsdcRaw = "0";

        if (mAcc && nowSec < s.optionExpiryTs) {
          const kq = computeKeeperQuote({
            market: mAcc,
            side: s.side,
            strikeBps: s.strikeBps,
            optionExpiryTs: s.optionExpiryTs,
            eventExpiryTs: s.eventExpiryTs,
            marketFetchedAtMs: fetchedAtMs,
            nowMs: fetchedAtMs,
          });
          const bvnVal = floorMulDiv(acc.amount, kq.bvnFairRaw, PRICE_SCALE);
          const tpVal = floorMulDiv(acc.amount, kq.earlyTakeProfitBidPerUnitRaw, PRICE_SCALE);
          const intr = estimateExecutableIntrinsicUsdc(
            mAcc,
            s.side,
            s.strikeBps,
            acc.amount,
            100,
            nowSec,
          );
          const forfeited =
            bvnVal > intr.executableIntrinsicUsdcRaw
              ? bvnVal - intr.executableIntrinsicUsdcRaw
              : 0n;

          bvnValueUsdcRaw = bvnVal.toString();
          earlyTakeProfitUsdcRaw = tpVal.toString();
          executableIntrinsicUsdcRaw = intr.executableIntrinsicUsdcRaw.toString();
          forfeitedTimeValueUsdcRaw = forfeited.toString();
          pmAmmFeeUsdcRaw = intr.pmAmmFeeUsdcRaw.toString();
        }

        positions.push({
          seriesPda: s.address.toBase58(),
          marketPda: s.pmAmmMarket.toBase58(),
          positionMint: s.positionMint.toBase58(),
          side: s.side === SIDE_CALL ? "call" : "put",
          strikeBps: s.strikeBps,
          optionExpiryTs: s.optionExpiryTs,
          qtyRaw: acc.amount.toString(),
          bvnValueUsdcRaw,
          earlyTakeProfitUsdcRaw,
          executableIntrinsicUsdcRaw,
          forfeitedTimeValueUsdcRaw,
          pmAmmFeeUsdcRaw,
        });
      }

      const activity = cfg.db.getWalletActivity(owner.toBase58(), cfg.cluster, 50);
      return reply.send({
        wallet: owner.toBase58(),
        cluster: cfg.cluster,
        fetchedAtMs,
        expiresAtMs: fetchedAtMs + MAX_QUOTE_AGE_MS,
        positions,
        activity,
      });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /** POST /api/tx/protected-bet — Unsigned simulated-CU v0 tx for 1-Click Protected Bet. */
  app.post<{
    Body: {
      buyer: string;
      marketPda: string;
      putSeriesPda: string;
      budgetUsdcRaw: string;
      maxPutPricePerUnitRaw: string;
      slippageBps?: number;
    };
  }>("/api/tx/protected-bet", async (req, reply) => {
    try {
      const buyer = new PublicKey(req.body.buyer);
      const marketPda = new PublicKey(req.body.marketPda);
      const putSeriesPda = new PublicKey(req.body.putSeriesPda);

      const [config, putSeries, marketAccount] = await Promise.all([
        cfg.sdk.fetchProtocolConfig(),
        cfg.sdk.fetchSeries(putSeriesPda),
        cfg.sdk.pmAmm.fetchMarket(marketPda),
      ]);
      if (!config || !putSeries || !marketAccount) {
        return reply.code(404).send({ error: "Config, Put series, or market not found" });
      }

      const built = await cfg.sdk.buildProtectedBetIxs({
        buyer,
        marketPda,
        marketAccount,
        putSeries,
        config,
        budgetUsdcRaw: BigInt(req.body.budgetUsdcRaw),
        maxPutPricePerUnitRaw: BigInt(req.body.maxPutPricePerUnitRaw),
        slippageBps: req.body.slippageBps ?? 100,
      });

      const compiled = await compileSimulatedV0Tx({
        rpc: cfg.rpc,
        payer: buyer,
        instructions: built.instructions,
      });

      const nowMs = Date.now();
      return reply.send({
        transactionBase64: compiled.serializedBase64,
        blockhash: compiled.blockhash,
        lastValidBlockHeight: compiled.lastValidBlockHeight,
        computeUnitLimit: compiled.computeUnitLimit,
        quotedAtMs: nowMs,
        expiresAtMs: nowMs + MAX_QUOTE_AGE_MS,
        quote: {
          usdcForYesSwapRaw: built.usdcForYesSwapRaw.toString(),
          expectedYesOutRaw: built.expectedYesOutRaw.toString(),
          minYesOutRaw: built.minYesOutRaw.toString(),
          putQtyRaw: built.putQtyRaw.toString(),
          putPremiumUsdcRaw: built.putPremiumUsdcRaw.toString(),
          protocolFeeUsdcRaw: built.protocolFeeUsdcRaw.toString(),
          pmAmmSwapFeeUsdcRaw: built.pmAmmSwapFeeUsdcRaw.toString(),
          totalBudgetUsedUsdcRaw: built.totalBudgetUsedUsdcRaw.toString(),
          guaranteedFloorUsdcRaw: built.guaranteedFloorUsdcRaw.toString(),
          maxLossUsdcRaw: built.maxLossUsdcRaw.toString(),
          maxUpsideUsdcRaw: built.maxUpsideUsdcRaw.toString(),
        },
      });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /** POST /api/tx/buy-option — Unsigned simulated-CU v0 tx for direct Call/Put purchase. */
  app.post<{
    Body: {
      buyer: string;
      seriesPda: string;
      qtyRaw: string;
      maxPricePerUnitRaw: string;
    };
  }>("/api/tx/buy-option", async (req, reply) => {
    try {
      const buyer = new PublicKey(req.body.buyer);
      const seriesPda = new PublicKey(req.body.seriesPda);
      const [config, series] = await Promise.all([
        cfg.sdk.fetchProtocolConfig(),
        cfg.sdk.fetchSeries(seriesPda),
      ]);
      if (!config || !series) {
        return reply.code(404).send({ error: "Config or OptionSeries not found" });
      }

      const built = await cfg.sdk.buildBuyOptionIxs({
        buyer,
        series,
        config,
        qtyRaw: BigInt(req.body.qtyRaw),
        maxPricePerUnitRaw: BigInt(req.body.maxPricePerUnitRaw),
      });

      const compiled = await compileSimulatedV0Tx({
        rpc: cfg.rpc,
        payer: buyer,
        instructions: built.instructions,
      });

      const nowMs = Date.now();
      return reply.send({
        transactionBase64: compiled.serializedBase64,
        blockhash: compiled.blockhash,
        lastValidBlockHeight: compiled.lastValidBlockHeight,
        computeUnitLimit: compiled.computeUnitLimit,
        quotedAtMs: nowMs,
        expiresAtMs: nowMs + MAX_QUOTE_AGE_MS,
        plan: {
          filledQtyRaw: built.plan.filledQty.toString(),
          totalPremiumUsdcRaw: built.plan.totalPremiumUsdc.toString(),
          feeUsdcRaw: built.plan.feeUsdc.toString(),
          totalCostUsdcRaw: built.plan.totalCostUsdc.toString(),
        },
      });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /** POST /api/tx/earn-write — Unsigned simulated-CU v0 tx for 1-Click Direct P2P Underwriting. */
  app.post<{
    Body: {
      maker: string;
      seriesPda: string;
      qtyRaw: string;
      pricePerUnitRaw: string;
      bufferBps?: number;
    };
  }>("/api/tx/earn-write", async (req, reply) => {
    try {
      const maker = new PublicKey(req.body.maker);
      const seriesPda = new PublicKey(req.body.seriesPda);
      const series = await cfg.sdk.fetchSeries(seriesPda);
      if (!series) {
        return reply.code(404).send({ error: "OptionSeries not found" });
      }

      const qtyRaw = BigInt(req.body.qtyRaw);
      const pricePerUnitRaw = BigInt(req.body.pricePerUnitRaw);

      let instructions;
      let pmAmmSwapFeeUsdcRaw = 0;
      let usdcSwapInRaw = 0;

      if (series.side === SIDE_CALL) {
        const marketAccount = await cfg.sdk.pmAmm.fetchMarket(series.pmAmmMarket);
        if (!marketAccount) {
          return reply.code(404).send({ error: "Underlying pm-AMM market not found" });
        }
        const cc = await cfg.sdk.buildCoveredCallWriteIxs({
          maker,
          marketPda: series.pmAmmMarket,
          marketAccount,
          callSeries: series,
          qtyRaw,
          pricePerUnitRaw,
          bufferBps: req.body.bufferBps ?? 30,
        });
        instructions = cc.instructions;
        pmAmmSwapFeeUsdcRaw = cc.pmAmmSwapFeeUsdcRaw;
        usdcSwapInRaw = cc.usdcInRaw;
      } else {
        instructions = await cfg.sdk.buildCashSecuredPutWriteIxs({
          maker,
          putSeries: series,
          qtyRaw,
          pricePerUnitRaw,
        });
      }

      const compiled = await compileSimulatedV0Tx({
        rpc: cfg.rpc,
        payer: maker,
        instructions,
      });

      const upfrontPremiumUsdcRaw = ceilMulDiv(qtyRaw, pricePerUnitRaw, PRICE_SCALE);
      const nowMs = Date.now();
      return reply.send({
        transactionBase64: compiled.serializedBase64,
        blockhash: compiled.blockhash,
        lastValidBlockHeight: compiled.lastValidBlockHeight,
        computeUnitLimit: compiled.computeUnitLimit,
        quotedAtMs: nowMs,
        expiresAtMs: nowMs + MAX_QUOTE_AGE_MS,
        summary: {
          side: series.side === SIDE_CALL ? "covered_call" : "cash_secured_put",
          qtyRaw: qtyRaw.toString(),
          upfrontPremiumIfFilledUsdcRaw: upfrontPremiumUsdcRaw.toString(),
          usdcSwapInRaw: usdcSwapInRaw.toString(),
          pmAmmSwapFeeUsdcRaw: pmAmmSwapFeeUsdcRaw.toString(),
        },
      });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /** POST /api/tx/cancel-ask — Unpausable maker ask cancellation. */
  app.post<{
    Body: { maker: string; seriesPda: string; slotId: string };
  }>("/api/tx/cancel-ask", async (req, reply) => {
    try {
      const maker = new PublicKey(req.body.maker);
      const series = await cfg.sdk.fetchSeries(new PublicKey(req.body.seriesPda));
      if (!series) {
        return reply.code(404).send({ error: "OptionSeries not found" });
      }
      const cancelIx = await cfg.sdk.buildCancelAskIx({
        maker,
        series,
        slotId: BigInt(req.body.slotId),
      });
      const compiled = await compileSimulatedV0Tx({
        rpc: cfg.rpc,
        payer: maker,
        instructions: [cancelIx],
      });
      const nowMs = Date.now();
      return reply.send({
        transactionBase64: compiled.serializedBase64,
        blockhash: compiled.blockhash,
        lastValidBlockHeight: compiled.lastValidBlockHeight,
        computeUnitLimit: compiled.computeUnitLimit,
        quotedAtMs: nowMs,
        expiresAtMs: nowMs + MAX_QUOTE_AGE_MS,
      });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /** POST /api/tx/settle-writer — Unpausable permissionless writer settlement. */
  app.post<{
    Body: { cranker: string; writer: string; seriesPda: string };
  }>("/api/tx/settle-writer", async (req, reply) => {
    try {
      const cranker = new PublicKey(req.body.cranker);
      const writer = new PublicKey(req.body.writer);
      const series = await cfg.sdk.fetchSeries(new PublicKey(req.body.seriesPda));
      if (!series) {
        return reply.code(404).send({ error: "OptionSeries not found" });
      }
      const settleIxs = await cfg.sdk.buildSettleWriterIxs({
        cranker,
        writer,
        series,
      });
      const compiled = await compileSimulatedV0Tx({
        rpc: cfg.rpc,
        payer: cranker,
        instructions: settleIxs,
      });
      const nowMs = Date.now();
      return reply.send({
        transactionBase64: compiled.serializedBase64,
        blockhash: compiled.blockhash,
        lastValidBlockHeight: compiled.lastValidBlockHeight,
        computeUnitLimit: compiled.computeUnitLimit,
        quotedAtMs: nowMs,
        expiresAtMs: nowMs + MAX_QUOTE_AGE_MS,
      });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /** POST /api/tx/exercise-atomic — Self-funded Atomic Exercise (or standalone physical exercise). */
  app.post<{
    Body: {
      exerciser: string;
      seriesPda: string;
      qtyRaw: string;
      mode?: "atomic" | "physical";
      slippageBps?: number;
    };
  }>("/api/tx/exercise-atomic", async (req, reply) => {
    try {
      const exerciser = new PublicKey(req.body.exerciser);
      const seriesPda = new PublicKey(req.body.seriesPda);
      const qtyRaw = BigInt(req.body.qtyRaw);
      const mode = req.body.mode ?? "atomic";

      const series = await cfg.sdk.fetchSeries(seriesPda);
      if (!series) {
        return reply.code(404).send({ error: "OptionSeries not found" });
      }

      const fetchedAtMs = Date.now();
      const marketAccount = await cfg.sdk.pmAmm.fetchMarket(series.pmAmmMarket);
      if (!marketAccount) {
        return reply.code(404).send({ error: "Underlying pm-AMM market not found" });
      }

      let instructions;
      let expectedNetUsdcRaw = 0n;
      let minNetUsdcRaw = 0n;
      let pmAmmSwapFeeUsdcRaw = 0;

      if (mode === "physical") {
        instructions = await cfg.sdk.buildPhysicalExerciseIxs({
          exerciser,
          series,
          qtyRaw,
        });
      } else {
        const res = await cfg.sdk.buildAtomicExerciseIxs({
          exerciser,
          marketPda: series.pmAmmMarket,
          marketAccount,
          series,
          qtyRaw,
          slippageBps: req.body.slippageBps ?? 100,
        });
        instructions = res.instructions;
        expectedNetUsdcRaw = res.expectedNetUsdcRaw;
        minNetUsdcRaw = res.minNetUsdcRaw;
        pmAmmSwapFeeUsdcRaw = res.pmAmmSwapFeeUsdcRaw;
      }

      const compiled = await compileSimulatedV0Tx({
        rpc: cfg.rpc,
        payer: exerciser,
        instructions,
      });

      const kq = computeKeeperQuote({
        market: marketAccount,
        side: series.side,
        strikeBps: series.strikeBps,
        optionExpiryTs: series.optionExpiryTs,
        eventExpiryTs: series.eventExpiryTs,
        marketFetchedAtMs: fetchedAtMs,
        nowMs: fetchedAtMs,
      });
      const bvnFairValueRaw = floorMulDiv(qtyRaw, kq.bvnFairRaw, PRICE_SCALE);
      const forfeitedTimeValueRaw =
        bvnFairValueRaw > expectedNetUsdcRaw ? bvnFairValueRaw - expectedNetUsdcRaw : 0n;

      return reply.send({
        transactionBase64: compiled.serializedBase64,
        blockhash: compiled.blockhash,
        lastValidBlockHeight: compiled.lastValidBlockHeight,
        computeUnitLimit: compiled.computeUnitLimit,
        quotedAtMs: fetchedAtMs,
        expiresAtMs: fetchedAtMs + MAX_QUOTE_AGE_MS,
        breakdown: {
          mode,
          bvnFairValueUsdcRaw: bvnFairValueRaw.toString(),
          expectedNetUsdcRaw: expectedNetUsdcRaw.toString(),
          minNetUsdcRaw: minNetUsdcRaw.toString(),
          forfeitedTimeValueUsdcRaw: forfeitedTimeValueRaw.toString(),
          pmAmmSwapFeeUsdcRaw: pmAmmSwapFeeUsdcRaw.toString(),
        },
      });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /**
   * POST /api/tx/sell-position — Atomic Early Take-Profit (Keeper Buyback).
   * Builds the strict 2-SPL-transfer v0 tx and requests internal co-signature from `keeper-worker`.
   */
  app.post<{
    Body: {
      seller: string;
      seriesPda: string;
      qtyRaw: string;
    };
  }>("/api/tx/sell-position", async (req, reply) => {
    try {
      if (!cfg.keeperPubkey || !cfg.keeperInternalUrl) {
        return reply.code(503).send({ error: "Keeper buyback co-signer is not configured" });
      }

      const seller = new PublicKey(req.body.seller);
      const seriesPda = new PublicKey(req.body.seriesPda);
      const qtyRaw = BigInt(req.body.qtyRaw);

      const series = await cfg.sdk.fetchSeries(seriesPda);
      if (!series) {
        return reply.code(404).send({ error: "OptionSeries not found" });
      }
      const fetchedAtMs = Date.now();
      const market = await cfg.sdk.pmAmm.fetchMarket(series.pmAmmMarket);
      if (!market) {
        return reply.code(404).send({ error: "Underlying pm-AMM market not found" });
      }

      const kq = computeKeeperQuote({
        market,
        side: series.side,
        strikeBps: series.strikeBps,
        optionExpiryTs: series.optionExpiryTs,
        eventExpiryTs: series.eventExpiryTs,
        marketFetchedAtMs: fetchedAtMs,
        nowMs: fetchedAtMs,
      });

      const usdcPayoutRaw = floorMulDiv(qtyRaw, kq.earlyTakeProfitBidPerUnitRaw, PRICE_SCALE);
      if (usdcPayoutRaw <= 0n) {
        return reply.code(400).send({ error: "Early Take-Profit bid is zero for requested qty" });
      }

      const sellerPosAta = getAssociatedTokenAddressSync(
        series.positionMint,
        seller,
        true,
        TOKEN_PROGRAM_ID,
      );
      const keeperPosAta = getAssociatedTokenAddressSync(
        series.positionMint,
        cfg.keeperPubkey,
        true,
        TOKEN_PROGRAM_ID,
      );
      const keeperQuoteAta = getAssociatedTokenAddressSync(
        cfg.quoteMint,
        cfg.keeperPubkey,
        true,
        TOKEN_PROGRAM_ID,
      );
      const sellerQuoteAta = getAssociatedTokenAddressSync(
        cfg.quoteMint,
        seller,
        true,
        TOKEN_PROGRAM_ID,
      );

      // Strict allowlist: ONLY ComputeBudget + EXACTLY 2 SPL Transfers
      const transferOptionIx = createTransferInstruction(
        sellerPosAta,
        keeperPosAta,
        seller,
        qtyRaw,
        [],
        TOKEN_PROGRAM_ID,
      );
      const transferUsdcIx = createTransferInstruction(
        keeperQuoteAta,
        sellerQuoteAta,
        cfg.keeperPubkey,
        usdcPayoutRaw,
        [],
        TOKEN_PROGRAM_ID,
      );

      const compiled = await compileSimulatedV0Tx({
        rpc: cfg.rpc,
        payer: seller,
        instructions: [transferOptionIx, transferUsdcIx],
        overrideComputeUnits: 80_000,
      });

      const cosignRes = await fetchFn(`${cfg.keeperInternalUrl}/internal/cosign-take-profit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          seriesPda: seriesPda.toBase58(),
          transactionBase64: compiled.serializedBase64,
        }),
      });
      const cosignJson = (await cosignRes.json()) as {
        ok?: boolean;
        cosignedTransactionBase64?: string;
        error?: string;
        expiresAtMs?: number;
      };
      if (!cosignRes.ok || !cosignJson.ok || !cosignJson.cosignedTransactionBase64) {
        return reply.code(400).send({
          error: cosignJson.error ?? "Keeper rejected Early Take-Profit co-sign",
        });
      }

      return reply.send({
        transactionBase64: cosignJson.cosignedTransactionBase64,
        blockhash: compiled.blockhash,
        lastValidBlockHeight: compiled.lastValidBlockHeight,
        computeUnitLimit: compiled.computeUnitLimit,
        optionQtyRaw: qtyRaw.toString(),
        usdcPayoutRaw: usdcPayoutRaw.toString(),
        quotedAtMs: fetchedAtMs,
        expiresAtMs: cosignJson.expiresAtMs ?? fetchedAtMs + MAX_QUOTE_AGE_MS,
      });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /**
   * POST /api/devnet/shock — Strictly disabled on Mainnet (HTTP 403).
   * On Devnet, sends an HMAC-signed localhost request to `devnet-shock`.
   */
  app.post<{
    Body: { marketPda: string; direction: "pump_yes" | "dump_yes"; amountUsdcRaw?: number };
  }>("/api/devnet/shock", async (req, reply) => {
    if (cfg.cluster !== "devnet") {
      return reply.code(403).send({
        error: "Breaking News Shock is strictly disabled on Mainnet Beta",
      });
    }
    if (!cfg.devnetShockUrl || !cfg.devnetShockHmacSecret) {
      return reply.code(503).send({ error: "Devnet shock worker is not configured" });
    }

    const rawBody = JSON.stringify(req.body ?? {});
    const timestampSec = Math.floor(Date.now() / 1000);
    const sig = signShockRequest(cfg.devnetShockHmacSecret, timestampSec, rawBody);

    const res = await fetchFn(`${cfg.devnetShockUrl}/internal/shock/execute`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-shock-timestamp": String(timestampSec),
        "x-shock-signature": sig,
      },
      body: rawBody,
    });
    const payload = await res.json();
    marketsCache = null;
    return reply.code(res.status).send(payload);
  });

  /** GET /api/predict-markets — Scans active, verified, live-odds `$PREDICT` markets on-chain for 1-click listing. */
  app.get<{ Querystring: { limit?: string } }>("/api/predict-markets", async (req, reply) => {
    try {
      const limit = Math.min(200, Math.max(5, Number(req.query?.limit ?? 80)));
      const spotPrices = await getSpotPrices();
      const [activeMarkets, allSeries] = await Promise.all([
        cfg.sdk.pmAmm.fetchActiveMarketsSummary({
          minSecondsLeft: 3_600,
          maxStaleAccrualSecs: cfg.cluster === "devnet" ? 12 * 3_600 : undefined,
          minLiquidityUsdc: cfg.cluster === "devnet" ? 200 : 0.01,
          limit,
          excludeSyntheticFeeds: true,
          spotPrices,
          excludeUncalibratedAuthorities: true,
        }),
        cfg.sdk.fetchAllSeries().catch(() => []),
      ]);
      const seriesCountByMarket = new Map<string, number>();
      for (const s of allSeries) {
        const key = s.pmAmmMarket.toBase58();
        seriesCountByMarket.set(key, (seriesCountByMarket.get(key) ?? 0) + 1);
      }
      return reply.send({
        cluster: cfg.cluster,
        totalReturned: activeMarkets.length,
        markets: activeMarkets.map((m) => ({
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
          existingSeriesCount: seriesCountByMarket.get(m.marketPda.toBase58()) ?? 0,
        })),
      });
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /** POST /api/tx/create-series — Compiles unsigned simulated-CU v0 batches for permissionless `create_series`. */
  app.post<{
    Body: {
      payer: string;
      marketPda: string;
      strikesBps: number[];
      optionExpiryTs: number;
    };
  }>("/api/tx/create-series", async (req, reply) => {
    try {
      const payer = new PublicKey(req.body.payer);
      const marketPda = new PublicKey(req.body.marketPda);
      const strikesBps = (req.body.strikesBps ?? []).map(Number);
      const optionExpiryTs = Number(req.body.optionExpiryTs);
      if (strikesBps.length === 0) {
        return reply.code(400).send({ error: "Provide at least one strikeBps" });
      }
      const mAcc = await cfg.sdk.pmAmm.fetchMarket(marketPda);
      if (!mAcc) {
        return reply.code(404).send({ error: "$PREDICT market account not found on-chain" });
      }
      const existingSeries = await cfg.sdk.fetchAllSeries().catch(() => []);
      const plan = await cfg.sdk.buildCreateOptionChainBatches({
        payer,
        pmAmmMarket: marketPda,
        yesMint: mAcc.yesMint,
        strikesBps,
        optionExpiryTs,
        existingSeries,
      });

      const compiledBatches = [];
      for (const batchIxs of plan.batches) {
        const compiled = await compileSimulatedV0Tx({
          rpc: cfg.rpc,
          payer,
          instructions: batchIxs,
        });
        compiledBatches.push({
          transactionBase64: compiled.serializedBase64,
          blockhash: compiled.blockhash,
          lastValidBlockHeight: compiled.lastValidBlockHeight,
          computeUnitLimit: compiled.computeUnitLimit,
        });
      }

      marketsCache = null;
      const nowMs = Date.now();
      return reply.send({
        quotedAtMs: nowMs,
        expiresAtMs: nowMs + MAX_QUOTE_AGE_MS,
        batches: compiledBatches,
        targetSeries: plan.targetSeries.map((t) => ({
          side: t.side,
          strikeBps: t.strikeBps,
          seriesPda: t.seriesPda.toBase58(),
          positionMint: t.positionMint.toBase58(),
          alreadyExists: t.alreadyExists,
        })),
      });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /** POST /api/tx/create-market — Compiles unsigned simulated-CU v0 tx for creating a new `$PREDICT` market. */
  app.post<{
    Body: {
      authority: string;
      name: string;
      durationSecs: number;
      initialPriceBps: number;
      depositUsdc: number;
    };
  }>("/api/tx/create-market", async (req, reply) => {
    try {
      const authority = new PublicKey(req.body.authority);
      const built = await cfg.sdk.pmAmm.buildCreateMarketIxs({
        authority,
        name: req.body.name,
        durationSecs: Number(req.body.durationSecs),
        initialPriceBps: Number(req.body.initialPriceBps),
        depositUsdc: Number(req.body.depositUsdc),
      });
      const compiled = await compileSimulatedV0Tx({
        rpc: cfg.rpc,
        payer: authority,
        instructions: built.instructions,
      });
      marketsCache = null;
      const nowMs = Date.now();
      return reply.send({
        transactionBase64: compiled.serializedBase64,
        blockhash: compiled.blockhash,
        lastValidBlockHeight: compiled.lastValidBlockHeight,
        computeUnitLimit: compiled.computeUnitLimit,
        marketId: built.marketId,
        marketPda: built.marketPda.toBase58(),
        yesMint: built.yesMint.toBase58(),
        noMint: built.noMint.toBase58(),
        endTs: built.endTs,
        quotedAtMs: nowMs,
        expiresAtMs: nowMs + MAX_QUOTE_AGE_MS,
      });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /** POST /api/tx/record — Records confirmed transactions into segmented SQLite ledger. */
  app.post<{
    Body: {
      signature: string;
      wallet: string;
      txType: IndexedTxType;
      segment?: TractionSegment;
      isPmAmmSwap?: boolean;
      pmAmmVolumeUsdcRaw?: string;
      pmAmmFeeUsdcRaw?: string;
      notionalUsdcRaw?: string;
      seriesPda?: string;
      marketPda?: string;
    };
  }>("/api/tx/record", async (req, reply) => {
    try {
      const { signature, wallet, txType } = req.body;
      if (!signature || !wallet || !txType) {
        return reply.code(400).send({ error: "signature, wallet, and txType are required" });
      }
      const status = await cfg.rpc.withReadFailover((conn) =>
        conn.getSignatureStatus(signature, { searchTransactionHistory: true }),
      );
      if (!status.value || status.value.err) {
        return reply.code(400).send({ error: "Transaction not confirmed or failed on-chain" });
      }

      const result = cfg.db.recordTransaction({
        signature,
        cluster: cfg.cluster,
        slot: status.value.slot,
        blockTime: Math.floor(Date.now() / 1000),
        wallet,
        txType,
        segment:
          cfg.cluster === "devnet"
            ? "devnet_sandbox"
            : (req.body.segment ?? "external_organic"),
        isPmAmmSwap: Boolean(req.body.isPmAmmSwap),
        pmAmmVolumeUsdcRaw: BigInt(req.body.pmAmmVolumeUsdcRaw ?? "0"),
        pmAmmFeeUsdcRaw: BigInt(req.body.pmAmmFeeUsdcRaw ?? "0"),
        notionalUsdcRaw: BigInt(req.body.notionalUsdcRaw ?? "0"),
        seriesPda: req.body.seriesPda ?? null,
        marketPda: req.body.marketPda ?? null,
        commitment:
          status.value.confirmationStatus === "finalized" ? "finalized" : "confirmed",
      });

      marketsCache = null;
      return reply.send({ ok: true, ...result });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /** GET /api/perps/markets — Live on-chain Resolution-Aware Event Perp markets & solvency telemetry. */
  app.get("/api/perps/markets", async (_req, reply) => {
    try {
      const perpsSdk = cfg.perpsSdk;
      const fetchedAtMs = Date.now();
      const nowSec = Math.floor(fetchedAtMs / 1000);
      if (!perpsSdk) {
        return reply.send({ cluster: cfg.cluster, fetchedAtMs, markets: [] });
      }
      const perpAccounts = await perpsSdk.fetchAllPerpMarkets().catch(() => []);
      const curatedByPda = new Map(cfg.markets.map((m) => [m.marketPda, m]));
      const pmAmmPdas = perpAccounts.map((p) => p.pmAmmMarket);
      const pmAmmAccs =
        pmAmmPdas.length > 0
          ? await cfg.sdk.pmAmm.fetchMarketsBatched(pmAmmPdas).catch(() => pmAmmPdas.map(() => null))
          : [];

      const items = await Promise.all(
        perpAccounts.map(async (p, idx) => {
          const pmPdaStr = p.pmAmmMarket.toBase58();
          const mAcc = pmAmmAccs[idx] ?? null;
          const curated = curatedByPda.get(pmPdaStr);
          const st = mAcc ? marketState(mAcc, nowSec) : null;
          const question =
            curated?.question ||
            (mAcc ? decodeMarketQuestion(mAcc.name) : "") ||
            `Market ${pmPdaStr.slice(0, 8)}…`;
          const inferred = inferResolutionMetadata(
            question,
            curated?.resolutionAuthority || mAcc?.authority.toBase58() || "Spark $PREDICT",
            cfg.cluster,
          );
          const vaultBal = await cfg.rpc
            .withReadFailover((c) => getAccount(c, p.usdcVault, "confirmed", TOKEN_PROGRAM_ID))
            .then((a) => a.amount)
            .catch(() => 0n);

          const indexPrice = st ? st.price : p.indexPriceBps / 10_000;
          const secsToCutoff = Math.max(0, p.resolutionCutoffTs - nowSec);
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

          return {
            perpMarketPda: p.address.toBase58(),
            pmAmmMarketPda: pmPdaStr,
            question,
            category: curated?.category ?? inferred.category,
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
            userLpSharesRaw: "0",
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
          };
        }),
      );

      return reply.send({
        cluster: cfg.cluster,
        fetchedAtMs,
        expiresAtMs: fetchedAtMs + MAX_QUOTE_AGE_MS,
        markets: items,
      });
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /** GET /api/perps/positions/:wallet — Live isolated Event Perp positions for a wallet. */
  app.get<{ Params: { wallet: string } }>("/api/perps/positions/:wallet", async (req, reply) => {
    try {
      const trader = new PublicKey(req.params.wallet);
      const fetchedAtMs = Date.now();
      const nowSec = Math.floor(fetchedAtMs / 1000);
      const perpsSdk = cfg.perpsSdk;
      if (!perpsSdk) {
        return reply.send({ wallet: trader.toBase58(), cluster: cfg.cluster, fetchedAtMs, positions: [] });
      }
      const [positions, perpMarkets] = await Promise.all([
        perpsSdk.fetchAllPositions(trader).catch(() => []),
        perpsSdk.fetchAllPerpMarkets().catch(() => []),
      ]);
      const marketByPda = new Map(perpMarkets.map((m) => [m.address.toBase58(), m]));
      const curatedByPmPda = new Map(cfg.markets.map((m) => [m.marketPda, m]));

      const views = positions.map((pos) => {
        const mkt = marketByPda.get(pos.perpMarket.toBase58());
        const isLong = pos.side === PERP_SIDE_LONG;
        const markBps = mkt
          ? mkt.isCutoffSettled
            ? mkt.settledFinalBps
            : mkt.markPriceBps
          : pos.entryPriceBps;
        const diffBps = isLong ? BigInt(markBps - pos.entryPriceBps) : BigInt(pos.entryPriceBps - markBps);
        const unrealizedPnl = (pos.qty * diffBps) / 10_000n;
        const cumF = mkt ? (isLong ? mkt.cumFundingLong : mkt.cumFundingShort) : pos.entryCumFunding;
        const fundingOwed = (pos.qty * (cumF - pos.entryCumFunding)) / (PERP_FUNDING_SCALE * PRICE_SCALE);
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
        const pmPdaStr = mkt?.pmAmmMarket.toBase58() ?? "";

        return {
          positionPda: pos.address.toBase58(),
          perpMarketPda: pos.perpMarket.toBase58(),
          pmAmmMarketPda: pmPdaStr,
          question: curatedByPmPda.get(pmPdaStr)?.question ?? `Event Perp ${pmPdaStr.slice(0, 8)}…`,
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
          cutoffSettleable: Boolean(mkt && (mkt.isCutoffSettled || nowSec >= mkt.resolutionCutoffTs)),
          openedTs: pos.openedTs,
        };
      });

      return reply.send({
        wallet: trader.toBase58(),
        cluster: cfg.cluster,
        fetchedAtMs,
        expiresAtMs: fetchedAtMs + MAX_QUOTE_AGE_MS,
        positions: views,
      });
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return app;
}

async function runCli(): Promise<void> {
  const cluster = (process.env.CLUSTER as ClusterName) ?? "devnet";
  const quoteMint = cluster === "mainnet-beta" ? MAINNET_USDC_MINT : DEVNET_USDC_MINT;
  const programId = process.env.PROB_OPTION_PROGRAM_ID
    ? new PublicKey(process.env.PROB_OPTION_PROGRAM_ID)
    : PROB_OPTION_PROGRAM_ID;
  const perpsProgramId = process.env.PROB_PERPS_PROGRAM_ID
    ? new PublicKey(process.env.PROB_PERPS_PROGRAM_ID)
    : PROB_PERPS_PROGRAM_ID;
  const port = Number(process.env.API_PORT ?? 8787);
  const dbPath = process.env.SQLITE_DB_PATH ?? "./data/prob_option.sqlite";

  const rpc = createRpcFailoverFromEnv(process.env, cluster);
  await rpc.withReadFailover((c) => c.getSlot("confirmed")).catch(() => null);
  const sdk = new ProbOptionClient({
    connection: rpc.getReadConnection(),
    quoteMint,
    programId,
  });
  const perpsSdk = new ProbPerpsClient({
    connection: rpc.getReadConnection(),
    quoteMint,
    programId: perpsProgramId,
  });
  const db = new ProbOptionDb(dbPath);
  const markets = loadCuratedMarkets(cluster);

  // Startup backfill from finalized RPC signatures
  await db
    .backfillProgramSignatures({
      connection: rpc.getReadConnection(),
      programId,
      cluster,
      limit: 25,
    })
    .catch((err) => console.warn("[api-indexer] startup backfill warning:", err));

  const app = createApiIndexerApp({
    cluster,
    rpc,
    sdk,
    perpsSdk,
    db,
    quoteMint,
    markets,
    keeperPubkey: process.env.KEEPER_PUBKEY ? new PublicKey(process.env.KEEPER_PUBKEY) : undefined,
    keeperInternalUrl: process.env.KEEPER_INTERNAL_URL ?? "http://127.0.0.1:8788",
    devnetShockUrl: process.env.DEVNET_SHOCK_URL ?? "http://127.0.0.1:8789",
    devnetShockHmacSecret: process.env.DEVNET_SHOCK_HMAC_SECRET,
  });

  await app.listen({ host: "0.0.0.0", port });
  console.log(
    `[api-indexer] Public keyless API listening on http://0.0.0.0:${port} (cluster=${cluster}, markets=${markets.length})`,
  );
}

const isDirectEntry =
  process.argv[1] &&
  (process.argv[1].endsWith("api-indexer.ts") || process.argv[1].endsWith("api-indexer.js"));
if (isDirectEntry) {
  runCli().catch((err) => {
    console.error("[api-indexer] fatal:", err);
    process.exit(1);
  });
}
