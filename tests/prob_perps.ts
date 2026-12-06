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
import type { ProbPerps } from "../target/types/prob_perps.js";

const PM_AMM_PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const SIDE_LONG = 0;
const SIDE_SHORT = 1;
const DEAD_LP_SHARES = 1_000n;

// Deterministic localnet fixtures registered in Anchor.toml
const mintAuthority = Keypair.fromSeed(Buffer.alloc(32, 7));
const quoteMint = Keypair.fromSeed(Buffer.alloc(32, 11)).publicKey;
const activePerpMarket = Keypair.fromSeed(Buffer.alloc(32, 31)).publicKey; // P = 50%
const tailPerpMarket = Keypair.fromSeed(Buffer.alloc(32, 32)).publicKey; // P = 90%
const resolvedMarket = Keypair.fromSeed(Buffer.alloc(32, 22)).publicKey;
const [activePerpYesMint] = PublicKey.findProgramAddressSync(
  [Buffer.from("yes_mint"), activePerpMarket.toBuffer()],
  PM_AMM_PROGRAM_ID,
);
const [tailPerpYesMint] = PublicKey.findProgramAddressSync(
  [Buffer.from("yes_mint"), tailPerpMarket.toBuffer()],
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

function derivePerpPdas(programId: PublicKey, pmAmmMarket: PublicKey) {
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("perp_config")], programId);
  const [perpMarket] = PublicKey.findProgramAddressSync(
    [Buffer.from("perp_market"), pmAmmMarket.toBuffer()],
    programId,
  );
  const [usdcVault] = PublicKey.findProgramAddressSync(
    [Buffer.from("perp_vault"), perpMarket.toBuffer()],
    programId,
  );
  const [lpMint] = PublicKey.findProgramAddressSync(
    [Buffer.from("perp_lp_mint"), perpMarket.toBuffer()],
    programId,
  );
  return { config, perpMarket, usdcVault, lpMint };
}

function derivePositionPda(
  programId: PublicKey,
  perpMarket: PublicKey,
  trader: PublicKey,
  side: number,
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("perp_position"), perpMarket.toBuffer(), trader.toBuffer(), Buffer.from([side])],
    programId,
  )[0];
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

