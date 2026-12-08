import "server-only";

import { z } from "zod";
import { ScoutMemorySchema } from "@/lib/agents/scout-diff";
import { getReadySqlClient, type SqlClient } from "@/lib/db/neon";
import type { PoolScanMode } from "./pool-scan-card";
import { SCOUT_LOG_MAX_EVENTS, ScoutLogEventSchema, createScoutFeed, type ScoutFeed } from "./scout-log-card";
import { SCOUT_FOLLOW_MAX, ScoutFollowedPoolSchema } from "./scout-outcomes";

/**
 * Durable Scout log feed: one row per scan mode in `anonl_scout_feed` when DATABASE_URL is set,
 * so every instance of a deployment shares one baseline and one event log. Without a database,
 * or on any database error, the process-local feed below serves (`storageBackend: "memory"`).
 *
 * Advancing is a compare-and-set on `version`: an instance writes only if the row still has the
 * version it read. If another instance advanced the feed first, the write matches no row, and
 * the caller re-reads and serves the stored feed, so two instances scanning at once can neither
 * log the same change twice nor drop one. Nothing here logs (no connection string, no params).
 */

export type ScoutStorageBackend = "postgres" | "memory";

export const SCOUT_FEED_TABLE = "anonl_scout_feed";

const StoredFeedSchema = z.object({
  mode: z.enum(["new", "trending"]),
  memory: ScoutMemorySchema.nullable(),
  events: z.array(ScoutLogEventSchema).max(SCOUT_LOG_MAX_EVENTS),
  watchingSince: z.string().max(40).nullable(),
  scansCompared: z.number().int().nonnegative(),
  lastScanAt: z.string().max(40).nullable().default(null),
  // Added for scout outcomes; optional so rows stored before them still parse (and stay absent).
  followed: z.array(ScoutFollowedPoolSchema).max(SCOUT_FOLLOW_MAX).optional(),
  followCheckedAt: z.string().max(40).nullable().optional(),
  followClaimedAt: z.string().max(40).nullable().optional(),
});

async function bootstrapScoutFeed(sql: SqlClient): Promise<void> {
  // Additive only: a new table, never a change to an existing one.
  await sql`
    CREATE TABLE IF NOT EXISTS anonl_scout_feed (
      mode TEXT PRIMARY KEY CHECK (mode IN ('new', 'trending')),
      version INTEGER NOT NULL,
      feed JSONB NOT NULL,
      last_scan_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
}

function getReadyClient(): Promise<SqlClient | null> {
  return getReadySqlClient(SCOUT_FEED_TABLE, bootstrapScoutFeed);
}

// ---------------------------------------------------------------------------
// Process-local fallback (also mirrors the last stored feed, for a later DB outage)
// ---------------------------------------------------------------------------

const globalFeeds = globalThis as unknown as { __anonlScoutFeeds?: Record<PoolScanMode, ScoutFeed> };

function memoryFeeds(): Record<PoolScanMode, ScoutFeed> {
  globalFeeds.__anonlScoutFeeds ??= { new: createScoutFeed("new"), trending: createScoutFeed("trending") };
  return globalFeeds.__anonlScoutFeeds;
}

export function rememberFeedInMemory(feed: ScoutFeed): void {
  memoryFeeds()[feed.mode] = feed;
}

/** Test hook: forget the process-local feeds. */
export function resetMemoryFeeds(): void {
  delete globalFeeds.__anonlScoutFeeds;
}

// ---------------------------------------------------------------------------
// Read / compare-and-set
// ---------------------------------------------------------------------------

export interface StoredScoutFeed {
  backend: ScoutStorageBackend;
  feed: ScoutFeed;
  /** Row version read from Postgres; null when there is no row yet (or memory). */
  version: number | null;
}

function parseFeed(raw: unknown, mode: PoolScanMode): ScoutFeed | null {
  const value = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
  const parsed = StoredFeedSchema.safeParse(value);
  return parsed.success && parsed.data.mode === mode ? parsed.data : null;
}

export async function readScoutFeed(mode: PoolScanMode): Promise<StoredScoutFeed> {
  try {
    const sql = await getReadyClient();
    if (sql) {
      const rows = await sql`SELECT version, feed FROM anonl_scout_feed WHERE mode = ${mode}`;
      const row = rows[0];
      if (!row) return { backend: "postgres", feed: createScoutFeed(mode), version: null };
      const feed = parseFeed(row.feed, mode);
      const version = Number(row.version);
      // An unreadable row is treated as a fresh baseline but keeps its version, so the next
      // write replaces it through the same compare-and-set.
      if (Number.isInteger(version)) return { backend: "postgres", feed: feed ?? createScoutFeed(mode), version };
    }
  } catch {
    // Fall back to memory below.
  }
  return { backend: "memory", feed: memoryFeeds()[mode], version: null };
}

export type ScoutFeedWrite = "written" | "lost_race" | "error";

/**
 * Store `feed` if the row is still at `expectedVersion` (null = no row yet). "lost_race" means
 * another instance advanced it first; "error" means the database failed (caller uses memory).
 */
export async function writeScoutFeed(feed: ScoutFeed, expectedVersion: number | null): Promise<ScoutFeedWrite> {
  try {
    const sql = await getReadyClient();
    if (!sql) return "error";
    const json = JSON.stringify(StoredFeedSchema.parse(feed));
    const rows =
      expectedVersion === null
        ? await sql`
            INSERT INTO anonl_scout_feed (mode, version, feed, last_scan_at, updated_at)
            VALUES (${feed.mode}, 1, ${json}::jsonb, ${feed.lastScanAt}, NOW())
            ON CONFLICT (mode) DO NOTHING
            RETURNING version
          `
        : await sql`
            UPDATE anonl_scout_feed
            SET version = version + 1, feed = ${json}::jsonb, last_scan_at = ${feed.lastScanAt}, updated_at = NOW()
            WHERE mode = ${feed.mode} AND version = ${expectedVersion}
            RETURNING version
          `;
    return rows.length > 0 ? "written" : "lost_race";
  } catch {
    return "error";
  }
}
