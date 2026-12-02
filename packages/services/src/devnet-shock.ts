import { createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import Fastify, { type FastifyInstance } from "fastify";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  createRpcFailoverFromEnv,
  DEVNET_USDC_MINT,
  marketState,
  PM_AMM_PROGRAM_ID,
  PmAmmWrapper,
  type RpcFailoverManager,
} from "@prob-option/sdk";
import { compileSimulatedV0Tx, sendAndConfirmStakedV0 } from "./tx-builder.js";

export const MAX_HMAC_SKEW_SECONDS = 60;

export class MainnetShockForbiddenError extends Error {
  constructor(cluster: string) {
    super(`devnet-shock is strictly disabled when CLUSTER=${cluster} (Devnet sandbox ONLY)`);
    this.name = "MainnetShockForbiddenError";
  }
}

/** Hard non-negotiable guard ensuring `devnet-shock` can NEVER run on Mainnet. */
export function assertDevnetShockAllowed(cluster: string | undefined): void {
  if (cluster !== "devnet") {
    throw new MainnetShockForbiddenError(cluster ?? "undefined");
  }
}

/** Computes HMAC-SHA256 hex digest over `${timestampSec}.${rawBody}`. */
export function signShockRequest(
  secret: string,
  timestampSec: number,
  rawBody: string,
): string {
  return createHmac("sha256", secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest("hex");
}

/** Constant-time HMAC + timestamp replay window verification. */
export function verifyShockSignature(params: {
  secret: string;
  timestampHeader: string | undefined;
  signatureHeader: string | undefined;
  rawBody: string;
  nowSec?: number;
}): boolean {
  if (!params.secret || !params.timestampHeader || !params.signatureHeader) {
    return false;
  }
  const ts = Number(params.timestampHeader);
  if (!Number.isFinite(ts)) return false;

  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > MAX_HMAC_SKEW_SECONDS) {
    return false;
  }

  const expected = signShockRequest(params.secret, ts, params.rawBody);
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(params.signatureHeader, "utf8");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}

export interface DevnetShockConfig {
  cluster: string;
  hmacSecret: string;
  shockKeypair: Keypair;
  rpc: RpcFailoverManager;
  pmAmm?: PmAmmWrapper;
}

/**
 * Localhost HMAC-authenticated Devnet-Only Breaking News Shock runner (Process 3).
 * Throws immediately if `cluster !== "devnet"`.
 */
export function createDevnetShockApp(cfg: DevnetShockConfig): FastifyInstance {
  assertDevnetShockAllowed(cfg.cluster);
  if (!cfg.hmacSecret || cfg.hmacSecret.length < 16) {
    throw new Error("DEVNET_SHOCK_HMAC_SECRET must be at least 16 characters");
  }

  const pmAmm =
    cfg.pmAmm ??
    new PmAmmWrapper(cfg.rpc.getReadConnection(), DEVNET_USDC_MINT, PM_AMM_PROGRAM_ID);

  const app = Fastify({ logger: false });

  app.get("/internal/shock/health", async () => ({
    status: "ok",
    cluster: "devnet",
    shockWallet: cfg.shockKeypair.publicKey.toBase58(),
  }));

  app.post<{
    Body: { marketPda: string; direction: "pump_yes" | "dump_yes"; amountUsdcRaw?: number };
  }>("/internal/shock/execute", async (req, reply) => {
    try {
      assertDevnetShockAllowed(cfg.cluster);
      const rawBody = JSON.stringify(req.body ?? {});
      const ok = verifyShockSignature({
        secret: cfg.hmacSecret,
        timestampHeader: req.headers["x-shock-timestamp"] as string | undefined,
        signatureHeader: req.headers["x-shock-signature"] as string | undefined,
        rawBody,
      });
      if (!ok) {
        return reply.code(401).send({ ok: false, error: "Invalid or expired HMAC signature" });
      }

      const { marketPda, direction } = req.body;
      if (!marketPda || (direction !== "pump_yes" && direction !== "dump_yes")) {
        return reply.code(400).send({
          ok: false,
          error: "marketPda and direction ('pump_yes' | 'dump_yes') are required",
        });
      }

      const marketKey = new PublicKey(marketPda);
      const beforeMarket = await pmAmm.fetchMarket(marketKey);
      if (!beforeMarket) {
        return reply.code(404).send({ ok: false, error: "Devnet pm-AMM market not found" });
      }
      const beforeState = marketState(beforeMarket);

      // Move demo market spot aggressively using throwaway Devnet mUSDC
      // pump_yes -> usdcToYes (pushes spot toward ~0.88), dump_yes -> usdcToNo (pushes YES spot toward ~0.12)
      const swapDirection = direction === "pump_yes" ? "usdcToYes" : "usdcToNo";
      const amountUsdcRaw = Math.min(Math.max(req.body.amountUsdcRaw ?? 80_000_000, 5_000_000), 250_000_000);

      const built = await pmAmm.buildSwapIxs({
        signer: cfg.shockKeypair.publicKey,
        marketPda: marketKey,
        marketAccount: beforeMarket,
        direction: swapDirection,
        amountInRaw: amountUsdcRaw,
        slippageBps: 500,
      });

      const compiled = await compileSimulatedV0Tx({
        rpc: cfg.rpc,
        payer: cfg.shockKeypair.publicKey,
        instructions: built.instructions,
      });
      const signature = await sendAndConfirmStakedV0({
        rpc: cfg.rpc,
        compiled,
        signers: [cfg.shockKeypair],
      });

      const afterMarket = await pmAmm.fetchMarket(marketKey);
      const afterState = afterMarket ? marketState(afterMarket) : beforeState;

      return reply.send({
        ok: true,
        cluster: "devnet",
        excludedFromMainnetScorecard: true,
        signature,
        marketPda,
        direction,
        spotBefore: beforeState.price,
        spotAfter: afterState.price,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return reply.code(400).send({ ok: false, error: message });
    }
  });

  return app;
}

function loadKeypair(filePath: string): Keypair {
  const resolved = filePath.replace(/^~/, homedir());
  const raw = JSON.parse(readFileSync(resolved, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

async function runCli(): Promise<void> {
  const cluster = process.env.CLUSTER ?? "devnet";
  assertDevnetShockAllowed(cluster);

  const hmacSecret = process.env.DEVNET_SHOCK_HMAC_SECRET ?? "";
  const keypairPath = process.env.DEVNET_SHOCK_KEYPAIR_PATH || "~/.config/solana/id.json";
  const shockKeypair = loadKeypair(keypairPath);
  const port = Number(process.env.DEVNET_SHOCK_PORT ?? 8789);
  const rpc = createRpcFailoverFromEnv(process.env, "devnet");

  const app = createDevnetShockApp({
    cluster,
    hmacSecret,
    shockKeypair,
    rpc,
  });

  // Strictly bind to 127.0.0.1 (localhost only)
  await app.listen({ host: "127.0.0.1", port });
  console.log(
    `[devnet-shock] Listening on http://127.0.0.1:${port} (DEVNET SANDBOX ONLY, wallet=${shockKeypair.publicKey.toBase58()})`,
  );
}

const isDirectEntry =
  process.argv[1] &&
  (process.argv[1].endsWith("devnet-shock.ts") || process.argv[1].endsWith("devnet-shock.js"));
if (isDirectEntry) {
  runCli().catch((err) => {
    console.error("[devnet-shock] refused/fatal:", err);
    process.exit(1);
  });
}
