# ProbOption V3.1

> ***"Bet YES on a Solana prediction market with a guaranteed floor, or buy leveraged upside — max loss known upfront, zero margin liquidations, oracle-free physical settlement, built natively on Spark `$PREDICT` pm-AMM."***

[![Live App](https://img.shields.io/badge/Live_Demo-project--prob--option.vercel.app-0F766E)](https://project-prob-option.vercel.app)
[![Solana Devnet](https://img.shields.io/badge/Solana_Devnet-Live-0F766E)](https://solscan.io/account/8PyY684WKrUJnx4mztLt1a8PVvP23TyoCk9sbfrm65qQ?cluster=devnet)
[![Anchor 1.2.2](https://img.shields.io/badge/Anchor-1.2.2_Zero--Copy-141413)](./programs/prob_option)
[![$PREDICT pm-AMM](https://img.shields.io/badge/Spark_$PREDICT-pm--AMM_Native-425F9B)](https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y)
[![Mainnet Beta Cap](https://img.shields.io/badge/Mainnet_Beta_Cap-$25_USDC_%2F_tx-B45309)](#transparent-disclosures)

---

## Live Links & On-Chain Deployments

| Resource | Cluster | Address / Verification Link |
|---|---|---|
| **Live Web App (30-Second Judge Sandbox)** | Vercel + Helius | [**https://project-prob-option.vercel.app**](https://project-prob-option.vercel.app) |
| **ProbOption Core Program (9 Instructions)** | Solana Devnet (Live) | [`8PyY684WKrUJnx4mztLt1a8PVvP23TyoCk9sbfrm65qQ`](https://solscan.io/account/8PyY684WKrUJnx4mztLt1a8PVvP23TyoCk9sbfrm65qQ?cluster=devnet) |
| **Spark `$PREDICT` pm-AMM Program** | Devnet & Mainnet-beta | [`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`](https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y) |
| **Seeded Market 1 (`BTC > $120k` · Crypto)** | Solana Devnet (`35¢ / 50¢ / 65¢` Calls & Puts) | [`9Sq3xbJtbywrZSkCvSm4T9XFHSVQ2YUAqmu7K3dpfkbE`](https://solscan.io/account/9Sq3xbJtbywrZSkCvSm4T9XFHSVQ2YUAqmu7K3dpfkbE?cluster=devnet) |
| **Seeded Market 2 (`SOL > $200` · Crypto)** | Solana Devnet (`35¢ / 50¢ / 65¢` Calls & Puts) | [`GLkCR2fchLd9rarjxUB3wiM14s42QCWDhj2CMQoKV56D`](https://solscan.io/account/GLkCR2fchLd9rarjxUB3wiM14s42QCWDhj2CMQoKV56D?cluster=devnet) |
| **Seeded Market 3 (`Fed Cut Rates Dec 2026` · Macro)** | Solana Devnet (`35¢ / 50¢ / 65¢` Calls & Puts) | [`AjNF6Ta7M2gVBJSST5RFpR3LPrZepzgFLwQ7fdkQ75oa`](https://solscan.io/account/AjNF6Ta7M2gVBJSST5RFpR3LPrZepzgFLwQ7fdkQ75oa?cluster=devnet) |
| **Seeded Market 4 (`Real Madrid UCL Top 8` · Sports)** | Solana Devnet (`35¢ / 50¢ / 65¢` Calls & Puts) | [`Gz4fv2TjFDzBrATjYA4PuFN871jyMurbNiJ77beGBeVG`](https://solscan.io/account/Gz4fv2TjFDzBrATjYA4PuFN871jyMurbNiJ77beGBeVG?cluster=devnet) |
| **Permissionless `+ List Market` Studio** | All 756+ Live `$PREDICT` Markets | Paste any `$PREDICT` PDA or create a new market & deploy option chains in 1 click via `create_series` |
| **Multi-Venue Adapter (`DFlow · Kalshi`)** | Live Indicative Feed + V3.2 SPL Adapter | Streams regulated Kalshi binary event probabilities mapped to bounded BVN Call & Put chains |
| **Exit Gate 3: Live `$PREDICT` Swap** | Solana Devnet | [`593ULj…qH7o`](https://solscan.io/tx/593ULjyeWXWCiz3dU6EKQF7AMmEwbjBJbVTgZVr7dEJHwbhtZbrDn1C5peP2mquXz8o7FoMKrUvWTc4R8W6XqH7o?cluster=devnet) |
| **Exit Gate 3: 1-Click Protected Bet (Swap + Put)** | Solana Devnet | [`2f7M1J…qCLf`](https://solscan.io/tx/2f7M1JLXXd5p1wQWu7saTHDk3jUpkA5A5EoMFTq2sC7uQVnjJBFoQCBKmhJLcnEESespZmASJbMnDxtU6MAwqCLf?cluster=devnet) |
| **Exit Gate 3: Self-Funded Atomic Exercise** | Solana Devnet | [`63Jv1t…aJxm`](https://solscan.io/tx/63Jv1t8CeSLdWWzvfPDymHDnSbW55hF72i9XYqrWCo3CBSbRJAcEPChmFLo5w5nfPwX8mE51CsSAsteqsAAZaJxm?cluster=devnet) |
| **Mainnet Beta Launch (`$25` Cap)** | Mainnet-beta (Prepared) | 4-category 48h–72h seeder ready via [`scripts/seed_mainnet.ts`](./scripts/seed_mainnet.ts) (`max_notional_per_tx = 25_000_000`) |
| **Source Repository & Specifications** | GitHub | [Master Spec](./PROBOPTION_V3_1_MASTER.md) · [Design Spec](./Master_Design_Specification.md) · [Build Plan](./PLAN.md) |

---

## Why `$PREDICT` pm-AMM?

Standard options protocols fail on prediction markets because Black-Scholes assumes unbounded log-normal prices on $[0, \infty)$ — assigning non-zero probability to YES > `$1.00` and violating binary no-arbitrage ceilings.

ProbOption is engineered **natively around Spark's `$PREDICT` pm-AMM**:

1. **Shared Gaussian Score DNA**: Spark's dynamic pm-AMM models event probabilities via a latent Gaussian score process $P_t = \Phi\!\left(Z_t / (\sigma\sqrt{T - t})\right)$. ProbOption prices Calls and Puts in closed form via **Bivariate Normal (BVN) integration** (`packages/math`), matching pm-AMM's exact bounded dynamics on $[0, 1]$ with zero volatility-surface hacks.
2. **Bounded-Outcome Superhedging Ceilings**: Every BVN quote mathematically respects no-arbitrage boundaries:
   - Call Ceiling: $C \le P_0(1 - K)$
   - Put Ceiling: $P \le K(1 - P_0)$
   - Put-Call Parity ($C - P = P_0 - K$) verified across a 500-point boundary grid against `scipy.stats.multivariate_normal` (`max_abs_err = 1.197e-13 <= 1e-8`, parity `< 2.22e-16`).
3. **Composable, Genuine `$PREDICT` Swap Volume**:
   - **1-Click Protected Bet** bundles a live `$PREDICT` `UsdcToYes` swap + `buy_option(Put)` in **1 atomic v0 transaction** — giving directional traders an upfront guaranteed floor with zero margin liquidations.
   - **1-Click Covered Call Underwriting** bundles `$PREDICT` `UsdcToYes` + `post_ask(Call)` in **1 atomic v0 transaction**, earning upfront USDC premium without fabricated APYs.
   - **Self-Funded Atomic Exercise** bundles physical option exercise with a `$PREDICT` swap (`YesToUsdc` for Calls, `UsdcToYes` for Puts) in **1 atomic v0 transaction** without flash loans, explicitly pricing `$PREDICT`'s **2% USDC-leg fee** (`quoteSwap()` + `minOutput()`) and dynamic liquidity accrual (`marketState()`).
4. **Honest Early Take-Profit vs. Physical Exercise**: Early physical exercise forfeits remaining time value. ProbOption surfaces exact forfeited time value and `$PREDICT` 2% swap fees side-by-side inside the Honest Exercise Breakdown drawer, offering an atomic co-signed **Instant Take-Profit** buyback to preserve remaining time value.

---

## Architecture & Monorepo Map

```text
programs/prob_option/   9-instruction zero-copy Anchor 1.2.2 program (4,600 B OptionSeries, 0 stack warnings)
packages/math/          Pure TypeScript BVN pricer (Acklam+Halley normInv, 10-pt GL + Genz tail bvnCdf, Greeks)
packages/sdk/           Shared SDK, OrbitFlare/Helius dual-RPC failover, $PREDICT wrapper + vendored pm-amm-helpers.ts
packages/services/      Key-isolated split services:
                          • api-indexer.ts   (public :8787 · ZERO signing keys · SQLite segmented traction)
                          • keeper-worker.ts (internal :8788 · BVN quoter, crank, allowlisted Take-Profit co-signer)
                          • devnet-shock.ts  (internal :8789 · HMAC Devnet-only shock; hard-disabled on Mainnet)
apps/web/               Clean Light Editorial FinTech Next.js 16 App Router UI (Trade, Earn, Proof & Traction)
scripts/                Python math/ledger verification oracles + Devnet & Mainnet Beta seeders
tests/                  Localnet Anchor security, rounding, pause & adversarial test suite
```

### Locked 9-Instruction Core Program (`programs/prob_option`)
1. `initialize_protocol` — initializes `ProtocolConfig` PDA with admin, fee recipient, `buyer_fee_bps`, `max_notional_per_tx`, and `max_oi_per_series`.
2. `update_protocol` — updates caps, fee recipient, or non-blocking `paused` flag.
3. `create_series` — verifies `$PREDICT` market program owner, exact Anchor discriminator, `yes_mint` PDA derivation (`["yes_mint", market]`), `quote_mint`, expiry (`option_expiry_ts < event_expiry_ts`), and unresolved state.
4. `post_ask` — locks exact physical collateral (YES for Calls; `ceil(qty * K / 10_000)` USDC for Puts) in an in-place zero-copy `AskSlot`.
5. `cancel_ask` — **unpausable** maker cancellation returning locked collateral.
6. `buy_option` — $O(8 \times 32)$ in-place ask sweep with solvent partial-fill collateral recomputation, maker USDC routing via `remaining_accounts`, worst-case liability cap enforcement, and SPL `position_mint` issuance.
7. `exercise_physical` — **unpausable** American-style oracle-free physical settlement with exact `assignment_product` floor decay and `assignment_epoch` rollover on `OI == 0`.
8. `settle_writer` — **unpausable**, permissionless crank crystallizing pro-rata writer assignments and distributing settlement proceeds / unlocked collateral.
9. `close_series` — **unpausable** rent reclamation once expired with zero OI, zero active asks, and zero unsettled writers.

---

## Security Invariants & 4-Check Asset-Specific Collateral Proof

ProbOption **never** reports a single blended USD coverage ratio. Every `OptionSeries` enforces and publicly verifies **4 distinct asset-specific SPL vault invariants** on-chain (displayed live with clickable Solscan vault links on `/proof`):

| # | Collateral Proof Check | Exact On-Chain Invariant | Vault Verified |
|---|---|---|---|
| **01** | **Covered Calls** | $\text{Locked YES} \ge \text{Outstanding Calls}$ | `collateral_vault` (YES SPL) |
| **02** | **Cash-Secured Puts** | $\text{Locked USDC} \ge \text{Outstanding Puts} \times K$ | `collateral_vault` (USDC SPL) |
| **03** | **Assigned Call Proceeds** | $\text{Settlement USDC} \ge \text{Assigned Calls} \times K$ | `settlement_vault` (USDC SPL) |
| **04** | **Assigned Put Proceeds** | $\text{Settlement YES} \ge \text{Assigned Puts}$ | `settlement_vault` (YES SPL) |

### Additional Hardened Protocol & Service Invariants
- **Compile-Time Zero-Copy Layout**: `const_assert_eq!(core::mem::size_of::<OptionSeries>(), 4600);` (`OPTION_SERIES_ACCOUNT_SPACE = 8 + 4600`) with zero SBF stack-frame warnings (`< 4 KiB`).
- **Solvent Partial-Fill Put Accounting**: On partial fills of Cash-Secured Put asks, remaining `AskSlot.locked_collateral` is recomputed via `floor(remaining * K / 10_000)`, guaranteeing $\lceil(F + r)k\rceil - \lfloor rk\rfloor \ge \lceil Fk\rceil$ with zero vault underflow across arbitrary partial fills and cancellations.
- **Micro-Exercise Dust & Multi-Epoch Solvency**: `settle_writer` caps `payable_assigned = w.assigned_contracts.min(series.unsettled_assigned)`, verified across 1,000 consecutive micro-exercises and 13,887 fuzzed operations (`scripts/verify_ledger_sim.py`: 0 underflows, 100%+ 4-check coverage).
- **Worst-Case Contractual Liability Cap**: `max_notional_per_tx` enforces maximum contractual liability ($\text{qty} \cdot (1 - K)$ for Calls, $\text{qty} \cdot K$ for Puts) — not merely upfront premium.
- **Non-Blocking Emergency Pause**: Setting `paused = true` halts **only** new `create_series`, `post_ask`, and `buy_option` entries. `cancel_ask`, `exercise_physical`, `settle_writer`, and `close_series` remain **100% live** on-chain.
- **Strict Process Key Isolation**: Public `api-indexer` loads **zero signing keys**. Internal `keeper-worker` validates a strict 2-SPL-transfer instruction allowlist before co-signing Early Take-Profit buybacks. `devnet-shock` hard-refuses to start or accept requests when `CLUSTER=mainnet-beta` (HTTP 403).
- **Strictly Segmented Mainnet Scorecard**: `GET /api/metrics` separates `external_organic`, `incentivized`, and `team_test` Mainnet transactions. Devnet sandbox and shock trades are **strictly excluded** from all Mainnet traction totals.

---

## Verification & Test Results

| Verification Suite | Command | Result |
|---|---|---|
| **BVN TypeScript Math Tests** | `npm run test:math` | **8 / 8 passed** |
| **SciPy 500-Pt BVN Boundary Oracle** | `python3 scripts/verify_bvn_scipy.py` | **PASS** (`max_abs_err = 1.197e-13 <= 1e-8`, parity `2.22e-16`) |
| **Ledger Solvency Property Fuzzer** | `python3 scripts/verify_ledger_sim.py` | **PASS** (`13,887` ops, `1,000` micro-exercises, `0` underflows) |
| **Anchor Program Unit + SBF Build** | `cargo test && anchor build` | **3 / 3 passed**, **0 compiler / 0 stack-frame warnings** |
| **Anchor Localnet Security Suite** | `npm run test:anchor` | **6 / 6 passed** (Calls, Puts, partial fills, epochs, pause, caps) |
| **SDK Unit Suite** | `npm run test:sdk` | **7 / 7 passed** (PDAs, dual-RPC failover, inverse sizer, intrinsic floor) |
| **Off-Chain Services Suite** | `npm run test:services` | **6 / 6 passed** (SQLite segmentation, Take-Profit allowlist, Mainnet shock guard) |
| **Frontend Build & 5-Viewport Playwright Audit** | `npm run typecheck && npm run build --workspace=@prob-option/web` | **PASS** (`360px`–`1440px` × `/`, `/earn`, `/proof`: `0` errors, `0` overflows) |
| **Mainnet Seeder Dry-Run** | `npm run seed:mainnet:dry` | **PASS** (`$25` cap, live Mainnet `$PREDICT` scan, `0` txs sent) |

---

## Transparent Disclosures

1. **Hackathon-Window Build Scope**: All ProbOption smart contract code (`programs/prob_option`), BVN pricing library (`packages/math`), SDK (`packages/sdk`), split off-chain services (`packages/services`), verification scripts (`scripts/`), and Next.js frontend (`apps/web`) were authored during the **Dec 1–8, 2026 Solana Foundation Perps & Prediction Markets Hackathon window** with full, un-squashed git commit history preserved.
2. **Open-Source Component Credits**:
   - [`@pm-amm/sdk`](https://www.npmjs.com/package/@pm-amm/sdk) (`v0.2.0`, MIT License) — Spark `$PREDICT` pm-AMM SDK.
   - [`pm-amm-helpers.ts`](./packages/sdk/src/pm-amm-helpers.ts) — Vendored verbatim from `https://predict-pm-amm.dev/helpers/pm-amm-helpers.ts` for exact dynamic liquidity accrual (`marketState`, `quoteSwap`, `minOutput`).
   - [`burner.ts`](./apps/web/src/features/wallet/burner.ts) — Vendored verbatim from `https://predict-pm-amm.dev/burner/burner.ts` for the explicit Devnet-only browser sandbox wallet.
   - [Solana Wallet Adapter](https://github.com/anza-xyz/wallet-adapter) (Apache-2.0) — Solflare-first, Phantom, Backpack, and Wallet Standard connectivity.
   - [`@jup-ag/lend`](https://www.npmjs.com/package/@jup-ag/lend) (`v1.0.0`) — Pinned dependency for optional post-beta flash-exercise extensions (V3.1 core uses self-funded atomic exercise with zero flash-loan dependency; `canUseYield` remains `false`).
   - [`@anchor-lang/core`](https://www.anchor-lang.com/) (`v1.2.2`), Next.js 16, Tailwind CSS v4, and Lucide Icons.
3. **Upgrade Authority & `$25` Mainnet Beta Cap**: During Mainnet Beta, the program upgrade authority remains active under the deployer/admin key to allow rapid security patches, and `ProtocolConfig` enforces a strict **`$25.00 USDC` (`max_notional_per_tx = 25_000_000`)** worst-case contractual liability cap per transaction and `max_oi_per_series = 500` contracts per series.
4. **Unaudited Beta & Financial Risk Warning**: ProbOption V3.1 smart contracts are **open-source and unaudited**. *"Zero margin liquidation"* does **not** mean *"risk-free"*:
   - Option buyers can lose up to **100% of their upfront premium** before exercise.
   - Physical exercise creates a separate directional position in the underlying YES token (and early exercise forfeits remaining option time value).
   - P2P underwriters are paid upfront USDC premium to take directional and physical assignment risk at strike $K$.
5. **`$PREDICT` Manual Market Resolution Disclosure**: Spark `$PREDICT` pm-AMM markets are resolved **manually by each market's creator / DAO authority** after `event_expiry_ts` (not via an automated on-chain oracle). ProbOption surfaces each market's exact resolution authority pubkey, label, and reference data source directly in the Trade screen header.
6. **Zero Self-Wash Volume**: Mainnet verification transactions executed by the team (`$1–$5` Solflare desktop/mobile checks) are tagged strictly as `team_test` in the scorecard. Devnet sandbox and shock activity is completely isolated from Mainnet traction.

---

## Infrastructure Credits

- **[Helius](https://helius.dev/)** — Developer Plan powering staked Solana transaction submission (minimizing landed-tx latency on multi-instruction atomic v0 bundles), dedicated Mainnet/Devnet RPC fallback, and judging-window uptime reliability.
- **[OrbitFlare](https://orbitflare.com/)** — Primary low-latency Solana WebSocket and read RPC tier with automatic 2-error / HTTP 429 / 401 circuit-breaker failover to Helius inside [`RpcFailoverManager`](./packages/sdk/src/rpc-failover.ts).

---

## Local Quickstart

```bash
# 1. Install dependencies & configure environment (never commit .env)
npm install
cp .env.example .env

# 2. Run all verification suites
npm run typecheck
npm run test:math && npm run test:sdk && npm run test:services
python3 scripts/verify_bvn_scipy.py && python3 scripts/verify_ledger_sim.py
npm run test:anchor

# 3. Start keyless API-Indexer (:8787) and Next.js Web App (:3000) against live Devnet
CLUSTER=devnet npm run start:api --workspace=@prob-option/services
npm run dev --workspace=@prob-option/web

# 4. Seed or inspect 4-category Devnet chains & Mainnet Beta pre-flight (dry-run when no keypair)
npm run seed:devnet:categories
npm run seed:mainnet:dry
```
