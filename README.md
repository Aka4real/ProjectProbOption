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
| **ProbPerps Companion Program (10 Instructions)** | Anchor 1.2.2 Zero-Copy (Localnet Verified · Devnet Ready) | `6paXWo4nqNMYYfQC8v7nZ9h2coE6voAsLvQxXyybuLHj` (`programs/prob_perps`) |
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

Standard derivatives fail on prediction markets for two mathematical reasons: Black-Scholes options assign probability above `$1.00`, and naive perpetual futures suffer from binary terminal-jump bad debt and the bounded-support funding trilemma (`arXiv:2605.10400`).

ProbOption is engineered **natively around Spark's `$PREDICT` pm-AMM** as a **unified Options + Event Perps derivatives layer**:

1. **Shared Gaussian Score DNA**: Spark's dynamic pm-AMM models event probabilities via a latent Gaussian score process $P_t = \Phi\!\left(Z_t / (\sigma\sqrt{T - t})\right)$. ProbOption prices Calls and Puts in closed form via **Bivariate Normal (BVN) integration** (`packages/math`), matching pm-AMM's exact bounded dynamics on $[0, 1]$ with zero volatility-surface hacks.
2. **Resolution-Aware Event Perpetuals (`programs/prob_perps`)**: Leveraged Long YES / Short YES (`1x–5x`) perpetual contracts on any of the 756+ live `$PREDICT` markets:
   - **Zero-ADL Terminal-Jump Bad-Debt Cure**: Enforces a path-independent USDC vault reserve invariant ($\text{LP Equity} \ge \sum \text{Long MaxProfit} + \sum \text{Short MaxProfit} + \text{Funding Reserve}$), Resolution-Aware Dynamic Leverage Compression $L_{\max}(P, \tau) = 1 + 4 \cdot [4P(1 - P)] \cdot \min\!\left(1, \sqrt{\tau/48\text{h}}\right)$, a 2-hour pre-resolution penalty-free cutoff settlement, and a BVN-calibrated jump-risk spread paid directly to `pLP` holders.
   - **Clamped Gaussian-Score Funding (Funding Trilemma Cure)**: Computes funding directly in `$PREDICT`'s native accrual-invariant Gaussian score space $z_{\text{index}} = (r_{\text{NO}} - r_{\text{YES}}) / (L_0 \sqrt{\max(T - t_{\text{last}}, 1)})$ with zero external oracle CPIs, clamped to $\pm 25\text{ bps/hr}$ so tail markets retain economic pull without diverging near `0¢` or `100¢`.
   - **Composable `$PREDICT` Delta-Hedge Flywheel**: Per-market USDC `pLP` pools (`DEAD_LP_SHARES = 1_000` inflation guard) pair with an off-chain Keeper Delta-Hedger (`packages/services/src/perp-delta-hedger.ts`) that routes net perp OI skew swaps (`UsdcToYes` / `YesToUsdc`) directly through Spark's `$PREDICT` pm-AMM.
3. **Bounded-Outcome Superhedging Ceilings**: Every BVN option quote mathematically respects no-arbitrage boundaries ($C \le P_0(1 - K)$, $P \le K(1 - P_0)$, Put-Call Parity `< 2.22e-16`), verified across a 500-point grid against `scipy.stats.multivariate_normal` (`max_abs_err = 1.197e-13`).
4. **Composable, Genuine `$PREDICT` Swap Volume**:
   - **1-Click Protected Bet** (`UsdcToYes` + `buy_option(Put)`), **1-Click Covered Call** (`UsdcToYes` + `post_ask(Call)`), and **Self-Funded Atomic Exercise** bundle directly with Spark `$PREDICT` pm-AMM in single atomic v0 transactions.

---

## Architecture & Monorepo Map

