#!/usr/bin/env tsx
/**
 * ProbOption MarketRooms — Standalone Serverless Postgres Migration & Flagship Seeder.
 *
 * Applies `apps/web/db/001_market_rooms.sql` idempotently and seeds the 4 curated flagship
 * rooms across Devnet and Mainnet-beta.
 *
 * Usage:
 *   DATABASE_URL=postgres://... npx tsx scripts/migrate_rooms_db.ts
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { PgRoomsStore } from "../apps/web/src/lib/rooms/db";

async function main(): Promise<void> {
  const dbUrl = (process.env.DATABASE_URL || process.env.POSTGRES_URL || "").trim();
  if (!dbUrl) {
    console.error("ERROR: Set DATABASE_URL (Neon or Supabase Postgres connection string) first.");
    process.exit(1);
  }

  const sqlPath = path.resolve(process.cwd(), "apps/web/db/001_market_rooms.sql");
  const ddl = readFileSync(sqlPath, "utf8");
  const isLocal = /localhost|127\.0\.0\.1/.test(dbUrl);
  const pool = new Pool({
    connectionString: dbUrl,
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
  });

  try {
    console.log("Applying migration:", sqlPath);
    await pool.query(ddl);
    console.log("Migration DDL applied cleanly.");
  } finally {
    await pool.end();
  }

  const store = new PgRoomsStore(dbUrl);
  await store.ensureReady();
  const [devRooms, mainRooms] = await Promise.all([
    store.listRooms("devnet"),
    store.listRooms("mainnet-beta"),
  ]);
  console.log(
    `Flagship rooms ready: ${devRooms.length} Devnet room(s), ${mainRooms.length} Mainnet room(s).`,
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
