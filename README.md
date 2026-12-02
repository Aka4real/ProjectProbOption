# ProbOption V3.1

> *"Bet YES on a Solana prediction market with a guaranteed floor, or buy leveraged upside — max loss known upfront, zero margin liquidations, oracle-free physical settlement, built natively on Spark `$PREDICT` pm-AMM."*

## Repository Layout

- `programs/prob_option` — 9-instruction zero-copy Anchor program (`1.2.2`)
- `packages/math` — Pure TypeScript BVN pricer, Greeks, and bounded-outcome ceilings
- `packages/sdk` — Shared SDK, OrbitFlare/Helius dual-RPC failover, `$PREDICT` pm-AMM wrapper & vendored `pm-amm-helpers.ts`
- `packages/services` — Split off-chain services (`api-indexer`, `keeper-worker`, `devnet-shock`)
- `apps/web` — Next.js App Router frontend (`Trade`, `Earn`, `Proof & Traction`)
- `scripts` — Python verification oracles (`scipy`, ledger fuzzer) and Devnet/Mainnet seed scripts
- `tests` — Localnet Anchor security and adversarial test suite

## Specifications & Plan

- [Master Implementation Specification](./PROBOPTION_V3_1_MASTER.md)
- [Step-by-Step Build Plan](./PLAN.md)
