# ProbOption — Master UI/UX & Frontend Engineering Specification

**Document:** `design.md` (Single Source of Truth)  
**Product:** ProbOption (V3.1 Mainnet Beta & Extensible Architecture)  
**Target Stack:** Next.js App Router (`apps/web`), React, TypeScript, Tailwind CSS, Lucide Icons, Solana Wallet Adapter  
**Aesthetic Direction:** Clean Light Editorial FinTech  
**Target Platforms:** Mobile-first responsive web app & in-app wallet browsers (Solflare, Phantom, Backpack), scaling to tablet and desktop.

---

## 1. Product Vision & Core Promise

ProbOption is a Solana-native probability options interface for prediction markets. It replaces crypto-casino aesthetics with a calm, high-trust editorial financial interface built on **radical mathematical honesty**.

> **Core UX Promise:** *"Know your max loss before you tap. Execute 1-click protected bets or leveraged options in a single atomic transaction—with zero margin liquidations, transparent fees, and verifiable on-chain collateral."*

### Non-Negotiable Product Principles
1. **Thumb-First Mobile Execution:** 80% of mobile interactions (tab switching, budget/strike selection, mode toggling, trade execution, positions drawer) must sit within the lower two-thirds of the viewport.
2. **Radical Financial Honesty:** Never hide fees, slippage, or risk behind tooltips. Explicitly surface:
   - The **2% `$PREDICT` USDC-leg fee** on atomic swaps.
   - **Forfeited time value** when choosing physical exercise over early take-profit.
   - **Manual market resolution authority** (e.g., Spark DAO) and data source.
   - The **$25 USDC Mainnet Beta cap** (`max_notional_per_tx`) and unaudited beta status.
   - *"No margin liquidation"* never means *"risk-free."* Users can still lose 100% of their upfront premium or committed collateral.
3. **Source & State Integrity:** A quote, a simulated transaction, a wallet prompt, and a confirmed on-chain position are distinct states and must never be visually conflated. The frontend is a presentation layer; it must never fabricate prices, APYs, volumes, or contract terms.
4. **Progressive Disclosure:** Mobile shows essential decision parameters first (Spot $P_0$, Floor/Strike $K$, Max Loss, Net Payout). Deep Greeks, BVN fair value math, and Solscan vault proofs expand via bottom sheets (mobile) or side panels/tables (desktop).

### Product Vocabulary (Strict Naming Consistency)
- **Product Name:** Always **ProbOption** (never "PredOption").
- **Market Sources:** Always label the underlying source explicitly: `PREDICT · pm-AMM` or `DFlow · Kalshi`.
- **Financial Terms:** Use *Implied probability* (not raw token price alone), *Premium* (bought option cost), *Collateral locked* (writer obligation), *Upfront Premium Earned* (never fabricated APY for P2P underwriting), *Close / Instant Take-Profit* (keeper buyback), and *Exercise* (physical settlement).

---

## 2. Visual Design System & Tokens

Centralise all tokens in `styles/tokens.css` and map them in `tailwind.config.ts`.

### 2.1 Color Palette (Light Editorial FinTech)

| Token (CSS Variable) | Hex | Tailwind Utility | Semantic Usage |
|---|---|---|---|
| `--color-canvas` | `#FAF9F6` | `bg-[#FAF9F6]` | Global warm alabaster page background |
| `--color-surface` | `#FFFFFF` | `bg-white` | Cards, trade tickets, bottom sheets, nav bars |
| `--color-surface-muted` | `#F3F2EE` | `bg-[#F3F2EE]` | Segmented control tracks, input wells, hover states |
| `--color-border` | `#E7E5E0` | `border-[#E7E5E0]` | 1px card dividers, table borders, input outlines |
| `--color-ink` | `#141413` | `text-[#141413]` | Headings, primary numbers, active labels |
| `--color-ink-secondary` | `#57534E` | `text-[#57534E]` | Subtitles, metadata, secondary labels |
| `--color-ink-muted` | `#8A8680` | `text-[#8A8680]` | Placeholders, timestamps, disclaimers |
| `--color-brand` | `#0F766E` | `text-[#0F766E]` / `bg-[#0F766E]` | Primary CTA, Protected Bet floor, Calls, YES, positive PnL, verified proofs |
| `--color-brand-hover` | `#0D5E58` | `hover:bg-[#0D5E58]` | Primary CTA hover/pressed state |
| `--color-brand-soft` | `#F0FDFA` | `bg-[#F0FDFA]` | Protected Bet callouts, verified solvent pills |
| `--color-info` | `#425F9B` | `text-[#425F9B]` | NO outcome contrast, analytical charts, source badges |
| `--color-info-soft` | `#EAF0FA` | `bg-[#EAF0FA]` | Informational surfaces |
| `--color-danger` | `#B91C1C` | `text-[#B91C1C]` / `bg-[#B91C1C]` | Puts, max loss callouts, forfeited time value, pause/error states |
| `--color-danger-soft` | `#FEF2F2` | `bg-[#FEF2F2]` | Risk disclosure boxes, pause/stale alerts |
| `--color-warning` | `#B45309` | `text-[#B45309]` | Devnet Sandbox bar, Mainnet $25 cap badge, expiry caution |
| `--color-warning-soft` | `#FFFBEB` | `bg-[#FFFBEB]` | Devnet Sandbox banner background |