```text
programs/prob_option/   Locked 9-instruction zero-copy Options program (4,600 B OptionSeries, 0 warnings)
programs/prob_perps/    Companion 10-instruction zero-copy Event Perps program (344 B PerpMarket, 0 warnings)
packages/math/          BVN Options pricer + Event Perps math (L_max envelope, Gaussian skew/funding, jump spread)
packages/sdk/           ProbOptionClient + ProbPerpsClient, dual-RPC failover, $PREDICT wrapper + pm-amm-helpers
packages/services/      Key-isolated split services:
                          • api-indexer.ts   (public :8787 · ZERO signing keys · Options + Perps APIs · SQLite)
                          • keeper-worker.ts (internal :8788 · BVN quoter, crank, allowlisted TP co-signer, Perp Delta-Hedger)
                          • devnet-shock.ts  (internal :8789 · HMAC Devnet-only shock; hard-disabled on Mainnet)
apps/web/               Charcoal/Sand/Electric Blue Next.js 16 App Router UI:
                          • / (Trade: Protected Bets & 10x Options + Inline Room Preview)
                          • /perps (Resolution-Aware Event Perps + Inline Room Preview)
                          • /rooms & /rooms/[slug] (Market Rooms: Spot YES/NO + 1-click Protected/Options/Perps, SIWS, Live Skin-in-the-Game Badges, Dual-Tab Leaderboard v1.0, Grounded Digest, Dynamic OG)
                          • /traders/[wallet] (Verified On-Chain Trader Profiles)
                          • /earn (Covered Calls, Cash-Secured Puts, pLP Pools)
                          • /proof (Asset-Specific 1:1 Reserves & Solvency Proofs)
apps/web/db/            Managed Serverless Postgres DDL (`001_market_rooms.sql` — Neon / Supabase)
scripts/                Python BVN/Options/Perps fuzzer oracles, Devnet/Mainnet seeders, `migrate_rooms_db.ts`
tests/                  Localnet Anchor security & adversarial suites (tests/prob_option.ts + tests/prob_perps.ts)
```

### Market Rooms Community & Conviction Layer (`/rooms`)
- **Room-First Distribution on `$PREDICT`**: 4 curated flagship rooms (`Crypto`, `Macro`, `Tech`, `Sports`) plus automatic conviction rooms for every discovered `$PREDICT` market, with dynamic 1200×630 OpenGraph cards (`/api/og/room/[slug]`), `?ref=` invite links, and Telegram deep-link/WebApp entry (`/api/telegram/webhook`).
- **4-Mode Unified Room Ticket**: Start with frictionless **Direct Spot YES/NO** (`$PREDICT` pm-AMM swap with 2% fee transparency & 15s freshness) and upgrade in 1 click to **Protected Bet (`+ Floor`)**, **10x Options**, or **Event Perps** without leaving room context.
- **Zero-Trust On-Chain Attribution & Skin-in-the-Game Badges**: Gasless Ed25519 **Sign-In With Solana (SIWS)** proves wallet ownership (including explicit `Sandbox` badging for Testnet practice wallets). Every room trade is verified directly against Solana RPC (`POST /api/trades/verify` via `getParsedTransaction` balance deltas — zero client-trusted P&L), powering live batched position badges on every post and the **Dual-Tab Leaderboard (`v1.0`)**: **Realized P&L** (min 2 verified trades + 1 closed leg, FIFO basis, open exposure shown separately) and **Active Conviction** (clearly labeled as participation).
- **Bounded Room Analyst (Gated P2)**: Citation-grounded Bull/Bear synthesis (`/api/rooms/[slug]/digest`) validating every cited post ID against real room entries, with automatic deterministic fallback when no LLM key is set.

### Locked 9-Instruction Options Core (`programs/prob_option`)
1. `initialize_protocol` — initializes `ProtocolConfig` PDA with admin, fee recipient, `buyer_fee_bps`, `max_notional_per_tx`, and `max_oi_per_series`.
2. `update_protocol` — updates caps, fee recipient, or non-blocking `paused` flag.
3. `create_series` — verifies `$PREDICT` market program owner, exact Anchor discriminator, `yes_mint` PDA derivation (`["yes_mint", market]`), `quote_mint`, expiry (`option_expiry_ts < event_expiry_ts`), and unresolved state.
4. `post_ask` — locks exact physical collateral (YES for Calls; `ceil(qty * K / 10_000)` USDC for Puts) in an in-place zero-copy `AskSlot`.
5. `cancel_ask` — **unpausable** maker cancellation returning locked collateral.
6. `buy_option` — $O(8 \times 32)$ in-place ask sweep with solvent partial-fill collateral recomputation, maker USDC routing via `remaining_accounts`, worst-case liability cap enforcement, and SPL `position_mint` issuance.
7. `exercise_physical` — **unpausable** American-style oracle-free physical settlement with exact `assignment_product` floor decay and `assignment_epoch` rollover on `OI == 0`.
8. `settle_writer` — **unpausable**, permissionless crank crystallizing pro-rata writer assignments and distributing settlement proceeds / unlocked collateral.
9. `close_series` — **unpausable** rent reclamation once expired with zero OI, zero active asks, and zero unsettled writers.

