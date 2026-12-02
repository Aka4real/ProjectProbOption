# ProbOption V3.1 — Master Implementation Specification

> **Target**: Solana Foundation Perps & Prediction Markets Hackathon (Main Track: $50,000 across Top 6; Spark `$PREDICT` pm-AMM Bounty: $1,000 investment + Backable support up to $25,000).
> **Deadline**: Tuesday, Dec 8, 2026 at 21:00 UTC (4:00 PM ET / 10:00 PM WAT).
> **Judging Window**: Dec 9–15, 2026 (live app, RPCs, and seeded markets must stay operational through Dec 15).
> **Core Pitch**: *"Bet YES on a Solana prediction market with a guaranteed floor, or buy leveraged upside — max loss known upfront, zero margin liquidations, oracle-free physical settlement, built natively on Spark `$PREDICT` pm-AMM."*

---

## 1. Synthesis of the 3 Agent Reviews (Why V3.1 Wins)

ProbOption V3.1 unifies the strongest engineering, mathematical, and strategic insights from all three agent reviews while eliminating every identified weakness:

| Agent Review | Key Strengths Captured in V3.1 | Weaknesses Eliminated in V3.1 |
|---|---|---|
| **Agent 1 (Technical Spec)** | • **1-Click Protected Bet** (`ix.swap(UsdcToYes)` + `buy_option(Put)` in 1 atomic v0 tx — guarantees `$PREDICT` volume on every entry).<br>• **Zero-Bloat Atomic Keeper Early Take-Profit** (co-signed SPL swap preserving time value with zero new Anchor instructions).<br>• **Dual-RPC Failover** (OrbitFlare 7-day primary WS + Helius 30-day staked send & Dec 9–15 judging failover).<br>• **Split-Process Security** (keyless public API, internal keeper, isolated devnet shock). | • Over-scoped 12-Ix vaults + Rust math crate + 500k MC script.<br>• Inaccurate "zero external CPIs" claim (SPL Token CPIs are used).<br>• Calling bounded-outcome ceilings "Jensen's cap".<br>• `min_premium_bps` alone without executable intrinsic-value floor. |
| **Agent 2 (Technical & Math Audit)** | • **Dynamic Liquidity Accrual**: Must use `marketState()` + `quoteSwap()` from vendored `pm-amm-helpers.ts` (stale reserves overestimate output by 15–80%).<br>• **Executable Intrinsic-Value Floor**: Keeper must floor asks against live `$PREDICT` executable value net of 2% USDC-leg fee & slippage.<br>• **Asset-Specific Collateral Proof**: Report 4 separate on-chain checks (Call YES, Put USDC, Assigned Call USDC, Assigned Put YES) instead of a vague USD "%".<br>• **Exact Disclaimers**: Distinguish pre-exercise premium risk from post-exercise YES exposure; disclose manual `$PREDICT` market resolution.<br>• **Defer Flashloans**: Ship self-funded atomic exercise first; Jupiter Lend flashloan is Tier 3. | • Hesitation to launch on Mainnet (would forfeit Spark's #1 traction criterion).<br>• Keeping all 12 vault instructions in the critical path.<br>• Missing 1-Click Protected Bet and Early Take-Profit flows. |
| **Agent 3 (Rules & Strategy Audit)** | • **Ruthless Single-Wedge Focus**: One clear user outcome, tiered scope (Tier 1 Must-Ship → Tier 2 → Tier 3), and hard kill switches.<br>• **Hackathon-Window Compliance**: Clean Dec 1–8 git history (no squash/force-push), explicit disclosure of any pre-existing/OSS components.<br>• **Traction-First Schedule**: Mainnet Beta live by Fri Dec 4 with 4+ days of real users, segmented Traction page (External Organic vs. Incentivized vs. Team/Test; Devnet strictly excluded).<br>• **Day 1 Helius Claim**: File skeleton submission on Day 1 with Helius email to lock 30-day RPC plan. | • Cutting `OptionSeries` to per-writer non-fungible series (breaks clean Early Take-Profit and fragments liquidity). V3.1 keeps the clean **9-Instruction Pooled Core** while cutting `YieldVault` to Roadmap. |

---

## 2. Locked V3.1 Scope Tiers

### Tier 1 — Must-Ship Core (Target: Devnet Thu Dec 3, Mainnet Fri Dec 4)
1. **9-Instruction Zero-Copy Anchor Program (`programs/prob_option`)**: Fungible SPL Calls & Puts, crystallized `WriterSlot`, exact partial-fill `AskSlot.locked_collateral`, unpausable exits/exercises/cancels, zero admin withdrawal instruction.
2. **Hero Flows**:
   - **1-Click Protected Bet (Default)**: Atomic v0 tx bundling `$PREDICT` `ix.swap(UsdcToYes)` + `prob_option::buy_option(Put)`.
   - **Leveraged Upside (Calls & Puts)**: Direct `buy_option` with clear max-loss-before-exercise framing.
   - **Self-Funded Atomic Exercise**: Physical, oracle-free exercise (`exercise_physical`) composed with `$PREDICT` `ix.swap` when converting proceeds, plus standalone physical exercise.
   - **Atomic Keeper Early Take-Profit**: Co-signed SPL transfer (`user_position -> keeper`, `keeper_usdc -> user`) preserving time value.
3. **3-Page Web App (`apps/web`)**: `Trade (/)`, `Earn (/earn)` (1-Click Direct P2P Underwriting), `Proof & Traction (/proof)` (4-check Collateral Proof + Segmented Mainnet Scorecard + "Why pm-AMM?").
4. **Devnet Judge Sandbox**: Under-30s incognito flow using `$PREDICT`'s browser burner wallet kit + isolated Breaking News Shock button (strictly labeled as Sandbox and excluded from traction metrics).

### Tier 2 — Polish & Supply Side (Target: Sat Dec 5)
1. **1-Click Direct P2P Underwriting (`/earn`)**: Atomic `$PREDICT` `USDC -> YES` swap + `post_ask(Call)` for Covered Calls, and direct `post_ask(Put)` for Cash-Secured Puts (replaces `YieldVault` with zero extra smart contract risk).
2. **Honest Exercise Breakdown Drawer**: Live display of acquisition cost, current BVN fair value, intrinsic value, forfeited time value, exact 2% USDC-leg `$PREDICT` fee & slippage, and net proceeds.

### Tier 3 — Stretch (Only if Tiers 1 & 2 are 100% Green on Mainnet by Sun Dec 6)
1. **Jupiter Lend 0%-Fee Flash Exercise**: Mainnet-only `@jup-ag/lend/flashloan` (`getFlashBorrowIx` / `getFlashPaybackIx`) for capital-free Call/Put flash exercise.

### Explicitly Cut to Roadmap (Disclosed Honestly in README)
- `YieldVault`, `WithdrawRequest`, LP share mints, and proportional dual-asset basket accounting.
- Separate Rust `prob_option_math` crate and 500k Monte Carlo script (keep pure TypeScript `packages/math` + Python `scipy` verification oracle).
- Standalone Black-Scholes Stress Lab page (replace with a compact visual on `/proof`).

---

## 3. Monorepo Structure (WSL2 Native ext4 `~/prob-option`)

All development runs on WSL2 native ext4 (`~/prob-option`, never `/mnt/c/`). Keep full git history (no force-push, no squash).

```text
~/prob-option/
├── Anchor.toml
├── Cargo.toml
├── package.json                        # npm workspaces (hoisted @solana/web3.js, @anchor-lang/core, @solana/spl-token)
├── tsconfig.base.json
├── .env.example
├── README.md                           # Pitch, "Why pm-AMM?", Security Invariants, OSS & Pre-Hackathon Disclosures
├── programs/
│   └── prob_option/                    # 9-Instruction Zero-Copy Anchor Program
│       ├── Cargo.toml
│       └── src/
│           ├── lib.rs
│           ├── constants.rs            # PM_AMM_PROGRAM_ID, ASSIGNMENT_SCALE, MAX_FEE_BPS
│           ├── errors.rs
│           ├── events.rs
│           ├── math.rs                 # ceil_mul_div, floor_mul_div, required_collateral, crystallize_writer
│           ├── state/
│           │   ├── mod.rs
│           │   ├── config.rs           # ProtocolConfig
│           │   └── series.rs           # OptionSeries (4,600 B struct + 8 B disc = 4,608 B), AskSlot, WriterSlot
│           └── instructions/
│               ├── mod.rs
│               ├── admin.rs            # initialize_protocol, update_protocol
│               ├── series.rs           # create_series, close_series
│               ├── orderbook.rs        # post_ask, cancel_ask, buy_option
│               └── settlement.rs       # exercise_physical, settle_writer
├── packages/
│   ├── math/                           # Pure TS BVN pricer, Greeks, bounded-outcome ceilings
│   ├── sdk/
│   │   └── src/
│   │       ├── index.ts
│   │       ├── pdas.ts
│   │       ├── rpc-failover.ts         # OrbitFlare primary WS/RPC + Helius staked send & failover
│   │       ├── pm-amm-helpers.ts       # Vendored verbatim from predict-pm-amm.dev/helpers/pm-amm-helpers.ts
│   │       ├── pm-amm.ts               # @pm-amm/sdk wrapper + dual YES/NO ATA + marketState() + inverse sizer
│   │       ├── jup-lend.ts             # Tier 3: @jup-ag/lend/flashloan v0 builder
│   │       └── client.ts               # Protected Bet, Buy Option, Direct Write, Atomic Exercise builders
│   └── services/
│       └── src/
│           ├── api-indexer.ts          # Process 1: Public Fastify (:8787) · ZERO SIGNING KEYS
│           ├── keeper-worker.ts        # Process 2: Internal BVN Quoter + Crank + Early Take-Profit Co-Signer
│           ├── devnet-shock.ts         # Process 3: Localhost HMAC Devnet-only shock (disabled on Mainnet)
│           ├── db.ts                   # SQLite slot-aware dedup, startup backfill, segmented traction metrics
│           ├── tx-builder.ts           # Simulated-CU (+15%) v0 compiler + ALT manager + Helius staked sender
│           └── markets.config.ts       # Curated fast-settling Mainnet/Devnet markets + Resolution Authority metadata
├── apps/
│   └── web/                            # Next.js App Router + Tailwind (Clean Light Editorial FinTech · Solflare Ready)
├── scripts/
│   ├── verify_bvn_scipy.py             # 500-pt boundary grid vs scipy.stats.multivariate_normal
│   ├── verify_ledger_sim.py            # Python property fuzzer (1,000 micro-exercises, partial fills, merges)
│   ├── seed_devnet.ts                  # Seeds Devnet $PREDICT pools, series, and keeper asks
│   └── seed_mainnet.ts                 # Seeds 2-3 capped Mainnet markets ($25 max_notional_per_tx)
└── tests/
    └── prob_option.ts                  # Full localnet Anchor security, rounding, pause & adversarial suite
```

---

## 4. Component 1: Zero-Copy Anchor Program (`programs/prob_option`)

### 4.1 Token Standard & CPI Boundaries
- **Classic SPL Token** (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`, 6 decimals) for all mints (`yes_mint`, `quote_mint`, `position_mint`).
- **CPI Boundary**: Zero external DeFi, lending, or oracle CPIs in the settlement path (`exercise_physical`, `settle_writer`, `close_series`); only standard SPL Token and System Program operations.

### 4.2 Account Layouts & Exact Size Assertions
```rust
// state/config.rs
#[account]
pub struct ProtocolConfig {
    pub admin: Pubkey,            // Can ONLY toggle non-blocking pause & update caps/fees; ZERO withdraw ix
    pub fee_recipient: Pubkey,
    pub buyer_fee_bps: u16,       // Default 50 bps; hard-capped <= 200 bps
    pub max_notional_per_tx: u64, // Worst-case contractual liability cap ($25 = 25_000_000 on Mainnet; 0 = uncapped Devnet)
    pub max_oi_per_series: u64,   // Max open interest cap per series (Mainnet beta safety)
    pub paused: bool,             // Blocks ONLY new asks/buys/series; NEVER blocks exits, exercises, or cancels
    pub bump: u8,
}

// state/series.rs — Strictly 8-byte aligned zero-copy layout
// Struct size: 192 (6 Pubkeys) + 48 (6 u64/i64) + 8 (u32 + u16 + 2*u8) + 2,304 (32*72B) + 2,048 (32*64B) = 4,600 B
// Account space: 8 (Anchor discriminator) + 4,600 = 4,608 B
pub const MAX_ASKS: usize = 32;
pub const MAX_WRITERS: usize = 32;
pub const ASSIGNMENT_SCALE: u64 = 1_000_000_000_000; // 1e12
pub const OPTION_SERIES_ACCOUNT_SPACE: usize = 8 + 4600;
// MUST assert in unit tests: const_assert_eq!(core::mem::size_of::<OptionSeries>(), 4600);
```

- `AskSlot` (72 bytes): `maker: Pubkey`, `price_per_unit: u64`, `remaining_qty: u64`, `locked_collateral: u64`, `slot_id: u64`, `active: u8`, `_pad: [u8; 7]`.
- `WriterSlot` (64 bytes): `writer: Pubkey`, `unassigned_contracts: u64`, `assigned_contracts: u64`, `entry_product: u64`, `entry_epoch: u32`, `active: u8`, `_pad: [u8; 3]`.

### 4.3 Solvent Math & Crystallization (`src/math.rs`)
- **Collateral Requirement**:
  - Call: `qty` YES tokens.
  - Put: `ceil_mul_div(qty, strike_bps as u64, 10_000)` USDC.
- **Notional Cap Check (`buy_option`)**:
  - Worst-case contractual liability = `qty` (for Call, max $1/contract) or `ceil_mul_div(qty, strike_bps, 10_000)` (for Put, max $K/contract). Must be $\le$ `config.max_notional_per_tx` when non-zero.
- **Crystallization (`crystallize_writer`)**:
  - If `w.entry_epoch < series_epoch`: all `unassigned_contracts` move to `assigned_contracts`.
  - Else if `w.entry_product > series_prod`: `remaining = floor_mul_div(unassigned, series_prod, entry_product)`, `newly_assigned = floor_mul_div(unassigned, entry_product - series_prod, entry_product)`. Invariant: `remaining + newly_assigned <= old_unassigned` (0–1 micro-unit dust stays solvent).

### 4.4 The 9 Instructions
1. `initialize_protocol`: One-time init; enforces `buyer_fee_bps <= 200`.
2. `update_protocol`: Admin only; toggles non-blocking `paused`, updates `buyer_fee_bps <= 200`, `max_notional_per_tx`, `max_oi_per_series`. No withdrawal instruction exists.
3. `create_series`: Permissionless (unpaused). Verifies `pm_amm_market.owner == PM_AMM_PROGRAM_ID`, `yes_mint == PDA(["yes_mint", pm_amm_market], PM_AMM_PROGRAM_ID)`, `quote_mint`, `strike_bps in 100..=9900`, `option_expiry_ts < event_expiry_ts`, and market is unresolved.
4. `post_ask`: Any maker (unpaused). Locks `required_collateral(side, qty, strike_bps)`. Enforces `0 < price_per_unit < max_payout`.
5. `cancel_ask`: Maker only (**unpausable**). Clears unfilled `AskSlot` and returns exact `ask.locked_collateral`.
6. `buy_option`: Any buyer (unpaused). In-place $O(8 \times 32)$ sweep (zero array copy onto 4 KiB SBF stack). Enforces `max_notional_per_tx` (worst-case liability), `max_oi_per_series`, and `max_price_per_unit`. Recomputes `ask.locked_collateral = required_collateral(new_remaining_qty)`. Routes `ceil` USDC premium to `ATA(ask.maker, quote_mint)` via `remaining_accounts` plus `buyer_fee_bps` to `fee_recipient`. Runs `crystallize_writer` before adding `fill_qty`, then mints SPL `position_mint`.
7. `exercise_physical`: Any option holder (**unpausable**). American-style (`now <= option_expiry_ts`). Burns `qty` option tokens. Call: collects `ceil(qty * K)` USDC into `settlement_vault`, releases `qty` YES. Put: collects `qty` YES into `settlement_vault`, releases `floor(qty * K)` USDC. Updates `assignment_product = floor(prod * (OI - qty) / OI)`; if `OI == 0`, increments `assignment_epoch` and resets `assignment_product = 1e12`.
8. `settle_writer`: Permissionless crank (**unpausable**). Runs when `now > option_expiry_ts` OR `writer.entry_epoch < series.assignment_epoch`. Calls `crystallize_writer`, pays unassigned collateral (`floor`) and assigned proceeds (`floor`) straight into writer YES and USDC ATAs, clears `WriterSlot`.
9. `close_series`: Permissionless post-expiry (**unpausable**). Requires `now > option_expiry_ts`, 0 active asks, 0 active writers. Sweeps 0–1 micro-unit rounding dust to `fee_recipient`, closes vaults, reclaims rent.

### 4.5 Asset-Specific Collateral Proof Invariants
The frontend `/proof` page MUST query and display these 4 on-chain checks separately (never a single unexplained USD "%"):
1. **Covered Calls**: $\text{Locked YES} \ge \text{Outstanding Calls}$
2. **Cash-Secured Puts**: $\text{Locked USDC} \ge \text{Outstanding Puts} \times K$
3. **Assigned Call Proceeds**: $\text{Settlement USDC} \ge \text{Assigned Calls} \times K$
4. **Assigned Put Proceeds**: $\text{Settlement YES} \ge \text{Assigned Puts}$

---

## 5. Component 2: BVN Math Engine (`packages/math`)

- **Shared Gaussian Score DNA**: Matches `$PREDICT` pm-AMM's underlying process $P_t = \Phi\!\left(Z_t / (\sigma\sqrt{T-t})\right)$.
- **Implementation**: Pure TypeScript using Peter Acklam's $\Phi^{-1}(p)$ + 1 Halley step, and 10-point Gauss-Legendre quadrature on Plackett's integral for $\Phi_2(h, k; \rho)$ (switching to complementary tail transform on $[0, \arccos|\rho|]$ for $|\rho| \ge 0.925$).
- **Bounded-Outcome Superhedging Ceilings**:
  - Call: $C \le P_0(1 - K)$
  - Put: $P \le K(1 - P_0)$
  - Put-Call Parity ($C - P = P_0 - K$) verified under same-expiry, zero-interest, no-carry assumptions.
- **Verification**: `scripts/verify_bvn_scipy.py` tests a 500-point boundary grid ($P_0, K \in [0.02, 0.98]$, $\alpha \in [0.01, 0.99]$) against `scipy.stats.multivariate_normal` (`max_abs_err <= 1e-8`, parity `< 1e-12`).

---

## 6. Component 3: Shared TypeScript SDK (`packages/sdk`)

### 6.1 Dual-RPC Failover (`rpc-failover.ts`)
- **Primary WS/Read (Dec 2–8)**: OrbitFlare (`ORBITFLARE_RPC_URL` / `ORBITFLARE_WS_URL`).
- **Primary Staked Tx Send & Failover (Dec 2–15)**: Helius Developer Plan (`HELIUS_RPC_URL` / `HELIUS_WS_URL`).
- Automatic circuit breaker switches reads/WS to Helius on 2 consecutive errors or HTTP 429/401 (ensuring zero downtime when OrbitFlare's 7-day plan expires on Dec 8 right before Dec 9–15 judging).

### 6.2 `$PREDICT` pm-AMM Wrapper (`pm-amm.ts` & `pm-amm-helpers.ts`)
- Pin `@pm-amm/sdk` (MIT open-source, program ID `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) and vendor `pm-amm-helpers.ts` verbatim from `https://predict-pm-amm.dev/helpers/pm-amm-helpers.ts`.
- **Dynamic Liquidity Accrual (CRITICAL)**: Always call `marketState(market)` and `quoteSwap(market, direction, amountInRaw)` + `minOutput(quote, slippageBps)`. Never quote against raw static reserves.
- **2% Fee Accuracy**: `$PREDICT` charges 2% on the USDC leg (`UsdcToYes`, `YesToUsdc`, `UsdcToNo`, `NoToUsdc`, split 50% DAO / 50% creator). Direct `YesToNo` swaps are 0% fee.
- **Dual ATA Mandate**: Every `ix.swap(...)` MUST idempotently prepend `createAssociatedTokenAccountIdempotentInstruction` for **both** `user_yes` and `user_no` (prevents `AccountNotInitialized` error 3012).
- **Inverse Quote Sizer**: Monotone binary search `estimateUsdcInForYesOut(market, targetYesQty, bufferBps = 30)` for Put atomic exercise and 1-Click Covered Call entry.

---

## 7. Component 4: Split Off-Chain Services (`packages/services`)

1. **`api-indexer` (Public HTTPS `:8787` · ZERO SIGNING KEYS)**:
   - Unsigned v0 Tx Compiler: `/api/tx/protected-bet`, `/api/tx/buy-option`, `/api/tx/earn-write`, `/api/tx/exercise-atomic`, `/api/tx/sell-position` (requests internal co-sign from `keeper-worker`).
   - Slot-aware SQLite indexer with finalized-commitment reconciliation and startup backfill.
   - **Segmented Traction API (`GET /api/metrics`)**: Strictly separates **External Organic**, **Incentivized**, and **Team/Test** transactions on Mainnet. Devnet transactions and shock trades are **never** mixed into Mainnet traction. Counts only real `$PREDICT` swaps as pm-AMM volume/fees.
2. **`keeper-worker` (Internal Only · Restricted Keeper Key)**:
   - **BVN Quoter with Executable Intrinsic-Value Floor**: Streams live `marketState()` (rejecting stale quotes > 15s old). Computes `executable_intrinsic` using live `quoteSwap()` net of 2% fee & slippage. Never posts an ask below `max(min_premium_floor, executable_intrinsic + spread)` or above the bounded-outcome ceiling.
   - **Permissionless Crank**: Calls `settle_writer` on expiry or 100% assignment, and `close_series` to reclaim rent.
   - **Atomic Early Take-Profit Co-Signer (Internal Localhost)**: Validates strict allowlist before co-signing: (a) only ComputeBudget + exactly 2 SPL Token transfers, (b) incoming mint is an active `OptionSeries.position_mint`, (c) keeper USDC payout $\le \lfloor \text{BVN\_fair\_bid} \cdot (1 - \text{spread}) \rfloor$, (d) payout $\le$ `max_notional_per_tx` ($25 Mainnet), (e) sufficient keeper USDC buffer.
3. **`devnet-shock` (Localhost HMAC · Devnet Only)**:
   - Throwaway Devnet keypair moving demo market probability `$0.50 -> $0.88` (or `$0.12`). Completely disabled on Mainnet.

---

## 8. Component 5: Frontend Web App (`apps/web`)

- **Aesthetic**: Clean Light Editorial FinTech (`#FAF9F6` canvas, `#FFFFFF` cards, `#E7E5E0` borders, `#141413` ink, `#0F766E` emerald Calls/safety, `#B91C1C` terracotta Puts/risk, Instrument Sans + tabular IBM Plex Mono).
- **Wallets**: Solflare first-class, Phantom, Backpack. Mobile-responsive QA required.
- **3 Views**:
  1. **`Trade (/)`**:
     - Market selector with live `$PREDICT` spot $P_0$, time to event, and **Market Resolution Authority & Source Badge** (explicitly disclosing `$PREDICT`'s manual resolver and public data source).
     - Two tabs: **Protected Bet** (default: budget + floor strike → 1-click atomic `$PREDICT` swap + Put buy) and **10x Options** (Calls & Puts).
     - Accurate Risk Disclosure: *"Max loss = upfront premium before exercise. Physical exercise creates a separate position in the underlying YES token."*
     - **Devnet Sandbox Bar** (Devnet only): Reuses `$PREDICT`'s browser burner wallet kit (displaying actual funded balance) + "Simulate Breaking News Shock" button.
     - **Positions Drawer**: Instant Take-Profit (Keeper Buyback) + Honest Exercise Breakdown + Atomic/Physical Exercise.
  2. **`Earn (/earn)`**:
     - 1-Click Direct P2P Underwriting: Covered Call (atomic `$PREDICT` `USDC -> YES` swap + `post_ask`) and Cash-Secured Put (`post_ask`).
     - Displays actual option premiums earned (never fabricated APY) + honest paid-risk disclosure.
  3. **`Proof & Traction (/proof)`**:
     - 4-Check Asset-Specific Collateral Coverage Table with clickable Solscan vault links.
     - Segmented Live Mainnet `$PREDICT` pm-AMM Scorecard (Unique Wallets, Swaps, Volume, 2% Fees).
     - "Why `$PREDICT` pm-AMM?" section + compact BVN vs. Unbounded model visual.

---

## 9. Compliance & Security Gates (Non-Negotiable)

- **Hackathon Window**: All program, SDK, service, and UI code built Dec 1–8. Full git history preserved (no squash/force-push). Disclose all open-source components (`@pm-amm/sdk`, vendored `pm-amm-helpers.ts`, `@jup-ag/lend`, Solana Wallet Adapter) in `README.md`.
- **Zero Secrets**: Scan repo before every push; `.env` strictly gitignored.
- **Zero Self-Wash Volume**: Never inflate Mainnet traction with self-trading. Disclose any small first-trade credits.
- **Upgrade Authority & Unaudited Warning**: Clearly disclose upgrade authority, `$25` Mainnet beta cap, and unaudited beta status in `README.md` and UI footer.