import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import type { MarketCategory } from "../../features/markets/venueAdapters";
import {
  FLAGSHIP_ROOM_SEEDS,
  marketAutoRoomSlug,
  parseMarketAutoRoomSlug,
} from "./flagship-seed";
import { resolveConfiguredRole } from "./siws";
import type {
  DualLeaderboardView,
  GlobalUserRole,
  PositionBadge,
  PostStatus,
  PostType,
  RoomCluster,
  RoomDigestPayload,
  RoomDigestRecord,
  RoomMemberRole,
  RoomPostRecord,
  RoomRecord,
  RoomSummaryView,
  UserProfileRecord,
  VerifiedTradeRecord,
} from "./types";

export const POST_RATE_LIMIT_MAX = 5;
export const POST_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
export const REPORT_AUTO_FLAG_THRESHOLD = 3;

export interface NonceRecord {
  nonce: string;
  walletPubkey: string;
  cluster: RoomCluster;
  expiresAt: string;
  usedAt: string | null;
}

export interface RoomsStore {
  readonly storageMode: "postgres" | "ephemeral_dev";
  ensureReady(): Promise<void>;

  // Auth & Users
  createNonce(rec: Omit<NonceRecord, "usedAt">): Promise<void>;
  consumeNonce(nonce: string, walletPubkey: string, cluster: RoomCluster): Promise<NonceRecord | null>;
  upsertUser(params: {
    walletPubkey: string;
    isSandbox: boolean;
    handle?: string | null;
    globalRole?: GlobalUserRole;
  }): Promise<UserProfileRecord>;
  getUser(walletPubkey: string): Promise<UserProfileRecord | null>;
  getUsersBatch(wallets: string[]): Promise<Map<string, UserProfileRecord>>;
  updateUserProfile(params: {
    walletPubkey: string;
    handle?: string | null;
    bio?: string | null;
  }): Promise<UserProfileRecord>;

  // Rooms & Members
  listRooms(cluster: RoomCluster): Promise<RoomSummaryView[]>;
  getRoomBySlug(slug: string): Promise<RoomRecord | null>;
  getRoomById(roomId: string): Promise<RoomRecord | null>;
  getOrCreateMarketRoom(params: {
    cluster: RoomCluster;
    marketPda: string;
    question: string;
    category: MarketCategory;
  }): Promise<RoomRecord>;
  joinRoom(roomId: string, walletPubkey: string, role?: RoomMemberRole): Promise<void>;
  getRoomMemberRole(roomId: string, walletPubkey: string): Promise<RoomMemberRole | null>;
  countUserJoinedRooms(walletPubkey: string, cluster: RoomCluster): Promise<number>;

  // Posts, Rate Limiting & Moderation
  listRoomPosts(params: {
    roomId: string;
    includeHidden?: boolean;
    marketPda?: string;
    limit?: number;
  }): Promise<RoomPostRecord[]>;
  listPostsByAuthor(walletPubkey: string, cluster: RoomCluster, limit?: number): Promise<
    Array<RoomPostRecord & { roomSlug: string; roomTitle: string }>
  >;
  countRecentPostsByAuthor(walletPubkey: string, windowMs: number): Promise<number>;
  createPost(params: {
    roomId: string;
    marketPda: string | null;
    authorWallet: string;
    parentPostId?: string | null;
    postType: PostType;
    body: string;
    evidenceUrls: string[];
    positionSnapshot: PositionBadge | null;
  }): Promise<RoomPostRecord>;
  reportPost(params: {
    postId: string;
    reporterWallet: string;
    reason: string;
  }): Promise<{ reportCount: number; autoFlagged: boolean }>;
  moderateRoomOrPost(params: {
    roomId: string;
    moderatorWallet: string;
    action: "hide_post" | "restore_post" | "lock_room" | "unlock_room";
    postId?: string;
    reason?: string;
  }): Promise<{ ok: true }>;

  // Zero-Trust Verified Trades & Snapshots
  upsertVerifiedTrade(trade: Omit<VerifiedTradeRecord, "verifiedAt">): Promise<{
    inserted: boolean;
    trade: VerifiedTradeRecord;
  }>;
  listVerifiedTrades(params: {
    cluster: RoomCluster;
    roomId?: string;
    marketPda?: string;
    walletPubkey?: string;
    limit?: number;
  }): Promise<VerifiedTradeRecord[]>;
  listTradesForLeaderboard(params: {
    cluster: RoomCluster;
    roomId?: string | null;
    marketPdas?: string[];
    sinceUnixSec?: number;
  }): Promise<VerifiedTradeRecord[]>;
  saveLeaderboardSnapshot(snapshot: DualLeaderboardView): Promise<void>;

  // Gated P2 AI Room Digest Cache
  getLatestValidDigest(roomId: string): Promise<RoomDigestRecord | null>;
  saveRoomDigest(params: {
    roomId: string;
    cluster: RoomCluster;
    mode: "llm_grounded" | "deterministic_fallback";
    summary: RoomDigestPayload;
    sourcePostIds: string[];
    spotYesAtGen: number | null;
    ttlMinutes: number;
  }): Promise<RoomDigestRecord>;
}

const EMBEDDED_SCHEMA_SQL = `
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
CREATE TABLE IF NOT EXISTS siws_nonces (
  nonce           TEXT PRIMARY KEY,
  wallet_pubkey   TEXT NOT NULL,
  cluster         TEXT NOT NULL CHECK (cluster IN ('devnet', 'mainnet-beta')),
  expires_at      TIMESTAMPTZ NOT NULL,
  used_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_siws_nonces_wallet ON siws_nonces(wallet_pubkey, expires_at DESC);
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
CREATE TABLE IF NOT EXISTS room_members (
  room_id        UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  wallet_pubkey  TEXT NOT NULL REFERENCES users(wallet_pubkey) ON DELETE CASCADE,
  role           TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'moderator', 'owner')),
  joined_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, wallet_pubkey)
);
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
CREATE TABLE IF NOT EXISTS post_reports (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id          UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  reporter_wallet  TEXT NOT NULL REFERENCES users(wallet_pubkey) ON DELETE CASCADE,
  reason           TEXT NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 300),
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (post_id, reporter_wallet)
);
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
CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_primary_market_cluster
  ON rooms(cluster, primary_market_pda) WHERE primary_market_pda IS NOT NULL AND is_flagship = FALSE;
CREATE INDEX IF NOT EXISTS idx_rooms_created_by ON rooms(created_by);
CREATE INDEX IF NOT EXISTS idx_room_markets_pinned_by ON room_markets(pinned_by);
CREATE INDEX IF NOT EXISTS idx_room_members_wallet ON room_members(wallet_pubkey);
CREATE INDEX IF NOT EXISTS idx_posts_parent ON posts(parent_post_id);
CREATE INDEX IF NOT EXISTS idx_posts_moderated_by ON posts(moderated_by);
CREATE INDEX IF NOT EXISTS idx_post_reports_reporter ON post_reports(reporter_wallet);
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
`;

// ============================================================================
// Implementation 1: Production Managed Serverless Postgres (Neon / Supabase)
// ============================================================================

export class PgRoomsStore implements RoomsStore {
  public readonly storageMode = "postgres" as const;
  private readonly pool: Pool;
  private readyPromise: Promise<void> | null = null;

  constructor(databaseUrl: string) {
    const isLocal = /localhost|127\.0\.0\.1/.test(databaseUrl);
    this.pool = new Pool({
      connectionString: databaseUrl,
      max: 5,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 10_000,
      ssl: isLocal ? undefined : { rejectUnauthorized: false },
    });
  }

  public async ensureReady(): Promise<void> {
    if (!this.readyPromise) {
      this.readyPromise = this.bootstrap().catch((err) => {
        this.readyPromise = null;
        throw err;
      });
    }
    return this.readyPromise;
  }