**Semantic Rules:** Never rely on color alone. Always pair colors with explicit text (`YES` / `NO`, `+` / `-`, `SOLVENT`, `DEVNET`).

### 2.2 Typography
- **UI & Headings:** `Instrument Sans` (Weights `500`, `600`, `700`; tight `-0.02em` tracking on display headings).
- **Data & Numbers:** `IBM Plex Mono` (Weights `400`, `500`, `600`).
  - **MANDATORY RULE:** Every price, probability ($P_0$), strike ($K$), USDC amount, PnL, countdown timer, and wallet address **MUST** use `font-mono tabular-nums` to prevent horizontal jitter during live updates.

| Scale | Font | Size / Line-Height | Usage |
|---|---|---|---|
| `Display` | Instrument Sans Bold | `24px / 30px` (Mobile), `28px / 34px` (Desktop) | Page titles, hero payout figures |
| `Title` | Instrument Sans SemiBold | `18px / 24px` | Card headers, market question title |
| `Body` | Instrument Sans Medium | `14px / 20px` | Standard UI text, button labels |
| `Caption` | Instrument Sans Medium | `12px / 16px` | Badges, risk disclosures, footer metadata |
| `Data-LG` | IBM Plex Mono SemiBold | `20px / 26px` | Live Spot $P_0$, primary input amount |
| `Data-MD` | IBM Plex Mono Medium | `14px / 20px` | Strike pills, table cells, fee breakdowns |
| `Data-SM` | IBM Plex Mono Regular | `12px / 16px` | Timestamps, truncated pubkeys, basis points |

### 2.3 Spacing, Radii, Elevation & Motion
- **Grid & Gutters:** `4px` base unit. Page gutters: `16px` (`p-4`) mobile, `24px` (`p-6`) tablet, `32px` (`p-8`) desktop. Max content width: `1280px` (`max-w-7xl`).
- **Radii:** Cards `rounded-2xl` (`16px`), Inputs & CTAs `rounded-xl` (`12px`), Pills/Badges `rounded-full`.
- **Elevation:** Flat by default with `1px` `#E7E5E0` borders. Use `shadow-sm` only for floating bottom sheets, popovers, and sticky action bars.
- **Touch Targets:** Minimum `44px × 44px` for all interactive controls; `52px` (`h-[52px]`) for primary mobile execution CTAs.
- **Iconography:** Lucide outline icons (`18–20px` standard, `22–24px` nav).
- **Motion:** Purposeful `120–220ms` transitions. No flashing numbers, no confetti, no casino animations. Respect `prefers-reduced-motion`.

---

## 3. Responsive Architecture & Navigation Shell

### 3.1 Breakpoints & Layout Patterns

| Tier | Breakpoint | Layout Pattern | Navigation Shell |
|---|---|---|---|
| **Mobile (Default)** | `< 768px` (test down to `360px`) | Single-column vertical stack; full-bleed `90dvh` bottom sheets for selectors & drawers | Fixed **Top Bar** (`56px`) + Fixed **Bottom Tab Bar** (`64px` + `env(safe-area-inset-bottom)`) |
| **Tablet** | `768px – 1023px` | Centered single-column (`max-w-2xl`) or 2-column split for Earn & Proof | Fixed **Top Header** (`64px`) with inline nav (Bottom Tab Bar hidden) |
| **Desktop** | `>= 1024px` (constrain at `1440px`) | Asymmetric 12-col workspace (`7/5` split on Trade: Analysis Left, Sticky Ticket Right) | Fixed **Top Header** (`64px`) with inline nav, positions trigger, network pill, wallet button |

