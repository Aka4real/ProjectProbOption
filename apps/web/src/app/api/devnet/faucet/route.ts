import { NextResponse, type NextRequest } from "next/server";
import {
  AccountLayout,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  getServerConnection,
  getServerKeeperKeypair,
  getServerQuoteMint,
} from "../../../../lib/server-signer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EXTERNAL_PM_AMM_FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
const KEEPER_USDC_DRIP_RAW = 1_000_000_000n; // $1,000 play USDC (6 dp)
const KEEPER_MIN_USDC_DRIP_RAW = 25_000_000n; // minimum $25 fallback drip
const KEEPER_SOL_DRIP_LAMPORTS = Math.round(0.02 * LAMPORTS_PER_SOL); // 0.02 SOL gas
const MIN_SOL_THRESHOLD = Math.round(0.01 * LAMPORTS_PER_SOL);
const FALLBACK_COOLDOWN_MS = 5 * 60_000;

const recentFallbackDrips = new Map<string, number>();

async function readConfirmedBalances(
  connection: Connection,
  owner: PublicKey,
  usdcMint: PublicKey,
): Promise<{ sol: number; usdc: number }> {
  const ata = getAssociatedTokenAddressSync(usdcMint, owner, true, TOKEN_PROGRAM_ID);
  const [ownerInfo, ataInfo] = await connection.getMultipleAccountsInfo([owner, ata], "confirmed");
  const sol = (ownerInfo?.lamports ?? 0) / LAMPORTS_PER_SOL;

  let usdcRaw = 0n;
  if (ataInfo && ataInfo.data.length >= AccountLayout.span) {
    try {
      usdcRaw = AccountLayout.decode(ataInfo.data).amount;
    } catch {
      usdcRaw = 0n;
    }
  }

  // Fallback check if user holds Devnet mUSDC in a non-ATA token account
  if (usdcRaw === 0n) {
    const tokenAccs = await connection
      .getTokenAccountsByOwner(owner, { mint: usdcMint }, "confirmed")
      .catch(() => null);
    if (tokenAccs) {
      for (const acc of tokenAccs.value) {
        if (acc.account.data.length >= AccountLayout.span) {
          try {
            usdcRaw += AccountLayout.decode(acc.account.data).amount;
          } catch {
            // ignore malformed account
          }
        }
      }
    }
  }

  return { sol, usdc: Number(usdcRaw) / 1_000_000 };
}

/** HTTP-only signature confirmation polling (never hangs on dead Devnet WebSockets). */
async function pollSignatureConfirmed(
  connection: Connection,
  signature: string,
  timeoutMs = 18_000,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await connection.getSignatureStatuses([signature], {
        searchTransactionHistory: true,
      });
      const st = res.value[0];
      if (st) {
        if (st.err) return false;
        if (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized") {
          return true;
        }
      }
    } catch {
      // transient RPC hiccup; keep polling until timeout
    }
    await new Promise((r) => setTimeout(r, 900));
  }
  return false;
}

/**
 * Unified Devnet Test Funds Faucet (`POST /api/devnet/faucet`).
 * Strictly disabled on Mainnet (HTTP 403).
 *
 * Works for BOTH Practice Wallets and connected real Devnet wallets (Phantom/Solflare/Backpack):
 * 1. Tries Spark's official Devnet mUSDC faucet server-side (no CORS/WS confirmation issues).
 * 2. If the external faucet is rate-limited (429) or unreachable, automatically falls back to
 *    sending Devnet mUSDC + SOL directly from the configured Devnet treasury/keeper wallet.
 * 3. Ensures the recipient has >= 0.01 Devnet SOL for transaction fees via treasury drip or
 *    Devnet airdrop.
 * 4. Re-reads true confirmed on-chain SOL + mUSDC balances so the UI never displays stale $0.
 */