  private async bootstrap(): Promise<void> {
    await this.pool.query(EMBEDDED_SCHEMA_SQL);
    for (const seed of FLAGSHIP_ROOM_SEEDS) {
      // Seed curator handles idempotently (clearly non-trading editorial accounts)
      for (const sp of seed.starterPosts) {
        await this.pool.query(
          `INSERT INTO users (wallet_pubkey, handle, is_sandbox, global_role)
           VALUES ($1, $2, $3, 'moderator')
           ON CONFLICT (wallet_pubkey) DO NOTHING`,
          [sp.authorWallet, sp.authorHandle, false],
        );
      }
      const existing = await this.pool.query<{ id: string }>(
        `SELECT id FROM rooms WHERE slug = $1`,
        [seed.slug],
      );
      let roomId = existing.rows[0]?.id;
      if (!roomId) {
        const ins = await this.pool.query<{ id: string }>(
          `INSERT INTO rooms (slug, cluster, title, topic, category, description, rules, is_flagship, primary_market_pda, visibility)
           VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, $8, 'public')
           ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title
           RETURNING id`,
          [
            seed.slug,
            seed.cluster,
            seed.title,
            seed.topic,
            seed.category,
            seed.description,
            seed.rules,
            seed.primaryMarketPda,
          ],
        );
        roomId = ins.rows[0]!.id;

        for (let i = 0; i < seed.pinnedMarketPdas.length; i++) {
          await this.pool.query(
            `INSERT INTO room_markets (room_id, market_pda, cluster, sort_order)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (room_id, market_pda) DO NOTHING`,
            [roomId, seed.pinnedMarketPdas[i], seed.cluster, i],
          );
        }

        // Seed initial discussion context only when room is brand new (0 posts)
        const postCountRes = await this.pool.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM posts WHERE room_id = $1`,
          [roomId],
        );
        if (Number(postCountRes.rows[0]?.cnt ?? "0") === 0) {
          for (const sp of seed.starterPosts) {
            await this.pool.query(
              `INSERT INTO room_members (room_id, wallet_pubkey, role)
               VALUES ($1, $2, 'moderator')
               ON CONFLICT (room_id, wallet_pubkey) DO NOTHING`,
              [roomId, sp.authorWallet],
            );
            await this.pool.query(
              `INSERT INTO posts (room_id, market_pda, author_wallet, post_type, body, evidence_urls)
               VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
              [
                roomId,
                seed.primaryMarketPda,
                sp.authorWallet,
                sp.postType,
                sp.body,
                JSON.stringify(sp.evidenceUrls),
              ],
            );
          }
        }
      }
    }
  }

  public async createNonce(rec: Omit<NonceRecord, "usedAt">): Promise<void> {
    await this.ensureReady();
    await this.pool.query(
      `INSERT INTO siws_nonces (nonce, wallet_pubkey, cluster, expires_at)
       VALUES ($1, $2, $3, $4::timestamptz)`,
      [rec.nonce, rec.walletPubkey, rec.cluster, rec.expiresAt],
    );
  }

  public async consumeNonce(
    nonce: string,
    walletPubkey: string,
    cluster: RoomCluster,
  ): Promise<NonceRecord | null> {
    await this.ensureReady();
    const res = await this.pool.query<{
      nonce: string;
      wallet_pubkey: string;
      cluster: RoomCluster;
      expires_at: Date;
      used_at: Date;
    }>(
      `UPDATE siws_nonces
       SET used_at = NOW()
       WHERE nonce = $1
         AND wallet_pubkey = $2
         AND cluster = $3
         AND used_at IS NULL
         AND expires_at > NOW()
       RETURNING nonce, wallet_pubkey, cluster, expires_at, used_at`,
      [nonce, walletPubkey, cluster],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      nonce: row.nonce,
      walletPubkey: row.wallet_pubkey,
      cluster: row.cluster,
      expiresAt: row.expires_at.toISOString(),
      usedAt: row.used_at.toISOString(),
    };
  }

  public async upsertUser(params: {
    walletPubkey: string;
    isSandbox: boolean;
    handle?: string | null;
    globalRole?: GlobalUserRole;
  }): Promise<UserProfileRecord> {
    await this.ensureReady();
    const role = params.globalRole ?? resolveConfiguredRole(params.walletPubkey);
    const res = await this.pool.query<{
      wallet_pubkey: string;
      handle: string | null;
      bio: string | null;
      is_sandbox: boolean;
      global_role: GlobalUserRole;
      verified_at: Date;
      created_at: Date;
      updated_at: Date;
    }>(
      `INSERT INTO users (wallet_pubkey, handle, is_sandbox, global_role, verified_at, updated_at)
       VALUES ($1, $2, $3, $4, NOW(), NOW())
       ON CONFLICT (wallet_pubkey) DO UPDATE SET
         is_sandbox = CASE WHEN users.is_sandbox = FALSE THEN FALSE ELSE EXCLUDED.is_sandbox END,
         global_role = CASE WHEN EXCLUDED.global_role != 'user' THEN EXCLUDED.global_role ELSE users.global_role END,
         verified_at = NOW(),
         updated_at = NOW()
       RETURNING *`,
      [params.walletPubkey, params.handle ?? null, params.isSandbox, role],
    );
    return mapPgUser(res.rows[0]!);
  }

  public async getUser(walletPubkey: string): Promise<UserProfileRecord | null> {
    await this.ensureReady();
    const res = await this.pool.query(`SELECT * FROM users WHERE wallet_pubkey = $1`, [walletPubkey]);
    return res.rows[0] ? mapPgUser(res.rows[0]) : null;
  }

  public async getUsersBatch(wallets: string[]): Promise<Map<string, UserProfileRecord>> {
    await this.ensureReady();
    const map = new Map<string, UserProfileRecord>();
    if (wallets.length === 0) return map;
    const res = await this.pool.query(`SELECT * FROM users WHERE wallet_pubkey = ANY($1::text[])`, [
      wallets,
    ]);
    for (const r of res.rows) {
      const u = mapPgUser(r);
      map.set(u.walletPubkey, u);
    }
    return map;
  }

  public async updateUserProfile(params: {
    walletPubkey: string;
    handle?: string | null;
    bio?: string | null;
  }): Promise<UserProfileRecord> {
    await this.ensureReady();
    const res = await this.pool.query(
      `UPDATE users
       SET handle = COALESCE($2, handle),
           bio = COALESCE($3, bio),
           updated_at = NOW()
       WHERE wallet_pubkey = $1
       RETURNING *`,
      [params.walletPubkey, params.handle ?? null, params.bio ?? null],
    );
    if (!res.rows[0]) throw new Error("User profile not found");
    return mapPgUser(res.rows[0]);
  }

  public async listRooms(cluster: RoomCluster): Promise<RoomSummaryView[]> {
    await this.ensureReady();
    const roomsRes = await this.pool.query(
      `SELECT r.*,
              COALESCE(
                (SELECT array_agg(rm.market_pda ORDER BY rm.sort_order ASC, rm.pinned_at ASC)
                 FROM room_markets rm WHERE rm.room_id = r.id),
                ARRAY[]::text[]
              ) AS pinned_market_pdas,
              (SELECT COUNT(*)::int FROM room_members m WHERE m.room_id = r.id) AS member_count,
              (SELECT COUNT(*)::int FROM posts p WHERE p.room_id = r.id AND p.status = 'visible') AS post_count,
              (SELECT COUNT(*)::int FROM posts p WHERE p.room_id = r.id AND p.status = 'visible' AND p.post_type = 'bull') AS bull_count,
              (SELECT COUNT(*)::int FROM posts p WHERE p.room_id = r.id AND p.status = 'visible' AND p.post_type = 'bear') AS bear_count,
              (SELECT COUNT(*)::int FROM verified_trades t WHERE t.room_id = r.id AND t.cluster = r.cluster) AS trade_count,
              (SELECT COALESCE(SUM(t.notional_usdc_raw), 0)::text FROM verified_trades t WHERE t.room_id = r.id AND t.cluster = r.cluster) AS volume_raw
       FROM rooms r
       WHERE r.cluster = $1 AND r.visibility = 'public'
       ORDER BY r.is_flagship DESC, trade_count DESC, post_count DESC, r.created_at ASC`,
      [cluster],
    );

    const out: RoomSummaryView[] = [];
    for (const row of roomsRes.rows) {
      const latestRes = await this.pool.query(
        `SELECT p.id, p.post_type, p.body, p.author_wallet, p.created_at, u.handle AS author_handle
         FROM posts p
         LEFT JOIN users u ON u.wallet_pubkey = p.author_wallet
         WHERE p.room_id = $1 AND p.status = 'visible'
         ORDER BY p.created_at DESC
         LIMIT 1`,
        [row.id],
      );
      const lp = latestRes.rows[0];
      out.push({
        ...mapPgRoom(row, row.pinned_market_pdas ?? []),
        memberCount: Number(row.member_count ?? 0),
        postCount: Number(row.post_count ?? 0),
        verifiedTradeCount: Number(row.trade_count ?? 0),
        verifiedVolumeUsdcRaw: String(row.volume_raw ?? "0"),
        bullCount: Number(row.bull_count ?? 0),
        bearCount: Number(row.bear_count ?? 0),
        latestPostPreview: lp
          ? {
              id: lp.id,
              postType: lp.post_type,
              body: lp.body,
              authorWallet: lp.author_wallet,
              authorHandle: lp.author_handle ?? null,
              createdAt: new Date(lp.created_at).toISOString(),
            }
          : null,
      });
    }
    return out;
  }

  public async getRoomBySlug(slug: string): Promise<RoomRecord | null> {
    await this.ensureReady();
    const res = await this.pool.query(
      `SELECT r.*,
              COALESCE(
                (SELECT array_agg(rm.market_pda ORDER BY rm.sort_order ASC, rm.pinned_at ASC)
                 FROM room_markets rm WHERE rm.room_id = r.id),
                ARRAY[]::text[]
              ) AS pinned_market_pdas
       FROM rooms r WHERE r.slug = $1`,
      [slug],
    );
    return res.rows[0] ? mapPgRoom(res.rows[0], res.rows[0].pinned_market_pdas ?? []) : null;
  }

  public async getRoomById(roomId: string): Promise<RoomRecord | null> {
    await this.ensureReady();
    const res = await this.pool.query(
      `SELECT r.*,
              COALESCE(
                (SELECT array_agg(rm.market_pda ORDER BY rm.sort_order ASC, rm.pinned_at ASC)
                 FROM room_markets rm WHERE rm.room_id = r.id),
                ARRAY[]::text[]
              ) AS pinned_market_pdas
       FROM rooms r WHERE r.id = $1`,
      [roomId],
    );
    return res.rows[0] ? mapPgRoom(res.rows[0], res.rows[0].pinned_market_pdas ?? []) : null;
  }

  public async getOrCreateMarketRoom(params: {
    cluster: RoomCluster;
    marketPda: string;
    question: string;
    category: MarketCategory;
  }): Promise<RoomRecord> {
    await this.ensureReady();
    const slug = marketAutoRoomSlug(params.cluster, params.marketPda);
    const existing = await this.getRoomBySlug(slug);
    if (existing) return existing;

    const ins = await this.pool.query<{ id: string }>(
      `INSERT INTO rooms (slug, cluster, title, topic, category, description, rules, is_flagship, primary_market_pda, visibility)
       VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE, $8, 'public')
       ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title
       RETURNING id`,
      [
        slug,
        params.cluster,
        params.question.slice(0, 88),
        `Live discussion & verified trade room for ${params.question}`,
        params.category,
        `Community conviction room anchored to $PREDICT market ${params.marketPda.slice(0, 8)}… — trade Spot YES/NO, Protected Bets, Options, or Event Perps directly in context.`,
        "Share evidence-backed Bull/Bear arguments. Verify official resolution terms before trading.",
        params.marketPda,
      ],
    );
    const roomId = ins.rows[0]!.id;
    await this.pool.query(
      `INSERT INTO room_markets (room_id, market_pda, cluster, sort_order)
       VALUES ($1, $2, $3, 0)
       ON CONFLICT (room_id, market_pda) DO NOTHING`,
      [roomId, params.marketPda, params.cluster],
    );
    return (await this.getRoomById(roomId))!;
  }

  public async joinRoom(
    roomId: string,
    walletPubkey: string,
    role: RoomMemberRole = "member",
  ): Promise<void> {
    await this.ensureReady();
    await this.pool.query(
      `INSERT INTO room_members (room_id, wallet_pubkey, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (room_id, wallet_pubkey) DO NOTHING`,
      [roomId, walletPubkey, role],
    );
  }

  public async getRoomMemberRole(
    roomId: string,
    walletPubkey: string,
  ): Promise<RoomMemberRole | null> {
    await this.ensureReady();
    const res = await this.pool.query<{ role: RoomMemberRole }>(
      `SELECT role FROM room_members WHERE room_id = $1 AND wallet_pubkey = $2`,
      [roomId, walletPubkey],
    );
    return res.rows[0]?.role ?? null;
  }

  public async countUserJoinedRooms(walletPubkey: string, cluster: RoomCluster): Promise<number> {
    await this.ensureReady();
    const res = await this.pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM room_members rm
       JOIN rooms r ON r.id = rm.room_id
       WHERE rm.wallet_pubkey = $1 AND r.cluster = $2`,
      [walletPubkey, cluster],
    );
    return Number(res.rows[0]?.cnt ?? "0");
  }

  public async listRoomPosts(params: {
    roomId: string;
    includeHidden?: boolean;
    marketPda?: string;
    limit?: number;
  }): Promise<RoomPostRecord[]> {
    await this.ensureReady();
    const limit = Math.min(100, Math.max(1, params.limit ?? 50));
    const whereParts = ["p.room_id = $1"];
    const args: unknown[] = [params.roomId];
    if (!params.includeHidden) {
      whereParts.push("p.status = 'visible'");
    }
    if (params.marketPda) {
      args.push(params.marketPda);
      whereParts.push(`(p.market_pda = $${args.length} OR p.market_pda IS NULL)`);
    }
    args.push(limit);

    const res = await this.pool.query(
      `SELECT p.*,
              u.handle AS author_handle,
              COALESCE(u.is_sandbox, FALSE) AS author_is_sandbox,
              (SELECT COUNT(*)::int FROM post_reports pr WHERE pr.post_id = p.id) AS report_count
       FROM posts p
       LEFT JOIN users u ON u.wallet_pubkey = p.author_wallet
       WHERE ${whereParts.join(" AND ")}
       ORDER BY p.created_at DESC
       LIMIT $${args.length}`,
      args,
    );
    return res.rows.map(mapPgPost);
  }

  public async listPostsByAuthor(
    walletPubkey: string,
    cluster: RoomCluster,
    limit = 30,
  ): Promise<Array<RoomPostRecord & { roomSlug: string; roomTitle: string }>> {
    await this.ensureReady();
    const res = await this.pool.query(
      `SELECT p.*,
              r.slug AS room_slug,
              r.title AS room_title,
              u.handle AS author_handle,
              COALESCE(u.is_sandbox, FALSE) AS author_is_sandbox,
              (SELECT COUNT(*)::int FROM post_reports pr WHERE pr.post_id = p.id) AS report_count
       FROM posts p
       JOIN rooms r ON r.id = p.room_id
       LEFT JOIN users u ON u.wallet_pubkey = p.author_wallet
       WHERE p.author_wallet = $1 AND r.cluster = $2 AND p.status = 'visible'
       ORDER BY p.created_at DESC
       LIMIT $3`,
      [walletPubkey, cluster, limit],
    );
    return res.rows.map((r) => ({
      ...mapPgPost(r),
      roomSlug: String(r.room_slug),
      roomTitle: String(r.room_title),
    }));
  }

  public async countRecentPostsByAuthor(walletPubkey: string, windowMs: number): Promise<number> {
    await this.ensureReady();
    const sinceIso = new Date(Date.now() - windowMs).toISOString();
    const res = await this.pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM posts WHERE author_wallet = $1 AND created_at >= $2::timestamptz`,
      [walletPubkey, sinceIso],
    );
    return Number(res.rows[0]?.cnt ?? "0");
  }

  public async createPost(params: {
    roomId: string;
    marketPda: string | null;
    authorWallet: string;
    parentPostId?: string | null;
    postType: PostType;
    body: string;
    evidenceUrls: string[];
    positionSnapshot: PositionBadge | null;
  }): Promise<RoomPostRecord> {
    await this.ensureReady();
    await this.joinRoom(params.roomId, params.authorWallet, "member");
    const res = await this.pool.query(
      `INSERT INTO posts (room_id, market_pda, author_wallet, parent_post_id, post_type, body, evidence_urls, position_snapshot)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)
       RETURNING *`,
      [
        params.roomId,
        params.marketPda,
        params.authorWallet,
        params.parentPostId ?? null,
        params.postType,
        params.body,
        JSON.stringify(params.evidenceUrls),
        params.positionSnapshot ? JSON.stringify(params.positionSnapshot) : null,
      ],
    );
    const u = await this.getUser(params.authorWallet);
    return mapPgPost({
      ...res.rows[0],
      author_handle: u?.handle ?? null,
      author_is_sandbox: u?.isSandbox ?? false,
      report_count: 0,
    });
  }

  public async reportPost(params: {
    postId: string;
    reporterWallet: string;
    reason: string;
  }): Promise<{ reportCount: number; autoFlagged: boolean }> {
    await this.ensureReady();
    await this.pool.query(
      `INSERT INTO post_reports (post_id, reporter_wallet, reason)
       VALUES ($1, $2, $3)
       ON CONFLICT (post_id, reporter_wallet) DO UPDATE SET reason = EXCLUDED.reason`,
      [params.postId, params.reporterWallet, params.reason],
    );
    const cntRes = await this.pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM post_reports WHERE post_id = $1`,
      [params.postId],
    );
    const reportCount = Number(cntRes.rows[0]?.cnt ?? "0");
    return { reportCount, autoFlagged: reportCount >= REPORT_AUTO_FLAG_THRESHOLD };
  }

  public async moderateRoomOrPost(params: {
    roomId: string;
    moderatorWallet: string;
    action: "hide_post" | "restore_post" | "lock_room" | "unlock_room";
    postId?: string;
    reason?: string;
  }): Promise<{ ok: true }> {
    await this.ensureReady();
    if (params.action === "lock_room" || params.action === "unlock_room") {
      await this.pool.query(`UPDATE rooms SET locked = $2 WHERE id = $1`, [
        params.roomId,
        params.action === "lock_room",
      ]);
      return { ok: true };
    }
    if (!params.postId) throw new Error("postId is required for post moderation");
    const nextStatus: PostStatus = params.action === "hide_post" ? "hidden" : "visible";
    await this.pool.query(
      `UPDATE posts
       SET status = $3, moderated_by = $4, moderation_reason = $5
       WHERE id = $1 AND room_id = $2`,
      [params.postId, params.roomId, nextStatus, params.moderatorWallet, params.reason ?? null],
    );
    return { ok: true };
  }

  public async upsertVerifiedTrade(trade: Omit<VerifiedTradeRecord, "verifiedAt">): Promise<{
    inserted: boolean;
    trade: VerifiedTradeRecord;
  }> {
    await this.ensureReady();
    // Enforce hard Devnet sandbox isolation
    const safeSegment =
      trade.cluster === "devnet"
        ? "devnet_sandbox"
        : trade.segment === "devnet_sandbox"
          ? "team_test"
          : trade.segment;

    const existing = await this.pool.query(
      `SELECT * FROM verified_trades WHERE signature = $1`,
      [trade.signature],
    );
    if (existing.rows[0]) {
      if (existing.rows[0].commitment !== "finalized" && trade.commitment === "finalized") {
        const upd = await this.pool.query(
          `UPDATE verified_trades SET commitment = 'finalized', slot = GREATEST(slot, $2) WHERE signature = $1 RETURNING *`,
          [trade.signature, trade.slot],
        );
        return { inserted: false, trade: mapPgTrade(upd.rows[0]) };
      }
      return { inserted: false, trade: mapPgTrade(existing.rows[0]) };
    }

    const ins = await this.pool.query(
      `INSERT INTO verified_trades (
         signature, cluster, slot, block_time, wallet_pubkey, room_id, referrer_wallet,
         market_pda, series_pda, program_kind, instrument_type, segment, is_pm_amm_swap,
         usdc_delta_raw, notional_usdc_raw, pm_amm_volume_usdc_raw, pm_amm_fee_usdc_raw,
         outcome_mint, outcome_qty_delta_raw, commitment
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         $8, $9, $10, $11, $12, $13,
         $14, $15, $16, $17,
         $18, $19, $20
       )
       RETURNING *`,
      [
        trade.signature,
        trade.cluster,
        trade.slot,
        trade.blockTime,
        trade.walletPubkey,
        trade.roomId,
        trade.referrerWallet,
        trade.marketPda,
        trade.seriesPda,
        trade.programKind,
        trade.instrumentType,
        safeSegment,
        trade.isPmAmmSwap,
        trade.usdcDeltaRaw,
        trade.notionalUsdcRaw,
        trade.pmAmmVolumeUsdcRaw,
        trade.pmAmmFeeUsdcRaw,
        trade.outcomeMint,
        trade.outcomeQtyDeltaRaw,
        trade.commitment,
      ],
    );
    return { inserted: true, trade: mapPgTrade(ins.rows[0]) };
  }

  public async listVerifiedTrades(params: {
    cluster: RoomCluster;
    roomId?: string;
    marketPda?: string;
    walletPubkey?: string;
    limit?: number;
  }): Promise<VerifiedTradeRecord[]> {
    await this.ensureReady();
    const limit = Math.min(100, Math.max(1, params.limit ?? 40));
    const where = ["t.cluster = $1"];
    const args: unknown[] = [params.cluster];
    if (params.roomId) {
      args.push(params.roomId);
      where.push(`t.room_id = $${args.length}`);
    }
    if (params.marketPda) {
      args.push(params.marketPda);
      where.push(`t.market_pda = $${args.length}`);
    }
    if (params.walletPubkey) {
      args.push(params.walletPubkey);
      where.push(`t.wallet_pubkey = $${args.length}`);
    }
    args.push(limit);

    const res = await this.pool.query(
      `SELECT t.*, u.handle AS wallet_handle, COALESCE(u.is_sandbox, FALSE) AS wallet_is_sandbox
       FROM verified_trades t
       LEFT JOIN users u ON u.wallet_pubkey = t.wallet_pubkey
       WHERE ${where.join(" AND ")}
       ORDER BY t.block_time DESC, t.slot DESC
       LIMIT $${args.length}`,
      args,
    );
    return res.rows.map(mapPgTrade);
  }

  public async listTradesForLeaderboard(params: {
    cluster: RoomCluster;
    roomId?: string | null;
    marketPdas?: string[];
    sinceUnixSec?: number;
  }): Promise<VerifiedTradeRecord[]> {
    await this.ensureReady();
    const where = ["t.cluster = $1"];
    const args: unknown[] = [params.cluster];
    if (params.cluster === "mainnet-beta") {
      where.push("t.segment != 'devnet_sandbox'");
    }
    if (params.roomId && params.marketPdas && params.marketPdas.length > 0) {
      args.push(params.roomId);
      const rIdx = args.length;
      args.push(params.marketPdas);
      const mIdx = args.length;
      where.push(`(t.room_id = $${rIdx} OR t.market_pda = ANY($${mIdx}::text[]))`);
    } else if (params.roomId) {
      args.push(params.roomId);
      where.push(`t.room_id = $${args.length}`);
    } else if (params.marketPdas && params.marketPdas.length > 0) {
      args.push(params.marketPdas);
      where.push(`t.market_pda = ANY($${args.length}::text[])`);
    }
    if (params.sinceUnixSec) {
      args.push(params.sinceUnixSec);
      where.push(`t.block_time >= $${args.length}`);
    }

    const res = await this.pool.query(
      `SELECT t.*, u.handle AS wallet_handle, COALESCE(u.is_sandbox, FALSE) AS wallet_is_sandbox
       FROM verified_trades t
       LEFT JOIN users u ON u.wallet_pubkey = t.wallet_pubkey
       WHERE ${where.join(" AND ")}
       ORDER BY t.block_time ASC, t.slot ASC`,
      args,
    );
    return res.rows.map(mapPgTrade);
  }

  public async saveLeaderboardSnapshot(snapshot: DualLeaderboardView): Promise<void> {
    await this.ensureReady();
    for (const tab of ["realized_pnl", "active_conviction"] as const) {
      const payload = tab === "realized_pnl" ? snapshot.realizedPnl : snapshot.activeConviction;
      await this.pool.query(
        `INSERT INTO leaderboard_snapshots (room_id, cluster, period, scoring_version, tab, payload)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [
          snapshot.roomId,
          snapshot.cluster,
          snapshot.period,
          snapshot.scoringVersion,
          tab,
          JSON.stringify(payload),
        ],
      );
    }
  }

  public async getLatestValidDigest(roomId: string): Promise<RoomDigestRecord | null> {
    await this.ensureReady();
    const res = await this.pool.query(
      `SELECT * FROM ai_room_digests
       WHERE room_id = $1 AND expires_at > NOW()
       ORDER BY generated_at DESC
       LIMIT 1`,
      [roomId],
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      roomId: r.room_id,
      cluster: r.cluster,
      mode: r.mode,
      summary: r.summary_json as RoomDigestPayload,
      sourcePostIds: Array.isArray(r.source_post_ids) ? r.source_post_ids : [],
      spotYesAtGen: r.spot_yes_at_gen != null ? Number(r.spot_yes_at_gen) : null,
      generatedAt: new Date(r.generated_at).toISOString(),
      expiresAt: new Date(r.expires_at).toISOString(),
    };
  }

  public async saveRoomDigest(params: {
    roomId: string;
    cluster: RoomCluster;
    mode: "llm_grounded" | "deterministic_fallback";
    summary: RoomDigestPayload;
    sourcePostIds: string[];
    spotYesAtGen: number | null;
    ttlMinutes: number;
  }): Promise<RoomDigestRecord> {
    await this.ensureReady();
    const expiresAt = new Date(Date.now() + params.ttlMinutes * 60_000).toISOString();
    const res = await this.pool.query(
      `INSERT INTO ai_room_digests (room_id, cluster, mode, summary_json, source_post_ids, spot_yes_at_gen, expires_at)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7::timestamptz)
       RETURNING *`,
      [
        params.roomId,
        params.cluster,
        params.mode,
        JSON.stringify(params.summary),
        JSON.stringify(params.sourcePostIds),
        params.spotYesAtGen,
        expiresAt,
      ],
    );
    const r = res.rows[0]!;
    return {
      id: r.id,
      roomId: r.room_id,
      cluster: r.cluster,
      mode: r.mode,
      summary: r.summary_json as RoomDigestPayload,
      sourcePostIds: Array.isArray(r.source_post_ids) ? r.source_post_ids : [],
      spotYesAtGen: r.spot_yes_at_gen != null ? Number(r.spot_yes_at_gen) : null,
      generatedAt: new Date(r.generated_at).toISOString(),
      expiresAt: new Date(r.expires_at).toISOString(),
    };
  }
}

