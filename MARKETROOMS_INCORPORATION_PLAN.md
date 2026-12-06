# MarketRooms × ProbOption — Critical Evaluation & Build-Ready Incorporation Plan

> **Hackathon Cutoff:** Tuesday, December 8, 2026 at 4:00 PM ET (~48 hours remaining)
> **Governing Rule:** Protect ProbOption's flagship derivatives identity (Protected Bets, BVN Options, Zero-ADL Event Perps) while incorporating MarketRooms as the **community distribution & on-chain conviction layer** that closes our #1 Spark `$PREDICT` pm-AMM bounty gap.

---

## 1. Locked Architectural Decisions

All nine design-tree decisions were aligned and locked prior to implementation:

| # | Decision Branch | Locked Choice |
|---|---|---|
| **1** | **Product Positioning** | Add **Market Rooms** as an integrated distribution & conviction layer (`/rooms` hub + inline room panel on every market), preserving ProbOption's derivatives core as primary brand & execution engine. |
| **2** | **In-Room Trade Execution** | Add **Direct Spot YES/NO** (`$PREDICT` pm-AMM) quick-trade inside rooms **plus** 1-click upgrade toggles to **Protected Bet**, **10x Options**, and **Event Perps** in the same ticket. |
| **3** | **Persistence & Hosting** | **Managed Serverless Postgres** (Supabase or Neon) connected directly to Vercel Next.js API routes (`apps/web/src/app/api/**`) — zero extra backend server to babysit. |
| **4** | **Auth, Identity & Governance** | Public read-only access + 1-click gasless **Sign-In With Solana (SIWS)** Ed25519 nonce signature (real wallets + Devnet Practice Wallet explicitly badged `Sandbox`), curated flagship rooms + auto-room per live market, rate-limiting, reporting, and moderator hide/lock. |
| **5** | **Reputation & Leaderboard** | Live on-chain **"Skin in the Game" badges** on every post + **Dual-Tab Leaderboard (`v1.0`)**: **Realized P&L** (min 2 RPC-verified trades, open exposure shown separately) AND **Active Conviction** (open exposure + confirmed trade count, labeled as participation), strictly separating Mainnet vs. Testnet Sandbox. |
| **6** | **AI Room Analyst (§12)** | **Gated P2** (ship only after P0 + P1 + Mainnet are green): server-side LLM synthesis strictly grounded in room post IDs, cited URLs, and live `$PREDICT` odds, cached in Postgres with automatic deterministic Bull/Bear + capital-split fallback if no LLM key is configured. |
| **7** | **Telegram & Sharing (§19)** | Shareable room & verified-trade deep-links (`/rooms/[slug]?market=...&ref=...`) with **dynamic OpenGraph preview cards** + lightweight Telegram Bot / Mini App entry (`startapp=<slug>`, viewport adaptation, graceful browser/wallet deep-link handoff avoiding iOS WebView signing traps). |
| **8** | **Desktop & Mobile Navigation** | Desktop [`TopHeader.tsx`](./apps/web/src/components/shell/TopHeader.tsx): `Trade · Perps · Earn · Rooms · Reserves`. Mobile [`MobileBottomNav.tsx`](./apps/web/src/components/shell/MobileBottomNav.tsx): keep 4-slot pill as `(Trade · Perps · Markets · Earn)` and place **`Rooms`** in the detached `+1` pill (moving `Reserves` to a compact mobile header shield icon + existing footer link). |
| **9** | **Mainnet & Community Sequencing** | Sequence **Mainnet Beta deployment** (`$25` cap via [`deploy_mainnet.sh`](./scripts/deploy_mainnet.sh) & [`seed_mainnet.ts`](./scripts/seed_mainnet.ts)) alongside Rooms P0 to launch 4 curated flagship rooms (Crypto, Macro, Tech, Sports) on live Mainnet `$PREDICT` markets and attract real external wallet trades, while keeping the 30-second Devnet Practice Wallet loop live for judges. |

---

## 2. Critical Evaluation of MarketRooms

### 2.1 Why Incorporating MarketRooms Strategically Wins Both Tracks

Evaluating the MarketRooms concept brief against [README.md](./README.md), the live codebase, and the Solana Foundation + Spark `$PREDICT` judging rubrics surfaces a clear asymmetric win:

