/** Shared account / onboarding domain model (client + server safe, no I/O). */
import { PublicKey } from "@solana/web3.js";
import type { NetworkMode } from "../constants";

export const RISK_ACK_VERSION = "2026-12-v1";

export const EXPERIENCE_LEVELS = [
  { id: "beginner", label: "New to prediction markets", hint: "Start with spot YES/NO and Protected Bets." },
  { id: "intermediate", label: "Comfortable trading", hint: "You have traded options, perps, or event contracts." },
  { id: "advanced", label: "Derivatives professional", hint: "You size, hedge, and underwrite risk for a living." },
] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number]["id"];

export const INTEREST_OPTIONS = [
  { id: "crypto", label: "Crypto" },
  { id: "macro", label: "Macro & rates" },
  { id: "tech", label: "Tech & AI" },
  { id: "sports", label: "Sports" },
  { id: "politics", label: "Politics" },
  { id: "kalshi", label: "Kalshi events" },
] as const;

export interface RiskAttestations {
  over18: boolean;
  notRestricted: boolean;
  understandsRisk: boolean;
}

export const ATTESTATION_COPY: { key: keyof RiskAttestations; text: string }[] = [
  { key: "over18", text: "I am at least 18 years old (or the age of majority where I live)." },
  {
    key: "notRestricted",
    text: "I am not a resident of, or located in, a jurisdiction where trading derivatives or prediction markets is restricted or prohibited, and I am not on any sanctions list.",
  },
  {
    key: "understandsRisk",
    text: "I understand options and perpetuals can lose their entire premium or margin, that payouts depend on market resolution, and that I can lose all funds I commit. Nothing here is financial advice.",
  },
];

export function allAttested(a: RiskAttestations): boolean {
  return a.over18 && a.notRestricted && a.understandsRisk;
}

export interface AccountProfile {
  id: string;
  email: string | null;
  handle: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  experienceLevel: ExperienceLevel | null;
  interests: string[];
  onboardingStep: number;
  onboardingCompleted: boolean;
  tourCompleted: boolean;
  riskAcknowledged: boolean;
  linkedWallet: string | null;
  mainnetWallet: string | null;
  mainnetWalletAdapter: string | null;
  testnetWallet: string | null;
  testnetWalletAdapter: string | null;
}

export interface ProfileRow {
  id: string;
  handle: string | null;
  display_name: string | null;
  avatar_url: string | null;
  experience_level: string | null;
  interests: string[] | null;
  onboarding_step: number | null;
  onboarding_completed_at: string | null;
  tour_completed_at: string | null;
  risk_acknowledged_at: string | null;
  risk_ack_version: string | null;
  linked_wallet: string | null;
  mainnet_wallet?: string | null;
  mainnet_wallet_adapter?: string | null;
  testnet_wallet?: string | null;
  testnet_wallet_adapter?: string | null;
}

export const PROFILE_COLUMNS =
  "id,handle,display_name,avatar_url,experience_level,interests,onboarding_step,onboarding_completed_at,tour_completed_at,risk_acknowledged_at,risk_ack_version,linked_wallet,mainnet_wallet,mainnet_wallet_adapter,testnet_wallet,testnet_wallet_adapter";

export function rowToProfile(row: ProfileRow, email: string | null): AccountProfile {
  const level = EXPERIENCE_LEVELS.find((l) => l.id === row.experience_level)?.id ?? null;
  return {
    id: row.id,
    email,
    handle: row.handle,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    experienceLevel: level,
    interests: row.interests ?? [],
    onboardingStep: row.onboarding_step ?? 0,
    onboardingCompleted: Boolean(row.onboarding_completed_at),
    tourCompleted: Boolean(row.tour_completed_at),
    riskAcknowledged: Boolean(row.risk_acknowledged_at) && row.risk_ack_version === RISK_ACK_VERSION,
    linkedWallet: row.linked_wallet,
    mainnetWallet: row.mainnet_wallet ?? null,
    mainnetWalletAdapter: row.mainnet_wallet_adapter ?? null,
    testnetWallet: row.testnet_wallet ?? null,
    testnetWalletAdapter: row.testnet_wallet_adapter ?? null,
  };
}

const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Validates and canonicalizes a base58 Solana public key string; returns null if invalid. */
export function normalizeSolanaAddress(value: string): string | null {
  const trimmed = value.trim();
  if (!SOLANA_ADDRESS_RE.test(trimmed)) return null;
  try {
    return new PublicKey(trimmed).toBase58();
  } catch {
    return null;
  }
}

export function getSavedWalletForNetwork(
  profile:
    | Pick<AccountProfile, "mainnetWallet" | "mainnetWalletAdapter" | "testnetWallet" | "testnetWalletAdapter">
    | null
    | undefined,
  network: NetworkMode,
): { address: string | null; adapter: string | null } {
  if (!profile) return { address: null, adapter: null };
  return network === "mainnet"
    ? { address: profile.mainnetWallet, adapter: profile.mainnetWalletAdapter }
    : { address: profile.testnetWallet, adapter: profile.testnetWalletAdapter };
}

const HANDLE_RE = /^[a-zA-Z0-9_]{3,24}$/;
export function isValidHandle(v: string): boolean {
  return HANDLE_RE.test(v);
}

export interface PasswordCheck {
  ok: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  rules: { label: string; met: boolean }[];
}

/** Mirrors supabase/config.toml: min 8 chars with lower, upper and digit. */
export function checkPassword(pw: string): PasswordCheck {
  const rules = [
    { label: "8+ characters", met: pw.length >= 8 },
    { label: "Lowercase letter", met: /[a-z]/.test(pw) },
    { label: "Uppercase letter", met: /[A-Z]/.test(pw) },
    { label: "Number", met: /\d/.test(pw) },
  ];
  const score = rules.filter((r) => r.met).length as PasswordCheck["score"];
  return { ok: score === 4, score, rules };
}

export function isValidEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
}

/** Map raw Supabase auth errors to calm, actionable copy. */
export function friendlyAuthError(message: string | undefined): string {
  const m = (message ?? "").toLowerCase();
  if (m.includes("invalid login credentials")) return "That email and password don't match. Try again or reset your password.";
  if (m.includes("email not confirmed")) return "Please confirm your email first — check your inbox for the verification link.";
  if (m.includes("user already registered")) return "An account with this email already exists. Log in instead.";
  if (m.includes("rate limit") || m.includes("too many")) return "Too many attempts. Please wait a minute and try again.";
  if (m.includes("password should")) return "Password doesn't meet the requirements below.";
  if (m.includes("provider is not enabled") || m.includes("unsupported provider"))
    return "Google sign-in isn't enabled for this project yet.";
  if (m.includes("failed to fetch") || m.includes("network")) return "Network error. Check your connection and try again.";
  return message?.trim() || "Something went wrong. Please try again.";
}