### Companion 10-Instruction Event Perps Program (`programs/prob_perps`)
1. `initialize_perp_config` / `update_perp_config` — global `PerpConfig` PDA (fee recipient, taker fee, liq bounty, `$25` Mainnet cap, non-blocking `paused` flag; **ZERO admin withdrawal instruction**).
2. `create_perp_market` — **100% permissionless** market creation on any live unresolved `$PREDICT` market; reads on-chain accrual-invariant Gaussian score directly from pm-AMM reserves.
3. `deposit_lp` / `withdraw_lp` — per-market USDC `pLP` pool with `DEAD_LP_SHARES = 1_000` inflation guard; `withdraw_lp` is **unpausable** and strictly capped to free unreserved LP equity.
4. `crank_funding` — **unpausable** permissionless EMA TWAP + clamped Gaussian-score funding accumulator + 2h cutoff price lock.
5. `open_position` — isolated-margin Long/Short entry enforcing dynamic $L_{\max}(P, \tau)$, BVN jump-risk spread to `pLP`, `$25` cap, and path-independent Zero-ADL reserve solvency.
6. `add_margin` / `close_position` / `liquidate_or_settle` — **all 100% unpausable** risk-reduction, trader exit, maintenance liquidation, and penalty-free cutoff settlement instructions.

---

## Security Invariants & On-Chain Solvency Proofs

ProbOption **never** reports a single blended USD coverage ratio. Every `OptionSeries` and every `PerpMarket` publicly verifies asset-specific SPL vault invariants live on `/proof`:

| # | Options Collateral Proof (`prob_option`) | Event Perps Zero-ADL Proof (`prob_perps`) |
|---|---|---|
| **01** | **Covered Calls**: $\text{Locked YES} \ge \text{Outstanding Calls}$ | **USDC Vault Conservation**: $\text{usdc\_vault} \ge \sum M_L + \sum M_S + \text{LP Equity}$ |
| **02** | **Cash-Secured Puts**: $\text{Locked USDC} \ge \text{Outstanding Puts} \times K$ | **Path-Independent Reserve**: $\text{LP Equity} \ge \sum \text{MaxProfit}_L + \sum \text{MaxProfit}_S + R_{\text{fund}}$ |
| **03** | **Assigned Call Proceeds**: $\text{Settlement USDC} \ge \text{Assigned Calls} \times K$ | **Zero Admin Withdrawal**: No admin drain instruction exists in either IDL |
| **04** | **Assigned Put Proceeds**: $\text{Settlement YES} \ge \text{Assigned Puts}$ | **Unpausable Exits**: `close_position`, `add_margin`, `withdraw_lp`, `crank_funding`, `liquidate_or_settle` stay live when paused |

### Additional Hardened Protocol & Service Invariants
- **Compile-Time Zero-Copy Layouts**: `size_of::<OptionSeries>() == 4600` and `size_of::<PerpMarket>() == 344` compile-time asserted with **zero SBF stack-frame warnings** (`< 4 KiB`).
- **Solvent Partial-Fill Put Accounting & Micro-Exercise Solvency**: Verified across 1,000 consecutive micro-exercises and 13,887 fuzzed Options operations (`scripts/verify_ledger_sim.py`: 0 underflows) + 12,000 randomized Event Perp operations including 48 violent price bounces and terminal `0/1` collapses (`scripts/verify_perps_sim.py`: 0 underflows, 0 ADL).
- **Strict Process Key Isolation**: Public `api-indexer` loads **zero signing keys**. Internal `keeper-worker` validates a strict 2-SPL-transfer instruction allowlist before co-signing Early Take-Profit buybacks. `devnet-shock` hard-refuses to start or accept requests when `CLUSTER=mainnet-beta` (HTTP 403).
- **Zero-Trust MarketRooms Attribution**: SIWS single-use nonces, HMAC `HttpOnly` session cookies, per-wallet anti-spam rate limits (5 posts / 5 min), strict `https://` source sanitization, and RPC-parsed balance-delta trade verification (zero client-trusted P&L).
- **Strictly Segmented Mainnet Scorecard**: `GET /api/metrics` and MarketRooms Leaderboards separate `external_organic`, `incentivized`, and `team_test` Mainnet transactions. Devnet sandbox and shock trades are **strictly excluded** from all Mainnet traction totals and rankings.