### 3.2 Navigation Destinations
Keep navigation focused on high-intent actions rather than dashboard bloat:
1. **Trade (`/`)** — Default hero workspace. Includes the Market Selector Sheet/Dropdown (and optional `/markets` route) to switch between supported markets.
2. **Earn (`/earn`)** — 1-Click P2P Underwriting (Covered Calls & Cash-Secured Puts) + capability-gated Collateral/Yield Vaults.
3. **Proof (`/proof`)** — 4-Check Asset-Specific Collateral Proof, Segmented Mainnet Scorecard, and BVN Model visual.
4. **Positions (Contextual Trigger)** — Opens the **Positions & Activity Drawer** (Bottom Sheet on mobile, Slide-over Drawer / Inline Panel on desktop) with a live badge count of open positions/asks.

### 3.3 Persistent System Banners (Rendered Beneath Top Bar)
1. **Devnet Sandbox Bar** *(Devnet ONLY — strictly hidden on Mainnet)*:
   - Background `#FFFBEB` (`border-b border-[#B45309]/20`).
   - Left: Burner Wallet balance (`100.00 devUSDC`) + 1-tap `Fund` / `Reset`.
   - Right: Terracotta outline button `Simulate Breaking News Shock` (moves spot $0.50 \rightarrow 0.88$ or $0.12$).
   - Micro-label: *"Sandbox mode · Excluded from Mainnet traction."*
2. **Non-Blocking Pause Banner** *(When `capabilities.isPaused === true`)*:
   - Background `#FEF2F2`: *"New entries are temporarily paused. Your exits, exercises, and ask cancellations remain 100% live."*
3. **Stale Quote / RPC Indicator**:
   - Inline pill when `marketState()` is $> 15\text{s}$ old or RPC disconnects: *"Refreshing live quote..."* (disables Execute CTA until fresh).

---

## 4. Screen Specifications

### 4.1 View 1: Trade (`/`) — Hero Execution Workspace

**Desktop (12-col):** Left (7 cols): Market Header + Resolution Badge + Interactive Payoff/Probability Chart + Inline Open Positions. Right (5 cols): Sticky Order Ticket + Risk Disclosure + Execute CTA.  
**Mobile:** Vertical stack: Market Selector Card $\rightarrow$ Mode Switcher $\rightarrow$ Order Ticket $\rightarrow$ Payoff & Risk Box $\rightarrow$ Sticky Execute CTA.

#### A. Market Header & Resolution Badge
- Tappable event question title (opens **Market Selector Bottom Sheet** on mobile / Dropdown on desktop, showing search, category filters, source badges `PREDICT · pm-AMM` or `DFlow · Kalshi`, and YES/NO implied probabilities).
- **Live Telemetry Row (`font-mono tabular-nums`):**
  - Spot YES ($P_0$) and Spot NO ($1 - P_0$), clearly labelled.
  - Option Expiry countdown (strictly `< event_expiry_ts`).
- **Resolution Authority Badge (Mandatory):** Expandable pill showing resolver & source (e.g., `Manual Resolver: Spark DAO · Source: Pyth/Coingecko`).

#### B. Trade Mode Switcher (Segmented Control)
Inside a `#F3F2EE` track:
1. **`Protected Bet`** *(Default)* — Badge: `Guaranteed Floor`
2. **`10x Options`** — Badge: `Calls & Puts`

#### C. Tab 1: Protected Bet (1-Click Atomic Swap + Put)
- **Inputs:**
  - **Budget (USDC)** (`inputMode="decimal"`) with quick-fill chips (`$5`, `$10`, `$25 Max`). Enforces `capabilities.maxNotionalUsdc` ($25 Mainnet beta cap) with inline validation.
  - **Floor Strike ($K$):** Horizontal scrollable pill selector (e.g., `40¢ Floor`, `50¢ Floor`, `60¢ Floor`).
- **Outcome Preview Box (`#F0FDFA` border `#0F766E`/20):**
  - **Guaranteed Floor:** `Min value $X.XX` (even if YES crashes to 0¢ before expiry).
  - **Max Loss:** `$Y.YY` (known upfront, zero margin liquidation).
  - **Upside if YES = $1.00:** `$Z.ZZ (+XX%)`.
  - **Atomic Route:** `1 tx · $PREDICT Swap (2% fee) + Put Option`.

