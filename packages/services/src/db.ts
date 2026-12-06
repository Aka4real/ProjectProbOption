import { mkdirSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import type { Connection, PublicKey } from "@solana/web3.js";
import type { ClusterName } from "./markets.config.js";

export type TractionSegment =
  | "external_organic"
  | "incentivized"
  | "team_test"
  | "devnet_sandbox";

export type IndexedTxType =
  | "protected_bet"
  | "buy_option"
  | "covered_call_write"
  | "cash_secured_put_write"
  | "earn_covered_call"
  | "earn_cash_secured_put"
  | "create_series"
  | "create_market"
  | "cancel_ask"
  | "exercise_atomic"
  | "exercise_physical"
  | "early_take_profit"
  | "settle_writer"
  | "pm_amm_swap"
  | "devnet_shock"
  | "perp_create_market"
  | "perp_lp_deposit"
  | "perp_lp_withdraw"
  | "perp_open"
  | "perp_add_margin"
  | "perp_close"
  | "perp_liquidate_or_settle"
  | "perp_delta_hedge_swap";

export interface IndexedTransactionRow {
  signature: string;
  cluster: ClusterName;
  slot: number;
  blockTime: number;
  wallet: string;
  txType: IndexedTxType;
  segment: TractionSegment;
  isPmAmmSwap: boolean;
  pmAmmVolumeUsdcRaw: bigint;
  pmAmmFeeUsdcRaw: bigint;
  notionalUsdcRaw: bigint;
  seriesPda?: string | null;
  marketPda?: string | null;
  commitment: "confirmed" | "finalized";
}

export interface IndexedSeriesRow {
  seriesPda: string;
  cluster: ClusterName;
  pmAmmMarket: string;
  yesMint: string;
  quoteMint: string;
  positionMint: string;
  collateralVault: string;
  settlementVault: string;
  side: 0 | 1;
  strikeBps: number;
  optionExpiryTs: number;
  eventExpiryTs: number;
  openInterest: bigint;
  unsettledAssigned: bigint;
  assignmentProduct: bigint;
  assignmentEpoch: number;
  updatedSlot: number;
}

export interface IndexedAskRow {
  seriesPda: string;
  slotId: bigint;
  maker: string;
  pricePerUnit: bigint;
  remainingQty: bigint;
  lockedCollateral: bigint;
  active: boolean;
  updatedSlot: number;
}

export interface SegmentMetrics {
  segment: TractionSegment;
  uniqueWallets: number;
  totalTxs: number;
  realPmAmmSwaps: number;
  pmAmmVolumeUsdcRaw: string;
  pmAmmFeesUsdcRaw: string;
  optionNotionalUsdcRaw: string;
}

export interface SegmentedMainnetScorecard {
  cluster: "mainnet-beta";
  devnetStrictlyExcluded: true;
  segments: {
    external_organic: SegmentMetrics;
    incentivized: SegmentMetrics;
    team_test: SegmentMetrics;
  };
  recentMainnetTxs: Array<{
    signature: string;
    slot: number;
    blockTime: number;
    wallet: string;
    txType: IndexedTxType;
    segment: TractionSegment;
    isPmAmmSwap: boolean;
    pmAmmVolumeUsdcRaw: string;
    pmAmmFeeUsdcRaw: string;
  }>;
}

/**
 * SQLite persistence layer for ProbOption V3.1 services:
 * - Slot-aware deduplication (`signature` primary key, commitment upgrade `confirmed -> finalized`)
 * - Startup backfill cursor tracking
 * - Strictly segmented Mainnet traction metrics (Devnet & shock trades NEVER mixed into Mainnet!)
 */
export class ProbOptionDb {
  public readonly db: Database.Database;

  constructor(dbPath: string = ":memory:") {
    if (dbPath !== ":memory:") {
      mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS series (
        series_pda TEXT PRIMARY KEY,
        cluster TEXT NOT NULL,
        pm_amm_market TEXT NOT NULL,
        yes_mint TEXT NOT NULL,
        quote_mint TEXT NOT NULL,
        position_mint TEXT NOT NULL,
        collateral_vault TEXT NOT NULL,
        settlement_vault TEXT NOT NULL,
        side INTEGER NOT NULL,
        strike_bps INTEGER NOT NULL,
        option_expiry_ts INTEGER NOT NULL,
        event_expiry_ts INTEGER NOT NULL,
        open_interest TEXT NOT NULL,
        unsettled_assigned TEXT NOT NULL,
        assignment_product TEXT NOT NULL,
        assignment_epoch INTEGER NOT NULL,
        updated_slot INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS asks (
        series_pda TEXT NOT NULL,
        slot_id TEXT NOT NULL,
        maker TEXT NOT NULL,
        price_per_unit TEXT NOT NULL,
        remaining_qty TEXT NOT NULL,
        locked_collateral TEXT NOT NULL,
        active INTEGER NOT NULL,
        updated_slot INTEGER NOT NULL,
        PRIMARY KEY (series_pda, slot_id)
      );

      CREATE TABLE IF NOT EXISTS positions (
        wallet TEXT NOT NULL,
        series_pda TEXT NOT NULL,
        position_mint TEXT NOT NULL,
        qty TEXT NOT NULL,
        avg_entry_price_usdc TEXT NOT NULL,
        updated_slot INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (wallet, series_pda)
      );

      CREATE TABLE IF NOT EXISTS transactions (
        signature TEXT PRIMARY KEY,
        cluster TEXT NOT NULL,
        slot INTEGER NOT NULL,
        block_time INTEGER NOT NULL,
        wallet TEXT NOT NULL,
        tx_type TEXT NOT NULL,
        segment TEXT NOT NULL,
        is_pm_amm_swap INTEGER NOT NULL,
        pm_amm_volume_usdc_raw TEXT NOT NULL,
        pm_amm_fee_usdc_raw TEXT NOT NULL,
        notional_usdc_raw TEXT NOT NULL,
        series_pda TEXT,
        market_pda TEXT,
        commitment TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_tx_cluster_segment ON transactions(cluster, segment, block_time DESC);
      CREATE INDEX IF NOT EXISTS idx_tx_wallet ON transactions(wallet, cluster, block_time DESC);

      CREATE TABLE IF NOT EXISTS indexer_cursors (
        cursor_key TEXT PRIMARY KEY,
        last_signature TEXT,
        last_slot INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  public close(): void {
    this.db.close();
  }

  public upsertSeries(row: IndexedSeriesRow): void {
    const stmt = this.db.prepare(`
      INSERT INTO series (
        series_pda, cluster, pm_amm_market, yes_mint, quote_mint, position_mint,
        collateral_vault, settlement_vault, side, strike_bps, option_expiry_ts,
        event_expiry_ts, open_interest, unsettled_assigned, assignment_product,
        assignment_epoch, updated_slot, updated_at
      ) VALUES (
        @seriesPda, @cluster, @pmAmmMarket, @yesMint, @quoteMint, @positionMint,
        @collateralVault, @settlementVault, @side, @strikeBps, @optionExpiryTs,
        @eventExpiryTs, @openInterest, @unsettledAssigned, @assignmentProduct,
        @assignmentEpoch, @updatedSlot, @updatedAt
      )
      ON CONFLICT(series_pda) DO UPDATE SET
        open_interest = excluded.open_interest,
        unsettled_assigned = excluded.unsettled_assigned,
        assignment_product = excluded.assignment_product,
        assignment_epoch = excluded.assignment_epoch,
        updated_slot = excluded.updated_slot,
        updated_at = excluded.updated_at
      WHERE excluded.updated_slot >= series.updated_slot
    `);
    stmt.run({
      ...row,
      openInterest: row.openInterest.toString(),
      unsettledAssigned: row.unsettledAssigned.toString(),
      assignmentProduct: row.assignmentProduct.toString(),
      updatedAt: Math.floor(Date.now() / 1000),
    });
  }

  public replaceSeriesAsks(seriesPda: string, asks: IndexedAskRow[]): void {
    const tx = this.db.transaction((rows: IndexedAskRow[]) => {
      this.db.prepare("DELETE FROM asks WHERE series_pda = ?").run(seriesPda);
      const insert = this.db.prepare(`
        INSERT INTO asks (
          series_pda, slot_id, maker, price_per_unit, remaining_qty,
          locked_collateral, active, updated_slot
        ) VALUES (
          @seriesPda, @slotId, @maker, @pricePerUnit, @remainingQty,
          @lockedCollateral, @active, @updatedSlot
        )
      `);
      for (const r of rows) {
        insert.run({
          seriesPda: r.seriesPda,
          slotId: r.slotId.toString(),
          maker: r.maker,
          pricePerUnit: r.pricePerUnit.toString(),
          remainingQty: r.remainingQty.toString(),
          lockedCollateral: r.lockedCollateral.toString(),
          active: r.active ? 1 : 0,
          updatedSlot: r.updatedSlot,
        });
      }
    });
    tx(asks);
  }

  /**
   * Slot-aware deduplicated transaction insert/reconcile.
   * - Forces `segment = 'devnet_sandbox'` for any `cluster === 'devnet'` or `devnet_shock` tx.
   * - Upgrades `confirmed -> finalized` without ever double-counting metrics.
   */
  public recordTransaction(row: IndexedTransactionRow): { inserted: boolean; upgraded: boolean } {
    // Hard compliance guard: Devnet & shock trades can NEVER be tagged as Mainnet traction segments
    const safeSegment: TractionSegment =
      row.cluster === "devnet" || row.txType === "devnet_shock"
        ? "devnet_sandbox"
        : row.segment === "devnet_sandbox"
          ? "team_test"
          : row.segment;

    const existing = this.db
      .prepare("SELECT slot, commitment FROM transactions WHERE signature = ?")
      .get(row.signature) as { slot: number; commitment: string } | undefined;

    if (existing) {
      if (existing.commitment !== "finalized" && row.commitment === "finalized") {
        this.db
          .prepare(
            "UPDATE transactions SET commitment = 'finalized', slot = MAX(slot, ?) WHERE signature = ?",
          )
          .run(row.slot, row.signature);
        return { inserted: false, upgraded: true };
      }
      return { inserted: false, upgraded: false };
    }

    // Shock trades are never counted as real pm-AMM traction swaps
    const countAsPmAmmSwap = row.txType === "devnet_shock" ? 0 : row.isPmAmmSwap ? 1 : 0;

    this.db
      .prepare(`
        INSERT INTO transactions (
          signature, cluster, slot, block_time, wallet, tx_type, segment,
          is_pm_amm_swap, pm_amm_volume_usdc_raw, pm_amm_fee_usdc_raw,
          notional_usdc_raw, series_pda, market_pda, commitment, created_at
        ) VALUES (
          @signature, @cluster, @slot, @blockTime, @wallet, @txType, @segment,
          @isPmAmmSwap, @pmAmmVolumeUsdcRaw, @pmAmmFeeUsdcRaw,
          @notionalUsdcRaw, @seriesPda, @marketPda, @commitment, @createdAt
        )
      `)
      .run({
        signature: row.signature,
        cluster: row.cluster,
        slot: row.slot,
        blockTime: row.blockTime,
        wallet: row.wallet,
        txType: row.txType,
        segment: safeSegment,
        isPmAmmSwap: countAsPmAmmSwap,
        pmAmmVolumeUsdcRaw: countAsPmAmmSwap ? row.pmAmmVolumeUsdcRaw.toString() : "0",
        pmAmmFeeUsdcRaw: countAsPmAmmSwap ? row.pmAmmFeeUsdcRaw.toString() : "0",
        notionalUsdcRaw: row.notionalUsdcRaw.toString(),
        seriesPda: row.seriesPda ?? null,
        marketPda: row.marketPda ?? null,
        commitment: row.commitment,
        createdAt: Math.floor(Date.now() / 1000),
      });

    return { inserted: true, upgraded: false };
  }

  public getWalletActivity(
    wallet: string,
    cluster: ClusterName,
    limit = 50,
  ): Array<{
    signature: string;
    cluster: ClusterName;
    slot: number;
    blockTime: number;
    txType: IndexedTxType;
    segment: TractionSegment;
    isPmAmmSwap: boolean;
    pmAmmVolumeUsdcRaw: string;
    pmAmmFeeUsdcRaw: string;
    notionalUsdcRaw: string;
    seriesPda: string | null;
    marketPda: string | null;
    commitment: string;
  }> {
    const rows = this.db
      .prepare(`
        SELECT signature, cluster, slot, block_time, tx_type, segment,
               is_pm_amm_swap, pm_amm_volume_usdc_raw, pm_amm_fee_usdc_raw,
               notional_usdc_raw, series_pda, market_pda, commitment
        FROM transactions
        WHERE wallet = ? AND cluster = ?
        ORDER BY block_time DESC, slot DESC
        LIMIT ?
      `)
      .all(wallet, cluster, limit) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      signature: String(r.signature),
      cluster: r.cluster as ClusterName,
      slot: Number(r.slot),
      blockTime: Number(r.block_time),
      txType: r.tx_type as IndexedTxType,
      segment: r.segment as TractionSegment,
      isPmAmmSwap: Number(r.is_pm_amm_swap) === 1,
      pmAmmVolumeUsdcRaw: String(r.pm_amm_volume_usdc_raw),
      pmAmmFeeUsdcRaw: String(r.pm_amm_fee_usdc_raw),
      notionalUsdcRaw: String(r.notional_usdc_raw),
      seriesPda: r.series_pda ? String(r.series_pda) : null,
      marketPda: r.market_pda ? String(r.market_pda) : null,
      commitment: String(r.commitment),
    }));
  }

  /**
   * Computes strictly segmented Mainnet `$PREDICT` pm-AMM scorecard.
   * Devnet transactions (`cluster = 'devnet'` or `segment = 'devnet_sandbox'`) and
   * shock trades are strictly excluded via SQL WHERE clauses.
   */
  public getMainnetScorecard(): SegmentedMainnetScorecard {
    const computeSegment = (segment: "external_organic" | "incentivized" | "team_test"): SegmentMetrics => {
      const rows = this.db
        .prepare(`
          SELECT wallet, is_pm_amm_swap, pm_amm_volume_usdc_raw, pm_amm_fee_usdc_raw, notional_usdc_raw
          FROM transactions
          WHERE cluster = 'mainnet-beta'
            AND segment = ?
            AND tx_type != 'devnet_shock'
        `)
        .all(segment) as Array<{
        wallet: string;
        is_pm_amm_swap: number;
        pm_amm_volume_usdc_raw: string;
        pm_amm_fee_usdc_raw: string;
        notional_usdc_raw: string;
      }>;

      const wallets = new Set<string>();
      let realSwaps = 0;
      let vol = 0n;
      let fees = 0n;
      let notional = 0n;

      for (const r of rows) {
        wallets.add(r.wallet);
        notional += BigInt(r.notional_usdc_raw);
        if (r.is_pm_amm_swap === 1) {
          realSwaps += 1;
          vol += BigInt(r.pm_amm_volume_usdc_raw);
          fees += BigInt(r.pm_amm_fee_usdc_raw);
        }
      }

      return {
        segment,
        uniqueWallets: wallets.size,
        totalTxs: rows.length,
        realPmAmmSwaps: realSwaps,
        pmAmmVolumeUsdcRaw: vol.toString(),
        pmAmmFeesUsdcRaw: fees.toString(),
        optionNotionalUsdcRaw: notional.toString(),
      };
    };

    const recent = this.db
      .prepare(`
        SELECT signature, slot, block_time, wallet, tx_type, segment,
               is_pm_amm_swap, pm_amm_volume_usdc_raw, pm_amm_fee_usdc_raw
        FROM transactions
        WHERE cluster = 'mainnet-beta'
          AND segment IN ('external_organic', 'incentivized', 'team_test')
          AND tx_type != 'devnet_shock'
        ORDER BY block_time DESC, slot DESC
        LIMIT 25
      `)
      .all() as Array<Record<string, unknown>>;

    return {
      cluster: "mainnet-beta",
      devnetStrictlyExcluded: true,
      segments: {
        external_organic: computeSegment("external_organic"),
        incentivized: computeSegment("incentivized"),
        team_test: computeSegment("team_test"),
      },
      recentMainnetTxs: recent.map((r) => ({
        signature: String(r.signature),
        slot: Number(r.slot),
        blockTime: Number(r.block_time),
        wallet: String(r.wallet),
        txType: r.tx_type as IndexedTxType,
        segment: r.segment as TractionSegment,
        isPmAmmSwap: Number(r.is_pm_amm_swap) === 1,
        pmAmmVolumeUsdcRaw: String(r.pm_amm_volume_usdc_raw),
        pmAmmFeeUsdcRaw: String(r.pm_amm_fee_usdc_raw),
      })),
    };
  }

  /** Separate Devnet sandbox telemetry (explicitly isolated from Mainnet scorecard). */
  public getDevnetSandboxStats(): {
    cluster: "devnet";
    excludedFromMainnetScorecard: true;
    uniqueBurnerWallets: number;
    totalSandboxTxs: number;
    sandboxSwaps: number;
  } {
    const rows = this.db
      .prepare(`
        SELECT wallet, is_pm_amm_swap
        FROM transactions
        WHERE cluster = 'devnet'
      `)
      .all() as Array<{ wallet: string; is_pm_amm_swap: number }>;

    const wallets = new Set(rows.map((r) => r.wallet));
    const swaps = rows.filter((r) => r.is_pm_amm_swap === 1).length;
    return {
      cluster: "devnet",
      excludedFromMainnetScorecard: true,
      uniqueBurnerWallets: wallets.size,
      totalSandboxTxs: rows.length,
      sandboxSwaps: swaps,
    };
  }

  public getCursor(cursorKey: string): { lastSignature: string | null; lastSlot: number } {
    const row = this.db
      .prepare("SELECT last_signature, last_slot FROM indexer_cursors WHERE cursor_key = ?")
      .get(cursorKey) as { last_signature: string | null; last_slot: number } | undefined;
    return {
      lastSignature: row?.last_signature ?? null,
      lastSlot: row?.last_slot ?? 0,
    };
  }

  public setCursor(cursorKey: string, lastSignature: string | null, lastSlot: number): void {
    this.db
      .prepare(`
        INSERT INTO indexer_cursors (cursor_key, last_signature, last_slot, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(cursor_key) DO UPDATE SET
          last_signature = excluded.last_signature,
          last_slot = MAX(indexer_cursors.last_slot, excluded.last_slot),
          updated_at = excluded.updated_at
      `)
      .run(cursorKey, lastSignature, lastSlot, Math.floor(Date.now() / 1000));
  }

  /**
   * Startup backfill helper: scans recent finalized signatures for `programId`
   * since the last persisted cursor and reconciles slot-aware dedup entries.
   */
  public async backfillProgramSignatures(params: {
    connection: Connection;
    programId: PublicKey;
    cluster: ClusterName;
    limit?: number;
  }): Promise<{ scanned: number; recorded: number; latestSlot: number }> {
    const cursorKey = `program:${params.cluster}:${params.programId.toBase58()}`;
    const cursor = this.getCursor(cursorKey);
    const sigs = await params.connection.getSignaturesForAddress(
      params.programId,
      {
        limit: params.limit ?? 50,
        until: cursor.lastSignature ?? undefined,
      },
      "finalized",
    );

    let recorded = 0;
    let latestSlot = cursor.lastSlot;
    for (const info of sigs) {
      if (info.err) continue;
      latestSlot = Math.max(latestSlot, info.slot);
      const res = this.recordTransaction({
        signature: info.signature,
        cluster: params.cluster,
        slot: info.slot,
        blockTime: info.blockTime ?? Math.floor(Date.now() / 1000),
        wallet: "program_backfill",
        txType: "buy_option",
        segment: params.cluster === "devnet" ? "devnet_sandbox" : "team_test",
        isPmAmmSwap: false,
        pmAmmVolumeUsdcRaw: 0n,
        pmAmmFeeUsdcRaw: 0n,
        notionalUsdcRaw: 0n,
        commitment: "finalized",
      });
      if (res.inserted) recorded += 1;
    }

    if (sigs.length > 0) {
      this.setCursor(cursorKey, sigs[0].signature, latestSlot);
    }

    return { scanned: sigs.length, recorded, latestSlot };
  }
}
