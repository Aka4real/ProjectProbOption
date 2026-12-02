# ProbOption V3.1 — Step-by-Step Execution Plan for Antigravity

> **Reference Spec**: Always consult `PROBOPTION_V3_1_MASTER.md` for exact structs, math formulas, RPC rules, and security invariants.
> **Environment**: WSL2 native ext4 (`~/prob-option`). Never develop inside `/mnt/c/`.

---

## Phase 0: Workspace Initialization & Toolchain Verification (Day 1 — Wed Dec 2)

### Tasks
1. **Verify Toolchain & Package Versions**:
   - Confirm `solana --version`, `anchor --version` (pin 0.31.1 or 0.32.1 consistently), `rustc --version`, `node -v`, `python3 --version`.
   - Run `npm view @pm-amm/sdk version` and `npm view @jup-ag/lend version` to lock exact semver.
   - Verify live `$PREDICT` pm-AMM program ID (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) and download `pm-amm-helpers.ts` verbatim from `https://predict-pm-amm.dev/helpers/pm-amm-helpers.ts` into `packages/sdk/src/pm-amm-helpers.ts`.
2. **Initialize Monorepo**:
   - Create root `package.json` (npm workspaces: `packages/*`, `apps/*`), `tsconfig.base.json`, `Cargo.toml`, `Anchor.toml`, `.gitignore`, and `.env.example`.
   - Create directory tree matching Section 3 of `PROBOPTION_V3_1_MASTER.md`.

### Exit Gate 0
- `npm install` and `anchor build` (empty scaffold) succeed with zero workspace resolution errors.
- Vendored `pm-amm-helpers.ts` compiles cleanly under TypeScript strict mode.

---

## Phase 1: BVN Math Engine & Verification Oracles (Day 1 — Wed Dec 2)