#### D. Tab 2: 10x Options (Calls & Puts)
- **Side Toggle:** `Buy Call (YES Up)` (Emerald) | `Buy Put (YES Down)` (Terracotta).
- **Strike ($K$) & Expiry:** Horizontal strike pills showing live BVN-quoted ask price (e.g., `50¢ Call · 14.2¢`).
- **Contract Quantity:** Numeric input (`inputMode="decimal"`) + USDC cost preview (capped at Mainnet beta limit).
- **2×2 Metrics Grid:** `Upfront Cost (Max Loss)` | `Breakeven` | `Max Payout ($1 - K or K)` | `Leverage`.

#### E. Mandatory Risk Disclosure (Directly Above Execute CTA)
> *"No margin liquidation. Max loss = upfront premium before exercise. Physical exercise creates a separate position in the underlying YES token."*

---

### 4.2 Positions Drawer, Honest Exercise & Activity

Accessible from the Mobile Bottom Tab Bar (`Positions`), Desktop Header, or inline below the Trade chart. Contains two tabs: **Open Positions** and **Activity**.

#### Open Position Card
- Market title, Strategy badge (`PROTECTED BET`, `CALL 50¢`, `PUT 50¢`), Expiry, Qty, Entry Cost, Live BVN Value, Unrealized PnL (`+`/`-` with color + sign).
- **Action Buttons (Gated by Authoritative On-Chain Eligibility):**
  1. **`Instant Take-Profit`** *(Primary Emerald)*: Co-signed Keeper Buyback (`VaultBid`). Preserves remaining time value; displays exact net USDC payout and quote freshness.
  2. **`Exercise`** *(Secondary Outline)*: Opens the **Honest Exercise Breakdown Drawer**.

#### Honest Exercise Breakdown Drawer (Bottom Sheet / Modal)
Explicitly compares Early Take-Profit vs. Physical Exercise so users never accidentally burn time value:
- Acquisition Cost
- Current BVN Fair Value
- Intrinsic Value
- **Forfeited Time Value** *(Highlighted in Terracotta `#B91C1C` if $> 0$)*
- **`$PREDICT` 2% USDC-Leg Fee & Slippage** (if Atomic Swap is toggled on)
- **Net Proceeds (USDC)**
- **Mode Toggle:** `Atomic Exercise to USDC` (default, bundles swap) vs. `Standalone Physical Exercise` (receive/deliver raw YES tokens).

#### Activity Tab
- Vertical timeline of confirmed/failed transactions (Position opened, Take-profit closed, Exercised, Ask posted/cancelled, Settled) with filters (`All`, `Trading`, `Underwriting`), timestamps, amounts, and direct `Solscan ↗` links for the active cluster.

---

### 4.3 View 2: Earn (`/earn`) — P2P Underwriting & Collateral

**Mobile:** Single-column stack. **Tablet/Desktop:** 2-column split (Underwriting Ticket Left, Active Asks & Writer Slots Right).

#### A. 1-Click Direct P2P Underwriting Ticket
- **Strategy Toggle:**
  - **Covered Call:** Atomic `$PREDICT` `USDC -> YES` swap + `post_ask(Call)` in 1 v0 transaction.
  - **Cash-Secured Put:** Direct `post_ask(Put)` locking USDC collateral.
- **Inputs:** Market selector, Strike ($K$), Contracts/Collateral (respecting beta caps), Ask Price per unit (pre-filled with live BVN fair value + spread).
- **Honest Yield Display (NO Fabricated APY):**
  - Label: **`Upfront Premium Earned`** (`+$X.XX USDC`, paid immediately on fill).
  - **Paid-Risk Disclosure:** *"You are paid upfront to take directional/assignment risk. If assigned, your collateral settles physically at strike $K$."*

#### B. Active Asks & Writer Slots
- **Unfilled Asks:** Shows `Remaining Qty`, `Locked Collateral`, and an unpausable **`Cancel Ask`** button.
- **Assigned / Expired Writer Slots:** Shows `Unassigned` vs. `Assigned` contracts and an unpausable **`Settle & Claim`** button (`settle_writer`).

#### C. Capability-Gated Vault & Yield Modes (Phase 3 / Extensible)
Only render when `capabilities.canUseYield === true` (never show mock lending on Devnet):
- **4-Bucket Balance Breakdown:** `Available` (idle), `Locked` (backing open written positions), `Earning` (deployed in Jupiter Lend Earn), and `Pending Withdrawal` (`WithdrawRequest` status without invented ETAs).
- **Collateral Mode Selector:** `Plain USDC` vs. `Jupiter Lend Earn` (with variable APY, measurement period, and third-party risk disclosure).

