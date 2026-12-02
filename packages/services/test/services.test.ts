import {
  createApproveInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import BN from "bn.js";
import { describe, expect, it, vi } from "vitest";
import type { MarketAccount } from "@pm-amm/sdk";
import {
  derivePmAmmNoMintPda,
  derivePmAmmYesMintPda,
  deriveSeriesPdas,
  DEVNET_USDC_MINT,
  MAINNET_USDC_MINT,
  PM_AMM_PROGRAM_ID,
  PROB_OPTION_PROGRAM_ID,
  ProbOptionClient,
  RpcFailoverManager,
  SIDE_CALL,
  type DecodedOptionSeries,
} from "@prob-option/sdk";
import {
  assertDevnetShockAllowed,
  compileSimulatedV0Tx,
  computeKeeperQuote,
  createApiIndexerApp,
  createDevnetShockApp,
  MainnetShockForbiddenError,
  ProbOptionDb,
  signShockRequest,
  StaleMarketStateError,
  validateEarlyTakeProfitTx,
  verifyShockSignature,
} from "../src/index.js";

function numberToI80F48(val: number): BN {
  const scale = 2n ** 64n;
  const intPart = BigInt(Math.trunc(val));
  const fracPart = BigInt(Math.round((val - Math.trunc(val)) * Number(1n << 48n))) << 16n;
  return new BN((intPart * scale + fracPart).toString());
}

function makeTestMarket(nowSec: number, spotPrice = 0.5): { marketPda: PublicKey; account: MarketAccount } {
  const marketPda = Keypair.generate().publicKey;
  const endTs = nowSec + 14 * 86_400;
  const lZero = 500_000;
  const lEff = lZero * Math.sqrt(endTs - nowSec);
  const phi0 = 1 / Math.sqrt(2 * Math.PI);
  let u = 0;
  if (Math.abs(spotPrice - 0.8) < 1e-6) u = 0.8416212335729143;
  const phiU = Math.exp(-0.5 * u * u) * phi0;
  const base = u * spotPrice + phiU;
  const y = lEff * base;
  const x = lEff * (base - u);

  return {
    marketPda,
    account: {
      authority: Keypair.generate().publicKey,
      marketId: new BN(1),
      collateralMint: MAINNET_USDC_MINT,
      yesMint: derivePmAmmYesMintPda(marketPda, PM_AMM_PROGRAM_ID),
      noMint: derivePmAmmNoMintPda(marketPda, PM_AMM_PROGRAM_ID),
      vault: Keypair.generate().publicKey,
      startTs: new BN(nowSec - 3600),
      endTs: new BN(endTs),
      lZero: numberToI80F48(lZero),
      reserveYes: numberToI80F48(x),
      reserveNo: numberToI80F48(y),
      lastAccrualTs: new BN(nowSec),
      cumYesPerShare: new BN(0),
      cumNoPerShare: new BN(0),
      totalYesDistributed: new BN(0),
      totalNoDistributed: new BN(0),
      totalLpShares: new BN(0),
      resolved: false,
      winningSide: 0,
      bump: 255,
      name: Array(64).fill(0),
      initialPriceBps: 5000,
      group: PublicKey.default,
    } as unknown as MarketAccount,
  };
}

function makeActiveSeries(marketPda: PublicKey, nowSec: number): DecodedOptionSeries {
  const pdas = deriveSeriesPdas(marketPda, SIDE_CALL, 5000, nowSec + 7 * 86_400);
  return {
    address: pdas.series,
    pmAmmMarket: marketPda,
    yesMint: derivePmAmmYesMintPda(marketPda, PM_AMM_PROGRAM_ID),
    quoteMint: MAINNET_USDC_MINT,
    positionMint: pdas.positionMint,
    collateralVault: pdas.collateralVault,
    settlementVault: pdas.settlementVault,
    optionExpiryTs: nowSec + 7 * 86_400,
    eventExpiryTs: nowSec + 14 * 86_400,
    openInterest: 50_000_000n,
    unsettledAssigned: 0n,
    assignmentProduct: 1_000_000_000_000n,
    nextSlotId: 2n,
    assignmentEpoch: 0,
    strikeBps: 5000,
    side: SIDE_CALL,
    bump: pdas.seriesBump,
    asks: [],
    writers: [],
  };
}

function buildV0(payer: PublicKey, ixs: import("@solana/web3.js").TransactionInstruction[]): VersionedTransaction {
  const msg = new TransactionMessage({
    payerKey: payer,
    recentBlockhash: "11111111111111111111111111111111",
    instructions: ixs,
  }).compileToV0Message();
  return new VersionedTransaction(msg);
}

describe("@prob-option/services — Dual-RPC Failover & Simulated-CU v0 Compiler", () => {
  it("trips OrbitFlare -> Helius on 2 consecutive errors or 429/401 and compiles simulated CU * 1.15", async () => {
    const fakeOrbit = {
      getLatestBlockhash: vi.fn().mockRejectedValue(new Error("429 Too Many Requests")),
      simulateTransaction: vi.fn(),
    } as unknown as Connection;
    const fakeHelius = {
      getLatestBlockhash: vi.fn().mockResolvedValue({
        blockhash: "11111111111111111111111111111111",
        lastValidBlockHeight: 12345,
      }),
      simulateTransaction: vi.fn().mockResolvedValue({
        value: { err: null, unitsConsumed: 200_000, logs: [] },
      }),
    } as unknown as Connection;

    const rpc = new RpcFailoverManager({
      orbitflareRpcUrl: "https://orbit.example",
      heliusRpcUrl: "https://helius.example",
      connectionFactory: (url) => (url.includes("orbit") ? fakeOrbit : fakeHelius),
    });

    const payer = Keypair.generate().publicKey;
    const compiled = await compileSimulatedV0Tx({
      rpc,
      payer,
      instructions: [
        SystemProgram.transfer({
          fromPubkey: payer,
          toPubkey: Keypair.generate().publicKey,
          lamports: 1_000,
        }),
      ],
    });

    // 429 on OrbitFlare immediately tripped failover to Helius
    expect(rpc.getActiveReadProvider()).toBe("helius");
    expect(compiled.simulatedUnits).toBe(200_000);
    // 200_000 * 1.15 = 230_000
    expect(compiled.computeUnitLimit).toBe(230_000);
    expect(compiled.serializedBase64.length).toBeGreaterThan(20);
  });
});

describe("@prob-option/services — SQLite Slot-Aware Dedup & Strictly Segmented Metrics", () => {
  it("deduplicates slots/signatures, separates Mainnet segments, and strictly excludes Devnet & shock trades", () => {
    const db = new ProbOptionDb(":memory:");

    // Mainnet External Organic Protected Bet (real pm-AMM swap)
    const r1 = db.recordTransaction({
      signature: "sig-organic-1",
      cluster: "mainnet-beta",
      slot: 100,
      blockTime: 1700000001,
      wallet: "WalletOrganic1",
      txType: "protected_bet",
      segment: "external_organic",
      isPmAmmSwap: true,
      pmAmmVolumeUsdcRaw: 10_000_000n,
      pmAmmFeeUsdcRaw: 200_000n,
      notionalUsdcRaw: 10_000_000n,
      commitment: "confirmed",
    });
    expect(r1).toEqual({ inserted: true, upgraded: false });

    // Re-ingest same signature at finalized -> upgrades commitment, NEVER double counts!
    const r1Dup = db.recordTransaction({
      signature: "sig-organic-1",
      cluster: "mainnet-beta",
      slot: 105,
      blockTime: 1700000001,
      wallet: "WalletOrganic1",
      txType: "protected_bet",
      segment: "external_organic",
      isPmAmmSwap: true,
      pmAmmVolumeUsdcRaw: 10_000_000n,
      pmAmmFeeUsdcRaw: 200_000n,
      notionalUsdcRaw: 10_000_000n,
      commitment: "finalized",
    });
    expect(r1Dup).toEqual({ inserted: false, upgraded: true });

    // Mainnet Incentivized & Team/Test
    db.recordTransaction({
      signature: "sig-inc-1",
      cluster: "mainnet-beta",
      slot: 106,
      blockTime: 1700000002,
      wallet: "WalletInc1",
      txType: "buy_option",
      segment: "incentivized",
      isPmAmmSwap: false, // direct option buy is NOT counted as a pm-AMM swap!
      pmAmmVolumeUsdcRaw: 5_000_000n,
      pmAmmFeeUsdcRaw: 100_000n,
      notionalUsdcRaw: 5_000_000n,
      commitment: "finalized",
    });
    db.recordTransaction({
      signature: "sig-team-1",
      cluster: "mainnet-beta",
      slot: 107,
      blockTime: 1700000003,
      wallet: "WalletTeam1",
      txType: "protected_bet",
      segment: "team_test",
      isPmAmmSwap: true,
      pmAmmVolumeUsdcRaw: 2_000_000n,
      pmAmmFeeUsdcRaw: 40_000n,
      notionalUsdcRaw: 2_000_000n,
      commitment: "finalized",
    });

    // Devnet sandbox + Devnet shock attempts (even if caller mistakenly passes external_organic!)
    db.recordTransaction({
      signature: "sig-devnet-1",
      cluster: "devnet",
      slot: 500,
      blockTime: 1700000010,
      wallet: "BurnerWallet1",
      txType: "protected_bet",
      segment: "external_organic", // MUST be forced to devnet_sandbox
      isPmAmmSwap: true,
      pmAmmVolumeUsdcRaw: 500_000_000n,
      pmAmmFeeUsdcRaw: 10_000_000n,
      notionalUsdcRaw: 500_000_000n,
      commitment: "finalized",
    });
    db.recordTransaction({
      signature: "sig-shock-1",
      cluster: "mainnet-beta",
      slot: 501,
      blockTime: 1700000011,
      wallet: "ShockWallet",
      txType: "devnet_shock",
      segment: "external_organic",
      isPmAmmSwap: true,
      pmAmmVolumeUsdcRaw: 999_000_000n,
      pmAmmFeeUsdcRaw: 19_980_000n,
      notionalUsdcRaw: 999_000_000n,
      commitment: "finalized",
    });

    const scorecard = db.getMainnetScorecard();
    expect(scorecard.devnetStrictlyExcluded).toBe(true);
    expect(scorecard.segments.external_organic.uniqueWallets).toBe(1);
    expect(scorecard.segments.external_organic.realPmAmmSwaps).toBe(1);
    expect(scorecard.segments.external_organic.pmAmmVolumeUsdcRaw).toBe("10000000");
    expect(scorecard.segments.external_organic.pmAmmFeesUsdcRaw).toBe("200000");

    // Non-swap option buy has 0 pm-AMM swaps/volume
    expect(scorecard.segments.incentivized.totalTxs).toBe(1);
    expect(scorecard.segments.incentivized.realPmAmmSwaps).toBe(0);
    expect(scorecard.segments.incentivized.pmAmmVolumeUsdcRaw).toBe("0");

    expect(scorecard.segments.team_test.uniqueWallets).toBe(1);
    expect(scorecard.segments.team_test.pmAmmVolumeUsdcRaw).toBe("2000000");

    // Devnet telemetry tracked separately
    const sandbox = db.getDevnetSandboxStats();
    expect(sandbox.excludedFromMainnetScorecard).toBe(true);
    expect(sandbox.totalSandboxTxs).toBe(1);
    db.close();
  });
});

describe("@prob-option/services — Keeper Quoter & Early Take-Profit Allowlist Validator", () => {
  it("rejects stale (>15s) market quotes and floors asks above executable intrinsic + spread", () => {
    const nowMs = 1_800_000_000_000;
    const nowSec = Math.floor(nowMs / 1000);
    const { account } = makeTestMarket(nowSec, 0.8); // deep ITM Call for K=50%

    // Stale (>15s) market snapshot must throw StaleMarketStateError
    expect(() =>
      computeKeeperQuote({
        market: account,
        side: SIDE_CALL,
        strikeBps: 5000,
        optionExpiryTs: nowSec + 7 * 86_400,
        eventExpiryTs: nowSec + 14 * 86_400,
        marketFetchedAtMs: nowMs - 15_001,
        nowMs,
      }),
    ).toThrow(StaleMarketStateError);

    const fresh = computeKeeperQuote({
      market: account,
      side: SIDE_CALL,
      strikeBps: 5000,
      optionExpiryTs: nowSec + 7 * 86_400,
      eventExpiryTs: nowSec + 14 * 86_400,
      marketFetchedAtMs: nowMs - 2_000,
      nowMs,
    });

    expect(fresh.askPricePerUnitRaw).toBeGreaterThan(fresh.executableIntrinsicPerUnitRaw);
    expect(fresh.askPricePerUnitRaw).toBeLessThanOrEqual(fresh.boundedCeilingRaw);
    expect(fresh.earlyTakeProfitBidPerUnitRaw).toBeLessThan(fresh.bvnFairRaw);
  });

  it("accepts valid 2-transfer Early Take-Profit tx and rejects non-allowlisted ixs, overpriced payouts, cap & buffer violations", () => {
    const nowMs = 1_800_000_000_000;
    const nowSec = Math.floor(nowMs / 1000);
    const { marketPda, account: market } = makeTestMarket(nowSec, 0.5);
    const series = makeActiveSeries(marketPda, nowSec);

    const user = Keypair.generate();
    const keeper = Keypair.generate();
    const userPosAta = getAssociatedTokenAddressSync(series.positionMint, user.publicKey, true, TOKEN_PROGRAM_ID);
    const keeperPosAta = getAssociatedTokenAddressSync(series.positionMint, keeper.publicKey, true, TOKEN_PROGRAM_ID);
    const keeperUsdcAta = getAssociatedTokenAddressSync(MAINNET_USDC_MINT, keeper.publicKey, true, TOKEN_PROGRAM_ID);
    const userUsdcAta = getAssociatedTokenAddressSync(MAINNET_USDC_MINT, user.publicKey, true, TOKEN_PROGRAM_ID);

    const quote = computeKeeperQuote({
      market,
      side: series.side,
      strikeBps: series.strikeBps,
      optionExpiryTs: series.optionExpiryTs,
      eventExpiryTs: series.eventExpiryTs,
      marketFetchedAtMs: nowMs - 1_000,
      nowMs,
    });

    const qty = 10_000_000n; // 10 contracts
    const fairPayout = (qty * quote.earlyTakeProfitBidPerUnitRaw) / 1_000_000n;

    const baseIxs = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 80_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1_000 }),
      createTransferInstruction(userPosAta, keeperPosAta, user.publicKey, qty, [], TOKEN_PROGRAM_ID),
      createTransferInstruction(keeperUsdcAta, userUsdcAta, keeper.publicKey, fairPayout, [], TOKEN_PROGRAM_ID),
    ];

    // 1. Valid 2-transfer Early Take-Profit tx passes
    const validRes = validateEarlyTakeProfitTx({
      transaction: buildV0(user.publicKey, baseIxs),
      keeperPubkey: keeper.publicKey,
      quoteMint: MAINNET_USDC_MINT,
      activeSeries: series,
      market,
      marketFetchedAtMs: nowMs - 1_000,
      maxNotionalPerTxRaw: 25_000_000n,
      keeperUsdcBalanceRaw: 100_000_000n,
      nowMs,
    });
    expect(validRes.ok).toBe(true);
    expect(validRes.usdcPayoutRaw).toBe(fairPayout);

    // 2. Reject non-allowlisted program instruction (e.g. draining keeper SOL)
    expect(() =>
      validateEarlyTakeProfitTx({
        transaction: buildV0(user.publicKey, [
          ...baseIxs,
          SystemProgram.transfer({ fromPubkey: keeper.publicKey, toPubkey: user.publicKey, lamports: 1_000_000 }),
        ]),
        keeperPubkey: keeper.publicKey,
        quoteMint: MAINNET_USDC_MINT,
        activeSeries: series,
        market,
        marketFetchedAtMs: nowMs - 1_000,
        maxNotionalPerTxRaw: 25_000_000n,
        keeperUsdcBalanceRaw: 100_000_000n,
        nowMs,
      }),
    ).toThrow(/Non-allowlisted program/);

    // 3. Reject disallowed SPL Token opcode (Approve)
    expect(() =>
      validateEarlyTakeProfitTx({
        transaction: buildV0(user.publicKey, [
          ...baseIxs,
          createApproveInstruction(keeperUsdcAta, user.publicKey, keeper.publicKey, 999_999_999n, [], TOKEN_PROGRAM_ID),
        ]),
        keeperPubkey: keeper.publicKey,
        quoteMint: MAINNET_USDC_MINT,
        activeSeries: series,
        market,
        marketFetchedAtMs: nowMs - 1_000,
        maxNotionalPerTxRaw: 25_000_000n,
        keeperUsdcBalanceRaw: 100_000_000n,
        nowMs,
      }),
    ).toThrow(/Disallowed SPL Token instruction opcode/);

    // 4. Reject overpriced payout (> fair bid by even 1 micro-USDC)
    expect(() =>
      validateEarlyTakeProfitTx({
        transaction: buildV0(user.publicKey, [
          ComputeBudgetProgram.setComputeUnitLimit({ units: 80_000 }),
          createTransferInstruction(userPosAta, keeperPosAta, user.publicKey, qty, [], TOKEN_PROGRAM_ID),
          createTransferInstruction(keeperUsdcAta, userUsdcAta, keeper.publicKey, fairPayout + 1n, [], TOKEN_PROGRAM_ID),
        ]),
        keeperPubkey: keeper.publicKey,
        quoteMint: MAINNET_USDC_MINT,
        activeSeries: series,
        market,
        marketFetchedAtMs: nowMs - 1_000,
        maxNotionalPerTxRaw: 25_000_000n,
        keeperUsdcBalanceRaw: 100_000_000n,
        nowMs,
      }),
    ).toThrow(/Overpriced Early Take-Profit payout/);

    // 5. Reject payout exceeding Mainnet max_notional_per_tx cap
    expect(() =>
      validateEarlyTakeProfitTx({
        transaction: buildV0(user.publicKey, baseIxs),
        keeperPubkey: keeper.publicKey,
        quoteMint: MAINNET_USDC_MINT,
        activeSeries: series,
        market,
        marketFetchedAtMs: nowMs - 1_000,
        maxNotionalPerTxRaw: fairPayout - 1n,
        keeperUsdcBalanceRaw: 100_000_000n,
        nowMs,
      }),
    ).toThrow(/exceeds max_notional_per_tx/);

    // 6. Reject insufficient keeper USDC buffer
    expect(() =>
      validateEarlyTakeProfitTx({
        transaction: buildV0(user.publicKey, baseIxs),
        keeperPubkey: keeper.publicKey,
        quoteMint: MAINNET_USDC_MINT,
        activeSeries: series,
        market,
        marketFetchedAtMs: nowMs - 1_000,
        maxNotionalPerTxRaw: 25_000_000n,
        keeperUsdcBalanceRaw: fairPayout + 500_000n, // < 1 USDC buffer
        minKeeperUsdcBufferRaw: 1_000_000n,
        nowMs,
      }),
    ).toThrow(/Insufficient keeper USDC buffer/);

    // 7. Reject keeper as fee payer
    expect(() =>
      validateEarlyTakeProfitTx({
        transaction: buildV0(keeper.publicKey, baseIxs),
        keeperPubkey: keeper.publicKey,
        quoteMint: MAINNET_USDC_MINT,
        activeSeries: series,
        market,
        marketFetchedAtMs: nowMs - 1_000,
        maxNotionalPerTxRaw: 25_000_000n,
        keeperUsdcBalanceRaw: 100_000_000n,
        nowMs,
      }),
    ).toThrow(/Keeper cannot be the fee payer/);
  });
});