---

## Verification & Test Results

| Verification Suite | Command | Result |
|---|---|---|
| **BVN + Event Perps TS Math Suite** | `npm run test:math` | **13 / 13 passed** (`8` BVN + `5` Event Perps) |
| **SciPy 500-Pt BVN Boundary Oracle** | `python3 scripts/verify_bvn_scipy.py` | **PASS** (`max_abs_err = 1.197e-13 <= 1e-8`, parity `2.22e-16`) |
| **Options Solvency Property Fuzzer** | `python3 scripts/verify_ledger_sim.py` | **PASS** (`13,887` ops, `1,000` micro-exercises, `0` underflows) |
| **Event Perps Solvency Property Fuzzer** | `python3 scripts/verify_perps_sim.py` | **PASS** (`norm_cdf_bps max_err = 0.7362 bps`, `12,000` ops, `48` bounces, `0` ADL) |
| **Anchor Rust Unit + Dual SBF Build** | `cargo test && anchor build` | **PASS** (`prob_option.so` + `prob_perps.so`, **0 compiler / 0 stack warnings**) |
| **Anchor Localnet Security Suite** | `npm run test:anchor` | **10 / 10 passed** (`6/6` `prob_option` + `4/4` `prob_perps` on localnet validator) |
| **SDK Unit Suite** | `npm run test:sdk` | **8 / 8 passed** (Options + Perps PDAs, dual-RPC failover, inverse sizer) |
| **Off-Chain Services Suite** | `npm run test:services` | **6 / 6 passed** (SQLite segmentation, Take-Profit allowlist, Mainnet shock guard) |
| **MarketRooms Auth, Verifier & Leaderboard Suite** | `npm run test:rooms` | **8 / 8 passed** (SIWS Ed25519, RPC delta parser, FIFO Leaderboard v1.0, moderation, citation-grounded digest) |
| **Frontend Build & Desktop/Mobile QA** | `npm run typecheck && npm run build --workspace=@prob-option/web` | **PASS** (`360px` / `390px` / `1440px` × `/`, `/perps`, `/earn`, `/rooms`, `/rooms/[slug]`, `/traders/[wallet]`, `/proof`) |
| **Devnet Event Perps & Mainnet Dry-Run** | `npm run seed:devnet:perps && npm run seed:mainnet:dry` | **PASS** (live `$PREDICT` scan across all 4 categories, `0` unauthorized txs sent) |

---

## Transparent Disclosures

