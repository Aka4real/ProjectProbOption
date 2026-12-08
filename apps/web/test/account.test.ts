import { describe, expect, it } from "vitest";
import {
  RISK_ACK_VERSION,
  allAttested,
  checkPassword,
  friendlyAuthError,
  getSavedWalletForNetwork,
  isValidEmail,
  isValidHandle,
  normalizeSolanaAddress,
  rowToProfile,
} from "../src/lib/auth/account";
import { resolveRequestOrigin, safeNextPath } from "../src/lib/auth/safe-redirect";

describe("account domain", () => {
  it("validates handles like the DB constraint", () => {
    expect(isValidHandle("alpha_01")).toBe(true);
    expect(isValidHandle("ab")).toBe(false);
    expect(isValidHandle("has space")).toBe(false);
    expect(isValidHandle("x".repeat(25))).toBe(false);
  });

  it("enforces password policy", () => {
    expect(checkPassword("abc").ok).toBe(false);
    expect(checkPassword("abcdefgh").ok).toBe(false);
    expect(checkPassword("Abcdefg1").ok).toBe(true);
    expect(checkPassword("Abcdefg1").score).toBe(4);
  });

  it("validates emails", () => {
    expect(isValidEmail("a@b.co")).toBe(true);
    expect(isValidEmail("nope")).toBe(false);
  });

  it("requires every attestation", () => {
    expect(allAttested({ over18: true, notRestricted: true, understandsRisk: true })).toBe(true);
    expect(allAttested({ over18: true, notRestricted: false, understandsRisk: true })).toBe(false);
  });

  it("blocks open redirects", () => {
    expect(safeNextPath("/trade")).toBe("/trade");
    expect(safeNextPath("//evil.com")).toBe("/home");
    expect(safeNextPath("https://evil.com")).toBe("/home");
    expect(safeNextPath("/\\evil.com")).toBe("/home");
    expect(safeNextPath(null)).toBe("/home");
  });

  it("resolves forwarded origin safely in production", () => {
    const h = new Headers({ "x-forwarded-host": "project-prob-option.vercel.app", "x-forwarded-proto": "https" });
    expect(resolveRequestOrigin("http://localhost:3000/auth/callback", h, true)).toBe("http://localhost:3000");
    expect(resolveRequestOrigin("http://localhost:3000/auth/callback", h, false)).toBe("https://project-prob-option.vercel.app");
    const spoofed = new Headers({ "x-forwarded-host": "evil.com", host: "project-prob-option.vercel.app" });
    expect(resolveRequestOrigin("https://project-prob-option.vercel.app/auth/callback", spoofed, false)).toBe(
      "https://project-prob-option.vercel.app",
    );
  });

  it("maps a profile row and invalidates stale risk versions", () => {
    const base = {
      id: "u1", handle: null, display_name: null, avatar_url: null, experience_level: "advanced",
      interests: null, onboarding_step: 2, onboarding_completed_at: null, tour_completed_at: null,
      risk_acknowledged_at: "2026-01-01", risk_ack_version: RISK_ACK_VERSION, linked_wallet: null,
      mainnet_wallet: "9Sq3xbJtbywrZSkCvSm4T9XFHSVQ2YUAqmu7K3dpfkbE",
      mainnet_wallet_adapter: "Phantom",
      testnet_wallet: "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ",
      testnet_wallet_adapter: "burner",
    };
    const mapped = rowToProfile(base, "a@b.co");
    expect(mapped.riskAcknowledged).toBe(true);
    expect(rowToProfile({ ...base, risk_ack_version: "old" }, null).riskAcknowledged).toBe(false);
    expect(mapped.experienceLevel).toBe("advanced");
    expect(mapped.mainnetWallet).toBe("9Sq3xbJtbywrZSkCvSm4T9XFHSVQ2YUAqmu7K3dpfkbE");
    expect(mapped.mainnetWalletAdapter).toBe("Phantom");
    expect(mapped.testnetWallet).toBe("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
    expect(mapped.testnetWalletAdapter).toBe("burner");
    expect(getSavedWalletForNetwork(mapped, "mainnet")).toEqual({
      address: "9Sq3xbJtbywrZSkCvSm4T9XFHSVQ2YUAqmu7K3dpfkbE",
      adapter: "Phantom",
    });
    expect(getSavedWalletForNetwork(mapped, "devnet")).toEqual({
      address: "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ",
      adapter: "burner",
    });
    expect(getSavedWalletForNetwork(null, "mainnet")).toEqual({ address: null, adapter: null });
  });

  it("validates and canonicalizes Solana wallet addresses", () => {
    expect(normalizeSolanaAddress("  9Sq3xbJtbywrZSkCvSm4T9XFHSVQ2YUAqmu7K3dpfkbE  ")).toBe(
      "9Sq3xbJtbywrZSkCvSm4T9XFHSVQ2YUAqmu7K3dpfkbE",
    );
    expect(normalizeSolanaAddress("")).toBeNull();
    expect(normalizeSolanaAddress("not-a-solana-wallet")).toBeNull();
    expect(normalizeSolanaAddress("0OIl11111111111111111111111111111111")).toBeNull();
  });

  it("translates auth errors", () => {
    expect(friendlyAuthError("Invalid login credentials")).toMatch(/don't match/);
    expect(friendlyAuthError("Email not confirmed")).toMatch(/confirm your email/);
  });
});
