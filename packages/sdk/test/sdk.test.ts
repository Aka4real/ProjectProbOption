import { ASSOCIATED_TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { describe, expect, it, vi } from "vitest";
import type { MarketAccount } from "@pm-amm/sdk";
import {
  buildDualOutcomeAtaIxs,
  ceilMulDiv,
  createRpcFailoverFromEnv,
  derivePmAmmNoMintPda,
  derivePmAmmYesMintPda,
  deriveProtocolConfigPda,
  deriveSeriesPdas,
  DEVNET_USDC_MINT,
  estimateExecutableIntrinsicUsdc,
  estimateUsdcInForYesOut,
  evaluateCryptoMarketSanity,
  floorMulDiv,
  inferMarketCategory,
  isSyntheticOrTestMarketQuestion,
  marketState,
  minOutput,
  parseCryptoPriceThreshold,
  PM_AMM_PROGRAM_ID,
  PROB_OPTION_PROGRAM_ID,
  ProbOptionClient,
  quoteSwap,
  RpcFailoverManager,
  SIDE_CALL,
  SIDE_PUT,
  simulateBuyOptionSweep,
  type DecodedOptionSeries,
  type DecodedProtocolConfig,
} from "../src/index.js";

/** Helper converting float64 to Q64.64 I80F48 BN matching @pm-amm/sdk/math. */
function numberToI80F48(val: number): BN {
  const scale = 2n ** 64n;
  // Split integer & fractional parts to avoid float64 overflow when multiplying by 2^64
  const intPart = BigInt(Math.trunc(val));
  const fracPart = BigInt(Math.round((val - Math.trunc(val)) * Number(1n << 48n))) << 16n;
  return new BN((intPart * scale + fracPart).toString());
}

function makeMockMarket(params: {
  endTs: number;
  lastAccrualTs: number;
  lZero: number;
  spotPrice?: number;
  marketPda?: PublicKey;
}): { marketPda: PublicKey; account: MarketAccount } {
  const marketPda = params.marketPda ?? Keypair.generate().publicKey;
  const authority = Keypair.generate().publicKey;
  const yesMint = derivePmAmmYesMintPda(marketPda, PM_AMM_PROGRAM_ID);
  const noMint = derivePmAmmNoMintPda(marketPda, PM_AMM_PROGRAM_ID);

  // At P = 0.50: u = 0, x = y = L_last * phi(0)
  const lLast = params.lZero * Math.sqrt(Math.max(params.endTs - params.lastAccrualTs, 1));
  const phi0 = 1 / Math.sqrt(2 * Math.PI);
  // Shift reserves if spotPrice != 0.50 using exact pm-AMM invariant: x = L*(u*Phi(u)+phi(u)-u), y = L*(u*Phi(u)+phi(u))
  const p = params.spotPrice ?? 0.5;
  // Simple symmetric u approximation for 0.25 / 0.50 / 0.75 / 0.80 test fixtures
  let u = 0;
  if (Math.abs(p - 0.8) < 1e-6) u = 0.8416212335729143;
  else if (Math.abs(p - 0.2) < 1e-6) u = -0.8416212335729143;
  const phiU = Math.exp(-0.5 * u * u) * phi0;
  const base = u * p + phiU;
  const y = lLast * base;
  const x = lLast * (base - u);

  const account = {
    authority,
    marketId: new BN(1),
    collateralMint: DEVNET_USDC_MINT,
    yesMint,
    noMint,
    vault: Keypair.generate().publicKey,
    startTs: new BN(params.lastAccrualTs - 3600),
    endTs: new BN(params.endTs),
    lZero: numberToI80F48(params.lZero),
    reserveYes: numberToI80F48(x),
    reserveNo: numberToI80F48(y),
    lastAccrualTs: new BN(params.lastAccrualTs),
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
  } as unknown as MarketAccount;

  return { marketPda, account };
}

describe("@prob-option/sdk — Dual-RPC Failover Manager", () => {
  it("prefers OrbitFlare for reads, Helius for staked sends, and trips on 2 consecutive errors", async () => {
    let clock = 1_000_000;
    const fakeOrbit = {
      id: "orbit",
      onAccountChange: vi.fn().mockReturnValue(11),
      removeAccountChangeListener: vi.fn().mockResolvedValue(undefined),
      sendRawTransaction: vi.fn().mockResolvedValue("orbit-sig"),
    } as unknown as Connection;
    const fakeHelius = {
      id: "helius",
      onAccountChange: vi.fn().mockReturnValue(22),
      removeAccountChangeListener: vi.fn().mockResolvedValue(undefined),
      sendRawTransaction: vi.fn().mockResolvedValue("helius-staked-sig"),
    } as unknown as Connection;

    const mgr = new RpcFailoverManager({
      orbitflareRpcUrl: "https://orbit.example",
      orbitflareWsUrl: "wss://orbit.example",
      heliusRpcUrl: "https://helius.example",
      heliusWsUrl: "wss://helius.example",
      cooldownMs: 30_000,
      nowMs: () => clock,
      connectionFactory: (url) => (url.includes("orbit") ? fakeOrbit : fakeHelius),
    });

    expect(mgr.getActiveReadProvider()).toBe("orbitflare");
    expect(mgr.getSendProvider()).toBe("helius");

    // Staked send always targets Helius
    const sig = await mgr.sendRawTransactionStaked(Buffer.from([1, 2, 3]));
    expect(sig).toBe("helius-staked-sig");

    // 1st generic error increments counter but does NOT trip yet
    await expect(
      mgr.withReadFailover(async () => {
        throw new Error("transient timeout");
      }),
    ).rejects.toThrow("transient timeout");
    expect(mgr.getStatus().consecutiveErrors).toBe(1);
    expect(mgr.getActiveReadProvider()).toBe("orbitflare");

    // 2nd consecutive error trips to Helius and succeeds transparently via Helius
    const res = await mgr.withReadFailover(async (conn) => {
      if (conn === fakeOrbit) throw new Error("second timeout");
      return "served-by-helius";
    });
    expect(res).toBe("served-by-helius");
    expect(mgr.getActiveReadProvider()).toBe("helius");
    expect(mgr.getStatus().tripped).toBe(true);

    // After cooldown expires, half-open probe allows OrbitFlare recovery
    clock += 31_000;
    expect(mgr.getActiveReadProvider()).toBe("orbitflare");
    const recovered = await mgr.withReadFailover(async (conn) =>
      conn === fakeOrbit ? "orbit-recovered" : "helius",
    );
    expect(recovered).toBe("orbit-recovered");
    expect(mgr.getStatus().tripped).toBe(false);
    expect(mgr.getStatus().consecutiveErrors).toBe(0);
  });

  it("immediately fails over on HTTP 429 and sticky-fails over on HTTP 401 (expired OrbitFlare plan)", async () => {
    let clock = 1_000_000;
    const fakeOrbit = {
      onAccountChange: vi.fn().mockReturnValue(1),
      removeAccountChangeListener: vi.fn().mockResolvedValue(undefined),
    } as unknown as Connection;
    const fakeHelius = {
      onAccountChange: vi.fn().mockReturnValue(2),
      removeAccountChangeListener: vi.fn().mockResolvedValue(undefined),
    } as unknown as Connection;

    const mgr = new RpcFailoverManager({
      orbitflareRpcUrl: "https://orbit.example",
      heliusRpcUrl: "https://helius.example",
      cooldownMs: 10_000,
      nowMs: () => clock,
      connectionFactory: (url) => (url.includes("orbit") ? fakeOrbit : fakeHelius),
    });

    // Immediate failover on 429 on first error
    const r429 = await mgr.withReadFailover(async (conn) => {
      if (conn === fakeOrbit) throw new Error("429 Too Many Requests");
      return "helius-after-429";
    });
    expect(r429).toBe("helius-after-429");
    expect(mgr.getStatus().tripped).toBe(true);
    expect(mgr.getStatus().stickyTripped).toBe(false);

    // Reset and test WS subscription failover on HTTP 401 (sticky — never flaps back on Dec 9-15)
    mgr.resetFailover();
    const sub = mgr.subscribeAccountWithFailover(Keypair.generate().publicKey, () => {});
    expect(sub.getProvider()).toBe("orbitflare");
    sub.reportError(new Error("HTTP 401 Unauthorized: plan expired"));
    expect(sub.getProvider()).toBe("helius");
    expect(mgr.getStatus().stickyTripped).toBe(true);
    clock += 999_999;
    expect(mgr.getActiveReadProvider()).toBe("helius");
    await sub.unsubscribe();
  });

  it("supports Helius-only configuration cleanly when OrbitFlare env vars are unset", () => {
    const mgr = createRpcFailoverFromEnv(
      {
        HELIUS_RPC_URL: "https://mainnet.helius-rpc.com/?api-key=test",
        HELIUS_WS_URL: "wss://mainnet.helius-rpc.com/?api-key=test",
      },
      "mainnet-beta",
    );
    expect(mgr.getActiveReadProvider()).toBe("helius");
    expect(mgr.getSendProvider()).toBe("helius");
  });
});

describe("@prob-option/sdk — pm-AMM Dynamic Liquidity, Dual ATA Mandate & Inverse Sizer", () => {
  it("always emits BOTH user_yes and user_no idempotent ATA instructions", () => {
    const payer = Keypair.generate().publicKey;
    const owner = Keypair.generate().publicKey;
    const market = Keypair.generate().publicKey;

    const res = buildDualOutcomeAtaIxs(payer, owner, market);
    expect(res.instructions).toHaveLength(2);
    expect(res.instructions[0].programId.equals(ASSOCIATED_TOKEN_PROGRAM_ID)).toBe(true);
    expect(res.instructions[1].programId.equals(ASSOCIATED_TOKEN_PROGRAM_ID)).toBe(true);
    expect(
      res.userYesAta.equals(getAssociatedTokenAddressSync(derivePmAmmYesMintPda(market), owner, true)),
    ).toBe(true);
    expect(
      res.userNoAta.equals(getAssociatedTokenAddressSync(derivePmAmmNoMintPda(market), owner, true)),
    ).toBe(true);
  });

  it("accounts for dynamic liquidity decay and solves inverse USDC->YES quote accurately", () => {
    const now = 1_800_000_000;
    // Market last accrued 20 hours ago with 4 hours left -> reserves must decay by sqrt(4/24)
    const { account } = makeMockMarket({
      endTs: now + 4 * 3600,
      lastAccrualTs: now - 20 * 3600,
      lZero: 500_000,
      spotPrice: 0.5,
    });

    const state = marketState(account, now);
    expect(state.price).toBeCloseTo(0.5, 4);
    expect(state.secondsLeft).toBe(4 * 3600);

    // Solve inverse quote for 10_000_000 raw YES (10 YES tokens) with 30 bps buffer
    const targetYes = 10_000_000;
    const inv = estimateUsdcInForYesOut(account, targetYes, 30, now);
    expect(inv.minYesOutRaw).toBe(targetYes);
    expect(inv.expectedYesOutRaw).toBeGreaterThanOrEqual(Math.ceil(targetYes * 1.003));
    expect(inv.feeUsdcRaw).toBeGreaterThan(0);

    // Verify minimality: 1 micro-USDC less produces strictly fewer YES than buffered target
    const prev = quoteSwap(account, "usdcToYes", inv.usdcInRaw - 1, now);
    expect(prev.out).toBeLessThan(Math.ceil(targetYes * 1.003));
  });

  it("computes executable intrinsic value net of 2% pm-AMM fee and slippage for ITM Calls and Puts", () => {
    const now = 1_800_000_000;
    const { account: highYesMarket } = makeMockMarket({
      endTs: now + 86_400,
      lastAccrualTs: now,
      lZero: 500_000,
      spotPrice: 0.8,
    });
    const { account: lowYesMarket } = makeMockMarket({
      endTs: now + 86_400,
      lastAccrualTs: now,
      lZero: 500_000,
      spotPrice: 0.2,
    });

    // ITM Call at K=50% when spot=80%: gross intrinsic ~$3.00, executable lower due to pm-AMM price impact + 2% fee + 1% slippage
    const callIntr = estimateExecutableIntrinsicUsdc(
      highYesMarket,
      SIDE_CALL,
      5000,
      10_000_000n,
      100,
      now,
    );
    expect(callIntr.grossIntrinsicUsdcRaw).toBeGreaterThan(2_900_000n);
    expect(callIntr.executableIntrinsicUsdcRaw).toBeGreaterThan(2_000_000n);
    expect(callIntr.executableIntrinsicUsdcRaw).toBeLessThan(callIntr.grossIntrinsicUsdcRaw);
    expect(callIntr.pmAmmFeeUsdcRaw).toBeGreaterThan(0n);

    // ITM Put at K=50% when spot=20%: gross intrinsic ~$3.00, executable lower due to pm-AMM price impact + 2% fee + 1% slippage
    const putIntr = estimateExecutableIntrinsicUsdc(
      lowYesMarket,
      SIDE_PUT,
      5000,
      10_000_000n,
      100,
      now,
    );
    expect(putIntr.grossIntrinsicUsdcRaw).toBeGreaterThan(2_900_000n);
    expect(putIntr.executableIntrinsicUsdcRaw).toBeGreaterThan(2_000_000n);
    expect(putIntr.executableIntrinsicUsdcRaw).toBeLessThan(putIntr.grossIntrinsicUsdcRaw);
    expect(putIntr.pmAmmFeeUsdcRaw).toBeGreaterThan(0n);
  });
});

describe("@prob-option/sdk — PDA parity & Hero Flow Instruction Builders", () => {
  it("builds 1-Click Protected Bet, Direct P2P Writes, and Self-Funded Atomic Exercise cleanly", async () => {
    const now = 1_800_000_000;
    const { marketPda, account: marketAccount } = makeMockMarket({
      endTs: now + 86_400,
      lastAccrualTs: now,
      lZero: 500_000,
      spotPrice: 0.5,
    });

    const conn = new Connection("http://127.0.0.1:8899", "confirmed");
    const sdk = new ProbOptionClient({
      connection: conn,
      quoteMint: DEVNET_USDC_MINT,
      programId: PROB_OPTION_PROGRAM_ID,
    });

    const maker = Keypair.generate().publicKey;
    const buyer = Keypair.generate().publicKey;
    const feeRecipient = Keypair.generate().publicKey;

    const putPdas = deriveSeriesPdas(marketPda, SIDE_PUT, 5000, now + 3600);
    const callPdas = deriveSeriesPdas(marketPda, SIDE_CALL, 5000, now + 3600);

    const config: DecodedProtocolConfig = {
      address: deriveProtocolConfigPda()[0],
      admin: feeRecipient,
      feeRecipient,
      buyerFeeBps: 50,
      maxNotionalPerTx: 25_000_000n,
      maxOiPerSeries: 100_000_000n,
      paused: false,
      bump: 255,
    };

    const putSeries: DecodedOptionSeries = {
      address: putPdas.series,
      pmAmmMarket: marketPda,
      yesMint: marketAccount.yesMint,
      quoteMint: DEVNET_USDC_MINT,
      positionMint: putPdas.positionMint,
      collateralVault: putPdas.collateralVault,
      settlementVault: putPdas.settlementVault,
      optionExpiryTs: now + 3600,
      eventExpiryTs: now + 86_400,
      openInterest: 0n,
      unsettledAssigned: 0n,
      assignmentProduct: 1_000_000_000_000n,
      nextSlotId: 2n,
      assignmentEpoch: 0,
      strikeBps: 5000,
      side: SIDE_PUT,
      bump: putPdas.seriesBump,
      asks: [
        {
          maker,
          pricePerUnit: 80_000n, // $0.08 per Put
          remainingQty: 100_000_000n,
          lockedCollateral: 50_000_000n,
          slotId: 1n,
          active: true,
        },
      ],
      writers: [],
    };

    const callSeries: DecodedOptionSeries = {
      ...putSeries,
      address: callPdas.series,
      positionMint: callPdas.positionMint,
      collateralVault: callPdas.collateralVault,
      settlementVault: callPdas.settlementVault,
      side: SIDE_CALL,
      bump: callPdas.seriesBump,
    };

    // Check rounding helpers match Rust math
    expect(ceilMulDiv(10n, 3333n, 10_000n)).toBe(4n);
    expect(floorMulDiv(10n, 3333n, 10_000n)).toBe(3n);

    // Check sweep plan deduplicates maker & calculates exact fee
    const plan = simulateBuyOptionSweep(putSeries, 10_000_000n, 100_000n, 50);
    expect(plan.filledQty).toBe(10_000_000n);
    expect(plan.totalPremiumUsdc).toBe(800_000n);
    expect(plan.feeUsdc).toBe(4_000n);
    expect(plan.remainingAccounts).toHaveLength(1);

    // Hero Flow 1: 1-Click Protected Bet ($10 USDC budget)
    const pb = await sdk.buildProtectedBetIxs({
      buyer,
      marketPda,
      marketAccount,
      putSeries,
      config,
      budgetUsdcRaw: 10_000_000n,
      maxPutPricePerUnitRaw: 100_000n,
      slippageBps: 100,
      now,
    });
    expect(pb.totalBudgetUsedUsdcRaw).toBeLessThanOrEqual(10_000_000n);
    expect(pb.putQtyRaw).toBeGreaterThan(10_000_000n);
    expect(pb.guaranteedFloorUsdcRaw).toBeGreaterThan(5_000_000n);
    expect(pb.maxLossUsdcRaw).toBeLessThan(pb.totalBudgetUsedUsdcRaw);
    // Contains dual YES/NO ATAs + quote ATA + pm-AMM swap + buyer position/fee/maker ATAs + buy_option
    expect(pb.instructions.some((ix) => ix.programId.equals(PM_AMM_PROGRAM_ID))).toBe(true);
    expect(pb.instructions.some((ix) => ix.programId.equals(PROB_OPTION_PROGRAM_ID))).toBe(true);

    // Direct P2P Covered Call Write: atomic USDC -> YES swap + post_ask(Call)
    const cc = await sdk.buildCoveredCallWriteIxs({
      maker,
      marketPda,
      marketAccount,
      callSeries,
      qtyRaw: 10_000_000n,
      pricePerUnitRaw: 100_000n,
      now,
    });
    expect(cc.expectedYesOutRaw).toBeGreaterThanOrEqual(10_000_000);
    expect(cc.instructions.some((ix) => ix.programId.equals(PM_AMM_PROGRAM_ID))).toBe(true);
    expect(cc.instructions.some((ix) => ix.programId.equals(PROB_OPTION_PROGRAM_ID))).toBe(true);

    // Self-Funded Atomic Exercise (Call & Put)
    const exCall = await sdk.buildAtomicExerciseIxs({
      exerciser: buyer,
      marketPda,
      marketAccount,
      series: callSeries,
      qtyRaw: 5_000_000n,
      now,
    });
    expect(exCall.instructions.some((ix) => ix.programId.equals(PROB_OPTION_PROGRAM_ID))).toBe(true);
    expect(exCall.instructions.some((ix) => ix.programId.equals(PM_AMM_PROGRAM_ID))).toBe(true);
    expect(minOutput(quoteSwap(marketAccount, "yesToUsdc", 5_000_000, now), 100)).toBeGreaterThan(0);

    const exPut = await sdk.buildAtomicExerciseIxs({
      exerciser: buyer,
      marketPda,
      marketAccount,
      series: putSeries,
      qtyRaw: 5_000_000n,
      now,
    });
    expect(exPut.instructions.some((ix) => ix.programId.equals(PM_AMM_PROGRAM_ID))).toBe(true);
    expect(exPut.instructions.some((ix) => ix.programId.equals(PROB_OPTION_PROGRAM_ID))).toBe(true);
  });
});

describe("@prob-option/sdk — Live Spot Sanity, Noise Filtering & Category Classification", () => {
  const spots = { BTC: 48_500, ETH: 1_505, SOL: 62.7 };

  it("rejects stale/unrealistic crypto markets and accepts spot-calibrated live markets", () => {
    // Stale/absurd Devnet sandbox markets MUST be rejected
    const btc120k = evaluateCryptoMarketSanity(
      "Will BTC trade above $120k before Dec 15, 2026?",
      0.62,
      8 * 86_400,
      spots,
    );
    expect(btc120k.checked).toBe(true);
    expect(btc120k.ok).toBe(false);
    expect(btc120k.referenceProb).toBeLessThan(0.01);

    const sol200 = evaluateCryptoMarketSanity(
      "Will SOL close above $200 before Dec 15, 2026?",
      0.668,
      8 * 86_400,
      spots,
    );
    expect(sol200.checked).toBe(true);
    expect(sol200.ok).toBe(false);

    const btc100kDec31 = evaluateCryptoMarketSanity(
      "BTC above $100k on Dec 31?",
      0.374,
      24 * 86_400,
      spots,
    );
    expect(btc100kDec31.checked).toBe(true);
    expect(btc100kDec31.ok).toBe(false);

    const eth4000 = evaluateCryptoMarketSanity(
      "Will ETH close the month above $4,000?",
      0.583,
      24 * 86_400,
      spots,
    );
    expect(eth4000.checked).toBe(true);
    expect(eth4000.ok).toBe(false);

    // Live oracle-arbitraged Devnet & Mainnet markets MUST pass
    expect(
      evaluateCryptoMarketSanity("BTC > $50,500 on Dec 10 20:00 UTC", 0.308, 3.5 * 86_400, spots).ok,
    ).toBe(true);
    expect(
      evaluateCryptoMarketSanity("BTC > $56,000 on Dec 14 20:00 UTC", 0.132, 7.5 * 86_400, spots).ok,
    ).toBe(true);
    expect(
      evaluateCryptoMarketSanity("SOL > $67 on Dec 9 20:00 UTC", 0.181, 2.5 * 86_400, spots).ok,
    ).toBe(true);
    expect(
      evaluateCryptoMarketSanity("ETH > $1,550 on Dec 10 20:00 UTC", 0.344, 3.5 * 86_400, spots).ok,
    ).toBe(true);
    expect(
      evaluateCryptoMarketSanity("Will BTC be below $40,000 on Dec 31?", 0.28, 24 * 86_400, spots)
        .ok,
    ).toBe(true);
    expect(
      evaluateCryptoMarketSanity(
        "Will Bitcoin dip to $40,000 by December 31, 2026?",
        0.487,
        24 * 86_400,
        spots,
      ).ok,
    ).toBe(true);

    // Threshold parser extracts strike and direction cleanly
    const parsed = parseCryptoPriceThreshold("Will BTC be below $40,000 on Dec 31?");
    expect(parsed).toEqual({ asset: "BTC", strikeUsd: 40_000, isBelow: true, isTouch: false });
  });

  it("filters synthetic bot feeds and classifies categories accurately", () => {
    expect(isSyntheticOrTestMarketQuestion("ABG:SOL:DN:58.4000:1796702600")).toBe(true);
    expect(isSyntheticOrTestMarketQuestion("TW:SOL>=65.21:2026-12-07T16:00Z")).toBe(true);
    expect(isSyntheticOrTestMarketQuestion("25 bps increase")).toBe(true);
    expect(isSyntheticOrTestMarketQuestion("Above $3.00")).toBe(true);
    expect(isSyntheticOrTestMarketQuestion("Will We Win the Solana Hackathon?")).toBe(true);
    expect(isSyntheticOrTestMarketQuestion("koolkrypto223-vs-0xdoola-1208")).toBe(true);
    expect(isSyntheticOrTestMarketQuestion("Ethereum Up or Down on December")).toBe(true);

    expect(isSyntheticOrTestMarketQuestion("BTC > $50,500 on Dec 10 20:00 UTC")).toBe(false);
    expect(isSyntheticOrTestMarketQuestion("Gold > $3,625 on Dec 17 20:00 UTC")).toBe(false);
    expect(
      isSyntheticOrTestMarketQuestion("Will BTC be below $40,000 on Dec 31?"),
    ).toBe(false);

    expect(inferMarketCategory("BTC > $50,500 on Dec 10 20:00 UTC")).toBe("Crypto");
    expect(inferMarketCategory("Gold > $3,625 on Dec 17 20:00 UTC")).toBe("Macro");
    expect(
      inferMarketCategory("Will Harry Styles and Zoe Kravitz be married Before Jul 1, 2027?"),
    ).toBe("Macro");
    expect(inferMarketCategory("Pro Basketball expansion awarded before Feb 1, 2027?")).toBe(
      "Sports",
    );
    expect(inferMarketCategory("Will P vs NP be resolved before 2027?")).toBe("Tech");
    expect(inferMarketCategory("GTA VI · New story content announced before Apr 1, 2027?")).toBe(
      "Tech",
    );
  });
});