describe("@prob-option/services — Mainnet Guard & HMAC Auth on devnet-shock & api-indexer", () => {
  it("hard-disables devnet-shock when CLUSTER=mainnet-beta and enforces HMAC on Devnet", async () => {
    expect(() => assertDevnetShockAllowed("mainnet-beta")).toThrow(MainnetShockForbiddenError);
    expect(() => assertDevnetShockAllowed(undefined)).toThrow(MainnetShockForbiddenError);

    const rpc = new RpcFailoverManager({ fallbackRpcUrl: "http://127.0.0.1:8899" });

    // Refuses to instantiate devnet-shock app on Mainnet
    expect(() =>
      createDevnetShockApp({
        cluster: "mainnet-beta",
        hmacSecret: "test-hmac-secret-1234567890",
        shockKeypair: Keypair.generate(),
        rpc,
      }),
    ).toThrow(MainnetShockForbiddenError);

    // HMAC signature verification checks
    const secret = "devnet-only-hmac-secret-987654321";
    const body = JSON.stringify({ marketPda: "1111", direction: "pump_yes" });
    const nowSec = 1_800_000_000;
    const validSig = signShockRequest(secret, nowSec, body);

    expect(
      verifyShockSignature({
        secret,
        timestampHeader: String(nowSec),
        signatureHeader: validSig,
        rawBody: body,
        nowSec: nowSec + 5,
      }),
    ).toBe(true);
    // Reject tampered signature & expired timestamp (> 60s)
    expect(
      verifyShockSignature({
        secret,
        timestampHeader: String(nowSec),
        signatureHeader: validSig.replace(/^./, validSig[0] === "a" ? "b" : "a"),
        rawBody: body,
        nowSec: nowSec + 5,
      }),
    ).toBe(false);
    expect(
      verifyShockSignature({
        secret,
        timestampHeader: String(nowSec - 120),
        signatureHeader: signShockRequest(secret, nowSec - 120, body),
        rawBody: body,
        nowSec,
      }),
    ).toBe(false);

    // Public api-indexer returns HTTP 403 on /api/devnet/shock when CLUSTER=mainnet-beta
    const db = new ProbOptionDb(":memory:");
    const sdk = new ProbOptionClient({
      connection: rpc.getReadConnection(),
      quoteMint: MAINNET_USDC_MINT,
      programId: PROB_OPTION_PROGRAM_ID,
    });
    const mainnetApi = createApiIndexerApp({
      cluster: "mainnet-beta",
      rpc,
      sdk,
      db,
      quoteMint: MAINNET_USDC_MINT,
      markets: [],
    });

    const shockRes = await mainnetApi.inject({
      method: "POST",
      url: "/api/devnet/shock",
      payload: { marketPda: Keypair.generate().publicKey.toBase58(), direction: "pump_yes" },
    });
    expect(shockRes.statusCode).toBe(403);

    // Devnet shock app rejects unauthorized requests with HTTP 401
    const devShockApp = createDevnetShockApp({
      cluster: "devnet",
      hmacSecret: secret,
      shockKeypair: Keypair.generate(),
      rpc,
    });
    const unauthRes = await devShockApp.inject({
      method: "POST",
      url: "/internal/shock/execute",
      payload: { marketPda: Keypair.generate().publicKey.toBase58(), direction: "pump_yes" },
    });
    expect(unauthRes.statusCode).toBe(401);

    await mainnetApi.close();
    await devShockApp.close();
    db.close();
  });

  it("serves /api/metrics cleanly with Devnet strictly excluded", async () => {
    const rpc = new RpcFailoverManager({ fallbackRpcUrl: "http://127.0.0.1:8899" });
    const db = new ProbOptionDb(":memory:");
    const sdk = new ProbOptionClient({
      connection: rpc.getReadConnection(),
      quoteMint: DEVNET_USDC_MINT,
      programId: PROB_OPTION_PROGRAM_ID,
    });
    const api = createApiIndexerApp({
      cluster: "devnet",
      rpc,
      sdk,
      db,
      quoteMint: DEVNET_USDC_MINT,
      markets: [],
    });

    const res = await api.inject({ method: "GET", url: "/api/metrics" });
    expect(res.statusCode).toBe(200);
    const json = res.json();
    expect(json.mainnetScorecard.devnetStrictlyExcluded).toBe(true);
    expect(json.devnetSandbox.excludedFromMainnetScorecard).toBe(true);

    await api.close();
    db.close();
  });
});
