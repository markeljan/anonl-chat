import "server-only";

import type { Coingecko } from "@coingecko/coingecko-typescript";
import { getCoinGeckoClient } from "@/lib/coingecko/client";
import { fetchSolanaPoolsMulti } from "@/lib/coingecko/pool-multi";
import type { PoolScanMode } from "./pool-scan-card";
import { readScoutFeed, rememberFeedInMemory, writeScoutFeed, type ScoutStorageBackend, type StoredScoutFeed } from "./scout-feed-store";
import type { ScoutFeed } from "./scout-log-card";
import {
  SCOUT_FOLLOW_UP_MIN_INTERVAL_MS,
  applyFollowUp,
  pruneFollowed,
  type ScoutPoolReading,
} from "./scout-outcomes";

/**
 * Scout follow-up step, run by the cron tick and by a read that advances the stored log
 * (scout-log-props.ts): re-read every pool the scout logged as new (at most SCOUT_FOLLOW_MAX, first
 * seen within 48 h) with ONE batched CoinGecko call and store then-vs-now values in the same
 * `anonl_scout_feed` row, through the same compare-and-set as the scan itself.
 *
 * Only a fully successful call is stored. Without a key, on an upstream error or an unreadable
 * payload, nothing changes and the result says not_live / no_key. Returns counts only.
 */

export type ScoutFollowUpStatus =
  /** Readings stored. */
  | "checked"
  /** Nothing followed yet: no call made. */
  | "nothing_followed"
  /** No CoinGecko key: no call made, nothing invented. */
  | "no_key"
  /** The batched call failed or returned no data: nothing stored. */
  | "not_live"
  /** Checked less than a minute ago (by this or another instance): no call made. */
  | "recent"
  /** Another instance stored a newer check first: its values are kept. */
  | "from_store"
  /** Every followed pool was first seen less than `minAgeMs` ago (read path): no call made. */
  | "not_due"
  /** Another caller (tick or reader, this or another instance) claimed this check: no call made. */
  | "claimed";

export interface ScoutFollowUpResult {
  mode: PoolScanMode;
  status: ScoutFollowUpStatus;
  followed: number;
  /** CoinGecko requests this step made (0 or 1). */
  coingeckoCalls: number;
  tracked: number;
  liquidityGone: number;
  /**
   * Postgres rows this step wrote (each bumps the row version): the claim and the stored check,
   * so 2 for a claimed check, 1 for a claimed call that failed, 0 otherwise. Absent on fakes.
   */
  storeWrites?: number;
  /** Omitted when a tick budget fires before this step observes a store. */
  storageBackend?: ScoutStorageBackend;
}

function counts(feed: ScoutFeed) {
  const list = feed.followed ?? [];
  return {
    followed: list.length,
    tracked: list.filter((p) => p.status === "tracked").length,
    liquidityGone: list.filter((p) => p.status === "liquidity_gone").length,
  };
}

function checkedRecently(feed: ScoutFeed, now: number): boolean {
  const last = feed.followCheckedAt ? Date.parse(feed.followCheckedAt) : Number.NaN;
  return Number.isFinite(last) && now - last < SCOUT_FOLLOW_UP_MIN_INTERVAL_MS;
}

/** True when `feed` already holds a check at least as recent as `checkedAt`. */
function hasCheckAtOrAfter(feed: ScoutFeed, checkedAt: string): boolean {
  const stored = feed.followCheckedAt ? Date.parse(feed.followCheckedAt) : Number.NaN;
  return Number.isFinite(stored) && stored >= Date.parse(checkedAt);
}

function claimedRecently(feed: ScoutFeed, now: number): boolean {
  const claimed = feed.followClaimedAt ? Date.parse(feed.followClaimedAt) : Number.NaN;
  return Number.isFinite(claimed) && claimed <= now && now - claimed < SCOUT_FOLLOW_UP_MIN_INTERVAL_MS;
}

/**
 * Apply readings to the pools that were sent (`checked`) only. A pool followed after the call
 * started (another writer's scan in between) keeps awaiting its first check instead of being
 * marked as not returned. Any claim is cleared: the check it guarded is now stored.
 */
function withReadings(
  feed: ScoutFeed,
  readings: ReadonlyMap<string, ScoutPoolReading>,
  checked: ReadonlySet<string>,
  checkedAt: string,
  now: number,
): ScoutFeed {
  const rest: ScoutFeed = { ...feed };
  delete rest.followClaimedAt;
  const followed = pruneFollowed(feed.followed ?? [], now).map((p) => (checked.has(p.poolAddress) ? applyFollowUp([p], readings, checkedAt)[0]! : p));
  return { ...rest, followed, followCheckedAt: checkedAt };
}

const claimState = globalThis as unknown as { __anonlScoutFollowUpRunning?: boolean };