function mapPgUser(r: Record<string, unknown>): UserProfileRecord {
  return {
    walletPubkey: String(r.wallet_pubkey),
    handle: r.handle ? String(r.handle) : null,
    bio: r.bio ? String(r.bio) : null,
    isSandbox: Boolean(r.is_sandbox),
    globalRole: (r.global_role as GlobalUserRole) ?? "user",
    verifiedAt: new Date(String(r.verified_at)).toISOString(),
    createdAt: new Date(String(r.created_at)).toISOString(),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
  };
}

function mapPgRoom(r: Record<string, unknown>, pinnedMarketPdas: string[]): RoomRecord {
  return {
    id: String(r.id),
    slug: String(r.slug),
    cluster: r.cluster as RoomCluster,
    title: String(r.title),
    topic: String(r.topic),
    category: r.category as MarketCategory,
    description: String(r.description),
    rules: String(r.rules),
    isFlagship: Boolean(r.is_flagship),
    primaryMarketPda: r.primary_market_pda ? String(r.primary_market_pda) : null,
    visibility: (r.visibility as "public" | "unlisted") ?? "public",
    locked: Boolean(r.locked),
    createdBy: r.created_by ? String(r.created_by) : null,
    createdAt: new Date(String(r.created_at)).toISOString(),
    pinnedMarketPdas: pinnedMarketPdas.filter(Boolean),
  };
}

