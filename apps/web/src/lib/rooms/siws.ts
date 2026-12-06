import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import nacl from "tweetnacl";
import type { NextRequest } from "next/server";
import type { GlobalUserRole, RoomCluster } from "./types";

export const SESSION_COOKIE_NAME = "proboption_session";
export const NONCE_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const SESSION_TTL_SEC = 7 * 24 * 60 * 60; // 7 days

export interface SessionPayload {
  walletPubkey: string;
  isSandbox: boolean;
  cluster: RoomCluster;
  iat: number;
  exp: number;
}

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  // Deterministic fallback for local dev / unconfigured previews (still HMAC-signed; configure SESSION_SECRET in Vercel prod!)
  const fallbackSeed =
    process.env.DATABASE_URL ||
    process.env.HELIUS_RPC_URL ||
    "proboption-dev-ephemeral-session-secret-change-me";
  return createHmac("sha256", "proboption-siws-v1").update(fallbackSeed).digest("hex");
}

export function parseEnvWalletSet(envVarName: string): Set<string> {
  const raw = process.env[envVarName] ?? "";
  const out = new Set<string>();
  for (const part of raw.split(/[,\s]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    try {
      out.add(new PublicKey(trimmed).toBase58());
    } catch {
      // skip invalid pubkey entries
    }
  }
  return out;
}

export function resolveConfiguredRole(walletPubkey: string): GlobalUserRole {
  const admins = parseEnvWalletSet("ADMIN_WALLETS");
  if (admins.has(walletPubkey)) return "admin";
  const mods = parseEnvWalletSet("MOD_WALLETS");
  if (mods.has(walletPubkey)) return "moderator";
  return "user";
}

export function generateNonce(): string {
  return randomBytes(24).toString("hex");
}

export function buildSiwsMessage(params: {
  domain: string;
  walletPubkey: string;
  cluster: RoomCluster;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
}): string {
  return [
    `${params.domain} wants you to sign in with your Solana wallet:`,
    params.walletPubkey,
    "",
    "Verify wallet ownership for ProbOption Market Rooms. This signature is gasless and cannot move funds.",
    "",
    `Cluster: ${params.cluster}`,
    `Nonce: ${params.nonce}`,
    `Issued At: ${params.issuedAt}`,
    `Expiration Time: ${params.expiresAt}`,
  ].join("\n");
}

export function verifySolanaSignature(params: {
  walletPubkey: string;
  message: string;
  signatureBase58: string;
}): boolean {
  try {
    const pubkey = new PublicKey(params.walletPubkey);
    const sigBytes = bs58.decode(params.signatureBase58.trim());
    if (sigBytes.length !== 64) return false;
    const msgBytes = new TextEncoder().encode(params.message);
    return nacl.sign.detached.verify(msgBytes, sigBytes, pubkey.toBytes());
  } catch {
    return false;
  }
}

export function signSessionToken(payload: Omit<SessionPayload, "iat" | "exp">): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const full: SessionPayload = {
    ...payload,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SEC,
  };
  const bodyB64 = Buffer.from(JSON.stringify(full), "utf8").toString("base64url");
  const sig = createHmac("sha256", getSessionSecret()).update(bodyB64).digest("base64url");
  return `${bodyB64}.${sig}`;
}

export function verifySessionToken(token: string | null | undefined): SessionPayload | null {
  if (!token || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [bodyB64, providedSig] = parts;
  if (!bodyB64 || !providedSig) return null;

  const expectedSig = createHmac("sha256", getSessionSecret()).update(bodyB64).digest("base64url");
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(bodyB64, "base64url").toString("utf8")) as SessionPayload;
    if (
      !decoded ||
      typeof decoded.walletPubkey !== "string" ||
      typeof decoded.exp !== "number" ||
      decoded.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    // Validate pubkey syntax
    new PublicKey(decoded.walletPubkey);
    return decoded;
  } catch {
    return null;
  }
}

export function readSessionFromRequest(req: NextRequest): SessionPayload | null {
  const cookieVal = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (cookieVal) {
    const parsed = verifySessionToken(cookieVal);
    if (parsed) return parsed;
  }
  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    return verifySessionToken(authHeader.slice(7).trim());
  }
  return null;
}

export function buildSessionCookieHeader(token: string): {
  name: string;
  value: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax";
  path: string;
  maxAge: number;
} {
  return {
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SEC,
  };
}

/**
 * Strictly validates and normalizes user-supplied evidence URLs.
 * Permits ONLY https:// URLs (rejects javascript:, data:, http:, file:, etc.).
 */
export function sanitizeEvidenceUrls(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 512) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:") continue;
      const href = parsed.toString();
      if (!seen.has(href)) {
        seen.add(href);
        out.push(href);
      }
      if (out.length >= 4) break;
    } catch {
      // skip invalid URLs
    }
  }
  return out;
}

export function normalizeClusterParam(raw?: string | null): RoomCluster {
  return raw === "mainnet" || raw === "mainnet-beta" ? "mainnet-beta" : "devnet";
}

export function isValidHandle(handle: string): boolean {
  return /^[a-zA-Z0-9_]{3,24}$/.test(handle);
}
