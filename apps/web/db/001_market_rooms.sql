-- ProbOption MarketRooms — Managed Serverless Postgres Migration (v1.0)
-- Compatible with Neon, Supabase Postgres, Vercel Postgres, and standard PostgreSQL 15+.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Wallet-anchored user profiles (wallet_pubkey proven via SIWS Ed25519 signature)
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
  usdc_delta_raw          BIGINT NOT NULL DEFAULT 0,
  notional_usdc_raw       BIGINT NOT NULL DEFAULT 0,
  pm_amm_volume_usdc_raw  BIGINT NOT NULL DEFAULT 0,
  pm_amm_fee_usdc_raw     BIGINT NOT NULL DEFAULT 0,
  outcome_mint            TEXT,
  outcome_qty_delta_raw   BIGINT NOT NULL DEFAULT 0,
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
  room_id          UUID REFERENCES rooms(id) ON DELETE CASCADE,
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

-- 11. Foreign-key covering indexes (prevents sequential scans on JOINs and ON DELETE CASCADE)
CREATE INDEX IF NOT EXISTS idx_rooms_created_by ON rooms(created_by);
CREATE INDEX IF NOT EXISTS idx_room_markets_pinned_by ON room_markets(pinned_by);
CREATE INDEX IF NOT EXISTS idx_room_members_wallet ON room_members(wallet_pubkey);
CREATE INDEX IF NOT EXISTS idx_posts_parent ON posts(parent_post_id);
CREATE INDEX IF NOT EXISTS idx_posts_moderated_by ON posts(moderated_by);
CREATE INDEX IF NOT EXISTS idx_post_reports_reporter ON post_reports(reporter_wallet);

-- 12. Row Level Security & Supabase Data API hardening
-- PgRoomsStore connects server-side via DATABASE_URL as the table owner (which bypasses RLS).
-- Enabling RLS and revoking anon/authenticated table grants ensures tables in public cannot
-- be read or mutated directly through Supabase's PostgREST Data API while staying portable
-- to Neon, Vercel Postgres, and standard PostgreSQL.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE siws_nonces ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE room_markets ENABLE ROW LEVEL SECURITY;
ALTER TABLE room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE post_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE verified_trades ENABLE ROW LEVEL SECURITY;
ALTER TABLE leaderboard_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_room_digests ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE
      users, siws_nonces, rooms, room_markets, room_members,
      posts, post_reports, verified_trades, leaderboard_snapshots, ai_room_digests
    FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE
      users, siws_nonces, rooms, room_markets, room_members,
      posts, post_reports, verified_trades, leaderboard_snapshots, ai_room_digests
    FROM authenticated;
  END IF;
END $$;

