import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import {
  derivePerpConfigPda,
  derivePerpLpMintPda,
  derivePerpMarketPda,
  derivePerpPositionPda,
  derivePerpVaultPda,
  PERP_SIDE_LONG,
  PERP_SIDE_SHORT,
  PROB_PERPS_PROGRAM_ID,
} from "../src/index.js";

describe("@prob-option/sdk — ProbPerps PDAs", () => {
  it("derives distinct deterministic PDAs for config, market, vault, lpMint, and Long/Short positions", () => {
    const [cfg1, b1] = derivePerpConfigPda();
    const [cfg2, b2] = derivePerpConfigPda(PROB_PERPS_PROGRAM_ID);
    expect(cfg1.equals(cfg2)).toBe(true);
    expect(b1).toBe(b2);

    const pmAmmMarket = Keypair.generate().publicKey;
    const trader = Keypair.generate().publicKey;

    const [mkt] = derivePerpMarketPda(pmAmmMarket);
    const [vault] = derivePerpVaultPda(mkt);
    const [lpMint] = derivePerpLpMintPda(mkt);
    const [longPos] = derivePerpPositionPda(mkt, trader, PERP_SIDE_LONG);
    const [shortPos] = derivePerpPositionPda(mkt, trader, PERP_SIDE_SHORT);

    const unique = new Set([
      cfg1.toBase58(),
      mkt.toBase58(),
      vault.toBase58(),
      lpMint.toBase58(),
      longPos.toBase58(),
      shortPos.toBase58(),
    ]);
    expect(unique.size).toBe(6);
  });
});
