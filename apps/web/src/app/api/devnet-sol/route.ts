import { NextResponse, type NextRequest } from "next/server";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import bs58 from "bs58";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DRIP_LAMPORTS = Math.round(0.02 * LAMPORTS_PER_SOL); // 0.02 SOL (~400 txs + ATA rents)
const MIN_SOL_THRESHOLD = Math.round(0.01 * LAMPORTS_PER_SOL);
const COOLDOWN_MS = 10 * 60_000;
const recentDrips = new Map<string, number>();

function loadOptionalDripKeypair(): Keypair | null {
  const raw = process.env.DEVNET_SOL_DRIP_SECRET?.trim();
  if (!raw) return null;
  try {
    if (raw.startsWith("[")) {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]));
    }
    return Keypair.fromSecretKey(bs58.decode(raw));
  } catch {
    return null;
  }
}

/**
 * Devnet-Only SOL Gas Drip Route (`POST /api/devnet-sol`).
 * Strictly disabled when NEXT_PUBLIC_CLUSTER === "mainnet-beta".
 * Used when Spark's $PREDICT faucet skips SOL (`solSkipped: "reserve"`).
 */
export async function POST(req: NextRequest) {
  if (
    process.env.CLUSTER === "mainnet-beta" ||
    process.env.NEXT_PUBLIC_CLUSTER === "mainnet-beta"
  ) {
    return NextResponse.json(
      { funded: false, reason: "Devnet SOL drip is strictly disabled on Mainnet." },
      { status: 403 },
    );
  }

  let walletStr = "";
  try {
    const body = (await req.json()) as { wallet?: string };
    walletStr = String(body.wallet ?? "").trim();
  } catch {
    return NextResponse.json({ funded: false, reason: "Invalid request body" }, { status: 400 });
  }

  let recipient: PublicKey;
  try {
    recipient = new PublicKey(walletStr);
  } catch {
    return NextResponse.json({ funded: false, reason: "Invalid Solana public key" }, { status: 400 });
  }

  const now = Date.now();
  const lastDrip = recentDrips.get(walletStr);
  if (lastDrip && now - lastDrip < COOLDOWN_MS) {
    return NextResponse.json({
      funded: false,
      reason: "SOL drip cooldown active (10 min per wallet).",
    });
  }

  const rpcUrl = process.env.HELIUS_DEVNET_RPC_URL || "https://api.devnet.solana.com";
  const conn = new Connection(rpcUrl, "confirmed");

  try {
    const currentLamports = await conn.getBalance(recipient, "confirmed");
    if (currentLamports >= MIN_SOL_THRESHOLD) {
      return NextResponse.json({
        funded: false,
        alreadyFunded: true,
        sol: currentLamports / LAMPORTS_PER_SOL,
        reason: "Wallet already has sufficient Devnet SOL for gas fees.",
      });
    }

    // Option 1: Instant transfer from optional throwaway Devnet drip keypair (immune to public faucet 429s)
    const dripSigner = loadOptionalDripKeypair();
    if (dripSigner) {
      const dripBal = await conn.getBalance(dripSigner.publicKey, "confirmed");
      if (dripBal >= DRIP_LAMPORTS + 50_000) {
        const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
        const tx = new Transaction({
          recentBlockhash: blockhash,
          feePayer: dripSigner.publicKey,
        }).add(
          SystemProgram.transfer({
            fromPubkey: dripSigner.publicKey,
            toPubkey: recipient,
            lamports: DRIP_LAMPORTS,
          }),
        );
        tx.sign(dripSigner);
        const signature = await conn.sendRawTransaction(tx.serialize(), { maxRetries: 3 });
        await conn.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
        recentDrips.set(walletStr, now);
        return NextResponse.json({
          funded: true,
          sol: DRIP_LAMPORTS / LAMPORTS_PER_SOL,
          signature,
        });
      }
    }

    // Option 2: Attempt public Devnet airdrop (small 0.1 SOL request)
    const publicConn = new Connection("https://api.devnet.solana.com", "confirmed");
    const sig = await publicConn.requestAirdrop(recipient, Math.round(0.1 * LAMPORTS_PER_SOL));
    const { blockhash, lastValidBlockHeight } = await publicConn.getLatestBlockhash("confirmed");
    await publicConn.confirmTransaction(
      { signature: sig, blockhash, lastValidBlockHeight },
      "confirmed",
    );
    recentDrips.set(walletStr, now);
    return NextResponse.json({
      funded: true,
      sol: 0.1,
      signature: sig,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({
      funded: false,
      reason: /429|limit|internal/i.test(msg)
        ? "Public Devnet SOL faucet is currently rate-limited. Copy your burner address and claim free Devnet SOL at faucet.solana.com."
        : msg,
    });
  }
}