export async function followUpScoutPools(
  opts: {
    mode?: PoolScanMode;
    now?: () => number;
    /** Tests only: null = no key. */
    client?: Coingecko | null;
    /**
     * Re-check only pools first seen at least this long ago (default 0: all). The read path
     * passes SCOUT_FOLLOW_UP_MIN_INTERVAL_MS so a pool logged by the same read is not
     * "re-checked" seconds after first sight.
     */
    minAgeMs?: number;
    /**
     * Claim the check before calling CoinGecko (tick and read path): one caller per process at a
     * time, and with Postgres a compare-and-set `followClaimedAt` on the row, so a tick and a
     * reader (or two instances) never both send the call for the same window. A claim expires
     * after SCOUT_FOLLOW_UP_MIN_INTERVAL_MS.
     */
    claim?: boolean;
    /** Tests only. */
    read?: typeof readScoutFeed;
    write?: typeof writeScoutFeed;
  } = {},
): Promise<ScoutFollowUpResult> {
  if (!opts.claim) return followUpUnclaimed(opts);
  if (claimState.__anonlScoutFollowUpRunning) {
    const stored = await (opts.read ?? readScoutFeed)(opts.mode ?? "new");
    return { mode: opts.mode ?? "new", status: "claimed", coingeckoCalls: 0, storageBackend: stored.backend, ...counts(stored.feed) };
  }
  claimState.__anonlScoutFollowUpRunning = true;
  try {
    return await followUpUnclaimed(opts);
  } finally {
    claimState.__anonlScoutFollowUpRunning = false;
  }
}

async function followUpUnclaimed(opts: Parameters<typeof followUpScoutPools>[0] & object): Promise<ScoutFollowUpResult> {
  const mode = opts.mode ?? "new";
  const read = opts.read ?? readScoutFeed;
  const write = opts.write ?? writeScoutFeed;
  const now = opts.now?.() ?? Date.now();
  let stored = await read(mode);
  let storeWrites = 0;
  const result = (status: ScoutFollowUpStatus, feed: ScoutFeed, calls: number, backend: ScoutStorageBackend = stored.backend): ScoutFollowUpResult => ({
    mode,
    status,
    coingeckoCalls: calls,
    storeWrites,
    storageBackend: backend,
    ...counts(feed),
  });

  const list = pruneFollowed(stored.feed.followed ?? [], now);
  if (list.length === 0) return result("nothing_followed", stored.feed, 0);
  const client = opts.client !== undefined ? opts.client : getCoinGeckoClient();
  if (!client) return result("no_key", stored.feed, 0);
  if (checkedRecently(stored.feed, now)) return result("recent", stored.feed, 0);
  const minAgeMs = opts.minAgeMs ?? 0;
  const due = list.filter((p) => now - Date.parse(p.firstSeenAt) >= minAgeMs);
  if (due.length === 0) return result("not_due", stored.feed, 0);

  if (opts.claim && stored.backend === "postgres") {
    // Compare-and-set the claim; one retry when another writer (usually a scan) moved the row.
    let claimed = false;
    let unclaimable = false;
    for (let attempt = 0; attempt < 2 && !claimed && !unclaimable; attempt++) {
      if (attempt > 0) {
        stored = await read(mode);
        if (stored.backend !== "postgres") {
          unclaimable = true;
          break;
        }
        if (checkedRecently(stored.feed, now)) return result("recent", stored.feed, 0);
      }
      if (claimedRecently(stored.feed, now)) return result("claimed", stored.feed, 0);
      const next: ScoutFeed = { ...stored.feed, followClaimedAt: new Date(now).toISOString() };
      const outcome = await write(next, stored.version);
      if (outcome === "written") {
        storeWrites += 1;
        stored = { ...stored, feed: next, version: (stored.version ?? 0) + 1 };
        claimed = true;
      } else if (outcome === "error") {
        unclaimable = true; // The database failed: no claim possible; proceed like an unclaimed check.
      }
    }
    if (!claimed && !unclaimable) {
      const latest = await read(mode);
      if (latest.backend === "postgres") return result("claimed", latest.feed, 0, latest.backend);
    }
  }

  const checked = new Set(due.map((p) => p.poolAddress));
  let readings: Map<string, ScoutPoolReading> | null;
  try {
    readings = await fetchSolanaPoolsMulti(client, due);
  } catch {
    readings = null;
  }
  if (!readings) return result("not_live", stored.feed, 1);

  const checkedAt = new Date(now).toISOString();
  let current: StoredScoutFeed = stored;
  // One retry: a lost race usually means the scan step (or another instance's) wrote in between.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0 && hasCheckAtOrAfter(current.feed, checkedAt)) return result("from_store", current.feed, 1, current.backend);
    const next = withReadings(current.feed, readings, checked, checkedAt, now);
    if (current.backend !== "postgres") {
      rememberFeedInMemory(next);
      return result("checked", next, 1, "memory");
    }
    const outcome = await write(next, current.version);
    if (outcome === "written") {
      storeWrites += 1;
      rememberFeedInMemory(next);
      return result("checked", next, 1, "postgres");
    }
    if (outcome === "error") {
      rememberFeedInMemory(next);
      return result("checked", next, 1, "memory");
    }
    current = await read(mode);
  }
  return result("from_store", current.feed, 1, current.backend);
}