export async function POST(req: NextRequest) {
  if (
    process.env.CLUSTER === "mainnet-beta" ||
    process.env.NEXT_PUBLIC_CLUSTER === "mainnet-beta"
  ) {
    return NextResponse.json(
      { funded: false, reason: "Testnet faucet is disabled on Mainnet." },
      { status: 403 },
    );
  }

  let walletStr = "";
  let forceTopUp = false;
  try {
    const body = (await req.json()) as { wallet?: string; forceTopUp?: boolean };
    walletStr = String(body.wallet ?? "").trim();
    forceTopUp = Boolean(body.forceTopUp);
  } catch {
    return NextResponse.json({ funded: false, reason: "Invalid request body." }, { status: 400 });
  }

  let recipient: PublicKey;
  try {
    recipient = new PublicKey(walletStr);
  } catch {
    return NextResponse.json({ funded: false, reason: "Invalid Solana wallet address." }, { status: 400 });
  }

  const connection = getServerConnection("devnet");
  const usdcMint = getServerQuoteMint("devnet");

  let before: { sol: number; usdc: number };
  try {
    before = await readConfirmedBalances(connection, recipient, usdcMint);
  } catch (err) {
    return NextResponse.json(
      {
        funded: false,
        reason: err instanceof Error ? err.message : "Unable to read Devnet wallet balance.",
      },
      { status: 502 },
    );
  }

  let usdcFunded = false;
  let solFunded = false;
  let usdcSignature: string | undefined;
  let solSignature: string | undefined;
  let usdcError: string | undefined;
  let solError: string | undefined;
  let retryAfterSecs: number | undefined;

  const needsUsdc = forceTopUp || before.usdc < 100;
  let needsSol = before.sol * LAMPORTS_PER_SOL < MIN_SOL_THRESHOLD;

  // ---- Step 1: Request Devnet mUSDC (+ SOL if available) from official pm-AMM faucet ----
  if (needsUsdc) {
    try {
      const faucetRes = await fetch(EXTERNAL_PM_AMM_FAUCET_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: walletStr, role: "player" }),
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });
      const text = await faucetRes.text();
      let parsed: { signature?: string; amount?: number; sol?: number; error?: string } = {};
      try {
        parsed = JSON.parse(text) as typeof parsed;
      } catch {
        parsed = { error: text || `Faucet returned ${faucetRes.status}` };
      }

      if (faucetRes.ok && parsed.signature) {
        const ok = await pollSignatureConfirmed(connection, parsed.signature, 18_000);
        if (ok) {
          usdcFunded = true;
          usdcSignature = parsed.signature;
          if ((parsed.sol ?? 0) > 0) {
            solFunded = true;
            solSignature = parsed.signature;
            needsSol = false;
          }
        } else {
          usdcError = "Faucet transaction was sent but did not confirm in time. Please refresh.";
        }
      } else {
        const retryHdr = Number(faucetRes.headers.get("Retry-After"));
        if (Number.isFinite(retryHdr) && retryHdr > 0) retryAfterSecs = retryHdr;
        usdcError = parsed.error ?? `Testnet faucet unavailable (HTTP ${faucetRes.status}).`;
      }
    } catch (err) {
      usdcError =
        err instanceof Error
          ? `Testnet faucet unreachable (${err.message}).`
          : "Testnet faucet unreachable.";
    }
  }

  // ---- Step 2: Server-side Devnet Treasury Fallback (mUSDC + SOL in 1 atomic tx) ----
  const keeper = getServerKeeperKeypair("devnet");
  const now = Date.now();
  const lastFallback = recentFallbackDrips.get(walletStr) ?? 0;
  const fallbackOnCooldown = now - lastFallback < FALLBACK_COOLDOWN_MS;

  if (keeper && (!usdcFunded && needsUsdc || needsSol) && !fallbackOnCooldown) {
    try {
      const keeperAta = getAssociatedTokenAddressSync(usdcMint, keeper.publicKey, true, TOKEN_PROGRAM_ID);
      const recipientAta = getAssociatedTokenAddressSync(usdcMint, recipient, true, TOKEN_PROGRAM_ID);
      const [keeperSolInfo, keeperAtaInfo] = await connection.getMultipleAccountsInfo(
        [keeper.publicKey, keeperAta],
        "confirmed",
      );

      const keeperLamports = keeperSolInfo?.lamports ?? 0;
      const keeperUsdcRaw =
        keeperAtaInfo && keeperAtaInfo.data.length >= AccountLayout.span
          ? AccountLayout.decode(keeperAtaInfo.data).amount
          : 0n;

      const ixs = [
        ComputeBudgetProgram.setComputeUnitLimit({ units: 120_000 }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 2_000 }),
      ];

      let sendingUsdc = false;
      let sendingSol = false;

      if (!usdcFunded && needsUsdc && keeperUsdcRaw >= KEEPER_MIN_USDC_DRIP_RAW && keeperLamports >= 10_000_000) {
        const dripAmount =
          keeperUsdcRaw >= KEEPER_USDC_DRIP_RAW + KEEPER_MIN_USDC_DRIP_RAW
            ? KEEPER_USDC_DRIP_RAW
            : keeperUsdcRaw / 2n;
        if (dripAmount >= KEEPER_MIN_USDC_DRIP_RAW) {
          ixs.push(
            createAssociatedTokenAccountIdempotentInstruction(
              keeper.publicKey,
              recipientAta,
              recipient,
              usdcMint,
              TOKEN_PROGRAM_ID,
            ),
            createTransferInstruction(
              keeperAta,
              recipientAta,
              keeper.publicKey,
              dripAmount,
              [],
              TOKEN_PROGRAM_ID,
            ),
          );
          sendingUsdc = true;
        }
      }

      if (needsSol && keeperLamports >= KEEPER_SOL_DRIP_LAMPORTS + 10_000_000) {
        ixs.push(
          SystemProgram.transfer({
            fromPubkey: keeper.publicKey,
            toPubkey: recipient,
            lamports: KEEPER_SOL_DRIP_LAMPORTS,
          }),
        );
        sendingSol = true;
      }

      if (sendingUsdc || sendingSol) {
        const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
        const msg = new TransactionMessage({
          payerKey: keeper.publicKey,
          recentBlockhash: blockhash,
          instructions: ixs,
        }).compileToV0Message();
        const tx = new VersionedTransaction(msg);
        tx.sign([keeper]);
        const sig = await connection.sendRawTransaction(tx.serialize(), { maxRetries: 3 });
        await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
        recentFallbackDrips.set(walletStr, now);

        if (sendingUsdc) {
          usdcFunded = true;
          usdcSignature = sig;
          usdcError = undefined;
        }
        if (sendingSol) {
          solFunded = true;
          solSignature = sig;
          needsSol = false;
          solError = undefined;
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!usdcFunded && needsUsdc && !usdcError) usdcError = msg;
      if (needsSol) solError = msg;
    }
  }

  // ---- Step 3: Public Devnet SOL Airdrop Fallback if SOL is still needed ----
  if (needsSol && !solFunded) {
    try {
      const publicConn = new Connection("https://api.devnet.solana.com", "confirmed");
      const sig = await publicConn.requestAirdrop(recipient, Math.round(0.1 * LAMPORTS_PER_SOL));
      const confirmed = await pollSignatureConfirmed(publicConn, sig, 16_000);
      if (confirmed) {
        solFunded = true;
        solSignature = sig;
        solError = undefined;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      solError = /429|410|closed|limit|internal/i.test(msg)
        ? "Public Solana Devnet SOL faucet is currently rate-limited. Claim free Devnet SOL at faucet.solana.com."
        : msg;
    }
  }

  // ---- Step 4: Re-read true confirmed on-chain balances ----
  let after = await readConfirmedBalances(connection, recipient, usdcMint).catch(() => before);
  if ((usdcFunded && after.usdc <= before.usdc) || (solFunded && after.sol <= before.sol)) {
    await new Promise((r) => setTimeout(r, 800));
    after = await readConfirmedBalances(connection, recipient, usdcMint).catch(() => after);
  }

  const funded = usdcFunded || solFunded;
  const reason =
    usdcError ||
    solError ||
    (!needsUsdc && !needsSol ? "Wallet already has sufficient test funds." : undefined);

  return NextResponse.json({
    funded,
    usdcFunded,
    solFunded,
    alreadyFunded: !needsUsdc && !needsSol,
    balances: after,
    signature: usdcSignature ?? solSignature,
    usdcSignature,
    solSignature,
    usdcError,
    solError,
    reason,
    retryAfterSecs,
  });
}