---

### 4.4 View 3: Proof & Traction (`/proof`)

Designed to be scannable in 15 seconds on mobile or desktop.

#### 1. 4-Check Asset-Specific Collateral Proof (Hero Section)
**NEVER** display a single vague USD ratio. Render 4 distinct on-chain checks with `SOLVENT` pills, exact `font-mono` balances, and clickable `Solscan ↗` vault links:
1. **Covered Calls:** `Locked YES >= Outstanding Calls`
2. **Cash-Secured Puts:** `Locked USDC >= Outstanding Puts × K`
3. **Assigned Call Proceeds:** `Settlement USDC >= Assigned Calls × K`
4. **Assigned Put Proceeds:** `Settlement YES >= Assigned Puts`

#### 2. Segmented Live Mainnet `$PREDICT` Scorecard
- Segment Tabs: **`External Organic`** (Default) | **`Incentivized`** | **`Team / Test`**.
- **Strict Exclusion Notice:** *"Devnet sandbox & shock trades are strictly excluded from all Mainnet metrics."*
- **4 KPI Cards** (`2×2` Mobile, `4-col` Desktop): `Unique Mainnet Wallets`, `Real $PREDICT Swaps`, `pm-AMM Volume (USDC)`, `2% pm-AMM Fees Generated`.

#### 3. "Why `$PREDICT` pm-AMM?" & BVN Model Visual
- Compact editorial card explaining shared Gaussian score DNA ($P_t = \Phi(Z_t / (\sigma\sqrt{T-t}))$) and bounded-outcome superhedging ceilings ($C \le P_0(1-K)$, $P \le K(1-P_0)$).
- **Compact SVG Chart:** Side-by-side curve comparing **BVN Bounded Price** (respecting `[0, 1]` ceiling) vs. **Unbounded Black-Scholes** (violating probability bounds).

---

## 5. Data Integrity, State Machines & Wallet UX

### 5.1 Wallet Connection (Solflare First-Class)
- **Wallet Modal / Bottom Sheet:** List **Solflare** first with a `Recommended` badge, followed by **Phantom** and **Backpack**.
- **Devnet Burner Wallet:** On Devnet only, provide a 1-tap **`Use Browser Burner Wallet`** option clearly labelled as a sandbox wallet. Never silently create or switch wallets.
- **Network Safety:** Persistently display `Mainnet · $25 Cap` or `Devnet Sandbox`. On network change, immediately invalidate all active quotes and refresh balances/capabilities. Block execution if wallet cluster mismatches app cluster.

### 5.2 Deterministic Quote & Transaction Lifecycle
Every executable action must follow this strict state machine:

```text
idle → requesting_quote → quote_ready → simulating → awaiting_signature → confirming → finalized
```

- **Failure States:** `quote_error`, `quote_expired` (>15s stale), `simulation_failed`, `wallet_rejected`, `tx_failed`, `confirmation_timeout`.
- **Rules:**
  - Disable confirmation if the quote is stale or expired; require a fresh quote before signing.
  - Never show a success state just because a wallet prompt opened.
  - On `confirmation_timeout`, provide a direct `Check on Solscan ↗` link rather than assuming failure.
  - Preserve non-sensitive form inputs on error for easy retry.
  - Use a deterministic button + toast flow (`Buy Protected Bet · $10.00` $\rightarrow$ `Simulating CU & Slippage...` $\rightarrow$ `Confirm in Solflare...` $\rightarrow$ `Confirming on Solana...` $\rightarrow$ Finalized Receipt Toast with `Solscan ↗`).

### 5.3 Global Footer (Compliance & Disclosures)
Compact, low-contrast footer on all views (padded above mobile bottom tab bar):
> *"ProbOption V3.1 Beta · Unaudited smart contracts · $25 max notional per transaction on Mainnet · Upgrade authority active during beta."*  
> Links: `GitHub` · `Security & OSS Disclosures` · `Solscan Program`

---

## 6. Frontend Engineering & Architecture Blueprint

