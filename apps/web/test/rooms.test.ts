import { describe, expect, it } from "vitest";
import { Keypair, PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import {
  derivePmAmmNoMintPda,
  derivePmAmmYesMintPda,
  PM_AMM_PROGRAM_ID,
  PROB_OPTION_PROGRAM_ID,
  PROB_PERPS_PROGRAM_ID,
} from "@prob-option/sdk";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { FileRoomsStore, POST_RATE_LIMIT_MAX, REPORT_AUTO_FLAG_THRESHOLD } from "../src/lib/rooms/db";
import {
  buildDeterministicRoomDigest,
  validateGroundedDigestJson,
} from "../src/lib/rooms/digest";
import { computeDualLeaderboard } from "../src/lib/rooms/leaderboard";
import {
  buildSiwsMessage,
  isValidHandle,
  sanitizeEvidenceUrls,
  signSessionToken,
  verifySessionToken,
  verifySolanaSignature,
} from "../src/lib/rooms/siws";
import { parseVerifiedTradeFromParsedTx } from "../src/lib/rooms/trade-verifier";
import type { RoomPostRecord, UserProfileRecord, VerifiedTradeRecord } from "../src/lib/rooms/types";

const QUOTE_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const MARKET_PDA = new PublicKey("9Sq3xbJtbywrZSkCvSm4T9XFHSVQ2YUAqmu7K3dpfkbE");
const YES_MINT = derivePmAmmYesMintPda(MARKET_PDA, PM_AMM_PROGRAM_ID).toBase58();
const NO_MINT = derivePmAmmNoMintPda(MARKET_PDA, PM_AMM_PROGRAM_ID).toBase58();

function mockParsedTx(params: {
  signer: PublicKey;
  programs: string[];
  preBalances: Array<{ owner: string; mint: string; amount: string }>;
  postBalances: Array<{ owner: string; mint: string; amount: string }>;
  err?: Record<string, unknown> | null;
  slot?: number;
  blockTime?: number;
}): ParsedTransactionWithMeta {
  return {
    slot: params.slot ?? 300_000_000,
    blockTime: params.blockTime ?? 1_796_580_000,
    transaction: {
      signatures: ["mockSig"],
      message: {
        recentBlockhash: "11111111111111111111111111111111",
        instructions: [],
        accountKeys: [
          { pubkey: params.signer, signer: true, writable: true, source: "transaction" },
          { pubkey: MARKET_PDA, signer: false, writable: true, source: "transaction" },
          ...params.programs.map((p) => ({
            pubkey: new PublicKey(p),
            signer: false,
            writable: false,
            source: "transaction" as const,
          })),
        ],
      },
    },
    meta: {
      err: params.err ?? null,
      fee: 5000,
      preBalances: [],
      postBalances: [],
      preTokenBalances: params.preBalances.map((b, i) => ({
        accountIndex: i,
        mint: b.mint,
        owner: b.owner,
        uiTokenAmount: { amount: b.amount, decimals: 6, uiAmount: Number(b.amount) / 1e6, uiAmountString: "" },
      })),
      postTokenBalances: params.postBalances.map((b, i) => ({
        accountIndex: i,
        mint: b.mint,
        owner: b.owner,
        uiTokenAmount: { amount: b.amount, decimals: 6, uiAmount: Number(b.amount) / 1e6, uiAmountString: "" },
      })),
    },
  };
}

describe("MarketRooms — SIWS Auth, Session Cookies & Input Sanitization", () => {
  it("verifies valid Ed25519 SIWS signatures and rejects forged or tampered messages", () => {
    const kp = Keypair.generate();
    const attacker = Keypair.generate();
    const msg = buildSiwsMessage({
      domain: "project-prob-option.vercel.app",
      walletPubkey: kp.publicKey.toBase58(),
      cluster: "devnet",
      nonce: "abc123deadbeef",
      issuedAt: "2026-12-06T12:00:00.000Z",
      expiresAt: "2026-12-06T12:05:00.000Z",
    });
    const sig = bs58.encode(nacl.sign.detached(new TextEncoder().encode(msg), kp.secretKey));

    expect(
      verifySolanaSignature({
        walletPubkey: kp.publicKey.toBase58(),
        message: msg,
        signatureBase58: sig,
      }),
    ).toBe(true);

    // Wrong wallet pubkey fails
    expect(
      verifySolanaSignature({
        walletPubkey: attacker.publicKey.toBase58(),
        message: msg,
        signatureBase58: sig,
      }),
    ).toBe(false);

    // Tampered message fails
    expect(
      verifySolanaSignature({
        walletPubkey: kp.publicKey.toBase58(),
        message: `${msg} tampered`,
        signatureBase58: sig,
      }),
    ).toBe(false);
  });

  it("signs and verifies HMAC session tokens and rejects tampering", () => {
    const wallet = Keypair.generate().publicKey.toBase58();
    const token = signSessionToken({
      walletPubkey: wallet,
      isSandbox: true,
      cluster: "devnet",
    });
    const decoded = verifySessionToken(token);
    expect(decoded).not.toBeNull();
    expect(decoded?.walletPubkey).toBe(wallet);
    expect(decoded?.isSandbox).toBe(true);

    // Tamper signature byte
    const tampered = `${token.slice(0, -2)}AA`;
    expect(verifySessionToken(tampered)).toBeNull();
  });

  it("strictly sanitizes evidence URLs to https:// only and validates handles", () => {
    const cleaned = sanitizeEvidenceUrls([
      "https://pyth.network/price-feeds",
      "javascript:alert(1)",
      "http://insecure.example.com",
      "data:text/html,<h1>xss</h1>",
      "https://www.federalreserve.gov/fomc",
      "https://pyth.network/price-feeds", // duplicate
    ]);
    expect(cleaned).toEqual([
      "https://pyth.network/price-feeds",
      "https://www.federalreserve.gov/fomc",
    ]);
    expect(isValidHandle("sol_trader_99")).toBe(true);
    expect(isValidHandle("ab")).toBe(false);
    expect(isValidHandle("bad handle!")).toBe(false);
  });
});

describe("MarketRooms — Zero-Trust RPC Trade Verifier", () => {
  it("parses a confirmed Spot YES swap directly from SPL balance deltas", () => {
    const trader = Keypair.generate().publicKey;
    const tx = mockParsedTx({
      signer: trader,
      programs: [PM_AMM_PROGRAM_ID.toBase58()],
      preBalances: [
        { owner: trader.toBase58(), mint: QUOTE_MINT, amount: "100000000" },
        { owner: trader.toBase58(), mint: YES_MINT, amount: "0" },
      ],
      postBalances: [
        { owner: trader.toBase58(), mint: QUOTE_MINT, amount: "90000000" },
        { owner: trader.toBase58(), mint: YES_MINT, amount: "18000000" },
      ],
    });

    const parsed = parseVerifiedTradeFromParsedTx(tx, {
      signature: "593ULjyeWXWCiz3dU6EKQF7AMmEwbjBJbVTgZVr7dEJHwbhtZbrDn1C5peP2mquXz8o7FoMKrUvWTc4R8W6XqH7o",
      cluster: "mainnet-beta",
      marketPdaHint: MARKET_PDA.toBase58(),
      quoteMintStr: QUOTE_MINT,
      pmAmmProgramIdStr: PM_AMM_PROGRAM_ID.toBase58(),
      probOptionProgramIdStr: PROB_OPTION_PROGRAM_ID.toBase58(),
      probPerpsProgramIdStr: PROB_PERPS_PROGRAM_ID.toBase58(),
    });

    expect(parsed.walletPubkey).toBe(trader.toBase58());
    expect(parsed.programKind).toBe("predict_pm_amm");
    expect(parsed.instrumentType).toBe("spot_yes");
    expect(parsed.isPmAmmSwap).toBe(true);
    expect(parsed.usdcDeltaRaw).toBe("-10000000");
    expect(parsed.outcomeMint).toBe(YES_MINT);
    expect(parsed.outcomeQtyDeltaRaw).toBe("18000000");
    expect(parsed.pmAmmVolumeUsdcRaw).toBe("10000000");
    expect(parsed.pmAmmFeeUsdcRaw).toBe("200000"); // 2%
    expect(parsed.segment).toBe("external_organic");
  });

  it("identifies Spot NO, Protected Bet, and rejects failed or foreign-program txs", () => {
    const trader = Keypair.generate().publicKey;
    const noTx = mockParsedTx({
      signer: trader,
      programs: [PM_AMM_PROGRAM_ID.toBase58()],
      preBalances: [{ owner: trader.toBase58(), mint: QUOTE_MINT, amount: "50000000" }],
      postBalances: [
        { owner: trader.toBase58(), mint: QUOTE_MINT, amount: "40000000" },
        { owner: trader.toBase58(), mint: NO_MINT, amount: "21000000" },
      ],
    });
    const parsedNo = parseVerifiedTradeFromParsedTx(noTx, {
      signature: "sigNo",
      cluster: "devnet",
      marketPdaHint: MARKET_PDA.toBase58(),
      quoteMintStr: QUOTE_MINT,
      pmAmmProgramIdStr: PM_AMM_PROGRAM_ID.toBase58(),
      probOptionProgramIdStr: PROB_OPTION_PROGRAM_ID.toBase58(),
      probPerpsProgramIdStr: PROB_PERPS_PROGRAM_ID.toBase58(),
    });
    expect(parsedNo.instrumentType).toBe("spot_no");
    expect(parsedNo.segment).toBe("devnet_sandbox");

    const protTx = mockParsedTx({
      signer: trader,
      programs: [PM_AMM_PROGRAM_ID.toBase58(), PROB_OPTION_PROGRAM_ID.toBase58()],
      preBalances: [{ owner: trader.toBase58(), mint: QUOTE_MINT, amount: "50000000" }],
      postBalances: [
        { owner: trader.toBase58(), mint: QUOTE_MINT, amount: "35000000" },
        { owner: trader.toBase58(), mint: YES_MINT, amount: "20000000" },
      ],
    });
    const parsedProt = parseVerifiedTradeFromParsedTx(protTx, {
      signature: "sigProt",
      cluster: "mainnet-beta",
      marketPdaHint: MARKET_PDA.toBase58(),
      quoteMintStr: QUOTE_MINT,
      pmAmmProgramIdStr: PM_AMM_PROGRAM_ID.toBase58(),
      probOptionProgramIdStr: PROB_OPTION_PROGRAM_ID.toBase58(),
      probPerpsProgramIdStr: PROB_PERPS_PROGRAM_ID.toBase58(),
    });
    expect(parsedProt.programKind).toBe("prob_option");
    expect(parsedProt.instrumentType).toBe("protected_bet");

    // Failed tx must throw
    const failedTx = mockParsedTx({
      signer: trader,
      programs: [PM_AMM_PROGRAM_ID.toBase58()],
      preBalances: [],
      postBalances: [],
      err: { InstructionError: [0, "Custom"] },
    });
    expect(() =>
      parseVerifiedTradeFromParsedTx(failedTx, {
        signature: "sigFail",
        cluster: "devnet",
        quoteMintStr: QUOTE_MINT,
        pmAmmProgramIdStr: PM_AMM_PROGRAM_ID.toBase58(),
        probOptionProgramIdStr: PROB_OPTION_PROGRAM_ID.toBase58(),
        probPerpsProgramIdStr: PROB_PERPS_PROGRAM_ID.toBase58(),
      }),
    ).toThrow(/failed on-chain/i);

    // Foreign program tx must throw
    const foreignTx = mockParsedTx({
      signer: trader,
      programs: [Keypair.generate().publicKey.toBase58()],
      preBalances: [],
      postBalances: [],
    });
    expect(() =>
      parseVerifiedTradeFromParsedTx(foreignTx, {
        signature: "sigForeign",
        cluster: "mainnet-beta",
        quoteMintStr: QUOTE_MINT,
        pmAmmProgramIdStr: PM_AMM_PROGRAM_ID.toBase58(),
        probOptionProgramIdStr: PROB_OPTION_PROGRAM_ID.toBase58(),
        probPerpsProgramIdStr: PROB_PERPS_PROGRAM_ID.toBase58(),
      }),
    ).toThrow(/does not invoke/i);
  });
});

describe("MarketRooms — Dual-Tab Leaderboard v1.0 & Strict Sandbox Isolation", () => {
  it("computes FIFO realized P&L accurately, enforces min-2-trade gate, and excludes devnet_sandbox from Mainnet", () => {
    const alice = Keypair.generate().publicKey.toBase58();
    const bob = Keypair.generate().publicKey.toBase58();
    const sandboxCheater = Keypair.generate().publicKey.toBase58();

    const nowIso = new Date().toISOString();
    const users = new Map<string, UserProfileRecord>([
      [
        alice,
        {
          walletPubkey: alice,
          handle: "alice_alpha",
          bio: null,
          isSandbox: false,
          globalRole: "user",
          verifiedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      [
        bob,
        {
          walletPubkey: bob,
          handle: "bob_holder",
          bio: null,
          isSandbox: false,
          globalRole: "user",
          verifiedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      [
        sandboxCheater,
        {
          walletPubkey: sandboxCheater,
          handle: "burner_bot",
          bio: null,
          isSandbox: true,
          globalRole: "user",
          verifiedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
    ]);

    const trades: VerifiedTradeRecord[] = [
      // Alice buys 20 YES for $10.00 ($0.50 avg), then sells 10 YES for $8.00 -> Realized P&L = +$3.00, Open Exposure = $5.00
      {
        signature: "alice-1",
        cluster: "mainnet-beta",
        slot: 100,
        blockTime: 1000,
        walletPubkey: alice,
        roomId: "room-1",
        referrerWallet: null,
        marketPda: MARKET_PDA.toBase58(),
        seriesPda: null,
        programKind: "predict_pm_amm",
        instrumentType: "spot_yes",
        segment: "external_organic",
        isPmAmmSwap: true,
        usdcDeltaRaw: "-10000000",
        notionalUsdcRaw: "10000000",
        pmAmmVolumeUsdcRaw: "10000000",
        pmAmmFeeUsdcRaw: "200000",
        outcomeMint: YES_MINT,
        outcomeQtyDeltaRaw: "20000000",
        commitment: "confirmed",
        verifiedAt: nowIso,
      },
      {
        signature: "alice-2",
        cluster: "mainnet-beta",
        slot: 105,
        blockTime: 1050,
        walletPubkey: alice,
        roomId: "room-1",
        referrerWallet: null,
        marketPda: MARKET_PDA.toBase58(),
        seriesPda: null,
        programKind: "predict_pm_amm",
        instrumentType: "spot_sell_yes",
        segment: "external_organic",
        isPmAmmSwap: true,
        usdcDeltaRaw: "8000000",
        notionalUsdcRaw: "8000000",
        pmAmmVolumeUsdcRaw: "8000000",
        pmAmmFeeUsdcRaw: "160000",
        outcomeMint: YES_MINT,
        outcomeQtyDeltaRaw: "-10000000",
        commitment: "confirmed",
        verifiedAt: nowIso,
      },
      // Bob has only 1 open trade ($25) -> ineligible for Realized P&L tab, ranks #1 on Active Conviction tab!
      {
        signature: "bob-1",
        cluster: "mainnet-beta",
        slot: 106,
        blockTime: 1060,
        walletPubkey: bob,
        roomId: "room-1",
        referrerWallet: null,
        marketPda: MARKET_PDA.toBase58(),
        seriesPda: null,
        programKind: "predict_pm_amm",
        instrumentType: "spot_yes",
        segment: "external_organic",
        isPmAmmSwap: true,
        usdcDeltaRaw: "-25000000",
        notionalUsdcRaw: "25000000",
        pmAmmVolumeUsdcRaw: "25000000",
        pmAmmFeeUsdcRaw: "500000",
        outcomeMint: YES_MINT,
        outcomeQtyDeltaRaw: "40000000",
        commitment: "confirmed",
        verifiedAt: nowIso,
      },
      // Sandbox wallet attempt on mainnet must be strictly excluded!
      {
        signature: "sandbox-leak",
        cluster: "mainnet-beta",
        slot: 107,
        blockTime: 1070,
        walletPubkey: sandboxCheater,
        roomId: "room-1",
        referrerWallet: null,
        marketPda: MARKET_PDA.toBase58(),
        seriesPda: null,
        programKind: "predict_pm_amm",
        instrumentType: "spot_yes",
        segment: "devnet_sandbox",
        isPmAmmSwap: true,
        usdcDeltaRaw: "-99000000",
        notionalUsdcRaw: "99000000",
        pmAmmVolumeUsdcRaw: "99000000",
        pmAmmFeeUsdcRaw: "1980000",
        outcomeMint: YES_MINT,
        outcomeQtyDeltaRaw: "100000000",
        commitment: "confirmed",
        verifiedAt: nowIso,
      },
    ];

    const lb = computeDualLeaderboard({
      roomId: "room-1",
      cluster: "mainnet-beta",
      period: "30d",
      trades,
      usersByWallet: users,
    });

    expect(lb.scoringVersion).toBe("v1.0");
    expect(lb.devnetStrictlyExcludedOnMainnet).toBe(true);
    // Realized P&L tab: ONLY Alice qualifies (+$3.00 realized, $5.00 open separated)
    expect(lb.realizedPnl).toHaveLength(1);
    expect(lb.realizedPnl[0]!.walletPubkey).toBe(alice);
    expect(lb.realizedPnl[0]!.realizedPnlUsdcRaw).toBe("3000000");
    expect(lb.realizedPnl[0]!.openExposureUsdcRaw).toBe("5000000");

    // Active Conviction tab: Bob ($25 open) ahead of Alice ($5 open), sandboxCheater strictly excluded!
    expect(lb.activeConviction.map((e) => e.walletPubkey)).toEqual([bob, alice]);
  });
});

describe("MarketRooms — RoomsStore, Moderation, Rate Limits & Grounded AI Digest", () => {
  it("seeds 4 flagship rooms per cluster, enforces single-use nonces, reports, and moderation", async () => {
    const store = new FileRoomsStore(null); // pure in-memory store for isolated unit tests
    await store.ensureReady();

    const devRooms = await store.listRooms("devnet");
    const mainRooms = await store.listRooms("mainnet-beta");
    expect(devRooms.filter((r) => r.isFlagship)).toHaveLength(4);
    expect(mainRooms.filter((r) => r.isFlagship)).toHaveLength(4);

    // Single-use nonce replay guard
    const wallet = Keypair.generate().publicKey.toBase58();
    await store.createNonce({
      nonce: "nonce-1",
      walletPubkey: wallet,
      cluster: "devnet",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const firstUse = await store.consumeNonce("nonce-1", wallet, "devnet");
    expect(firstUse).not.toBeNull();
    const replayUse = await store.consumeNonce("nonce-1", wallet, "devnet");
    expect(replayUse).toBeNull();

    // Create posts, test report threshold & moderator hide/lock
    await store.upsertUser({ walletPubkey: wallet, isSandbox: true });
    const room = devRooms[0]!;
    for (let i = 0; i < POST_RATE_LIMIT_MAX; i++) {
      await store.createPost({
        roomId: room.id,
        marketPda: room.primaryMarketPda,
        authorWallet: wallet,
        postType: i % 2 === 0 ? "bull" : "bear",
        body: `Test structured room post #${i + 1}`,
        evidenceUrls: [],
        positionSnapshot: null,
      });
    }
    const recent = await store.countRecentPostsByAuthor(wallet, 5 * 60 * 1000);
    expect(recent).toBe(POST_RATE_LIMIT_MAX);

    const posts = await store.listRoomPosts({ roomId: room.id });
    const targetPost = posts[0]!;
    let lastReport = { reportCount: 0, autoFlagged: false };
    for (let i = 0; i < REPORT_AUTO_FLAG_THRESHOLD; i++) {
      const repWallet = Keypair.generate().publicKey.toBase58();
      await store.upsertUser({ walletPubkey: repWallet, isSandbox: true });
      lastReport = await store.reportPost({
        postId: targetPost.id,
        reporterWallet: repWallet,
        reason: "Spam test",
      });
    }
    expect(lastReport.reportCount).toBe(REPORT_AUTO_FLAG_THRESHOLD);
    expect(lastReport.autoFlagged).toBe(true);

    // Hide post & lock room
    const modWallet = Keypair.generate().publicKey.toBase58();
    await store.moderateRoomOrPost({
      roomId: room.id,
      moderatorWallet: modWallet,
      action: "hide_post",
      postId: targetPost.id,
      reason: "Spam",
    });
    const visibleAfterHide = await store.listRoomPosts({ roomId: room.id, includeHidden: false });
    expect(visibleAfterHide.some((p) => p.id === targetPost.id)).toBe(false);

    await store.moderateRoomOrPost({
      roomId: room.id,
      moderatorWallet: modWallet,
      action: "lock_room",
    });
    const updatedRoom = await store.getRoomById(room.id);
    expect(updatedRoom?.locked).toBe(true);
  });

  it("rejects hallucinated LLM citations and builds deterministic Bull/Bear fallback cleanly", () => {
    const samplePosts: RoomPostRecord[] = [
      {
        id: "post-real-1",
        roomId: "r1",
        marketPda: MARKET_PDA.toBase58(),
        authorWallet: "w1",
        authorHandle: "bull1",
        authorIsSandbox: false,
        parentPostId: null,
        postType: "bull",
        body: "ETF inflows hit record highs supporting YES odds.",
        evidenceUrls: ["https://pyth.network/price-feeds"],
        positionSnapshot: null,
        status: "visible",
        moderatedBy: null,
        moderationReason: null,
        reportCount: 0,
        createdAt: new Date().toISOString(),
      },
      {
        id: "post-real-2",
        roomId: "r1",
        marketPda: MARKET_PDA.toBase58(),
        authorWallet: "w2",
        authorHandle: "bear1",
        authorIsSandbox: false,
        parentPostId: null,
        postType: "bear",
        body: "Short expiry window creates strong resistance near $120k.",
        evidenceUrls: [],
        positionSnapshot: null,
        status: "visible",
        moderatedBy: null,
        moderationReason: null,
        reportCount: 0,
        createdAt: new Date().toISOString(),
      },
    ];

    const det = buildDeterministicRoomDigest({
      roomTitle: "Crypto Majors Desk",
      marketQuestion: "Will BTC trade above $120k?",
      spotYes: 0.62,
      posts: samplePosts,
      capitalSplit: {
        yesExposureUsdc: 120,
        noExposureUsdc: 40,
        protectedExposureUsdc: 80,
        perpExposureUsdc: 50,
        totalTrackedExposureUsdc: 290,
        verifiedHolderCount: 4,
      },
    });
    expect(det.summary.bullCase).toHaveLength(1);
    expect(det.summary.bearCase).toHaveLength(1);
    expect(det.summary.citedSources).toHaveLength(1);

    // LLM output with fabricated post IDs must be stripped out cleanly
    const validated = validateGroundedDigestJson(
      {
        headline: "Crypto Majors synthesis",
        bullCase: [
          { summary: "Valid cited point", citedPostIds: ["post-real-1"] },
          { summary: "Hallucinated claim!", citedPostIds: ["nonexistent-id-999"] },
        ],
        bearCase: [{ summary: "Valid bear point", citedPostIds: ["post-real-2"] }],
        unansweredQuestions: [],
        marketContext: "Spot YES is 62%.",
      },
      new Set(["post-real-1", "post-real-2"]),
      det.summary,
    );
    expect(validated).not.toBeNull();
    expect(validated!.bullCase).toHaveLength(1);
    expect(validated!.bullCase[0]!.summary).toBe("Valid cited point");
  });
});
