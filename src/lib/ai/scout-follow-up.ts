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
 * Scout tick step: re-read every pool the scout logged as new (at most SCOUT_FOLLOW_MAX, first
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
  | "from_store";

export interface ScoutFollowUpResult {
  mode: PoolScanMode;
  status: ScoutFollowUpStatus;
  followed: number;
  /** CoinGecko requests this step made (0 or 1). */
  coingeckoCalls: number;
  tracked: number;
  liquidityGone: number;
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

function withReadings(feed: ScoutFeed, readings: ReadonlyMap<string, ScoutPoolReading>, checkedAt: string, now: number): ScoutFeed {
  return { ...feed, followed: applyFollowUp(pruneFollowed(feed.followed ?? [], now), readings, checkedAt), followCheckedAt: checkedAt };
}

export async function followUpScoutPools(
  opts: {
    mode?: PoolScanMode;
    now?: () => number;
    /** Tests only: null = no key. */
    client?: Coingecko | null;
    /** Tests only. */
    read?: typeof readScoutFeed;
    write?: typeof writeScoutFeed;
  } = {},
): Promise<ScoutFollowUpResult> {
  const mode = opts.mode ?? "new";
  const read = opts.read ?? readScoutFeed;
  const write = opts.write ?? writeScoutFeed;
  const now = opts.now?.() ?? Date.now();
  const stored = await read(mode);
  const result = (status: ScoutFollowUpStatus, feed: ScoutFeed, calls: number, backend: ScoutStorageBackend = stored.backend): ScoutFollowUpResult => ({
    mode,
    status,
    coingeckoCalls: calls,
    storageBackend: backend,
    ...counts(feed),
  });

  const list = pruneFollowed(stored.feed.followed ?? [], now);
  if (list.length === 0) return result("nothing_followed", stored.feed, 0);
  const client = opts.client !== undefined ? opts.client : getCoinGeckoClient();
  if (!client) return result("no_key", stored.feed, 0);
  if (checkedRecently(stored.feed, now)) return result("recent", stored.feed, 0);

  let readings: Map<string, ScoutPoolReading> | null;
  try {
    readings = await fetchSolanaPoolsMulti(client, list);
  } catch {
    readings = null;
  }
  if (!readings) return result("not_live", stored.feed, 1);

  const checkedAt = new Date(now).toISOString();
  let current: StoredScoutFeed = stored;
  // One retry: a lost race usually means the scan step (or another instance's) wrote in between.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0 && hasCheckAtOrAfter(current.feed, checkedAt)) return result("from_store", current.feed, 1, current.backend);
    const next = withReadings(current.feed, readings, checkedAt, now);
    if (current.backend !== "postgres") {
      rememberFeedInMemory(next);
      return result("checked", next, 1, "memory");
    }
    const outcome = await write(next, current.version);
    if (outcome === "written") {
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