### 6.1 Directory Structure (`apps/web/`)
```text
apps/web/
├── app/
│   ├── layout.tsx               # AppShell, WalletProvider, CapabilityProvider, Fonts
│   ├── page.tsx                 # View 1: Trade (Protected Bet & 10x Options)
│   ├── earn/page.tsx            # View 2: P2P Underwriting & Collateral
│   └── proof/page.tsx           # View 3: 4-Check Solvency & Mainnet Scorecard
├── components/
│   ├── shell/                   # AppShell, TopHeader, MobileBottomNav, SystemBanners, Footer
│   ├── trade/                   # MarketSelectorSheet, ModeSwitcher, ProtectedBetTicket, OptionsTicket, PayoffChart, RiskDisclosure
│   ├── positions/               # PositionsDrawer, PositionCard, HonestExerciseDrawer, ActivityList
│   ├── earn/                    # UnderwritingTicket, ActiveAsksList, WriterSlotsList, VaultBreakdown
│   ├── proof/                   # SolvencyProofGrid, MainnetScorecard, BvnComparisonChart
│   └── ui/                      # Button, BottomSheet, Dialog, SegmentedControl, NumericInput, Badge, Skeleton, Toast
├── features/
│   ├── capabilities/            # AppCapabilities hook & network config
│   ├── wallet/                  # Solflare-first adapter + Devnet burner kit
│   ├── markets/                 # Market adapters (PREDICT pm-AMM, DFlow/Kalshi)
│   ├── quotes/                  # Authoritative BVN quote fetcher + 15s staleness tracker
│   └── transactions/            # Atomic v0 tx builder, CU simulation, Helius staked send
├── lib/
│   ├── format.ts                # Tabular currency, probability %, pubkey truncation
│   └── constants.ts             # Caps, fees, explorer URLs
└── styles/
    └── tokens.css               # CSS variables mapped to Tailwind
```

### 6.2 Network-Aware Capability Contract
The UI must be driven by a typed capability object rather than hard-coded conditionals:

```ts
export type AppCapabilities = {
  network: "devnet" | "mainnet";
  isPaused: boolean;
  isDevnetSandbox: boolean;
  maxNotionalUsdc: number | null; // e.g., 25 on Mainnet Beta, null if uncapped
  supportedMarketSources: Array<"predict-pm-amm" | "dflow-kalshi">;
  supportedStrategies: Array<"protected-bet" | "buy-call" | "buy-put" | "covered-call" | "cash-secured-put">;
  canUseYield: boolean; // true only when Jupiter Lend Earn is live on the active cluster
};
```

---

## 7. Phased Build Order & QA Checklist

### Phased Build Order
1. **Phase 1 (Core Trade Loop):** `AppShell` (mobile-first), `tokens.css` + fonts, Solflare-first wallet + Devnet Sandbox Bar, `Trade (/)` with Market Selector, Protected Bet & 10x Options tickets, authoritative quote lifecycle, and atomic v0 transaction flow.
2. **Phase 2 (Positions & Honest Exits):** `PositionsDrawer`, `Instant Take-Profit` (keeper buyback), `HonestExerciseDrawer` (forfeited time value + 2% fee breakdown), and `ActivityList` with Solscan links.
3. **Phase 3 (Earn & Proof):** `Earn (/earn)` P2P Underwriting + unpausable Cancel/Settle actions, `Proof (/proof)` 4-Check Solvency Grid, Segmented Mainnet Scorecard, and BVN SVG chart.
4. **Phase 4 (Extensibility):** Capability-gated `DFlow · Kalshi` market adapter and `Jupiter Lend Earn` vault breakdown.

### Pre-Release QA Checklist
- [ ] **Viewport Height:** Use `100dvh` (never `100vh`) for sheets/modals to prevent iOS Safari & Solflare in-app browser clipping.
- [ ] **Safe Areas:** Apply `pb-[env(safe-area-inset-bottom)]` to Bottom Tab Bar and Bottom Sheets.
- [ ] **Numeric Keypads:** Use `inputMode="decimal"` on all USDC and quantity inputs.
- [ ] **Zero Horizontal Overflow:** Visually verify at `360px`, `390px`, `768px`, `1024px`, and `1440px`.
- [ ] **Tabular Alignment:** Every live-updating number uses `font-mono tabular-nums`.
- [ ] **WCAG 2.2 AA:** `#0F766E`, `#B91C1C`, and `#57534E` meet $\ge 4.5:1$ contrast; all inputs have persistent labels; color is never the sole indicator.
- [ ] **Data & State Integrity:** Zero fabricated numbers; stale quotes ($>15\text{s}$) block execution; Devnet Sandbox is strictly hidden on Mainnet; Pause banner blocks new entries while keeping exits/exercises/cancellations live.