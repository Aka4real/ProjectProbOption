import { describe, expect, it } from "vitest";
import {
  RISK_ACK_VERSION,
  allAttested,
  checkPassword,
  friendlyAuthError,
  isValidEmail,
  isValidHandle,
  rowToProfile,
} from "../src/lib/auth/account";
import { safeNextPath } from "../src/lib/auth/safe-redirect";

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

  it("maps a profile row and invalidates stale risk versions", () => {
    const base = {
      id: "u1", handle: null, display_name: null, avatar_url: null, experience_level: "advanced",
      interests: null, onboarding_step: 2, onboarding_completed_at: null, tour_completed_at: null,
      risk_acknowledged_at: "2026-01-01", risk_ack_version: RISK_ACK_VERSION, linked_wallet: null,
    };
    expect(rowToProfile(base, "a@b.co").riskAcknowledged).toBe(true);
    expect(rowToProfile({ ...base, risk_ack_version: "old" }, null).riskAcknowledged).toBe(false);
    expect(rowToProfile(base, null).experienceLevel).toBe("advanced");
  });

  it("translates auth errors", () => {
    expect(friendlyAuthError("Invalid login credentials")).toMatch(/don't match/);
    expect(friendlyAuthError("Email not confirmed")).toMatch(/confirm your email/);
  });
});