### Tasks
1. **Build `packages/math`**:
   - Implement `normCdf`, `normInv` (Acklam + 1 Halley step), `bvnCdf` (10-pt Gauss-Legendre on Plackett's integral, switching to complementary tail transform for $|\rho| \ge 0.925$).
   - Implement `priceCall`, `pricePut`, `computeGreeks` ($\Delta_{\text{Call}}$, $\Delta_{\text{Put}}$, Catalyst-Vega), `impliedAlpha` (3-step Newton-Raphson), and bounded-outcome superhedging ceilings ($C \le P_0(1-K)$, $P \le K(1-P_0)$).
2. **Build Verification Scripts**:
   - `scripts/verify_bvn_scipy.py`: 500-point boundary grid ($P_0, K \in [0.02, 0.98]$, $\alpha \in [0.01, 0.99]$) comparing TS output against `scipy.stats.multivariate_normal`. Assert `max_abs_err <= 1e-8` and Put-Call parity `< 1e-12`.
   - `scripts/verify_ledger_sim.py`: Independent Python property fuzzer simulating 1,000 consecutive 1-unit micro-exercises, partial-fill Put asks, interleaved writer merges, and multi-epoch resets. Assert zero underflow and 100%+ asset-specific coverage.

### Exit Gate 1
- `npm test --workspace=@prob-option/math` passes 100%.
- `python3 scripts/verify_bvn_scipy.py` and `python3 scripts/verify_ledger_sim.py` exit 0.

---

## Phase 2: 9-Instruction Zero-Copy Anchor Program (Day 1–2 — Wed Dec 2 to Thu Dec 3)

### Tasks
1. **State & Math (`programs/prob_option/src/`)**:
   - `constants.rs`, `errors.rs`, `events.rs`.
   - `state/config.rs` (`ProtocolConfig` with `max_notional_per_tx`, `max_oi_per_series`, non-blocking `paused`).
   - `state/series.rs` (`OptionSeries`, `AskSlot`, `WriterSlot` zero-copy `#[repr(C)]`). Add compile-time/unit assertion: `const_assert_eq!(core::mem::size_of::<OptionSeries>(), 4600);` and `OPTION_SERIES_ACCOUNT_SPACE = 8 + 4600`.
   - `math.rs` (`ceil_mul_div`, `floor_mul_div`, `required_collateral`, `worst_case_notional`, `crystallize_writer`).
2. **Instructions (`programs/prob_option/src/instructions/`)**:
   - `admin.rs`: `initialize_protocol`, `update_protocol`.
   - `series.rs`: `create_series` (verifying `$PREDICT` market owner, `yes_mint` PDA, `quote_mint`, expiry, unresolved state), `close_series`.
   - `orderbook.rs`: `post_ask`, `cancel_ask`, `buy_option` (in-place $O(8 \times 32)$ sweep, partial-fill `locked_collateral` recomputation, `ATA(maker, quote_mint)` routing via `remaining_accounts`, worst-case liability cap check).
   - `settlement.rs`: `exercise_physical` (American-style, `assignment_product` floor decay, `assignment_epoch` increment on `OI == 0`), `settle_writer` (permissionless crank).
3. **Localnet Security Test Suite (`tests/prob_option.ts`)**:
   - Test Call & Put full lifecycle, partial-fill Put collateral recomputation, multi-writer pro-rata assignment + 100% epoch reset, `paused = true` allowing `cancel_ask` / `exercise_physical` / `settle_writer` / `close_series` while blocking `post_ask` / `buy_option`, and `max_notional_per_tx` enforcement.

### Exit Gate 2
- `anchor build` succeeds with zero stack-frame warnings (< 4 KiB SBF stack).
- `anchor test` passes 100% of security, rounding, and adversarial tests.

---

## Phase 3: Shared SDK, Dual-RPC Failover & Devnet Deployment (Day 2 — Thu Dec 3)

### Tasks
1. **Build `packages/sdk`**:
   - `rpc-failover.ts`: OrbitFlare primary WS/read + Helius staked tx send + automatic 2-error/429 circuit-breaker failover.
   - `pm-amm.ts`: Wrap `@pm-amm/sdk` using `marketState()`, `quoteSwap()`, `minOutput()`, mandatory dual `user_yes` + `user_no` idempotent ATA creation, and `estimateUsdcInForYesOut()`.
   - `pdas.ts` & `client.ts`: Builders for **1-Click Protected Bet**, **Buy Option**, **1-Click Direct P2P Write**, and **Self-Funded Atomic Exercise** (Call & Put).
2. **Deploy to Devnet & Seed**:
   - Deploy `programs/prob_option` to Solana Devnet.
   - Build and run `scripts/seed_devnet.ts` to seed 2 active `$PREDICT` Devnet markets, create Call & Put series, and post initial asks.

### Exit Gate 3
- Live Devnet transaction confirmed on Solscan for: (a) `$PREDICT` swap via `pm-amm.ts`, (b) 1-Click Protected Bet, (c) Self-Funded Atomic Exercise.

---

## Phase 4: Split Off-Chain Services (Day 2 — Thu Dec 3)

### Tasks
1. **Build `packages/services`**:
   - `db.ts`: SQLite schema for series, asks, positions, and **segmented** transactions (`external_organic`, `incentivized`, `team_test`, `devnet_sandbox`). Slot-aware signature dedup + startup backfill.
   - `tx-builder.ts`: Simulated-CU (`* 1.15`) v0 compiler + ALT helper + Helius staked sender.
   - `keeper-worker.ts`:
     - BVN quoter using live `marketState()` (reject stale > 15s) and **executable intrinsic-value floor** (net of 2% `$PREDICT` fee + slippage).
     - Permissionless `settle_writer` and `close_series` crank.
     - Internal localhost **Atomic Early Take-Profit Co-Signer** with strict instruction-allowlist validation.
   - `api-indexer.ts` (ZERO signing keys): Fastify `:8787` exposing `/api/tx/*`, `/api/metrics`, `/api/markets`, and Devnet-only `/api/devnet/shock`.
   - `devnet-shock.ts`: Localhost HMAC-authenticated Devnet-only market mover (strictly disabled when `CLUSTER=mainnet-beta`).
2. **Unit Tests**:
   - Test `rpc-failover.ts` failover trigger, `keeper-worker.ts` allowlist validator (rejecting non-allowlisted instructions or overpriced payouts), and Mainnet guard disabling `devnet-shock`.

### Exit Gate 4
- All 3 services run cleanly against Devnet; unit tests pass 100%.

---

## Phase 5: Frontend Web App (`apps/web`) & <30s Judge Demo (Day 2–3 — Thu Dec 3 to Fri Dec 4)

### Tasks
1. **Scaffold Next.js App Router + Tailwind**:
   - Apply Clean Light Editorial FinTech theme (`#FAF9F6`, `#FFFFFF`, `#E7E5E0`, `#141413`, `#0F766E`, `#B91C1C`, Instrument Sans + IBM Plex Mono).
   - Configure Wallet Adapter with Solflare first-class, Phantom, and Backpack.
2. **Build Core Views**:
   - **Global Top Bar**: Network toggle (Devnet Sandbox vs. Mainnet Beta) + live Mainnet `$PREDICT` Scorecard pill.
   - **`Trade (/)`**: Market selector with **Resolution Authority & Source Badge**, Protected Bet tab (default), 10x Options tab, accurate pre/post-exercise risk disclosure, Devnet Sandbox Bar (reusing `$PREDICT` burner wallet kit + Shock button), and Positions Drawer (Instant Take-Profit + Honest Exercise Breakdown + Atomic/Physical Exercise).
   - **`Earn (/earn)`**: 1-Click Direct P2P Covered Call (`$PREDICT` swap + `post_ask`) and Cash-Secured Put (`post_ask`) with honest risk disclosures.
   - **`Proof & Traction (/proof)`**: 4-Check Asset-Specific Collateral Coverage Table, Segmented Mainnet `$PREDICT` Scorecard with Solscan links, and "Why `$PREDICT` pm-AMM?" section.

### Exit Gate 5 (Devnet Judge Test)
- `npm run typecheck && npm run build --workspace=@prob-option/web` passes with zero errors.
- Fresh incognito browser completes: 1-Click Burner → Protected Bet → Breaking News Shock → Early Take-Profit & Atomic Exercise in **under 30 seconds**.

---

## Phase 6: Mainnet Beta Launch & Traction Sprint (Day 3–6 — Fri Dec 4 to Mon Dec 7)

### Tasks
1. **Mainnet Go/No-Go Gate (Fri Dec 4, 12:00 UTC)**:
   - Deploy `programs/prob_option` to Mainnet with `max_notional_per_tx = 25_000_000` ($25) and `max_oi_per_series` cap.
   - Run `scripts/seed_mainnet.ts` on 2–3 curated, fast-settling (24h–72h) `$PREDICT` Mainnet markets.
   - Execute live $1–$5 verification transactions on Solflare (desktop + mobile) for all core flows; tag them as `team_test` in the scorecard.
2. **Optional Tier 3 (Sun Dec 6, ONLY if Mainnet Tier 1 & 2 are 100% green)**:
   - Implement `packages/sdk/src/jup-lend.ts` (`@jup-ag/lend/flashloan`) for 0%-fee Mainnet Call/Put Flash Exercise.
3. **Submission Freeze (Mon Dec 7, 12:00 UTC)**:
   - Finalize `README.md` (Pitch, "Why pm-AMM?", Security Invariants, OSS & Pre-Hackathon Disclosures, Upgrade Authority, Helius/OrbitFlare credits).
   - Tag `hackathon-submission`, verify zero secrets, record 3-min pitch video, and verify all links in incognito.

### Kill Switches
- If Mainnet deployment fails Fri Dec 4 12:00 UTC, retry once by Sat Dec 5 12:00 UTC with Protected Bet + Calls only. If it still fails, ship the flawless Devnet product with honest Mainnet roadmap.