function mapPgPost(r: Record<string, unknown>): RoomPostRecord {
  return {
    id: String(r.id),
    roomId: String(r.room_id),
    marketPda: r.market_pda ? String(r.market_pda) : null,
    authorWallet: String(r.author_wallet),
    authorHandle: r.author_handle ? String(r.author_handle) : null,
    authorIsSandbox: Boolean(r.author_is_sandbox),
    parentPostId: r.parent_post_id ? String(r.parent_post_id) : null,
    postType: r.post_type as PostType,
    body: String(r.body),
    evidenceUrls: Array.isArray(r.evidence_urls) ? (r.evidence_urls as string[]) : [],
    positionSnapshot: (r.position_snapshot as PositionBadge | null) ?? null,
    status: (r.status as PostStatus) ?? "visible",
    moderatedBy: r.moderated_by ? String(r.moderated_by) : null,
    moderationReason: r.moderation_reason ? String(r.moderation_reason) : null,
    reportCount: Number(r.report_count ?? 0),
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

function mapPgTrade(r: Record<string, unknown>): VerifiedTradeRecord {
  return {
    signature: String(r.signature),
    cluster: r.cluster as RoomCluster,
    slot: Number(r.slot),
    blockTime: Number(r.block_time),
    walletPubkey: String(r.wallet_pubkey),
    walletHandle: r.wallet_handle ? String(r.wallet_handle) : null,
    walletIsSandbox: r.wallet_is_sandbox != null ? Boolean(r.wallet_is_sandbox) : undefined,
    roomId: r.room_id ? String(r.room_id) : null,
    referrerWallet: r.referrer_wallet ? String(r.referrer_wallet) : null,
    marketPda: String(r.market_pda),
    seriesPda: r.series_pda ? String(r.series_pda) : null,
    programKind: r.program_kind as VerifiedTradeRecord["programKind"],
    instrumentType: r.instrument_type as VerifiedTradeRecord["instrumentType"],
    segment: r.segment as VerifiedTradeRecord["segment"],
    isPmAmmSwap: Boolean(r.is_pm_amm_swap),
    usdcDeltaRaw: String(r.usdc_delta_raw),
    notionalUsdcRaw: String(r.notional_usdc_raw),
    pmAmmVolumeUsdcRaw: String(r.pm_amm_volume_usdc_raw),
    pmAmmFeeUsdcRaw: String(r.pm_amm_fee_usdc_raw),
    outcomeMint: r.outcome_mint ? String(r.outcome_mint) : null,
    outcomeQtyDeltaRaw: String(r.outcome_qty_delta_raw),
    commitment: (r.commitment as "confirmed" | "finalized") ?? "confirmed",
    verifiedAt: new Date(String(r.verified_at)).toISOString(),
  };
}

// ============================================================================
// Implementation 2: Ephemeral Dev / Test File-Backed Store (Zero-Config Local)
// Used ONLY when DATABASE_URL / POSTGRES_URL is unset. Mirrors PG constraints.
// ============================================================================

interface DevStoreState {
  users: Record<string, UserProfileRecord>;
  nonces: Record<string, NonceRecord>;
  rooms: Record<string, RoomRecord>;
  members: Array<{ roomId: string; walletPubkey: string; role: RoomMemberRole; joinedAt: string }>;
  posts: RoomPostRecord[];
  reports: Array<{ postId: string; reporterWallet: string; reason: string; createdAt: string }>;
  trades: Record<string, VerifiedTradeRecord>;
  digests: RoomDigestRecord[];
  leaderboardSnapshots: Array<{ generatedAt: string; roomId: string | null; cluster: RoomCluster }>;
}

export class FileRoomsStore implements RoomsStore {
  public readonly storageMode = "ephemeral_dev" as const;
  private readonly filePath: string | null;
  private state: DevStoreState;
  private seeded = false;

  constructor(filePath: string | null = "/tmp/proboption-rooms-dev.json") {
    this.filePath = filePath;
    this.state = this.loadFromDisk();
  }

  private emptyState(): DevStoreState {
    return {
      users: {},
      nonces: {},
      rooms: {},
      members: [],
      posts: [],
      reports: [],
      trades: {},
      digests: [],
      leaderboardSnapshots: [],
    };
  }

  private loadFromDisk(): DevStoreState {
    if (!this.filePath || !existsSync(this.filePath)) return this.emptyState();
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as DevStoreState;
      return { ...this.emptyState(), ...parsed };
    } catch {
      return this.emptyState();
    }
  }

  private persist(): void {
    if (!this.filePath) return;
    try {
      mkdirSync(path.dirname(this.filePath), { recursive: true });
      writeFileSync(this.filePath, JSON.stringify(this.state), "utf8");
    } catch {
      // ignore ephemeral filesystem write errors on read-only environments
    }
  }

  public async ensureReady(): Promise<void> {
    if (this.seeded) return;
    this.seeded = true;
    const nowIso = new Date().toISOString();

    let changed = false;
    for (const seed of FLAGSHIP_ROOM_SEEDS) {
      for (const sp of seed.starterPosts) {
        if (!this.state.users[sp.authorWallet]) {
          this.state.users[sp.authorWallet] = {
            walletPubkey: sp.authorWallet,
            handle: sp.authorHandle,
            bio: "Curated room desk",
            isSandbox: false,
            globalRole: "moderator",
            verifiedAt: nowIso,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          changed = true;
        }
      }

      const existing = Object.values(this.state.rooms).find((r) => r.slug === seed.slug);
      if (!existing) {
        const roomId = randomUUID();
        this.state.rooms[roomId] = {
          id: roomId,
          slug: seed.slug,
          cluster: seed.cluster,
          title: seed.title,
          topic: seed.topic,
          category: seed.category,
          description: seed.description,
          rules: seed.rules,
          isFlagship: true,
          primaryMarketPda: seed.primaryMarketPda,
          visibility: "public",
          locked: false,
          createdBy: null,
          createdAt: nowIso,
          pinnedMarketPdas: [...seed.pinnedMarketPdas],
        };
        for (const sp of seed.starterPosts) {
          this.state.members.push({
            roomId,
            walletPubkey: sp.authorWallet,
            role: "moderator",
            joinedAt: nowIso,
          });
          this.state.posts.push({
            id: randomUUID(),
            roomId,
            marketPda: seed.primaryMarketPda,
            authorWallet: sp.authorWallet,
            authorHandle: sp.authorHandle,
            authorIsSandbox: false,
            parentPostId: null,
            postType: sp.postType,
            body: sp.body,
            evidenceUrls: [...sp.evidenceUrls],
            positionSnapshot: null,
            status: "visible",
            moderatedBy: null,
            moderationReason: null,
            reportCount: 0,
            createdAt: nowIso,
          });
        }
        changed = true;
      }
    }
    if (changed) this.persist();
  }

  public async createNonce(rec: Omit<NonceRecord, "usedAt">): Promise<void> {
    await this.ensureReady();
    this.state.nonces[rec.nonce] = { ...rec, usedAt: null };
    this.persist();
  }

  public async consumeNonce(
    nonce: string,
    walletPubkey: string,
    cluster: RoomCluster,
  ): Promise<NonceRecord | null> {
    await this.ensureReady();
    const rec = this.state.nonces[nonce];
    if (!rec) return null;
    if (rec.usedAt !== null) return null;
    if (rec.walletPubkey !== walletPubkey || rec.cluster !== cluster) return null;
    if (Date.parse(rec.expiresAt) <= Date.now()) return null;
    rec.usedAt = new Date().toISOString();
    this.persist();
    return { ...rec };
  }

  public async upsertUser(params: {
    walletPubkey: string;
    isSandbox: boolean;
    handle?: string | null;
    globalRole?: GlobalUserRole;
  }): Promise<UserProfileRecord> {
    await this.ensureReady();
    const nowIso = new Date().toISOString();
    const existing = this.state.users[params.walletPubkey];
    const configuredRole = params.globalRole ?? resolveConfiguredRole(params.walletPubkey);
    const next: UserProfileRecord = existing
      ? {
          ...existing,
          isSandbox: existing.isSandbox === false ? false : params.isSandbox,
          globalRole: configuredRole !== "user" ? configuredRole : existing.globalRole,
          verifiedAt: nowIso,
          updatedAt: nowIso,
        }
      : {
          walletPubkey: params.walletPubkey,
          handle: params.handle ?? null,
          bio: null,
          isSandbox: params.isSandbox,
          globalRole: configuredRole,
          verifiedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
    this.state.users[params.walletPubkey] = next;
    this.persist();
    return { ...next };
  }

  public async getUser(walletPubkey: string): Promise<UserProfileRecord | null> {
    await this.ensureReady();
    const u = this.state.users[walletPubkey];
    return u ? { ...u } : null;
  }

  public async getUsersBatch(wallets: string[]): Promise<Map<string, UserProfileRecord>> {
    await this.ensureReady();
    const out = new Map<string, UserProfileRecord>();
    for (const w of wallets) {
      const u = this.state.users[w];
      if (u) out.set(w, { ...u });
    }
    return out;
  }

  public async updateUserProfile(params: {
    walletPubkey: string;
    handle?: string | null;
    bio?: string | null;
  }): Promise<UserProfileRecord> {
    await this.ensureReady();
    const existing = this.state.users[params.walletPubkey];
    if (!existing) throw new Error("User profile not found");
    if (params.handle) {
      const conflict = Object.values(this.state.users).find(
        (u) =>
          u.walletPubkey !== params.walletPubkey &&
          u.handle?.toLowerCase() === params.handle?.toLowerCase(),
      );
      if (conflict) throw new Error("Handle already taken");
    }
    const updated: UserProfileRecord = {
      ...existing,
      handle: params.handle !== undefined ? params.handle : existing.handle,
      bio: params.bio !== undefined ? params.bio : existing.bio,
      updatedAt: new Date().toISOString(),
    };
    this.state.users[params.walletPubkey] = updated;
    this.persist();
    return { ...updated };
  }

  public async listRooms(cluster: RoomCluster): Promise<RoomSummaryView[]> {
    await this.ensureReady();
    const rooms = Object.values(this.state.rooms).filter(
      (r) => r.cluster === cluster && r.visibility === "public",
    );
    const summaries: RoomSummaryView[] = rooms.map((r) => {
      const memberCount = this.state.members.filter((m) => m.roomId === r.id).length;
      const visiblePosts = this.state.posts
        .filter((p) => p.roomId === r.id && p.status === "visible")
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      const roomTrades = Object.values(this.state.trades).filter(
        (t) =>
          t.cluster === cluster &&
          (t.roomId === r.id || (r.primaryMarketPda && t.marketPda === r.primaryMarketPda)),
      );
      const vol = roomTrades.reduce((acc, t) => acc + BigInt(t.notionalUsdcRaw), 0n);
      const latest = visiblePosts[0];
      return {
        ...r,
        memberCount,
        postCount: visiblePosts.length,
        verifiedTradeCount: roomTrades.length,
        verifiedVolumeUsdcRaw: vol.toString(),
        bullCount: visiblePosts.filter((p) => p.postType === "bull").length,
        bearCount: visiblePosts.filter((p) => p.postType === "bear").length,
        latestPostPreview: latest
          ? {
              id: latest.id,
              postType: latest.postType,
              body: latest.body,
              authorWallet: latest.authorWallet,
              authorHandle: this.state.users[latest.authorWallet]?.handle ?? latest.authorHandle,
              createdAt: latest.createdAt,
            }
          : null,
      };
    });

    summaries.sort((a, b) => {
      if (a.isFlagship !== b.isFlagship) return a.isFlagship ? -1 : 1;
      if (a.verifiedTradeCount !== b.verifiedTradeCount) {
        return b.verifiedTradeCount - a.verifiedTradeCount;
      }
      return b.postCount - a.postCount;
    });
    return summaries;
  }

  public async getRoomBySlug(slug: string): Promise<RoomRecord | null> {
    await this.ensureReady();
    const r = Object.values(this.state.rooms).find((x) => x.slug === slug);
    return r ? { ...r } : null;
  }

  public async getRoomById(roomId: string): Promise<RoomRecord | null> {
    await this.ensureReady();
    const r = this.state.rooms[roomId];
    return r ? { ...r } : null;
  }

  public async getOrCreateMarketRoom(params: {
    cluster: RoomCluster;
    marketPda: string;
    question: string;
    category: MarketCategory;
  }): Promise<RoomRecord> {
    await this.ensureReady();
    const slug = marketAutoRoomSlug(params.cluster, params.marketPda);
    const existing = await this.getRoomBySlug(slug);
    if (existing) return existing;
    const roomId = randomUUID();
    const rec: RoomRecord = {
      id: roomId,
      slug,
      cluster: params.cluster,
      title: params.question.slice(0, 88),
      topic: `Live discussion & verified trade room for ${params.question}`,
      category: params.category,
      description: `Community conviction room anchored to $PREDICT market ${params.marketPda.slice(0, 8)}… — trade Spot YES/NO, Protected Bets, Options, or Event Perps directly in context.`,
      rules:
        "Share evidence-backed Bull/Bear arguments. Verify official resolution terms before trading.",
      isFlagship: false,
      primaryMarketPda: params.marketPda,
      visibility: "public",
      locked: false,
      createdBy: null,
      createdAt: new Date().toISOString(),
      pinnedMarketPdas: [params.marketPda],
    };
    this.state.rooms[roomId] = rec;
    this.persist();
    return { ...rec };
  }

  public async joinRoom(
    roomId: string,
    walletPubkey: string,
    role: RoomMemberRole = "member",
  ): Promise<void> {
    await this.ensureReady();
    const exists = this.state.members.some(
      (m) => m.roomId === roomId && m.walletPubkey === walletPubkey,
    );
    if (!exists) {
      this.state.members.push({
        roomId,
        walletPubkey,
        role,
        joinedAt: new Date().toISOString(),
      });
      this.persist();
    }
  }

  public async getRoomMemberRole(
    roomId: string,
    walletPubkey: string,
  ): Promise<RoomMemberRole | null> {
    await this.ensureReady();
    const found = this.state.members.find(
      (m) => m.roomId === roomId && m.walletPubkey === walletPubkey,
    );
    return found?.role ?? null;
  }

  public async countUserJoinedRooms(walletPubkey: string, cluster: RoomCluster): Promise<number> {
    await this.ensureReady();
    return this.state.members.filter((m) => {
      if (m.walletPubkey !== walletPubkey) return false;
      const room = this.state.rooms[m.roomId];
      return room?.cluster === cluster;
    }).length;
  }

  public async listRoomPosts(params: {
    roomId: string;
    includeHidden?: boolean;
    marketPda?: string;
    limit?: number;
  }): Promise<RoomPostRecord[]> {
    await this.ensureReady();
    const limit = Math.min(100, Math.max(1, params.limit ?? 50));
    return this.state.posts
      .filter((p) => {
        if (p.roomId !== params.roomId) return false;
        if (!params.includeHidden && p.status !== "visible") return false;
        if (params.marketPda && p.marketPda && p.marketPda !== params.marketPda) return false;
        return true;
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, limit)
      .map((p) => {
        const u = this.state.users[p.authorWallet];
        const reportCount = this.state.reports.filter((rep) => rep.postId === p.id).length;
        return {
          ...p,
          authorHandle: u?.handle ?? p.authorHandle,
          authorIsSandbox: u?.isSandbox ?? p.authorIsSandbox,
          reportCount,
        };
      });
  }

  public async listPostsByAuthor(
    walletPubkey: string,
    cluster: RoomCluster,
    limit = 30,
  ): Promise<Array<RoomPostRecord & { roomSlug: string; roomTitle: string }>> {
    await this.ensureReady();
    return this.state.posts
      .filter((p) => {
        if (p.authorWallet !== walletPubkey || p.status !== "visible") return false;
        const r = this.state.rooms[p.roomId];
        return r?.cluster === cluster;
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, limit)
      .map((p) => {
        const r = this.state.rooms[p.roomId]!;
        const u = this.state.users[p.authorWallet];
        return {
          ...p,
          authorHandle: u?.handle ?? p.authorHandle,
          authorIsSandbox: u?.isSandbox ?? p.authorIsSandbox,
          roomSlug: r.slug,
          roomTitle: r.title,
        };
      });
  }

  public async countRecentPostsByAuthor(walletPubkey: string, windowMs: number): Promise<number> {
    await this.ensureReady();
    const cutoff = Date.now() - windowMs;
    return this.state.posts.filter(
      (p) => p.authorWallet === walletPubkey && Date.parse(p.createdAt) >= cutoff,
    ).length;
  }

  public async createPost(params: {
    roomId: string;
    marketPda: string | null;
    authorWallet: string;
    parentPostId?: string | null;
    postType: PostType;
    body: string;
    evidenceUrls: string[];
    positionSnapshot: PositionBadge | null;
  }): Promise<RoomPostRecord> {
    await this.ensureReady();
    await this.joinRoom(params.roomId, params.authorWallet, "member");
    const u = this.state.users[params.authorWallet];
    const post: RoomPostRecord = {
      id: randomUUID(),
      roomId: params.roomId,
      marketPda: params.marketPda,
      authorWallet: params.authorWallet,
      authorHandle: u?.handle ?? null,
      authorIsSandbox: u?.isSandbox ?? false,
      parentPostId: params.parentPostId ?? null,
      postType: params.postType,
      body: params.body,
      evidenceUrls: params.evidenceUrls,
      positionSnapshot: params.positionSnapshot,
      status: "visible",
      moderatedBy: null,
      moderationReason: null,
      reportCount: 0,
      createdAt: new Date().toISOString(),
    };
    this.state.posts.push(post);
    this.persist();
    return { ...post };
  }

  public async reportPost(params: {
    postId: string;
    reporterWallet: string;
    reason: string;
  }): Promise<{ reportCount: number; autoFlagged: boolean }> {
    await this.ensureReady();
    const existing = this.state.reports.find(
      (r) => r.postId === params.postId && r.reporterWallet === params.reporterWallet,
    );
    if (existing) {
      existing.reason = params.reason;
    } else {
      this.state.reports.push({
        postId: params.postId,
        reporterWallet: params.reporterWallet,
        reason: params.reason,
        createdAt: new Date().toISOString(),
      });
    }
    const reportCount = this.state.reports.filter((r) => r.postId === params.postId).length;
    this.persist();
    return { reportCount, autoFlagged: reportCount >= REPORT_AUTO_FLAG_THRESHOLD };
  }

  public async moderateRoomOrPost(params: {
    roomId: string;
    moderatorWallet: string;
    action: "hide_post" | "restore_post" | "lock_room" | "unlock_room";
    postId?: string;
    reason?: string;
  }): Promise<{ ok: true }> {
    await this.ensureReady();
    const room = this.state.rooms[params.roomId];
    if (!room) throw new Error("Room not found");
    if (params.action === "lock_room" || params.action === "unlock_room") {
      room.locked = params.action === "lock_room";
      this.persist();
      return { ok: true };
    }
    const post = this.state.posts.find(
      (p) => p.id === params.postId && p.roomId === params.roomId,
    );
    if (!post) throw new Error("Post not found in room");
    post.status = params.action === "hide_post" ? "hidden" : "visible";
    post.moderatedBy = params.moderatorWallet;
    post.moderationReason = params.reason ?? null;
    this.persist();
    return { ok: true };
  }

  public async upsertVerifiedTrade(trade: Omit<VerifiedTradeRecord, "verifiedAt">): Promise<{
    inserted: boolean;
    trade: VerifiedTradeRecord;
  }> {
    await this.ensureReady();
    const safeSegment =
      trade.cluster === "devnet"
        ? "devnet_sandbox"
        : trade.segment === "devnet_sandbox"
          ? "team_test"
          : trade.segment;

    const existing = this.state.trades[trade.signature];
    if (existing) {
      if (existing.commitment !== "finalized" && trade.commitment === "finalized") {
        existing.commitment = "finalized";
        existing.slot = Math.max(existing.slot, trade.slot);
        this.persist();
      }
      return { inserted: false, trade: { ...existing } };
    }
    const full: VerifiedTradeRecord = {
      ...trade,
      segment: safeSegment,
      verifiedAt: new Date().toISOString(),
    };
    this.state.trades[trade.signature] = full;
    this.persist();
    return { inserted: true, trade: { ...full } };
  }

  public async listVerifiedTrades(params: {
    cluster: RoomCluster;
    roomId?: string;
    marketPda?: string;
    walletPubkey?: string;
    limit?: number;
  }): Promise<VerifiedTradeRecord[]> {
    await this.ensureReady();
    const limit = Math.min(100, Math.max(1, params.limit ?? 40));
    return Object.values(this.state.trades)
      .filter((t) => {
        if (t.cluster !== params.cluster) return false;
        if (params.roomId && t.roomId !== params.roomId) return false;
        if (params.marketPda && t.marketPda !== params.marketPda) return false;
        if (params.walletPubkey && t.walletPubkey !== params.walletPubkey) return false;
        return true;
      })
      .sort((a, b) => b.blockTime - a.blockTime || b.slot - a.slot)
      .slice(0, limit)
      .map((t) => {
        const u = this.state.users[t.walletPubkey];
        return {
          ...t,
          walletHandle: u?.handle ?? t.walletHandle ?? null,
          walletIsSandbox: u?.isSandbox ?? t.walletIsSandbox,
        };
      });
  }

  public async listTradesForLeaderboard(params: {
    cluster: RoomCluster;
    roomId?: string | null;
    marketPdas?: string[];
    sinceUnixSec?: number;
  }): Promise<VerifiedTradeRecord[]> {
    await this.ensureReady();
    const marketSet = new Set(params.marketPdas ?? []);
    return Object.values(this.state.trades)
      .filter((t) => {
        if (t.cluster !== params.cluster) return false;
        if (params.cluster === "mainnet-beta" && t.segment === "devnet_sandbox") return false;
        if (params.sinceUnixSec && t.blockTime < params.sinceUnixSec) return false;
        if (params.roomId && marketSet.size > 0) {
          return t.roomId === params.roomId || marketSet.has(t.marketPda);
        }
        if (params.roomId) return t.roomId === params.roomId;
        if (marketSet.size > 0) return marketSet.has(t.marketPda);
        return true;
      })
      .sort((a, b) => a.blockTime - b.blockTime || a.slot - b.slot)
      .map((t) => {
        const u = this.state.users[t.walletPubkey];
        return {
          ...t,
          walletHandle: u?.handle ?? t.walletHandle ?? null,
          walletIsSandbox: u?.isSandbox ?? t.walletIsSandbox,
        };
      });
  }

  public async saveLeaderboardSnapshot(snapshot: DualLeaderboardView): Promise<void> {
    await this.ensureReady();
    this.state.leaderboardSnapshots.push({
      generatedAt: snapshot.generatedAt,
      roomId: snapshot.roomId,
      cluster: snapshot.cluster,
    });
    if (this.state.leaderboardSnapshots.length > 50) {
      this.state.leaderboardSnapshots = this.state.leaderboardSnapshots.slice(-50);
    }
    this.persist();
  }

  public async getLatestValidDigest(roomId: string): Promise<RoomDigestRecord | null> {
    await this.ensureReady();
    const now = Date.now();
    const valid = this.state.digests
      .filter((d) => d.roomId === roomId && Date.parse(d.expiresAt) > now)
      .sort((a, b) => Date.parse(b.generatedAt) - Date.parse(a.generatedAt));
    return valid[0] ? { ...valid[0] } : null;
  }

  public async saveRoomDigest(params: {
    roomId: string;
    cluster: RoomCluster;
    mode: "llm_grounded" | "deterministic_fallback";
    summary: RoomDigestPayload;
    sourcePostIds: string[];
    spotYesAtGen: number | null;
    ttlMinutes: number;
  }): Promise<RoomDigestRecord> {
    await this.ensureReady();
    const nowIso = new Date().toISOString();
    const rec: RoomDigestRecord = {
      id: randomUUID(),
      roomId: params.roomId,
      cluster: params.cluster,
      mode: params.mode,
      summary: params.summary,
      sourcePostIds: params.sourcePostIds,
      spotYesAtGen: params.spotYesAtGen,
      generatedAt: nowIso,
      expiresAt: new Date(Date.now() + params.ttlMinutes * 60_000).toISOString(),
    };
    this.state.digests.push(rec);
    if (this.state.digests.length > 50) {
      this.state.digests = this.state.digests.slice(-50);
    }
    this.persist();
    return { ...rec };
  }
}

let cachedStore: RoomsStore | null = null;

export function getRoomsStore(): RoomsStore {
  if (cachedStore) return cachedStore;
  const dbUrl = (process.env.DATABASE_URL || process.env.POSTGRES_URL || "").trim();
  if (dbUrl) {
    cachedStore = new PgRoomsStore(dbUrl);
  } else {
    cachedStore = new FileRoomsStore();
  }
  return cachedStore;
}

export { parseMarketAutoRoomSlug };
