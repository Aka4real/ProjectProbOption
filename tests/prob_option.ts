import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { AnchorProvider, BN, Program, Wallet } from "@anchor-lang/core";
import {
  createAssociatedTokenAccountIdempotent,
  getAccount,
  getAssociatedTokenAddressSync,
  mintTo,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import { beforeAll, describe, expect, it } from "vitest";
import type { ProbOption } from "../target/types/prob_option.js";

const PM_AMM_PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const ASSIGNMENT_SCALE = 1_000_000_000_000n;
const SIDE_CALL = 0;
const SIDE_PUT = 1;

// Deterministic localnet fixtures loaded by Anchor.toml [[test.validator.account]]
const mintAuthority = Keypair.fromSeed(Buffer.alloc(32, 7));
const quoteMint = Keypair.fromSeed(Buffer.alloc(32, 11)).publicKey;
const activeMarket = Keypair.fromSeed(Buffer.alloc(32, 21)).publicKey;
const resolvedMarket = Keypair.fromSeed(Buffer.alloc(32, 22)).publicKey;
const [activeYesMint] = PublicKey.findProgramAddressSync(
  [Buffer.from("yes_mint"), activeMarket.toBuffer()],
  PM_AMM_PROGRAM_ID,
);
const [resolvedYesMint] = PublicKey.findProgramAddressSync(
  [Buffer.from("yes_mint"), resolvedMarket.toBuffer()],
  PM_AMM_PROGRAM_ID,
);

function loadWalletKeypair(): Keypair {
  const walletPath = (process.env.ANCHOR_WALLET ?? "~/.config/solana/id.json").replace(
    /^~/,
    homedir(),
  );
  const raw = JSON.parse(readFileSync(walletPath, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

function deriveConfigPda(programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("protocol_config")], programId)[0];
}

function deriveSeriesPdas(
  programId: PublicKey,
  market: PublicKey,
  side: number,
  strikeBps: number,
  optionExpiryTs: number,
) {
  const strikeBuf = Buffer.alloc(2);
  strikeBuf.writeUInt16LE(strikeBps, 0);
  const expiryBuf = Buffer.alloc(8);
  expiryBuf.writeBigInt64LE(BigInt(optionExpiryTs), 0);

  const [series] = PublicKey.findProgramAddressSync(
    [Buffer.from("option_series"), market.toBuffer(), Buffer.from([side]), strikeBuf, expiryBuf],
    programId,
  );
  const [positionMint] = PublicKey.findProgramAddressSync(
    [Buffer.from("position_mint"), series.toBuffer()],
    programId,
  );
  const [collateralVault] = PublicKey.findProgramAddressSync(
    [Buffer.from("collateral_vault"), series.toBuffer()],
    programId,
  );
  const [settlementVault] = PublicKey.findProgramAddressSync(
    [Buffer.from("settlement_vault"), series.toBuffer()],
    programId,
  );
  return { series, positionMint, collateralVault, settlementVault };
}

async function expectAnchorError(promise: Promise<unknown>, expectedSubstring: string) {
  let failed = false;
  try {
    await promise;
  } catch (err: unknown) {
    failed = true;
    const msg = err instanceof Error ? err.message + " " + JSON.stringify(err) : String(err);
    expect(msg).toContain(expectedSubstring);
  }
  expect(failed, `Expected error containing "${expectedSubstring}" but tx succeeded`).toBe(true);
}

async function getChainUnixTs(connection: Connection): Promise<number> {
  const slot = await connection.getSlot("confirmed");
  const bt = await connection.getBlockTime(slot);
  return bt ?? Math.floor(Date.now() / 1000);
}

async function waitUntilChainTsExceeds(connection: Connection, targetTs: number) {
  for (let i = 0; i < 60; i++) {
    const now = await getChainUnixTs(connection);
    if (now > targetTs) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for chain time > ${targetTs}`);
}

describe("ProbOption V3.1 — 9-Instruction Zero-Copy Security & Adversarial Suite", () => {
  let connection: Connection;
  let admin: Keypair;
  let provider: AnchorProvider;
  let program: Program<ProbOption>;
  let configPda: PublicKey;

  const feeRecipient = Keypair.generate();
  const makerA = Keypair.generate();
  const makerB = Keypair.generate();
  const makerC = Keypair.generate();
  const buyer = Keypair.generate();
  const cranker = Keypair.generate();
  const attacker = Keypair.generate();

  let feeRecipientQuoteAta: PublicKey;
  let feeRecipientYesAta: PublicKey;
  let makerAQuoteAta: PublicKey;
  let makerAYesAta: PublicKey;
  let makerBQuoteAta: PublicKey;
  let makerBYesAta: PublicKey;
  let makerCQuoteAta: PublicKey;
  let makerCYesAta: PublicKey;
  let buyerQuoteAta: PublicKey;
  let buyerYesAta: PublicKey;

  beforeAll(async () => {
    const rpcUrl = process.env.ANCHOR_PROVIDER_URL ?? "http://127.0.0.1:8899";
    connection = new Connection(rpcUrl, "confirmed");
    admin = loadWalletKeypair();
    provider = new AnchorProvider(connection, new Wallet(admin), {
      commitment: "confirmed",
      preflightCommitment: "confirmed",
    });

    const idlPath = path.resolve(process.cwd(), "target/idl/prob_option.json");
    const idl = JSON.parse(readFileSync(idlPath, "utf8"));
    program = new Program<ProbOption>(idl, provider);
    configPda = deriveConfigPda(program.programId);

    // Fund test actors from provider wallet (instant & reliable on localnet)
    const actors = [mintAuthority, feeRecipient, makerA, makerB, makerC, buyer, cranker, attacker];
    const fundTx = new Transaction();
    for (const kp of actors) {
      fundTx.add(
        SystemProgram.transfer({
          fromPubkey: admin.publicKey,
          toPubkey: kp.publicKey,
          lamports: 5 * LAMPORTS_PER_SOL,
        }),
      );
    }
    await provider.sendAndConfirm(fundTx, []);

    // Create canonical ATAs & mint generous localnet USDC + YES test balances
    feeRecipientQuoteAta = await createAssociatedTokenAccountIdempotent(
      connection,
      admin,
      quoteMint,
      feeRecipient.publicKey,
    );
    feeRecipientYesAta = await createAssociatedTokenAccountIdempotent(
      connection,
      admin,
      activeYesMint,
      feeRecipient.publicKey,
    );

    const setupActorTokens = async (owner: Keypair, usdcAmt: number, yesAmt: number) => {
      const qAta = await createAssociatedTokenAccountIdempotent(
        connection,
        admin,
        quoteMint,
        owner.publicKey,
      );
      const yAta = await createAssociatedTokenAccountIdempotent(
        connection,
        admin,
        activeYesMint,
        owner.publicKey,
      );
      if (usdcAmt > 0) {
        await mintTo(connection, admin, quoteMint, qAta, mintAuthority, usdcAmt);
      }
      if (yesAmt > 0) {
        await mintTo(connection, admin, activeYesMint, yAta, mintAuthority, yesAmt);
      }
      return { qAta, yAta };
    };

    ({ qAta: makerAQuoteAta, yAta: makerAYesAta } = await setupActorTokens(
      makerA,
      500_000_000,
      500_000_000,
    ));
    ({ qAta: makerBQuoteAta, yAta: makerBYesAta } = await setupActorTokens(
      makerB,
      500_000_000,
      500_000_000,
    ));
    ({ qAta: makerCQuoteAta, yAta: makerCYesAta } = await setupActorTokens(
      makerC,
      500_000_000,
      500_000_000,
    ));
    ({ qAta: buyerQuoteAta, yAta: buyerYesAta } = await setupActorTokens(
      buyer,
      500_000_000,
      500_000_000,
    ));
  }, 60_000);

  it("1. Enforces exact 9 locked core instructions (ZERO admin withdrawal ix) and initializes protocol safely", async () => {
    const ixNames = program.idl.instructions.map((ix) => ix.name).sort();
    expect(ixNames).toEqual([
      "buyOption",
      "cancelAsk",
      "closeSeries",
      "createSeries",
      "exercisePhysical",
      "initializeProtocol",
      "postAsk",
      "settleWriter",
      "updateProtocol",
    ]);

    // Reject fee > 200 bps
    await expectAnchorError(
      program.methods
        .initializeProtocol(201, new BN(25_000_000), new BN(100_000_000))
        .accountsStrict({
          admin: admin.publicKey,
          feeRecipient: feeRecipient.publicKey,
          config: configPda,
          systemProgram: SystemProgram.programId,
        })
        .rpc(),
      "FeeTooHigh",
    );

    // Initialize with $25 max_notional_per_tx and 50 bps buyer fee
    await program.methods
      .initializeProtocol(50, new BN(25_000_000), new BN(100_000_000))
      .accountsStrict({
        admin: admin.publicKey,
        feeRecipient: feeRecipient.publicKey,
        config: configPda,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    const cfg = await program.account.protocolConfig.fetch(configPda);
    expect(cfg.admin.equals(admin.publicKey)).toBe(true);
    expect(cfg.feeRecipient.equals(feeRecipient.publicKey)).toBe(true);
    expect(cfg.buyerFeeBps).toBe(50);
    expect(cfg.maxNotionalPerTx.toNumber()).toBe(25_000_000);
    expect(cfg.maxOiPerSeries.toNumber()).toBe(100_000_000);
    expect(cfg.paused).toBe(false);

    // Non-admin cannot call update_protocol
    await expectAnchorError(
      program.methods
        .updateProtocol(null, null, null, null, true)
        .accountsStrict({
          admin: attacker.publicKey,
          config: configPda,
        })
        .signers([attacker])
        .rpc(),
      "Unauthorized",
    );
  });

  it("2. Verifies $PREDICT pm-AMM market authenticity, unresolved state, strike bounds, and 4,608-byte OptionSeries space", async () => {
    const now = await getChainUnixTs(connection);
    const validExpiry = now + 3600;

    // 2a. Reject fake market not owned by PM_AMM_PROGRAM_ID
    const fakeMarket = Keypair.generate().publicKey;
    const fakePdas = deriveSeriesPdas(program.programId, fakeMarket, SIDE_CALL, 5000, validExpiry);
    await expectAnchorError(
      program.methods
        .createSeries(SIDE_CALL, 5000, new BN(validExpiry))
        .accountsStrict({
          payer: admin.publicKey,
          config: configPda,
          pmAmmMarket: fakeMarket,
          yesMint: activeYesMint,
          quoteMint,
          collateralMint: activeYesMint,
          settlementMint: quoteMint,
          optionSeries: fakePdas.series,
          positionMint: fakePdas.positionMint,
          collateralVault: fakePdas.collateralVault,
          settlementVault: fakePdas.settlementVault,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .rpc(),
      "InvalidMarketOwner",
    );

    // 2b. Reject resolved pm-AMM market
    const resPdas = deriveSeriesPdas(
      program.programId,
      resolvedMarket,
      SIDE_CALL,
      5000,
      validExpiry,
    );
    await expectAnchorError(
      program.methods
        .createSeries(SIDE_CALL, 5000, new BN(validExpiry))
        .accountsStrict({
          payer: admin.publicKey,
          config: configPda,
          pmAmmMarket: resolvedMarket,
          yesMint: resolvedYesMint,
          quoteMint,
          collateralMint: resolvedYesMint,
          settlementMint: quoteMint,
          optionSeries: resPdas.series,
          positionMint: resPdas.positionMint,
          collateralVault: resPdas.collateralVault,
          settlementVault: resPdas.settlementVault,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .rpc(),
      "MarketAlreadyResolved",
    );

    // 2c. Reject mismatched yes_mint PDA
    const wrongYesPdas = deriveSeriesPdas(
      program.programId,
      activeMarket,
      SIDE_CALL,
      5000,
      validExpiry + 1,
    );
    await expectAnchorError(
      program.methods
        .createSeries(SIDE_CALL, 5000, new BN(validExpiry + 1))
        .accountsStrict({
          payer: admin.publicKey,
          config: configPda,
          pmAmmMarket: activeMarket,
          yesMint: resolvedYesMint,
          quoteMint,
          collateralMint: resolvedYesMint,
          settlementMint: quoteMint,
          optionSeries: wrongYesPdas.series,
          positionMint: wrongYesPdas.positionMint,
          collateralVault: wrongYesPdas.collateralVault,
          settlementVault: wrongYesPdas.settlementVault,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .rpc(),
      "InvalidYesMint",
    );

    // 2d. Reject strike outside 100..=9900 and option_expiry >= event_expiry
    const badStrikePdas = deriveSeriesPdas(
      program.programId,
      activeMarket,
      SIDE_CALL,
      99,
      validExpiry,
    );
    await expectAnchorError(
      program.methods
        .createSeries(SIDE_CALL, 99, new BN(validExpiry))
        .accountsStrict({
          payer: admin.publicKey,
          config: configPda,
          pmAmmMarket: activeMarket,
          yesMint: activeYesMint,
          quoteMint,
          collateralMint: activeYesMint,
          settlementMint: quoteMint,
          optionSeries: badStrikePdas.series,
          positionMint: badStrikePdas.positionMint,
          collateralVault: badStrikePdas.collateralVault,
          settlementVault: badStrikePdas.settlementVault,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .rpc(),
      "InvalidStrike",
    );

    const badExpPdas = deriveSeriesPdas(
      program.programId,
      activeMarket,
      SIDE_CALL,
      5000,
      2_000_000_000,
    );
    await expectAnchorError(
      program.methods
        .createSeries(SIDE_CALL, 5000, new BN(2_000_000_000))
        .accountsStrict({
          payer: admin.publicKey,
          config: configPda,
          pmAmmMarket: activeMarket,
          yesMint: activeYesMint,
          quoteMint,
          collateralMint: activeYesMint,
          settlementMint: quoteMint,
          optionSeries: badExpPdas.series,
          positionMint: badExpPdas.positionMint,
          collateralVault: badExpPdas.collateralVault,
          settlementVault: badExpPdas.settlementVault,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .rpc(),
      "InvalidExpiry",
    );

    // 2e. Create valid Call series & verify exact zero-copy account size = 4,608 B (8 + 4,600)
    const callPdas = deriveSeriesPdas(
      program.programId,
      activeMarket,
      SIDE_CALL,
      5000,
      validExpiry,
    );
    await program.methods
      .createSeries(SIDE_CALL, 5000, new BN(validExpiry))
      .accountsStrict({
        payer: admin.publicKey,
        config: configPda,
        pmAmmMarket: activeMarket,
        yesMint: activeYesMint,
        quoteMint,
        collateralMint: activeYesMint,
        settlementMint: quoteMint,
        optionSeries: callPdas.series,
        positionMint: callPdas.positionMint,
        collateralVault: callPdas.collateralVault,
        settlementVault: callPdas.settlementVault,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    const seriesInfo = await connection.getAccountInfo(callPdas.series);
    expect(seriesInfo).not.toBeNull();
    expect(seriesInfo!.data.length).toBe(4608);
  });

  it("3. Enforces worst-case liability max_notional_per_tx, price-time sweep, fees, Call exercise & asset-specific solvency", async () => {
    const now = await getChainUnixTs(connection);
    const expiry = now + 3600;
    const strikeBps = 5000; // $0.50 Call => max payout $0.50 (500_000)
    const pdas = deriveSeriesPdas(program.programId, activeMarket, SIDE_CALL, strikeBps, expiry + 10);

    await program.methods
      .createSeries(SIDE_CALL, strikeBps, new BN(expiry + 10))
      .accountsStrict({
        payer: admin.publicKey,
        config: configPda,
        pmAmmMarket: activeMarket,
        yesMint: activeYesMint,
        quoteMint,
        collateralMint: activeYesMint,
        settlementMint: quoteMint,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        collateralVault: pdas.collateralVault,
        settlementVault: pdas.settlementVault,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    // Reject ask price >= max_payout (500_000 for 50% Call)
    await expectAnchorError(
      program.methods
        .postAsk(new BN(5_000_000), new BN(500_000))
        .accountsStrict({
          maker: makerA.publicKey,
          config: configPda,
          optionSeries: pdas.series,
          makerCollateralAta: makerAYesAta,
          collateralVault: pdas.collateralVault,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([makerA])
        .rpc(),
      "InvalidPrice",
    );

    // Maker A posts expensive ask (0.20 USDC/contract, 20 contracts),
    // Maker B posts cheaper ask (0.10 USDC/contract, 10 contracts) -> Maker B must fill FIRST
    await program.methods
      .postAsk(new BN(20_000_000), new BN(200_000))
      .accountsStrict({
        maker: makerA.publicKey,
        config: configPda,
        optionSeries: pdas.series,
        makerCollateralAta: makerAYesAta,
        collateralVault: pdas.collateralVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([makerA])
      .rpc();

    await program.methods
      .postAsk(new BN(10_000_000), new BN(100_000))
      .accountsStrict({
        maker: makerB.publicKey,
        config: configPda,
        optionSeries: pdas.series,
        makerCollateralAta: makerBYesAta,
        collateralVault: pdas.collateralVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([makerB])
      .rpc();

    const buyerPosAta = await createAssociatedTokenAccountIdempotent(
      connection,
      admin,
      pdas.positionMint,
      buyer.publicKey,
    );

    // Worst-case liability cap test: buying 26 contracts has premium ~$4.20 (< $25),
    // yet worst-case Call liability is $26 (> $25 max_notional_per_tx) => MUST REJECT!
    await expectAnchorError(
      program.methods
        .buyOption(new BN(26_000_000), new BN(250_000))
        .accountsStrict({
          buyer: buyer.publicKey,
          config: configPda,
          optionSeries: pdas.series,
          positionMint: pdas.positionMint,
          buyerQuoteAta,
          buyerPositionAta: buyerPosAta,
          feeRecipientQuoteAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts([
          { pubkey: makerBQuoteAta, isSigner: false, isWritable: true },
          { pubkey: makerAQuoteAta, isSigner: false, isWritable: true },
        ])
        .signers([buyer])
        .rpc(),
      "NotionalCapExceeded",
    );

    // Missing maker ATA in remaining_accounts must fail
    await expectAnchorError(
      program.methods
        .buyOption(new BN(15_000_000), new BN(250_000))
        .accountsStrict({
          buyer: buyer.publicKey,
          config: configPda,
          optionSeries: pdas.series,
          positionMint: pdas.positionMint,
          buyerQuoteAta,
          buyerPositionAta: buyerPosAta,
          feeRecipientQuoteAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts([{ pubkey: makerBQuoteAta, isSigner: false, isWritable: true }])
        .signers([buyer])
        .rpc(),
      "InvalidMakerAta",
    );

    // Buy 15 contracts ($15 liability <= $25 cap): fills 10 from Maker B ($1.00) + 5 from Maker A ($1.00)
    const makerABefore = (await getAccount(connection, makerAQuoteAta)).amount;
    const makerBBefore = (await getAccount(connection, makerBQuoteAta)).amount;
    const feeBefore = (await getAccount(connection, feeRecipientQuoteAta)).amount;

    await program.methods
      .buyOption(new BN(15_000_000), new BN(250_000))
      .accountsStrict({
        buyer: buyer.publicKey,
        config: configPda,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        buyerQuoteAta,
        buyerPositionAta: buyerPosAta,
        feeRecipientQuoteAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([
        { pubkey: makerBQuoteAta, isSigner: false, isWritable: true },
        { pubkey: makerAQuoteAta, isSigner: false, isWritable: true },
      ])
      .signers([buyer])
      .rpc();

    const makerAAfter = (await getAccount(connection, makerAQuoteAta)).amount;
    const makerBAfter = (await getAccount(connection, makerBQuoteAta)).amount;
    const feeAfter = (await getAccount(connection, feeRecipientQuoteAta)).amount;
    const buyerPosBal = (await getAccount(connection, buyerPosAta)).amount;

    expect(makerBAfter - makerBBefore).toBe(1_000_000n); // 10 * 0.10 USDC
    expect(makerAAfter - makerABefore).toBe(1_000_000n); // 5 * 0.20 USDC
    expect(feeAfter - feeBefore).toBe(10_000n); // 50 bps of 2.00 USDC = 0.01 USDC
    expect(buyerPosBal).toBe(15_000_000n);

    // Asset-Specific Check #1 (Covered Calls): Locked YES (30M) >= active asks (15M) + OI (15M)
    const collatVaultBal = (await getAccount(connection, pdas.collateralVault)).amount;
    expect(collatVaultBal).toBe(30_000_000n);

    // Physical exercise 6 contracts of the Call: pays ceil(6M * 0.5) = 3M USDC, receives 6M YES
    const buyerYesBefore = (await getAccount(connection, buyerYesAta)).amount;
    const buyerQuoteBefore = (await getAccount(connection, buyerQuoteAta)).amount;

    await program.methods
      .exercisePhysical(new BN(6_000_000))
      .accountsStrict({
        exerciser: buyer.publicKey,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        exerciserPositionAta: buyerPosAta,
        exerciserYesAta: buyerYesAta,
        exerciserQuoteAta: buyerQuoteAta,
        collateralVault: pdas.collateralVault,
        settlementVault: pdas.settlementVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([buyer])
      .rpc();

    expect((await getAccount(connection, buyerYesAta)).amount - buyerYesBefore).toBe(6_000_000n);
    expect(buyerQuoteBefore - (await getAccount(connection, buyerQuoteAta)).amount).toBe(
      3_000_000n,
    );

    // Asset-Specific Check #3 (Assigned Call Proceeds): Settlement USDC (3M) >= 6M * 0.5
    const settleVaultBal = (await getAccount(connection, pdas.settlementVault)).amount;
    expect(settleVaultBal).toBe(3_000_000n);

    const seriesState = await program.account.optionSeries.fetch(pdas.series);
    expect(seriesState.openInterest.toNumber()).toBe(9_000_000);
    expect(seriesState.unsettledAssigned.toNumber()).toBe(6_000_000);
    expect(BigInt(seriesState.assignmentProduct.toString())).toBe(
      (ASSIGNMENT_SCALE * 9_000_000n) / 15_000_000n,
    );
  });

  it("4. Proves adversarial partial-fill Put AskSlot.locked_collateral recomputation & 100% assignment epoch reset", async () => {
    const now = await getChainUnixTs(connection);
    const expiry = now + 3600;
    const strikeBps = 7000; // $0.70 Put (adversarial rounding strike)
    const pdas = deriveSeriesPdas(program.programId, activeMarket, SIDE_PUT, strikeBps, expiry + 20);

    await program.methods
      .createSeries(SIDE_PUT, strikeBps, new BN(expiry + 20))
      .accountsStrict({
        payer: admin.publicKey,
        config: configPda,
        pmAmmMarket: activeMarket,
        yesMint: activeYesMint,
        quoteMint,
        collateralMint: quoteMint,
        settlementMint: activeYesMint,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        collateralVault: pdas.collateralVault,
        settlementVault: pdas.settlementVault,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    // Post 3 Put asks of qty=4 micro-units each: each locks ceil(4 * 0.7) = 3 micro-USDC (9 total)
    for (let i = 0; i < 3; i++) {
      await program.methods
        .postAsk(new BN(4), new BN(100_000 + i * 1_000))
        .accountsStrict({
          maker: makerA.publicKey,
          config: configPda,
          optionSeries: pdas.series,
          makerCollateralAta: makerAQuoteAta,
          collateralVault: pdas.collateralVault,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([makerA])
        .rpc();
    }

    const buyerPosAta = await createAssociatedTokenAccountIdempotent(
      connection,
      admin,
      pdas.positionMint,
      buyer.publicKey,
    );

    // Fill 2 micro-units from each of the 3 asks, cancelling remaining 2 right after each fill
    for (let slotId = 1; slotId <= 3; slotId++) {
      await program.methods
        .buyOption(new BN(2), new BN(200_000))
        .accountsStrict({
          buyer: buyer.publicKey,
          config: configPda,
          optionSeries: pdas.series,
          positionMint: pdas.positionMint,
          buyerQuoteAta,
          buyerPositionAta: buyerPosAta,
          feeRecipientQuoteAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts([{ pubkey: makerAQuoteAta, isSigner: false, isWritable: true }])
        .signers([buyer])
        .rpc();

      // Verify exact partial-fill locked_collateral = floor(2 * 7000 / 10000) = 1
      const s = await program.account.optionSeries.fetch(pdas.series);
      const ask = s.asks.find((a) => a.active === 1 && a.slotId.toNumber() === slotId);
      expect(ask).toBeDefined();
      expect(ask!.remainingQty.toNumber()).toBe(2);
      expect(ask!.lockedCollateral.toNumber()).toBe(1);

      // Cancel remaining 2 -> refunds exact ask.locked_collateral = 1
      await program.methods
        .cancelAsk(new BN(slotId))
        .accountsStrict({
          maker: makerA.publicKey,
          optionSeries: pdas.series,
          makerCollateralAta: makerAQuoteAta,
          collateralVault: pdas.collateralVault,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([makerA])
        .rpc();
    }

    // Asset-Specific Check #2 (Cash-Secured Puts): vault retains 6 USDC for 6 OI (6 >= 6 * 0.7 = 4.2)
    expect((await getAccount(connection, pdas.collateralVault)).amount).toBe(6n);

    // Aggregate exercise of ALL 6 Puts at once: pays floor(6 * 0.7) = 4 USDC (ZERO underflow!)
    await program.methods
      .exercisePhysical(new BN(6))
      .accountsStrict({
        exerciser: buyer.publicKey,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        exerciserPositionAta: buyerPosAta,
        exerciserYesAta: buyerYesAta,
        exerciserQuoteAta: buyerQuoteAta,
        collateralVault: pdas.collateralVault,
        settlementVault: pdas.settlementVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([buyer])
      .rpc();

    // Asset-Specific Check #4 (Assigned Put Proceeds): settlement YES == 6
    expect((await getAccount(connection, pdas.settlementVault)).amount).toBe(6n);
    expect((await getAccount(connection, pdas.collateralVault)).amount).toBe(2n); // solvent rounding dust

    // 100% assignment triggered epoch reset (assignment_epoch == 1, assignment_product == 1e12)
    const afterEx = await program.account.optionSeries.fetch(pdas.series);
    expect(afterEx.openInterest.toNumber()).toBe(0);
    expect(afterEx.assignmentEpoch).toBe(1);
    expect(BigInt(afterEx.assignmentProduct.toString())).toBe(ASSIGNMENT_SCALE);

    // Permissionless cranker settles Maker A immediately BEFORE expiry (entry_epoch 0 < 1)
    const makerAYesBefore = (await getAccount(connection, makerAYesAta)).amount;
    await program.methods
      .settleWriter()
      .accountsStrict({
        cranker: cranker.publicKey,
        writer: makerA.publicKey,
        optionSeries: pdas.series,
        collateralVault: pdas.collateralVault,
        settlementVault: pdas.settlementVault,
        writerYesAta: makerAYesAta,
        writerQuoteAta: makerAQuoteAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([cranker])
      .rpc();

    expect((await getAccount(connection, makerAYesAta)).amount - makerAYesBefore).toBe(6n);
    const afterSettle = await program.account.optionSeries.fetch(pdas.series);
    expect(afterSettle.writers.every((w) => w.active === 0)).toBe(true);
  });

  it("5. Verifies multi-writer pro-rata crystallization, interleaved writer merge, and multi-epoch reset", async () => {
    const now = await getChainUnixTs(connection);
    const expiry = now + 3600;
    const strikeBps = 6000;
    const pdas = deriveSeriesPdas(program.programId, activeMarket, SIDE_CALL, strikeBps, expiry + 30);

    await program.methods
      .createSeries(SIDE_CALL, strikeBps, new BN(expiry + 30))
      .accountsStrict({
        payer: admin.publicKey,
        config: configPda,
        pmAmmMarket: activeMarket,
        yesMint: activeYesMint,
        quoteMint,
        collateralMint: activeYesMint,
        settlementMint: quoteMint,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        collateralVault: pdas.collateralVault,
        settlementVault: pdas.settlementVault,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    const buyerPosAta = await createAssociatedTokenAccountIdempotent(
      connection,
      admin,
      pdas.positionMint,
      buyer.publicKey,
    );

    // Epoch 0: Maker A & Maker B each write 5_000_000 contracts (OI = 10_000_000)
    await program.methods
      .postAsk(new BN(5_000_000), new BN(100_000))
      .accountsStrict({
        maker: makerA.publicKey,
        config: configPda,
        optionSeries: pdas.series,
        makerCollateralAta: makerAYesAta,
        collateralVault: pdas.collateralVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([makerA])
      .rpc();

    await program.methods
      .postAsk(new BN(5_000_000), new BN(100_000))
      .accountsStrict({
        maker: makerB.publicKey,
        config: configPda,
        optionSeries: pdas.series,
        makerCollateralAta: makerBYesAta,
        collateralVault: pdas.collateralVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([makerB])
      .rpc();

    await program.methods
      .buyOption(new BN(10_000_000), new BN(150_000))
      .accountsStrict({
        buyer: buyer.publicKey,
        config: configPda,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        buyerQuoteAta,
        buyerPositionAta: buyerPosAta,
        feeRecipientQuoteAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([
        { pubkey: makerAQuoteAta, isSigner: false, isWritable: true },
        { pubkey: makerBQuoteAta, isSigner: false, isWritable: true },
      ])
      .signers([buyer])
      .rpc();

    // Partial exercise of 4_000_000 (40% assigned -> 2M each to A and B)
    await program.methods
      .exercisePhysical(new BN(4_000_000))
      .accountsStrict({
        exerciser: buyer.publicKey,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        exerciserPositionAta: buyerPosAta,
        exerciserYesAta: buyerYesAta,
        exerciserQuoteAta: buyerQuoteAta,
        collateralVault: pdas.collateralVault,
        settlementVault: pdas.settlementVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([buyer])
      .rpc();

    // Interleaved writer merge: Maker A writes another 4_000_000 contracts mid-epoch
    await program.methods
      .postAsk(new BN(4_000_000), new BN(100_000))
      .accountsStrict({
        maker: makerA.publicKey,
        config: configPda,
        optionSeries: pdas.series,
        makerCollateralAta: makerAYesAta,
        collateralVault: pdas.collateralVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([makerA])
      .rpc();

    await program.methods
      .buyOption(new BN(4_000_000), new BN(150_000))
      .accountsStrict({
        buyer: buyer.publicKey,
        config: configPda,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        buyerQuoteAta,
        buyerPositionAta: buyerPosAta,
        feeRecipientQuoteAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([{ pubkey: makerAQuoteAta, isSigner: false, isWritable: true }])
      .signers([buyer])
      .rpc();

    // Verify Maker A was crystallized before merge: assigned=2M, unassigned=3M+4M=7M
    const midState = await program.account.optionSeries.fetch(pdas.series);
    const slotA = midState.writers.find((w) => w.active === 1 && w.writer.equals(makerA.publicKey));
    expect(slotA!.assignedContracts.toNumber()).toBe(2_000_000);
    expect(slotA!.unassignedContracts.toNumber()).toBe(7_000_000);

    // Exercise ALL remaining 10_000_000 -> triggers Epoch 1 reset
    await program.methods
      .exercisePhysical(new BN(10_000_000))
      .accountsStrict({
        exerciser: buyer.publicKey,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        exerciserPositionAta: buyerPosAta,
        exerciserYesAta: buyerYesAta,
        exerciserQuoteAta: buyerQuoteAta,
        collateralVault: pdas.collateralVault,
        settlementVault: pdas.settlementVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([buyer])
      .rpc();

    // Maker B settles early in Epoch 1 (assigned all 5M => 5M * 0.60 = 3_000_000 USDC)
    const makerBQuoteBefore = (await getAccount(connection, makerBQuoteAta)).amount;
    await program.methods
      .settleWriter()
      .accountsStrict({
        cranker: cranker.publicKey,
        writer: makerB.publicKey,
        optionSeries: pdas.series,
        collateralVault: pdas.collateralVault,
        settlementVault: pdas.settlementVault,
        writerYesAta: makerBYesAta,
        writerQuoteAta: makerBQuoteAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([cranker])
      .rpc();
    expect((await getAccount(connection, makerBQuoteAta)).amount - makerBQuoteBefore).toBe(
      3_000_000n,
    );

    // Maker C enters in Epoch 1; cannot be settled before expiry
    await program.methods
      .postAsk(new BN(2_000_000), new BN(100_000))
      .accountsStrict({
        maker: makerC.publicKey,
        config: configPda,
        optionSeries: pdas.series,
        makerCollateralAta: makerCYesAta,
        collateralVault: pdas.collateralVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([makerC])
      .rpc();

    await program.methods
      .buyOption(new BN(2_000_000), new BN(150_000))
      .accountsStrict({
        buyer: buyer.publicKey,
        config: configPda,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        buyerQuoteAta,
        buyerPositionAta: buyerPosAta,
        feeRecipientQuoteAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([{ pubkey: makerCQuoteAta, isSigner: false, isWritable: true }])
      .signers([buyer])
      .rpc();

    await expectAnchorError(
      program.methods
        .settleWriter()
        .accountsStrict({
          cranker: cranker.publicKey,
          writer: makerC.publicKey,
          optionSeries: pdas.series,
          collateralVault: pdas.collateralVault,
          settlementVault: pdas.settlementVault,
          writerYesAta: makerCYesAta,
          writerQuoteAta: makerCQuoteAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([cranker])
        .rpc(),
      "WriterNotSettleable",
    );
  });

  it("6. Enforces max_oi_per_series and proves non-blocking pause blocks ONLY new entries while keeping ALL exits live", async () => {
    const now = await getChainUnixTs(connection);
    // Short-lived series (expires in ~4 seconds) to test full post-expiry settle_writer + close_series WHILE PAUSED
    const shortExpiry = now + 4;
    const strikeBps = 5000;
    const pdas = deriveSeriesPdas(program.programId, activeMarket, SIDE_CALL, strikeBps, shortExpiry);

    // Lower max_oi_per_series to 5_000_000 to verify OI cap enforcement
    await program.methods
      .updateProtocol(null, null, null, new BN(5_000_000), false)
      .accountsStrict({ admin: admin.publicKey, config: configPda })
      .rpc();

    await program.methods
      .createSeries(SIDE_CALL, strikeBps, new BN(shortExpiry))
      .accountsStrict({
        payer: admin.publicKey,
        config: configPda,
        pmAmmMarket: activeMarket,
        yesMint: activeYesMint,
        quoteMint,
        collateralMint: activeYesMint,
        settlementMint: quoteMint,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        collateralVault: pdas.collateralVault,
        settlementVault: pdas.settlementVault,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    // Post 2 asks from Maker A: slot 1 (6M) & slot 2 (2M)
    await program.methods
      .postAsk(new BN(6_000_000), new BN(100_000))
      .accountsStrict({
        maker: makerA.publicKey,
        config: configPda,
        optionSeries: pdas.series,
        makerCollateralAta: makerAYesAta,
        collateralVault: pdas.collateralVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([makerA])
      .rpc();

    await program.methods
      .postAsk(new BN(2_000_000), new BN(120_000))
      .accountsStrict({
        maker: makerA.publicKey,
        config: configPda,
        optionSeries: pdas.series,
        makerCollateralAta: makerAYesAta,
        collateralVault: pdas.collateralVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([makerA])
      .rpc();

    const buyerPosAta = await createAssociatedTokenAccountIdempotent(
      connection,
      admin,
      pdas.positionMint,
      buyer.publicKey,
    );

    // Attempting to buy 6M exceeds max_oi_per_series (5M) => MUST REJECT!
    await expectAnchorError(
      program.methods
        .buyOption(new BN(6_000_000), new BN(150_000))
        .accountsStrict({
          buyer: buyer.publicKey,
          config: configPda,
          optionSeries: pdas.series,
          positionMint: pdas.positionMint,
          buyerQuoteAta,
          buyerPositionAta: buyerPosAta,
          feeRecipientQuoteAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts([{ pubkey: makerAQuoteAta, isSigner: false, isWritable: true }])
        .signers([buyer])
        .rpc(),
      "OpenInterestCapExceeded",
    );

    // Buy 4M within OI cap (leaves 2M on slot 1 + 2M on slot 2 unfilled)
    await program.methods
      .buyOption(new BN(4_000_000), new BN(150_000))
      .accountsStrict({
        buyer: buyer.publicKey,
        config: configPda,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        buyerQuoteAta,
        buyerPositionAta: buyerPosAta,
        feeRecipientQuoteAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([{ pubkey: makerAQuoteAta, isSigner: false, isWritable: true }])
      .signers([buyer])
      .rpc();

    // === ACTIVATE NON-BLOCKING PAUSE ===
    await program.methods
      .updateProtocol(null, null, null, null, true)
      .accountsStrict({ admin: admin.publicKey, config: configPda })
      .rpc();

    // Blocked while paused: create_series, post_ask, buy_option
    const blockedPdas = deriveSeriesPdas(
      program.programId,
      activeMarket,
      SIDE_PUT,
      5000,
      now + 7200,
    );
    await expectAnchorError(
      program.methods
        .createSeries(SIDE_PUT, 5000, new BN(now + 7200))
        .accountsStrict({
          payer: admin.publicKey,
          config: configPda,
          pmAmmMarket: activeMarket,
          yesMint: activeYesMint,
          quoteMint,
          collateralMint: quoteMint,
          settlementMint: activeYesMint,
          optionSeries: blockedPdas.series,
          positionMint: blockedPdas.positionMint,
          collateralVault: blockedPdas.collateralVault,
          settlementVault: blockedPdas.settlementVault,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .rpc(),
      "ProtocolPaused",
    );

    await expectAnchorError(
      program.methods
        .postAsk(new BN(1_000_000), new BN(100_000))
        .accountsStrict({
          maker: makerA.publicKey,
          config: configPda,
          optionSeries: pdas.series,
          makerCollateralAta: makerAYesAta,
          collateralVault: pdas.collateralVault,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([makerA])
        .rpc(),
      "ProtocolPaused",
    );

    await expectAnchorError(
      program.methods
        .buyOption(new BN(1_000_000), new BN(150_000))
        .accountsStrict({
          buyer: buyer.publicKey,
          config: configPda,
          optionSeries: pdas.series,
          positionMint: pdas.positionMint,
          buyerQuoteAta,
          buyerPositionAta: buyerPosAta,
          feeRecipientQuoteAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts([{ pubkey: makerAQuoteAta, isSigner: false, isWritable: true }])
        .signers([buyer])
        .rpc(),
      "ProtocolPaused",
    );

    // LIVE WHILE PAUSED #1: exercise_physical (exercise 1M of the 4M Calls)
    await program.methods
      .exercisePhysical(new BN(1_000_000))
      .accountsStrict({
        exerciser: buyer.publicKey,
        optionSeries: pdas.series,
        positionMint: pdas.positionMint,
        exerciserPositionAta: buyerPosAta,
        exerciserYesAta: buyerYesAta,
        exerciserQuoteAta: buyerQuoteAta,
        collateralVault: pdas.collateralVault,
        settlementVault: pdas.settlementVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([buyer])
      .rpc();

    // LIVE WHILE PAUSED #2: cancel_ask (cancel both remaining unfilled asks slot 1 & slot 2)
    for (const slotId of [1, 2]) {
      await program.methods
        .cancelAsk(new BN(slotId))
        .accountsStrict({
          maker: makerA.publicKey,
          optionSeries: pdas.series,
          makerCollateralAta: makerAYesAta,
          collateralVault: pdas.collateralVault,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([makerA])
        .rpc();
    }

    // Wait for shortExpiry to pass on-chain
    await waitUntilChainTsExceeds(connection, shortExpiry);

    // LIVE WHILE PAUSED #3: settle_writer (permissionless post-expiry settlement)
    const makerAYesBefore = (await getAccount(connection, makerAYesAta)).amount;
    const makerAQuoteBefore = (await getAccount(connection, makerAQuoteAta)).amount;

    await program.methods
      .settleWriter()
      .accountsStrict({
        cranker: cranker.publicKey,
        writer: makerA.publicKey,
        optionSeries: pdas.series,
        collateralVault: pdas.collateralVault,
        settlementVault: pdas.settlementVault,
        writerYesAta: makerAYesAta,
        writerQuoteAta: makerAQuoteAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([cranker])
      .rpc();

    // 3M unassigned YES returned + 1M * 0.5 = 500_000 USDC assigned proceeds paid
    expect((await getAccount(connection, makerAYesAta)).amount - makerAYesBefore).toBe(3_000_000n);
    expect((await getAccount(connection, makerAQuoteAta)).amount - makerAQuoteBefore).toBe(
      500_000n,
    );

    // LIVE WHILE PAUSED #4: close_series (sweeps dust to fee_recipient & reclaims rent to closer)
    const closerSolBefore = await connection.getBalance(cranker.publicKey);
    await program.methods
      .closeSeries()
      .accountsStrict({
        closer: cranker.publicKey,
        config: configPda,
        optionSeries: pdas.series,
        collateralVault: pdas.collateralVault,
        settlementVault: pdas.settlementVault,
        feeRecipientCollateralAta: feeRecipientYesAta,
        feeRecipientSettlementAta: feeRecipientQuoteAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([cranker])
      .rpc();

    const closerSolAfter = await connection.getBalance(cranker.publicKey);
    expect(closerSolAfter).toBeGreaterThan(closerSolBefore); // reclaimed OptionSeries + 2 vaults rent!
    expect(await connection.getAccountInfo(pdas.series)).toBeNull();
    expect(await connection.getAccountInfo(pdas.collateralVault)).toBeNull();
    expect(await connection.getAccountInfo(pdas.settlementVault)).toBeNull();

    // Restore unpaused state & check canonical ATA helper matches
    expect(
      getAssociatedTokenAddressSync(quoteMint, makerA.publicKey).equals(makerAQuoteAta),
    ).toBe(true);
    await program.methods
      .updateProtocol(null, null, null, new BN(100_000_000), false)
      .accountsStrict({ admin: admin.publicKey, config: configPda })
      .rpc();
  }, 60_000);
});