describe("prob_perps — Resolution-Aware Event Perpetuals Localnet Security Suite", () => {
  let connection: Connection;
  let admin: Keypair;
  let feeRecipient: Keypair;
  let lpProvider: Keypair;
  let traderLong: Keypair;
  let traderShort: Keypair;
  let program: Program<ProbPerps>;
  let programId: PublicKey;

  let feeRecipientAta: PublicKey;
  let lpUsdcAta: PublicKey;
  let longUsdcAta: PublicKey;
  let shortUsdcAta: PublicKey;

  beforeAll(async () => {
    const rpcUrl = process.env.ANCHOR_PROVIDER_URL ?? "http://127.0.0.1:8899";
    connection = new Connection(rpcUrl, "confirmed");
    admin = loadWalletKeypair();
    feeRecipient = Keypair.generate();
    lpProvider = Keypair.generate();
    traderLong = Keypair.generate();
    traderShort = Keypair.generate();

    const idl = JSON.parse(
      readFileSync(path.resolve(process.cwd(), "target/idl/prob_perps.json"), "utf8"),
    );
    const provider = new AnchorProvider(connection, new Wallet(admin), {
      commitment: "confirmed",
    });
    program = new Program<ProbPerps>(idl, provider);
    programId = program.programId;

    // Fund test actors with SOL & quote USDC
    for (const kp of [mintAuthority, feeRecipient, lpProvider, traderLong, traderShort]) {
      const tx = new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: admin.publicKey,
          toPubkey: kp.publicKey,
          lamports: 2 * LAMPORTS_PER_SOL,
        }),
      );
      await provider.sendAndConfirm(tx, []);
    }

    feeRecipientAta = await createAssociatedTokenAccountIdempotent(
      connection,
      admin,
      quoteMint,
      feeRecipient.publicKey,
    );
    lpUsdcAta = await createAssociatedTokenAccountIdempotent(
      connection,
      admin,
      quoteMint,
      lpProvider.publicKey,
    );
    longUsdcAta = await createAssociatedTokenAccountIdempotent(
      connection,
      admin,
      quoteMint,
      traderLong.publicKey,
    );
    shortUsdcAta = await createAssociatedTokenAccountIdempotent(
      connection,
      admin,
      quoteMint,
      traderShort.publicKey,
    );

    await mintTo(connection, admin, quoteMint, lpUsdcAta, mintAuthority, 1_000_000_000n); // $1,000
    await mintTo(connection, admin, quoteMint, longUsdcAta, mintAuthority, 200_000_000n); // $200
    await mintTo(connection, admin, quoteMint, shortUsdcAta, mintAuthority, 200_000_000n); // $200
  });

  it("1. initializes PerpConfig with $25 Mainnet-style cap and rejects excess fees", async () => {
    const [config] = PublicKey.findProgramAddressSync([Buffer.from("perp_config")], programId);

    // Reject fee > 100 bps
    await expectAnchorError(
      program.methods
        .initializePerpConfig(150, 200, new BN(25_000_000))
        .accounts({
          admin: admin.publicKey,
          feeRecipient: feeRecipient.publicKey,
          config,
          systemProgram: SystemProgram.programId,
        })
        .rpc(),
      "FeeTooHigh",
    );

    await program.methods
      .initializePerpConfig(10, 500, new BN(25_000_000))
      .accounts({
        admin: admin.publicKey,
        feeRecipient: feeRecipient.publicKey,
        config,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    const cfg = await program.account.perpConfig.fetch(config);
    expect(cfg.takerFeeBps).toBe(10);
    expect(cfg.maxNotionalPerTx.toString()).toBe("25000000");
    expect(cfg.paused).toBe(false);
  });

  it("2. permissionlessly creates 50% & 90% Event Perp markets and rejects resolved $PREDICT markets", async () => {
    const resolvedPdas = derivePerpPdas(programId, resolvedMarket);
    await expectAnchorError(
      program.methods
        .createPerpMarket(null, null, null)
        .accounts({
          payer: admin.publicKey,
          config: resolvedPdas.config,
          pmAmmMarket: resolvedMarket,
          yesMint: resolvedYesMint,
          quoteMint,
          perpMarket: resolvedPdas.perpMarket,
          usdcVault: resolvedPdas.usdcVault,
          lpMint: resolvedPdas.lpMint,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .rpc(),
      "MarketExpiredOrResolved",
    );

    // Create 50% market
    const p50 = derivePerpPdas(programId, activePerpMarket);
    await program.methods
      .createPerpMarket(50_000, new BN(7_200), new BN(172_800))
      .accounts({
        payer: admin.publicKey,
        config: p50.config,
        pmAmmMarket: activePerpMarket,
        yesMint: activePerpYesMint,
        quoteMint,
        perpMarket: p50.perpMarket,
        usdcVault: p50.usdcVault,
        lpMint: p50.lpMint,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    const m50 = await program.account.perpMarket.fetch(p50.perpMarket);
    expect(m50.indexPriceBps).toBe(5000);
    expect(m50.markPriceBps).toBe(5000);

    // Create 90% tail market (proves boundary leverage compression!)
    const p90 = derivePerpPdas(programId, tailPerpMarket);
    await program.methods
      .createPerpMarket(50_000, new BN(7_200), new BN(172_800))
      .accounts({
        payer: admin.publicKey,
        config: p90.config,
        pmAmmMarket: tailPerpMarket,
        yesMint: tailPerpYesMint,
        quoteMint,
        perpMarket: p90.perpMarket,
        usdcVault: p90.usdcVault,
        lpMint: p90.lpMint,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    const m90 = await program.account.perpMarket.fetch(p90.perpMarket);
    expect(m90.indexPriceBps).toBeGreaterThanOrEqual(8990);
    expect(m90.indexPriceBps).toBeLessThanOrEqual(9010);
  });

  it("3. handles pLP deposits with dead-share inflation guard and enforces dynamic L_max(P, tau) & $25 cap", async () => {
    const p50 = derivePerpPdas(programId, activePerpMarket);
    const p90 = derivePerpPdas(programId, tailPerpMarket);

    const lpAta50 = await createAssociatedTokenAccountIdempotent(
      connection,
      admin,
      p50.lpMint,
      lpProvider.publicKey,
    );
    const lpAta90 = await createAssociatedTokenAccountIdempotent(
      connection,
      admin,
      p90.lpMint,
      lpProvider.publicKey,
    );

    // Seed $200 USDC into 50% market & $100 into 90% market
    await program.methods
      .depositLp(new BN(200_000_000))
      .accounts({
        provider: lpProvider.publicKey,
        config: p50.config,
        perpMarket: p50.perpMarket,
        usdcVault: p50.usdcVault,
        lpMint: p50.lpMint,
        providerUsdcAta: lpUsdcAta,
        providerLpAta: lpAta50,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([lpProvider])
      .rpc();

    const lpBal = await getAccount(connection, lpAta50);
    expect(lpBal.amount).toBe(200_000_000n - DEAD_LP_SHARES);

    await program.methods
      .depositLp(new BN(100_000_000))
      .accounts({
        provider: lpProvider.publicKey,
        config: p90.config,
        perpMarket: p90.perpMarket,
        usdcVault: p90.usdcVault,
        lpMint: p90.lpMint,
        providerUsdcAta: lpUsdcAta,
        providerLpAta: lpAta90,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([lpProvider])
      .rpc();

    // Enforce $25 Beta cap: opening 30 contracts (> 25) MUST fail
    const longPos50 = derivePositionPda(programId, p50.perpMarket, traderLong.publicKey, SIDE_LONG);
    await expectAnchorError(
      program.methods
        .openPosition(SIDE_LONG, new BN(30_000_000), new BN(5_000_000), 6000)
        .accounts({
          trader: traderLong.publicKey,
          config: p50.config,
          perpMarket: p50.perpMarket,
          pmAmmMarket: activePerpMarket,
          usdcVault: p50.usdcVault,
          position: longPos50,
          traderUsdcAta: longUsdcAta,
          feeRecipientAta,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([traderLong])
        .rpc(),
      "NotionalCapExceeded",
    );

    // Enforce boundary leverage compression on 90% tail market: L_max(90%) ≈ 2.44x, so 4x MUST fail!
    const longPos90 = derivePositionPda(programId, p90.perpMarket, traderLong.publicKey, SIDE_LONG);
    await expectAnchorError(
      program.methods
        .openPosition(SIDE_LONG, new BN(10_000_000), new BN(2_250_000), 9500) // cost1x=$9, margin=$2.25 => 4.0x
        .accounts({
          trader: traderLong.publicKey,
          config: p90.config,
          perpMarket: p90.perpMarket,
          pmAmmMarket: tailPerpMarket,
          usdcVault: p90.usdcVault,
          position: longPos90,
          traderUsdcAta: longUsdcAta,
          feeRecipientAta,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([traderLong])
        .rpc(),
      "LeverageTooHigh",
    );

    // Open valid 5x Long (20 contracts @ 50¢ => cost1x=$10, margin=$2.00) on 50% market
    const feeBefore = (await getAccount(connection, feeRecipientAta)).amount;
    await program.methods
      .openPosition(SIDE_LONG, new BN(20_000_000), new BN(2_000_000), 5500)
      .accounts({
        trader: traderLong.publicKey,
        config: p50.config,
        perpMarket: p50.perpMarket,
        pmAmmMarket: activePerpMarket,
        usdcVault: p50.usdcVault,
        position: longPos50,
        traderUsdcAta: longUsdcAta,
        feeRecipientAta,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([traderLong])
      .rpc();

    const feeAfter = (await getAccount(connection, feeRecipientAta)).amount;
    expect(feeAfter).toBeGreaterThan(feeBefore); // Direct fee routing to feeRecipient!

    // Open valid 2.5x Short (10 contracts) on 50% market
    const shortPos50 = derivePositionPda(
      programId,
      p50.perpMarket,
      traderShort.publicKey,
      SIDE_SHORT,
    );
    await program.methods
      .openPosition(SIDE_SHORT, new BN(10_000_000), new BN(2_000_000), 4500)
      .accounts({
        trader: traderShort.publicKey,
        config: p50.config,
        perpMarket: p50.perpMarket,
        pmAmmMarket: activePerpMarket,
        usdcVault: p50.usdcVault,
        position: shortPos50,
        traderUsdcAta: shortUsdcAta,
        feeRecipientAta,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([traderShort])
      .rpc();

    // Verify exact vault conservation & reserve coverage on-chain!
    const m50 = await program.account.perpMarket.fetch(p50.perpMarket);
    const vaultBal = (await getAccount(connection, p50.usdcVault)).amount;
    const expectedVault =
      BigInt(m50.sumLongMargin.toString()) +
      BigInt(m50.sumShortMargin.toString()) +
      BigInt(m50.lpEquityUsdc.toString());
    expect(vaultBal).toBe(expectedVault);
    expect(BigInt(m50.cumulativeFeesToLp.toString())).toBeGreaterThan(0n); // BVN jump spread credited to pLP!
  });

  it("4. blocks LP withdrawal past reserved max payout, cranks Gaussian funding, and enforces non-blocking pause", async () => {
    const p50 = derivePerpPdas(programId, activePerpMarket);
    const lpAta50 = getAssociatedTokenAddressSync(p50.lpMint, lpProvider.publicKey);
    const longPos50 = derivePositionPda(programId, p50.perpMarket, traderLong.publicKey, SIDE_LONG);
    const shortPos50 = derivePositionPda(
      programId,
      p50.perpMarket,
      traderShort.publicKey,
      SIDE_SHORT,
    );

    // Attempt to withdraw 100% of pLP shares while open positions hold reserved payouts -> MUST fail!
    const fullShares = (await getAccount(connection, lpAta50)).amount;
    await expectAnchorError(
      program.methods
        .withdrawLp(new BN(fullShares.toString()))
        .accounts({
          provider: lpProvider.publicKey,
          perpMarket: p50.perpMarket,
          usdcVault: p50.usdcVault,
          lpMint: p50.lpMint,
          providerUsdcAta: lpUsdcAta,
          providerLpAta: lpAta50,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([lpProvider])
        .rpc(),
      "WithdrawalExceedsFreeLiquidity",
    );

    // Pause protocol: new opens/deposits MUST fail, while add_margin, crank_funding, close_position, withdraw_lp stay 100% LIVE!
    await program.methods
      .updatePerpConfig(null, null, null, null, true)
      .accounts({ admin: admin.publicKey, config: p50.config })
      .rpc();

    await expectAnchorError(
      program.methods
        .depositLp(new BN(10_000_000))
        .accounts({
          provider: lpProvider.publicKey,
          config: p50.config,
          perpMarket: p50.perpMarket,
          usdcVault: p50.usdcVault,
          lpMint: p50.lpMint,
          providerUsdcAta: lpUsdcAta,
          providerLpAta: lpAta50,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([lpProvider])
        .rpc(),
      "ProtocolPaused",
    );

    // Unpausable: crank_funding succeeds while paused!
    await program.methods
      .crankFunding()
      .accounts({ perpMarket: p50.perpMarket, pmAmmMarket: activePerpMarket })
      .rpc();

    // Unpausable: add_margin succeeds while paused!
    await program.methods
      .addMargin(new BN(1_000_000))
      .accounts({
        trader: traderLong.publicKey,
        perpMarket: p50.perpMarket,
        usdcVault: p50.usdcVault,
        position: longPos50,
        traderUsdcAta: longUsdcAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([traderLong])
      .rpc();

    // Unpausable: partial + full close_position succeeds while paused and reclaims rent!
    await program.methods
      .closePosition(new BN(10_000_000), 100)
      .accounts({
        trader: traderLong.publicKey,
        perpMarket: p50.perpMarket,
        pmAmmMarket: activePerpMarket,
        usdcVault: p50.usdcVault,
        position: longPos50,
        traderUsdcAta: longUsdcAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([traderLong])
      .rpc();

    await program.methods
      .closePosition(new BN(10_000_000), 100)
      .accounts({
        trader: traderLong.publicKey,
        perpMarket: p50.perpMarket,
        pmAmmMarket: activePerpMarket,
        usdcVault: p50.usdcVault,
        position: longPos50,
        traderUsdcAta: longUsdcAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([traderLong])
      .rpc();

    await program.methods
      .closePosition(new BN(10_000_000), 9900)
      .accounts({
        trader: traderShort.publicKey,
        perpMarket: p50.perpMarket,
        pmAmmMarket: activePerpMarket,
        usdcVault: p50.usdcVault,
        position: shortPos50,
        traderUsdcAta: shortUsdcAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([traderShort])
      .rpc();

    // Unpausable: now that OI == 0, LP withdraws 100% of their shares while protocol is STILL paused!
    await program.methods
      .withdrawLp(new BN(fullShares.toString()))
      .accounts({
        provider: lpProvider.publicKey,
        perpMarket: p50.perpMarket,
        usdcVault: p50.usdcVault,
        lpMint: p50.lpMint,
        providerUsdcAta: lpUsdcAta,
        providerLpAta: lpAta50,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([lpProvider])
      .rpc();

    // Verify final vault conservation (0 OI, 0 margins, remaining vault == dead-share dust)
    const finalMkt = await program.account.perpMarket.fetch(p50.perpMarket);
    const finalVault = (await getAccount(connection, p50.usdcVault)).amount;
    expect(finalMkt.longOi.toString()).toBe("0");
    expect(finalMkt.shortOi.toString()).toBe("0");
    expect(finalVault).toBe(BigInt(finalMkt.lpEquityUsdc.toString()));

    // Unpause
    await program.methods
      .updatePerpConfig(null, null, null, null, false)
      .accounts({ admin: admin.publicKey, config: p50.config })
      .rpc();
  });
});