1. **Hackathon-Window Build Scope**: All ProbOption smart contract code (`programs/prob_option`, `programs/prob_perps`), pricing & perps math (`packages/math`), SDK (`packages/sdk`), split off-chain services (`packages/services`), MarketRooms Postgres/API/UI integration (`apps/web`), verification scripts (`scripts/`), and Next.js frontend were authored during the **Dec 1–8, 2026 Solana Foundation Perps & Prediction Markets Hackathon window** with full, un-squashed git commit history preserved.
2. **Open-Source Component Credits**:
   - [`@pm-amm/sdk`](https://www.npmjs.com/package/@pm-amm/sdk) (`v0.2.0`, MIT License) — Spark `$PREDICT` pm-AMM SDK.
   - [`pm-amm-helpers.ts`](./packages/sdk/src/pm-amm-helpers.ts) — Vendored verbatim from `https://predict-pm-amm.dev/helpers/pm-amm-helpers.ts` for exact dynamic liquidity accrual (`marketState`, `quoteSwap`, `minOutput`).
   - [`burner.ts`](./apps/web/src/features/wallet/burner.ts) — Vendored verbatim from `https://predict-pm-amm.dev/burner/burner.ts` for the explicit Devnet-only browser sandbox wallet.
   - [Solana Wallet Adapter](https://github.com/anza-xyz/wallet-adapter) (Apache-2.0) — Solflare-first, Phantom, Backpack, and Wallet Standard connectivity.
   - [`@jup-ag/lend`](https://www.npmjs.com/package/@jup-ag/lend) (`v1.0.0`) — Pinned dependency for optional post-beta flash-exercise extensions (`canUseYield` remains `false`).
   - [`@anchor-lang/core`](https://www.anchor-lang.com/) (`v1.2.2`), Next.js 16, Tailwind CSS v4, `pg`, `tweetnacl`, and Lucide Icons.
3. **Upgrade Authority & `$25` Mainnet Beta Cap**: During Mainnet Beta, upgrade authority remains active under the deployer/admin key for rapid security patches, and both `ProtocolConfig` and `PerpConfig` enforce a strict **`$25.00 USDC` (`max_notional_per_tx = 25_000_000`)** cap per transaction.
4. **Unaudited Beta & Financial Risk Warning**: ProbOption V3.1 and ProbPerps smart contracts are **open-source and unaudited**:
   - Option buyers can lose up to **100% of their upfront premium**; physical exercise creates a separate directional YES position.
   - Spot YES/NO traders and Event Perp traders can lose up to **100% of the amount committed / isolated margin**; perp positions auto-settle penalty-free at TWAP index 2 hours before resolution.
   - Option underwriters and `pLP` pool providers earn upfront premiums / BVN jump-risk spreads in exchange for counterparty directional risk.
   - No leaderboard ranking or room discussion digest removes trading risk or constitutes financial advice.
5. **`$PREDICT` Manual Market Resolution Disclosure**: Spark `$PREDICT` pm-AMM markets are resolved **manually by each market's creator / DAO authority** after `event_expiry_ts` (not via an automated on-chain oracle). ProbOption surfaces each market's exact resolution authority pubkey, label, and reference data source directly in the UI and inside every Market Room.
6. **Zero Self-Wash Volume**: Mainnet verification transactions executed by the team are tagged strictly as `team_test` in the scorecard. Devnet sandbox and shock activity is completely isolated from Mainnet traction and Mainnet leaderboards.

---

## Infrastructure Credits

- **[Helius](https://helius.dev/)** — Developer Plan powering staked Solana transaction submission (minimizing landed-tx latency on multi-instruction atomic v0 bundles), dedicated Mainnet/Devnet RPC fallback, zero-trust trade verification, and judging-window uptime reliability.
- **[OrbitFlare](https://orbitflare.com/)** — Primary low-latency Solana WebSocket and read RPC tier with automatic 2-error / HTTP 429 / 401 circuit-breaker failover to Helius inside [`RpcFailoverManager`](./packages/sdk/src/rpc-failover.ts).

---

## Local Quickstart & Deployment

```bash
# 1. Install dependencies & configure environment (never commit .env)
npm install
cp .env.example .env

# 2. Apply Managed Serverless Postgres migration & seed 4 Flagship Rooms (Neon / Supabase)
#    (Optional locally: if DATABASE_URL is unset, an ephemeral local dev store is used automatically)
DATABASE_URL=postgres://... npm run db:migrate:rooms

# 3. Run all verification suites
npm run typecheck
npm run test:math && npm run test:sdk && npm run test:rooms && npm run test:services
python3 scripts/verify_bvn_scipy.py && python3 scripts/verify_ledger_sim.py && python3 scripts/verify_perps_sim.py
npm run test:anchor

# 4. Start keyless API-Indexer (:8787) and Next.js Web App (:3000) against live Devnet
CLUSTER=devnet npm run start:api --workspace=@prob-option/services
npm run dev --workspace=@prob-option/web

# 5. Deploy & seed Event Perps (`prob_perps`) on Solana Devnet (using your funded Devnet wallet)
anchor deploy --program-name prob_perps --provider.cluster devnet
npm run seed:devnet:perps

# 6. Deploy & seed Mainnet Beta ($25 cap) across Crypto, Macro, Tech & Sports
./scripts/deploy_mainnet.sh
npm run seed:mainnet:dry
```