1. **Closes ProbOption's #1 Spark `$PREDICT` Bounty Gap (Distribution & Volume):**
   - Spark explicitly warns builders that *"the math is solved; distribution is the hard part"* and weights **real on-chain traction** (unique wallets, confirmed swaps, volume, and 2% fees routed through `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) above slide decks.
   - ProbOption already has audited-grade smart contracts ([`programs/prob_option`](./programs/prob_option/src/lib.rs), [`programs/prob_perps`](./programs/prob_perps/src/lib.rs)) and closed-form BVN math ([`packages/math`](./packages/math/src/pricing.ts)), **but** today it is a solo derivatives terminal with no social loop, no Spot YES/NO on-ramp, and no shareable event rooms.
   - Adding Spot YES/NO inside Market Rooms lets casual community members trade **any of the 756+ live `$PREDICT` markets** immediately (driving direct pm-AMM swaps & fees) and upgrade in 1 click into Protected Bets, Options, or Event Perps.
2. **Hits the Solana Foundation Main Track Usability Bar:**
   - Foundation judges evaluate against one governing question (*"Could this be a real app that people will actually use?"* — Stocklana precedent).
   - Combining **event debate + verifiable on-chain conviction badges + downside-protected / leveraged execution** is dramatically stronger than either a solo quant terminal or a generic chat-with-a-swap-button.
3. **Massive Existing Codebase Leverage:**
   - [`PmAmmWrapper.buildSwapIxs`](./packages/sdk/src/pm-amm.ts) and [`quoteSwap`](./packages/sdk/src/pm-amm-helpers.ts) **already support all 6 swap directions** (`usdcToYes`, `usdcToNo`, `yesToUsdc`, `noToUsdc`, `yesToNo`, `noToYes`) with mandatory dual-ATA creation (`user_yes` + `user_no`).
   - [`inferResolutionMetadata`](./packages/sdk/src/pm-amm.ts) already extracts truthful manual-resolver disclosures and reference data sources for every discovered `$PREDICT` market.
   - [`seed_mainnet.ts`](./scripts/seed_mainnet.ts) already defines 4 fast-settling 48h–72h Mainnet markets across **Crypto, Macro, Tech, and Sports** — mapping 1:1 to our 4 flagship rooms.

### 2.2 Adopt / Adapt / Reject Matrix

| Decision | MarketRooms Concept | Rationale for ProbOption |
|---|---|---|
| **ADOPT** | Structured posts (`Bull`, `Bear`, `Evidence`, `Question`, `Update`), official resolution terms on market cards, wallet-signed `WalletLink`, server-side RPC tx confirmation, transparent scoring version, non-custodial invariant, shareable room links. | High trust, directly matches judging rubric, low ambiguity, clean Postgres schema. |
| **ADAPT** | Generic YES/NO chat rooms → **ProbOption Conviction Rooms** with live **Skin-in-the-Game badges** (Spot YES/NO, Protected Bet, Call/Put, Perp), 1-click Spot → Protected Bet/Option/Perp upgrade, curated flagship + auto-attached market rooms, and Dual-Tab Leaderboard (`Realized P&L` + `Active Conviction`). | Eliminates the "just another chat app" critique, prevents empty ghost rooms, and ensures the leaderboard is meaningful during a 48h window when most markets haven't resolved yet. |
| **REJECT** | Demoting ProbOption's derivatives core; building email/password auth; allowing open unmoderated room creation in MVP; computing unverified client-side P&L; building automated copy-trading, pooled funds, or full in-Telegram-WebView wallet signing; shipping `localStorage` social mocks. | Avoids Franken-app identity dilution, spam/empty rooms, broken iOS WebView wallet prompts, and security/integrity failures that destroy judge confidence. |

### 2.3 Hackathon Rubric Alignment Check

| Judging Criterion | ProbOption Alone (Today) | ProbOption + MarketRooms (Target) |
|---|---|---|
| **Real User & Problem (Main Track)** | Strong for derivatives traders (gap risk & locked capital), narrow for casual prediction-market communities. | Captures **both** everyday event communities (debate → Spot YES/NO → Protected Bet floor) and active traders (10x Options, Zero-ADL Perps, verifiable reputation). |
| **Working End-to-End Demo (Main Track)** | 30-second Devnet Practice Wallet trade + shock + exercise flow works cleanly. | Same 30-second loop now spans **Room Debate → Live Skin-in-the-Game Trade (Spot or Protected Bet) → Solscan Proof → Verified Room Feed & Leaderboard Update**. |
| **Why Solana 1.0? (Main Track)** | 150ms Alpenglow atomic multi-ix bundles (`UsdcToYes` + `buy_option(Put)`), zero-copy Anchor accounts, low-rent per-series PDAs. | Adds consumer-grade sub-second social-to-execution feedback: confirmed on-chain trades appear in room feeds and post badges in <1s with negligible fees. |
| **Execution Quality (Main Track)** | Polished Charcoal/Sand/Electric Blue UI, 0 compiler warnings, 13/13 math + 10/10 Anchor + fuzzer proofs. | Preserves existing zero-warning contracts untouched; adds strictly typed Serverless Postgres + zero-trust RPC trade verification + responsive mobile `4+1` nav. |
| **Central `$PREDICT` Use & Traction (Spark Bounty)** | Drives pm-AMM swaps on Protected Bets, Covered Calls, Atomic Exercise, and Perp Delta-Hedge. | Adds **frictionless Spot YES/NO swaps across all 756+ `$PREDICT` markets** inside shareable community rooms — multiplying organic wallets, trades, volume, and 2% fees. |

---

## 3. Target System Architecture

### 3.1 High-Level Architecture

Zero modifications are required to [`programs/prob_option`](./programs/prob_option) or [`programs/prob_perps`](./programs/prob_perps). Both Anchor programs remain locked and zero-warning. All MarketRooms capabilities live in [`apps/web`](./apps/web) backed by Managed Serverless Postgres and Helius/OrbitFlare RPC.

```mermaid
flowchart TD
    subgraph Client["Next.js 16 Client (apps/web + Telegram WebApp Viewport)"]
        UI["Rooms Hub (/rooms), Room Detail (/rooms/[slug]), Inline Market Panel, Trader Profile (/traders/[wallet])"]
        Ticket["Unified 4-Mode Room Ticket: Spot YES/NO | Protected Bet | 10x Options | Event Perps"]
        Wallet["Wallet Adapter (Solflare / Phantom / Backpack) + Devnet Practice Wallet (burner.ts)"]
    end

    subgraph VercelAPI["Vercel Serverless API Routes (apps/web/src/app/api)"]
        AuthAPI["SIWS Auth (/api/auth/nonce, /verify, /me, /profile)"]
        RoomsAPI["Rooms, Posts & Moderation (/api/rooms/**)"]
        VerifyAPI["Zero-Trust Trade Verifier & Indexer (/api/trades/verify, /api/profiles/[wallet])"]
        OGAPI["Dynamic OG Cards & Telegram Entry (/api/og/room/[slug], /api/telegram/webhook)"]
        DigestAPI["Gated P2 AI Room Digest (/api/rooms/[slug]/digest)"]
        RpcProxy["Existing RPC Failover Proxy (/api/rpc)"]
    end

    subgraph Data["Persistence & External Services"]
        PG["Managed Serverless Postgres (Neon / Supabase)"]
        RPC["Helius (Primary Staked) + OrbitFlare (Failover) Solana RPC"]
        LLM["Server-Side LLM (Optional P2) + Deterministic Fallback"]
    end

    subgraph Solana["Solana On-Chain Programs (Mainnet Beta & Devnet)"]
        Predict["Spark $PREDICT pm-AMM (GV1FMG...N16y)"]
        ProbOpt["ProbOption Core (prob_option)"]
        ProbPerps["ProbPerps Companion (prob_perps)"]
    end

    UI --> AuthAPI
    UI --> RoomsAPI
    UI --> VerifyAPI
    UI --> DigestAPI
    Ticket --> Wallet
    Wallet --> RpcProxy
    RpcProxy --> RPC
    RPC --> Predict
    RPC --> ProbOpt
    RPC --> ProbPerps

    AuthAPI --> PG
    RoomsAPI --> PG
    RoomsAPI --> RPC
    VerifyAPI --> RPC
    VerifyAPI --> PG
    OGAPI --> PG
    OGAPI --> RPC
    DigestAPI --> PG
    DigestAPI --> LLM
```

### 3.2 Zero-Trust Social-to-Execution Loop

**Critical Integrity Invariant:** The client **never** submits trade amounts, prices, or P&L to the database. The client sends **only** `{ signature, cluster, roomId?, marketPda? }` after confirmation; the server fetches the confirmed transaction directly from Helius/OrbitFlare RPC, verifies program IDs, signer, and exact SPL token balance deltas, and writes the canonical `verified_trades` row.

```mermaid
sequenceDiagram
    participant User as "User Browser + Wallet"
    participant API as "Vercel API (/api/auth, /api/rooms, /api/trades/verify)"
    participant RPC as "Helius / OrbitFlare Solana RPC"
    participant Chain as "$PREDICT / prob_option / prob_perps"
    participant PG as "Serverless Postgres"

    User->>API: "1. POST /api/auth/nonce { walletPubkey, cluster }"
    API->>PG: "Store single-use 5m nonce"
    API-->>User: "Return canonical SIWS challenge message"
    User->>User: "Sign gasless Ed25519 message (Adapter or Sandbox Keypair)"
    User->>API: "2. POST /api/auth/verify { wallet, nonce, signature, isSandbox }"
    API->>PG: "Consume nonce + upsert users row"
    API-->>User: "Set HTTP-only HMAC session cookie"

    User->>Chain: "3. Sign & send Spot YES/NO or Protected Bet / Option / Perp tx"
    Chain-->>User: "Confirmed signature on Solana (~150ms finality)"
    User->>API: "4. POST /api/trades/verify { signature, cluster, roomId }"
    API->>RPC: "getParsedTransaction(signature, { commitment: 'confirmed' })"
    RPC-->>API: "Canonical tx meta (err===null, signers, pre/postTokenBalances)"
    API->>PG: "Idempotent INSERT verified_trades + recompute leaderboard"
    API-->>User: "Return verified receipt + updated Skin-in-the-Game badge"
```

### 3.3 Exact Codebase Reuse Map

| Existing Module | File Reference | How MarketRooms Reuses It |
|---|---|---|
| **`$PREDICT` Swap Builder** | [`packages/sdk/src/pm-amm.ts`](./packages/sdk/src/pm-amm.ts) | `sdk.pmAmm.buildSwapIxs({ signer, marketPda, direction: "usdcToYes" \| "usdcToNo" \| "yesToUsdc" \| "noToUsdc", amountInRaw, slippageBps })` powers Direct Spot YES/NO inside rooms with Dual-ATA safety. |
| **Live Curve Quoter** | [`packages/sdk/src/pm-amm-helpers.ts`](./packages/sdk/src/pm-amm-helpers.ts) | `marketState()` + `quoteSwap()` + `minOutput()` give exact 2%-fee quotes with 15s freshness gating. |
| **Resolution Disclosure** | [`packages/sdk/src/pm-amm.ts`](./packages/sdk/src/pm-amm.ts) | `inferResolutionMetadata()` populates official resolution authority, reference source, and disclosure banner on every room market card. |
| **Client Wallet & Tx Runner** | [`apps/web/src/features/capabilities/AppContext.tsx`](./apps/web/src/features/capabilities/AppContext.tsx) | `executeInstructionsDirect()` signs & confirms v0 transactions, then triggers fire-and-verify call to `POST /api/trades/verify` with active `roomId` when trading inside a room. |
| **Practice Wallet (30s Demo)** | [`apps/web/src/features/wallet/burner.ts`](./apps/web/src/features/wallet/burner.ts) | Real Ed25519 `Keypair` signs the exact same SIWS nonce payload on Devnet, tagged `is_sandbox = true` and strictly isolated from Mainnet leaderboards. |
| **Server RPC & Program IDs** | [`apps/web/src/lib/server-signer.ts`](./apps/web/src/lib/server-signer.ts) | `getServerConnection(network)` + `getServerProgramIds(network)` power zero-trust server-side transaction verification and batched Skin-in-the-Game balance lookups. |
| **Existing Trade Tickets** | [`ProtectedBetTicket.tsx`](./apps/web/src/components/trade/ProtectedBetTicket.tsx), [`OptionsTicket.tsx`](./apps/web/src/components/trade/OptionsTicket.tsx), [`PerpOrderTicket.tsx`](./apps/web/src/components/perps/PerpOrderTicket.tsx) | Reused directly as tabs inside the Unified Room Trade Ticket with an optional `roomId` attribution prop. |

---

## 4. Managed Serverless Postgres Schema (Production DDL)

Recommended provider: **Neon** (native Vercel Marketplace integration, HTTP serverless driver `@neondatabase/serverless` with zero connection-pool exhaustion) or **Supabase Postgres** (Transaction Pooler URL + `postgres`/`pg`).

```mermaid
erDiagram
    users ||--o{ siws_nonces : "requests"
    users ||--o{ room_members : "joins"
    users ||--o{ posts : "authors"
    users ||--o{ post_reports : "submits"
    users ||--o{ verified_trades : "executes"
    rooms ||--o{ room_markets : "pins"
    rooms ||--o{ room_members : "contains"
    rooms ||--o{ posts : "hosts"
    rooms ||--o{ verified_trades : "attributes"
    rooms ||--o{ leaderboard_snapshots : "ranks"
    rooms ||--o{ ai_room_digests : "summarizes"
    posts ||--o{ posts : "replies_to"
    posts ||--o{ post_reports : "flagged_by"
```

### Complete Initial Migration (`apps/web/db/001_market_rooms.sql`)

```sql
-- 1. Wallet-anchored user profiles (wallet_pubkey proven via SIWS signature)
CREATE TABLE IF NOT EXISTS users (
  wallet_pubkey   TEXT PRIMARY KEY,
  handle          TEXT UNIQUE,
  bio             TEXT,
  is_sandbox      BOOLEAN NOT NULL DEFAULT FALSE,
  global_role     TEXT NOT NULL DEFAULT 'user' CHECK (global_role IN ('user', 'moderator', 'admin')),
  verified_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT handle_format CHECK (handle IS NULL OR handle ~ '^[a-zA-Z0-9_]{3,24}$')
);

-- 2. Single-use SIWS authentication nonces (5-minute TTL, replay-proof)
CREATE TABLE IF NOT EXISTS siws_nonces (
  nonce           TEXT PRIMARY KEY,
  wallet_pubkey   TEXT NOT NULL,
  cluster         TEXT NOT NULL CHECK (cluster IN ('devnet', 'mainnet-beta')),
  expires_at      TIMESTAMPTZ NOT NULL,
  used_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_siws_nonces_wallet ON siws_nonces(wallet_pubkey, expires_at DESC);

-- 3. Market Rooms (4 curated flagship rooms + auto-created room per live market)
CREATE TABLE IF NOT EXISTS rooms (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                TEXT NOT NULL UNIQUE,
  cluster             TEXT NOT NULL CHECK (cluster IN ('devnet', 'mainnet-beta')),
  title               TEXT NOT NULL,
  topic               TEXT NOT NULL,
  category            TEXT NOT NULL CHECK (category IN ('Crypto', 'Macro', 'Tech', 'Sports')),
  description         TEXT NOT NULL,
  rules               TEXT NOT NULL,
  is_flagship         BOOLEAN NOT NULL DEFAULT FALSE,
  primary_market_pda  TEXT,
  visibility          TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'unlisted')),
  locked              BOOLEAN NOT NULL DEFAULT FALSE,
  created_by          TEXT REFERENCES users(wallet_pubkey),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rooms_cluster_flagship ON rooms(cluster, is_flagship DESC, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_primary_market_cluster
  ON rooms(cluster, primary_market_pda) WHERE primary_market_pda IS NOT NULL AND is_flagship = FALSE;

-- 4. Pinned $PREDICT market references inside a room (references only; never implies resolution ownership)
CREATE TABLE IF NOT EXISTS room_markets (
  room_id       UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  market_pda    TEXT NOT NULL,
  cluster       TEXT NOT NULL CHECK (cluster IN ('devnet', 'mainnet-beta')),
  pinned_by     TEXT REFERENCES users(wallet_pubkey),
  sort_order    INTEGER NOT NULL DEFAULT 0,
  pinned_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, market_pda)
);
CREATE INDEX IF NOT EXISTS idx_room_markets_pda ON room_markets(cluster, market_pda);

-- 5. Room memberships & moderator roles
CREATE TABLE IF NOT EXISTS room_members (
  room_id        UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  wallet_pubkey  TEXT NOT NULL REFERENCES users(wallet_pubkey) ON DELETE CASCADE,
  role           TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'moderator', 'owner')),
  joined_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, wallet_pubkey)
);

-- 6. Structured discussion posts with cached Skin-in-the-Game snapshot at post time
CREATE TABLE IF NOT EXISTS posts (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id            UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  market_pda         TEXT,
  author_wallet      TEXT NOT NULL REFERENCES users(wallet_pubkey) ON DELETE CASCADE,
  parent_post_id     UUID REFERENCES posts(id) ON DELETE CASCADE,
  post_type          TEXT NOT NULL CHECK (post_type IN ('bull', 'bear', 'evidence', 'question', 'update')),
  body               TEXT NOT NULL CHECK (char_length(body) BETWEEN 3 AND 1200),
  evidence_urls      JSONB NOT NULL DEFAULT '[]'::jsonb,
  position_snapshot  JSONB,
  status             TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden', 'locked')),
  moderated_by       TEXT REFERENCES users(wallet_pubkey),
  moderation_reason  TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_posts_room_feed ON posts(room_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_market ON posts(market_pda, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_author_rate ON posts(author_wallet, created_at DESC);

-- 7. Community reports & moderation queue
CREATE TABLE IF NOT EXISTS post_reports (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id          UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  reporter_wallet  TEXT NOT NULL REFERENCES users(wallet_pubkey) ON DELETE CASCADE,
  reason           TEXT NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 300),
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (post_id, reporter_wallet)
);

-- 8. Zero-trust RPC-verified on-chain trades (NEVER populated from unverified client math)
CREATE TABLE IF NOT EXISTS verified_trades (
  signature               TEXT PRIMARY KEY,
  cluster                 TEXT NOT NULL CHECK (cluster IN ('devnet', 'mainnet-beta')),
  slot                    BIGINT NOT NULL,
  block_time              BIGINT NOT NULL,
  wallet_pubkey           TEXT NOT NULL,
  room_id                 UUID REFERENCES rooms(id) ON DELETE SET NULL,
  referrer_wallet         TEXT,
  market_pda              TEXT NOT NULL,
  series_pda              TEXT,
  program_kind            TEXT NOT NULL CHECK (program_kind IN ('predict_pm_amm', 'prob_option', 'prob_perps')),
  instrument_type         TEXT NOT NULL CHECK (instrument_type IN (
    'spot_yes', 'spot_no', 'spot_sell_yes', 'spot_sell_no',
    'protected_bet', 'buy_call', 'buy_put', 'exercise_atomic',
    'exercise_physical', 'early_take_profit', 'earn_write',
    'perp_open', 'perp_close', 'perp_liquidate_or_settle'
  )),
  segment                 TEXT NOT NULL CHECK (segment IN ('external_organic', 'incentivized', 'team_test', 'devnet_sandbox')),
  is_pm_amm_swap          BOOLEAN NOT NULL DEFAULT FALSE,
  usdc_delta_raw          BIGINT NOT NULL DEFAULT 0, -- negative = USDC spent, positive = USDC received
  notional_usdc_raw       BIGINT NOT NULL DEFAULT 0,
  pm_amm_volume_usdc_raw  BIGINT NOT NULL DEFAULT 0,
  pm_amm_fee_usdc_raw     BIGINT NOT NULL DEFAULT 0,
  outcome_mint            TEXT,
  outcome_qty_delta_raw   BIGINT NOT NULL DEFAULT 0, -- positive = acquired, negative = sold/burned
  commitment              TEXT NOT NULL DEFAULT 'confirmed' CHECK (commitment IN ('confirmed', 'finalized')),
  verified_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vtrades_room ON verified_trades(room_id, cluster, block_time DESC);
CREATE INDEX IF NOT EXISTS idx_vtrades_wallet ON verified_trades(wallet_pubkey, cluster, block_time DESC);
CREATE INDEX IF NOT EXISTS idx_vtrades_market ON verified_trades(market_pda, cluster, block_time DESC);
CREATE INDEX IF NOT EXISTS idx_vtrades_segment ON verified_trades(cluster, segment, block_time DESC);

-- 9. Reproducible versioned leaderboard snapshots (MarketRooms §11)
CREATE TABLE IF NOT EXISTS leaderboard_snapshots (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id          UUID REFERENCES rooms(id) ON DELETE CASCADE, -- NULL = global cluster leaderboard
  cluster          TEXT NOT NULL CHECK (cluster IN ('devnet', 'mainnet-beta')),
  period           TEXT NOT NULL CHECK (period IN ('7d', '30d', 'all')),
  scoring_version  TEXT NOT NULL DEFAULT 'v1.0',
  tab              TEXT NOT NULL CHECK (tab IN ('realized_pnl', 'active_conviction')),
  payload          JSONB NOT NULL,
  generated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lb_lookup ON leaderboard_snapshots(room_id, cluster, tab, generated_at DESC);

-- 10. Gated P2: Source-grounded AI Room Digest cache (with deterministic fallback mode)
CREATE TABLE IF NOT EXISTS ai_room_digests (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id          UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  cluster          TEXT NOT NULL CHECK (cluster IN ('devnet', 'mainnet-beta')),
  mode             TEXT NOT NULL CHECK (mode IN ('llm_grounded', 'deterministic_fallback')),
  summary_json     JSONB NOT NULL,
  source_post_ids  JSONB NOT NULL DEFAULT '[]'::jsonb,
  spot_yes_at_gen  DOUBLE PRECISION,
  generated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at       TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_digest_room ON ai_room_digests(room_id, generated_at DESC);
```

---

## 5. Exact Backend API Contracts (`apps/web/src/app/api/**`)

All routes use `export const runtime = "nodejs"` and `export const dynamic = "force-dynamic"`, matching [`apps/web/src/app/api/metrics/route.ts`](./apps/web/src/app/api/metrics/route.ts).

| Endpoint | Method | Auth | Responsibility & Hard Guards |
|---|---|---|---|
| `/api/auth/nonce` | `POST` | Public | Validates `walletPubkey` (valid Solana `PublicKey`) + `cluster`, issues 32-byte random hex nonce (5-min expiry), returns canonical SIWS signing string bound to domain & cluster. Rate-limited per IP. |
| `/api/auth/verify` | `POST` | Public | Verifies Ed25519 signature over exact nonce string using `tweetnacl` / Node `crypto.verify`, consumes nonce atomically (`WHERE used_at IS NULL AND expires_at > NOW()`), upserts `users`, sets `HttpOnly; Secure; SameSite=Lax` HMAC-SHA256 session cookie (`proboption_session`). |
| `/api/auth/me` | `GET` | Session | Returns authenticated wallet profile (`walletPubkey`, `handle`, `isSandbox`, `globalRole`). |
| `/api/auth/profile` | `PATCH` | Session | Updates optional `handle` (`^[a-zA-Z0-9_]{3,24}$`) and `bio` (max 160 chars). |
| `/api/auth/logout` | `POST` | Session | Clears `proboption_session` cookie. |
| `/api/rooms` | `GET` | Public | Lists curated flagship rooms + active market rooms for `?cluster=devnet\|mainnet-beta` with member count, post count, confirmed trade count, verified volume, and live `$PREDICT` odds merged via batched RPC. |
| `/api/rooms/[slug]` | `GET` | Public | Returns room metadata, pinned markets, rules, recent visible posts (with author handles + batched live Skin-in-the-Game badges, 30s server cache), and verified room trade tape. Also supports auto-resolving `/api/rooms/market-<marketPda>` on demand so every live market seamlessly has a room. |
| `/api/rooms/[slug]/join` | `POST` | Session | Upserts `room_members` row for signed-in wallet (`member` role). |
| `/api/rooms/[slug]/posts` | `POST` | Session | Validates `postType` (`bull`, `bear`, `evidence`, `question`, `update`), body (3–1200 chars), optional `https://` evidence URLs (strictly rejects `javascript:`/`data:` schemes), enforces room `!locked` and per-wallet rate limit (**max 5 posts / 5 min**), snapshots live on-chain position for `(author_wallet, market_pda)`, inserts `posts`. |
| `/api/rooms/[slug]/posts/[id]/report` | `POST` | Session | Records 1 report per `(post_id, reporter_wallet)`. Auto-flags for moderator review when unique reports `>= 3`. |
| `/api/rooms/[slug]/moderate` | `POST` | Mod/Admin | Verifies `users.global_role IN ('moderator','admin')` OR `room_members.role IN ('moderator','owner')`. Supports `{ action: 'hide_post' \| 'restore_post' \| 'lock_room' \| 'unlock_room', postId?, reason }`. |
| `/api/trades/verify` | `POST` | Public | **Zero-Trust Trade Verifier.** Accepts `{ signature, cluster, roomId?, marketPda?, referrerWallet? }`. Fetches `getParsedTransaction` directly from Helius/OrbitFlare RPC (`maxSupportedTransactionVersion: 0`). Verifies `meta.err === null`, confirms at least one invoked program is `$PREDICT`, `prob_option`, or `prob_perps`, extracts exact signer pubkey and exact USDC + outcome SPL token deltas (`preTokenBalances` vs `postTokenBalances`), assigns strict `segment` (`devnet_sandbox` for all Devnet txs; `team_test` for configured team pubkeys; `external_organic` otherwise), and idempotently upserts `verified_trades`. |
| `/api/rooms/[slug]/leaderboard` | `GET` | Public | Returns Dual-Tab Leaderboard (`realized_pnl` and `active_conviction`) for the active cluster + `scoringVersion: "v1.0"` + methodology string. Strictly excludes `devnet_sandbox` rows from Mainnet responses. |
| `/api/profiles/[wallet]` | `GET` | Public | Returns verified trader profile: handle, `isSandbox`, live open holdings across Spot YES/NO + Options + Perps (batched RPC), realized P&L v1.0 summary, trade count, rooms joined, and verified trade list with Solscan links. |
| `/api/rooms/[slug]/digest` | `POST` | Public (RL) | **Gated P2.** Returns cached digest if unexpired (`15 min` TTL); otherwise builds structured prompt strictly from room's visible `posts` (IDs, types, text, URLs) + live `$PREDICT` odds and calls server-side LLM (`GEMINI_API_KEY` or `OPENAI_API_KEY`), validating strict JSON schema with mandatory `source_post_ids`. Automatically falls back to deterministic Bull/Bear + capital-conviction summary if key is absent or LLM times out. |
| `/api/og/room/[slug]` | `GET` | Public | Generates 1200×630 dynamic OpenGraph image (`next/og` `ImageResponse`) showing room title, featured market question, live YES/NO bar, verified trade count, and Charcoal/Sand/Electric Blue branding for Telegram/X/Discord link previews. |

---

## 6. UI/UX, Navigation & Execution Specification

All new views strictly follow ProbOption's existing **Charcoal / Sand / Electric Blue Light & Dark theme** ([`tokens.css`](./apps/web/src/styles/tokens.css), `editorial-card`, `editorial-well`, `btn-electric`, `Badge`, `ProbabilityMeter`, `AnimatedNumber`) with zero developer jargon or academic formulas exposed to consumers.

### 6.1 Navigation Integration (Locked Decision 8)

- **Desktop [`TopHeader.tsx`](./apps/web/src/components/shell/TopHeader.tsx):**
  - Primary nav pill becomes 5 items: `Trade (/)` · `Perps (/perps)` · `Earn (/earn)` · **`Rooms (/rooms)`** · `Reserves (/proof)`.
  - On mobile (`md:hidden`), add a compact `ShieldCheck` icon link to `/proof` right beside the theme toggle so `Reserves` remains 1 tap away on mobile as well as in [`Footer.tsx`](./apps/web/src/components/shell/Footer.tsx).
- **Mobile [`MobileBottomNav.tsx`](./apps/web/src/components/shell/MobileBottomNav.tsx) (`4+1` Dual-Pill Preserved):**
  - Left 4-slot floating pill stays unchanged: **`Trade` | `Perps` | `Markets` | `Earn`**.
  - Detached `+1` floating pill becomes **`Rooms`** (`MessageSquare` / `Users` icon linking to `/rooms`), elevating Market Rooms as a thumb-reachable social surface without cramping 360px viewports.

### 6.2 Core New & Extended Surfaces

1. **`/rooms` — Market Rooms Discovery Hub (`apps/web/src/app/rooms/page.tsx`)**
   - Category filter bar: `All` · `Crypto` · `Macro` · `Tech` · `Sports`.
   - **Flagship Community Rooms** (4 curated cards with live `$PREDICT` YES/NO probability bar, active members, verified trades count, verified volume, and latest Bull/Bear snippet).
   - **All Active Market Rooms** (auto-mapped to every live discovered `$PREDICT` market so clicking any market opens its room cleanly — zero dead links).
2. **`/rooms/[slug]` — Conviction Room Workspace (`apps/web/src/app/rooms/[slug]/page.tsx`)**
   - **12-col Asymmetric Layout (7 Left / 5 Sticky Right)** matching [`apps/web/src/app/page.tsx`](./apps/web/src/app/page.tsx):
     - **Left (7 cols):**
       - Room Hero: title, category badge, `MAINNET` / `TESTNET` badge, member count, **Join Room** button, **Share Invite Link** (`/rooms/[slug]?ref=<wallet>`) + **Open in Telegram** button, and expandable **Room Rules & Official Resolution Terms** (explicitly naming the market's manual resolver pubkey & reference feed).
       - Pinned Market Switcher (if flagship room covers multiple markets in that category) with live YES/NO `ProbabilityMeter` and `Updated Xs ago` freshness indicator.
       - **Room Tabs:**
         - **`Discussion`**: Filter chips (`All` · `Bull` · `Bear` · `Evidence` · `Question` · `Verified Holders Only`), structured composer (prompts 1-click gasless SIWS sign-in if connected wallet hasn't signed in yet), and threaded posts displaying **live on-chain Skin-in-the-Game badges** (e.g., `Holds 24 YES · 50¢ Floor`, `Holds 15 NO`, `2.4x Long Perp`, or `Observer`), cited source links, reply button, and report/mod action menu.
         - **`Verified Trades`**: Live chronological room trade tape (`verified_trades`) showing wallet/handle, instrument badge (`Spot YES`, `Protected Bet`, `Call`, `Perp`), notional USDC, relative time, and clickable **Solscan** receipt link.
         - **`Leaderboard`**: Dual-Tab transparent ranking (`Realized P&L` | `Active Conviction`) with visible `Scoring v1.0` disclosure drawer and strict Mainnet/Testnet badge.
         - **`Digest` (Gated P2)**: Sourced Bull vs. Bear synthesis + live verified capital conviction bar + clickable post citations + clear *"AI Discussion Synthesis — Not Financial Advice"* banner.
     - **Right (5 cols Sticky) — Unified 4-Mode Room Trade Ticket (`RoomTradeTicket.tsx`):**
       - Mode selector pills:
         1. **`Spot YES/NO` (Default in Rooms):** New `SpotSwapTicket.tsx` component. Toggle `Buy YES` / `Buy NO` (plus `Sell YES` / `Sell NO` when user holds outcome tokens), USDC amount input with quick presets (`$5`, `$10`, `$25`), live accrued `quoteSwap()` output, implied avg price, price impact, explicit `2% pm-AMM fee`, network fee estimate, quote freshness countdown (auto-expires at 15s), resolution terms summary, and deterministic lifecycle (`requesting_quote → awaiting_signature → confirming → verified on Solscan → posted to room tape`). Enforces Mainnet `$25` cap.
         2. **`+ Floor` (Protected Bet):** Wraps [`ProtectedBetTicket`](./apps/web/src/components/trade/ProtectedBetTicket.tsx) with a 1-line explainer (*"Add a guaranteed Put floor — max loss known upfront"*).
         3. **`10x Options`:** Wraps [`OptionsTicket`](./apps/web/src/components/trade/OptionsTicket.tsx).
         4. **`Perps`:** Wraps [`PerpOrderTicket`](./apps/web/src/components/perps/PerpOrderTicket.tsx) (or shows 1-click "Deploy Perp Market" / "Enable Options" CTA when a `$PREDICT` market only has Spot liquidity so far).
       - Post-trade conversion nudge: immediately after a confirmed trade, show a clean inline confirmation card with **Solscan link** + 1-click **"Share Your Thesis to Room"** button pre-tagging their verified trade badge.
3. **Inline Market Room Panel on Trade (`/`) and Perps (`/perps`)**
   - Compact `MarketRoomPreviewCard` placed below [`OptionChainMatrix`](./apps/web/src/components/trade/OptionChainMatrix.tsx) on `/` and below the chart on `/perps`, showing the active market's live Bull/Bear sentiment split, top 2 verified-holder arguments, and a 1-click **"Open Full Room →"** link to `/rooms/[slug]`.
4. **`/traders/[wallet]` — Public Verified Trader Profile (`apps/web/src/app/traders/[wallet]/page.tsx`)**
   - Header: handle (or truncated pubkey), Solscan account link, explicit `Mainnet Verified` or `Testnet Sandbox` badge.
   - Metric Cards (strictly separated): **Realized P&L (USDC, v1.0)** · **Open Exposure (Unrealized)** · **Confirmed Trades** · **Verified `$PREDICT` Volume**.
   - Live Open Positions list (Spot YES/NO balances + Options + Event Perps) and Verified Trade History with Solscan receipts.

---

## 7. Reputation, Leaderboard v1.0 & Skin-in-the-Game Specification

### 7.1 Published Scoring Rules (`scoring_version = "v1.0"`)

| Tab | Eligibility Gate | Formula (100% Server-Side RPC-Derived) | Mandatory UI Disclosures |
|---|---|---|---|
| **Tab 1: Realized P&L** *(Performance Ranking)* | Same `cluster`; `is_sandbox = false` on Mainnet; **`>= 2` RPC-verified trades** in window; `>= 1` closed, exercised, perp-settled, or resolved exit leg. | FIFO realized USDC cashflow per `(wallet, market_pda, outcome_mint)` across indexed exits (`spot_sell_yes`, `spot_sell_no`, `exercise_atomic`, `early_take_profit`, `perp_close`, `perp_liquidate_or_settle`, resolved redemptions) minus FIFO acquisition cost basis from indexed entry legs. | Displays `Realized P&L (USDC)`, `Trade Count`, `Time Window`, and `Open Exposure` in a **separate column**. Explicitly notes: *"Performance ranking from indexed on-chain trades only; excludes off-platform transfers; not a guarantee of future returns."* |
| **Tab 2: Active Conviction** *(Participation & Exposure)* | Same `cluster`; `>= 1` RPC-verified trade in the room/market. | Ranks by **Live Verified Open Exposure (USDC mark value)** + breaks ties by confirmed trade count. | Explicitly badged **"Participation & Exposure — Not a Skill Ranking"** so volume/size is never disguised as alpha. |

### 7.2 Live "Skin in the Game" Post Badge Resolution

When rendering posts for a room/market, the server batches RPC lookups (`getMultipleAccounts` chunked at 90 keys, cached 30 seconds per `(cluster, market_pda)`) for unique post authors:
- `user_yes` ATA & `user_no` ATA balances on `$PREDICT` `market_pda`
- `position_mint` ATA balances on the market's active `OptionSeries`
- `PerpPosition` PDAs (`Long` / `Short`) on the market's `PerpMarket`

Badge priority display (concise, zero clutter):
- YES + Put held → `Protected YES · 50¢ Floor`
- YES or NO held → `Holds 42 YES` / `Holds 30 NO`
- Call or Put held → `Call 65¢ Holder` / `Put 35¢ Holder`
- Perp open → `2.5x Long Perp` / `2.0x Short Perp`
- Zero live balance (but traded previously) → `Past Trader`
- Zero live balance & zero trades → `Observer`

---

## 8. Trust, Safety & Operational Safeguards

1. **Non-Custodial Invariant (Zero Exceptions):** No custodial balances, no pooled community wallets, no automated copy-execution. Every trade is signed directly by the user's Solana wallet (or explicit Devnet Practice Wallet on Testnet only).
2. **Zero Client-Trusted Accounting:** `/api/trades/verify` refuses any client-supplied P&L, volume, or fill size. All numbers are derived strictly from `getParsedTransaction` RPC balance deltas and verified program IDs.
3. **Strict Mainnet vs. Devnet Isolation:** Every table (`rooms`, `verified_trades`, `leaderboard_snapshots`, `ai_room_digests`) carries a non-null `cluster` column. Devnet Practice Wallet users (`is_sandbox = true`) can NEVER appear in Mainnet leaderboards or Mainnet traction metrics (`devnetStrictlyExcluded: true`).
4. **SIWS Auth Hardening:** Single-use cryptographically random nonces with 5-minute expiration, domain + cluster binding, Ed25519 signature verification, and `HttpOnly` + `Secure` + `SameSite=Lax` HMAC-signed session cookies (`SESSION_SECRET` env var).
5. **Anti-Spam & Moderation:** Server-side per-wallet post rate limit (5 posts / 5 min), strict URL allowlist (`https://` only), 1-click user reporting (auto-flag at 3 unique reports), and moderator/admin `hide_post` & `lock_room` actions recorded in Postgres.
6. **Quote Freshness & Transaction Clarity:** Spot YES/NO quotes use live accrued `marketState()` / `quoteSwap()`, auto-expire after 15 seconds (`QUOTE_STALE_MS`), enforce `$25` max notional on Mainnet Beta, and display side, amount, est. output, 2% pm-AMM fee, network fee, and resolution authority before wallet signing.
7. **AI Digest Integrity (P2):** Strictly bounded to room posts and live on-chain odds; outputs validated JSON referencing real `post_id`s; zero execution authority; labeled as model-generated discussion synthesis; automatic deterministic fallback if unavailable.

---

## 9. Aggressive 48-Hour Execution Schedule & Kill Switches

**Timeline Anchor:** Starts Sunday, Dec 6, 2026 (~12:00 PM PT / 3:00 PM ET) → **Code Freeze:** Tuesday, Dec 8 at 12:00 PM ET (4-hour buffer before the **4:00 PM ET** submission deadline).

| Block | Window (ET) | Build Focus | Concrete Definition of Done (Exit Gate) |
|---|---|---|---|
| **Block 0** | **Sun Dec 6 · 3:00 PM – 5:30 PM** *(2.5h)* | **Infra Setup + Mainnet Beta Launch** | Provision Neon/Supabase Postgres + run `001_market_rooms.sql` + set Vercel env vars (`DATABASE_URL`, `SESSION_SECRET`, `MOD_WALLETS`). Run [`deploy_mainnet.sh`](./scripts/deploy_mainnet.sh) (`$25` cap) + [`seed_mainnet.ts`](./scripts/seed_mainnet.ts) across 4 categories (Crypto, Macro, Tech, Sports) and execute 1 verified `team_test` tx per core flow. |
| **Block 1** | **Sun Dec 6 · 5:30 PM – 9:30 PM** *(4h)* | **SIWS Auth + Zero-Trust Trade Verifier + Spot YES/NO SDK Wire-Up** | Ship `/api/auth/*` (SIWS working for Solflare, Phantom, Backpack, AND Devnet Practice Wallet), `/api/trades/verify` (RPC delta parser tested against live Devnet & Mainnet txs), and `SpotSwapTicket.tsx` (`usdcToYes` / `usdcToNo` / sells via [`PmAmmWrapper.buildSwapIxs`](./packages/sdk/src/pm-amm.ts)). |
| **Block 2** | **Sun Dec 6 · 9:30 PM – Mon 1:00 AM** *(3.5h)* | **Rooms API, Flagship Seeding & `/rooms` + `/rooms/[slug]` UI** | Ship `/api/rooms` & `/api/rooms/[slug]` + `/posts` + `/moderate`, seed 4 Flagship Rooms on both Mainnet & Devnet (Crypto, Macro, Tech, Sports), build `/rooms` hub, `/rooms/[slug]` with Unified 4-Mode Room Ticket (`Spot YES/NO · +Floor · 10x Options · Perps`), and update Desktop `TopHeader` + Mobile `4+1` nav (`Rooms` in `+1` pill). |
| **Block 3** | **Mon Dec 7 · 9:00 AM – 1:00 PM** *(4h)* | **Live Skin-in-the-Game Badges, Verified Profiles & Dual-Tab Leaderboard** | Ship batched live position badge resolver on posts, `/traders/[wallet]` verified profile page, `/api/rooms/[slug]/leaderboard` (`v1.0` Realized P&L + Active Conviction), and inline `MarketRoomPreviewCard` embedded on `/` and `/perps`. |
| **Block 4** | **Mon Dec 7 · 1:00 PM – 4:00 PM** *(3h)* | **Sharing, Dynamic OG Cards & Telegram Entry** | Ship `/api/og/room/[slug]` dynamic OpenGraph cards, `?ref=` invite links, post-trade *"Share Thesis to Room"* card, and lightweight Telegram Bot `/room` launcher + Telegram WebApp viewport styling (`startapp=<slug>` with clean browser/wallet handoff). |
| **Block 5** | **Mon Dec 7 · 4:00 PM – 8:00 PM** *(4h)* | **Mainnet Community Seeding Sprint + Gated P2 AI Digest** | Invite 1–2 real Solana/prediction-market Telegram & X communities into the 4 Flagship Mainnet Rooms (`$1–$10` real trades → verified `external_organic` `$PREDICT` volume). **Gated P2:** Only if Blocks 0–4 are 100% green, ship `/api/rooms/[slug]/digest` (LLM-grounded + deterministic fallback). |
| **Block 6** | **Tue Dec 8 · 8:00 AM – 12:00 PM** *(4h)* | **Full QA, Mobile/Incognito Verification & Code Freeze** | Run full verification suite (`typecheck`, `test:math`, `test:sdk`, `test:services`, `next build`), test 360px/390px/1440px responsive layout across all routes, verify fresh incognito 30-second Judge Sandbox loop + live Mainnet read/trade flow, update `README.md`, and **FREEZE CODE at 12:00 PM ET**. |
| **Block 7** | **Tue Dec 8 · 12:00 PM – 3:00 PM** *(3h)* | **Record ≤3-Min Pitch + ≤5-Min Tech Videos & Submit** | Record both videos cleanly against live production URL + Solscan, double-check all submission links in incognito, and submit **≥1 hour before 4:00 PM ET cutoff**. |

### Ruthless Kill Switches (Protect Demo Reliability Above All)

- **Kill Switch 1 (Mon Dec 7, 1:00 PM ET):** If Blocks 0–3 slip past Monday 1:00 PM ET, **immediately cut LLM integration** in Block 5 and ship the **deterministic Bull/Bear + verified capital-split digest** (zero external LLM API risk).
- **Kill Switch 2 (Mon Dec 7, 4:00 PM ET):** If Telegram Bot webhook setup takes >45 minutes, **cut the Bot** and keep **shareable room deep-links + dynamic OpenGraph cards** (works natively in Telegram, X, and Discord with zero bot hosting).
- **Kill Switch 3 (Sun Dec 6, 8:00 PM ET):** If Mainnet program deployment hits RPC/SOL blockers, **do not stall Rooms**: still seed Mainnet `$PREDICT` Spot YES/NO rooms (which require zero custom contract deploy because `$PREDICT` `GV1FMG...N16y` is ALREADY live on Mainnet) and run Protected Bets/Options/Perps on Devnet Sandbox while retrying Mainnet deploy Monday morning.

---

## 10. Community Seeding Playbook & Unified Video Scripts

### 10.1 Curated 4-Room Flagship Launch Matrix (Zero Ghost Rooms)

Each flagship room pairs directly with our live markets in [`scripts/seed_mainnet.ts`](./scripts/seed_mainnet.ts) (Mainnet) and [`packages/services/src/markets.config.ts`](./packages/services/src/markets.config.ts) (Devnet):

| Room Slug | Category | Flagship Event Focus | Initial Seeding Rule |
|---|---|---|---|
| `crypto-majors` | **Crypto** | BTC / SOL price targets (`SOL > $200`, `BTC > $120k`) | Seed 2 concise opposing `Bull` / `Bear` posts backed by real `team_test` trades + Pyth reference source links; invite Solana trading TG group. |
| `macro-fomc` | **Macro** | Dec 2026 FOMC Rate Cut / US 10Y Yield | Seed official Fed/BLS source links + Protected Bet vs. Spot YES comparison; invite macro/Polymarket Discord/X traders. |
| `ai-tech-releases` | **Tech** | Frontier AI releases / NVDA vs QQQ | Seed release-note evidence links + 10x Catalyst Call vs. Spot trade walkthrough. |
| `matchday-sports` | **Sports** | UCL Top 8 / Premier League matchday | Seed matchday form/injury evidence links + Zero-ADL Event Perps / Spot YES-NO live action. |

### 10.2 Updated ≤3-Minute Pitch Video Script (Unified Story)

| Time | Visual on Screen | Narrative Beat |
|---|---|---|
| **0:00 – 0:30** | Split screen: Telegram chat screenshots vs. isolated trading terminal; then ProbOption Rooms hero. | **The Problem:** Prediction market debate happens in unverified Telegram/X chats, while trading happens in intimidating solo terminals where leveraged bets suffer binary gap liquidations and idle positions earn 0%. |
| **0:30 – 1:15** | Open `/rooms/crypto-majors` → show live `$PREDICT` market, resolution rules, and `Bull` vs. `Bear` posts with live **Skin-in-the-Game badges**. | **Community-to-Execution Loop:** Meet **ProbOption Rooms** on Solana — communities debate real events, verify who actually has skin in the game on-chain, and trade directly in context. |
| **1:15 – 2:00** | Connect wallet (or 1-click Practice Wallet) → execute **Spot YES** swap on `$PREDICT` pm-AMM, then toggle **`+ Floor` (Protected Bet)** to add a guaranteed Put floor in 1 atomic v0 transaction → click **Solscan** receipt → watch trade & badge appear live in the room. | **Unique Execution Moat:** Start with a 1-click Spot YES/NO trade on Spark's `$PREDICT` pm-AMM — or upgrade instantly into a **Protected Bet** (guaranteed floor, zero liquidations), **10x BVN Options**, or **Zero-ADL Event Perps**, all backed 1:1 on Solana with 150ms Alpenglow finality. |
| **2:00 – 2:35** | Click **Leaderboard** (`Realized P&L` + `Active Conviction`) → open verified Trader Profile → click `/proof` 4-check Solvency Grid. | **Verifiable Trust:** Every badge, trade receipt, and leaderboard rank is verified directly from Solana RPC — never self-reported screenshots — alongside public 1:1 reserve proofs and a `$25` Mainnet Beta cap. |
| **2:35 – 3:00** | Click **Share Room Invite Link** (showing rich OG card preview) + live Mainnet `$PREDICT` scorecard. | **Distribution Flywheel:** Share any room into Telegram or X, convert community conviction into verifiable `$PREDICT` pm-AMM volume, and trade smarter together on Solana. |

### 10.3 Updated ≤5-Minute Technical Video Outline

1. **0:00 – 1:10 — Core Primitives & Math:** Locked zero-copy Anchor programs ([`prob_option`](./programs/prob_option/src/lib.rs) 9 ixs, [`prob_perps`](./programs/prob_perps/src/lib.rs) 10 ixs, 0 stack warnings), exact BVN pricing matching Paradigm/Spark Gaussian score dynamics (`1.197e-13` max error vs SciPy), Zero-ADL reserve invariant.
2. **1:10 – 2:20 — Deep `$PREDICT` pm-AMM Composition:** [`PmAmmWrapper`](./packages/sdk/src/pm-amm.ts) Dual-ATA mandate, live accrued `marketState()` / `quoteSwap()`, atomic v0 bundling (Spot YES/NO, Protected Bet `UsdcToYes + buy_option(Put)`, Self-Funded Atomic Exercise).
3. **2:20 – 3:40 — Zero-Trust MarketRooms Architecture:** Serverless Postgres schema, gasless Ed25519 SIWS auth (real wallets + explicit Sandbox keypair isolation), server-side `getParsedTransaction` RPC balance-delta verifier (`/api/trades/verify`), batched live Skin-in-the-Game badge resolver, Dual-Tab Leaderboard `v1.0` FIFO realized P&L + active conviction.
4. **3:40 – 4:30 — Safety, Solvency & Infrastructure:** 4-check asset-specific vault proofs (`/proof`), unpausable exit paths, strict `devnet_sandbox` exclusion from Mainnet scorecard, OrbitFlare + Helius dual-RPC failover, gated source-grounded AI digest fallback.
5. **4:30 – 5:00 — Verification & Live Demo:** Passing math/SDK/services/Anchor/fuzzer suites + live production URL walkthrough.

---

## 11. Pre-Submission Acceptance & QA Checklist

- [ ] **Smart Contracts Untouched & Green:** `npm run test:math`, `npm run test:sdk`, `npm run test:services`, `npm run test:anchor`, and all 3 Python verification scripts pass 100%.
- [ ] **Database & Auth Verified:** Neon/Supabase migrations applied; SIWS nonce single-use & expiry verified; invalid/forged signatures rejected with HTTP 401; rate limits enforced (HTTP 429 on 6th post in 5 min).
- [ ] **Zero-Trust Trade Verification:** Submitting a fake signature or unconfirmed signature to `/api/trades/verify` returns HTTP 400; real confirmed Spot YES/NO, Protected Bet, Option, and Perp signatures persist exact RPC-derived USDC deltas and appear in room feed + trader profile with working Solscan links.
- [ ] **Mainnet / Devnet Isolation:** Switching network toggle updates rooms, markets, leaderboards, and badges cleanly; zero Devnet Practice Wallet trades ever leak into Mainnet leaderboards or `/api/metrics`.
- [ ] **30-Second Incognito Judge Test:** Fresh incognito window → open `/rooms` → enter Flagship Room → click *"Try with $1,000 Play Funds"* → sign 1-click gasless SIWS → post a Bull argument → execute Spot YES or Protected Bet → see Solscan link + live updated Skin-in-the-Game badge + Verified Trade Tape entry in **< 30 seconds**.
- [ ] **Responsive QA (`360px`, `390px`, `1440px`):** Desktop `TopHeader` (5 links) and Mobile `4+1` floating nav (`Trade · Perps · Markets · Earn` + `Rooms` pill; `Reserves` shield in mobile header) verified with 0 horizontal overflow and 0 console errors.
- [ ] **Submission Assets Locked:** Both videos (≤3-min Pitch, ≤5-min Tech) uploaded, `README.md` updated with MarketRooms & live Mainnet links, all links verified in incognito before **Tue Dec 8, 3:00 PM ET**.
