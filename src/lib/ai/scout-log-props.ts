import "server-only";

import type { Coingecko } from "@coingecko/coingecko-typescript";
import { after } from "next/server";
import { getCoinGeckoCache } from "@/lib/coingecko/cache";
import type { PoolScanCardProps, PoolScanMode } from "./pool-scan-card";
import { fetchPoolScanProps } from "./pool-scan-props";
import { followUpScoutPools, type ScoutFollowUpResult } from "./scout-follow-up";
import {
  readScoutFeed,
  rememberFeedInMemory,
  resetMemoryFeeds,
  writeScoutFeed,
  type ScoutStorageBackend,
} from "./scout-feed-store";
import { advanceScoutFeed, buildScoutLogProps, type ScoutLogCardProps } from "./scout-log-card";
import { SCOUT_FOLLOW_UP_MIN_INTERVAL_MS, SCOUT_OUTCOMES_MODE } from "./scout-outcomes";

/**
 * One Scout log result per mode is shared by every viewer of an instance for this long. The scan
 * underneath uses the pool scanner's own caches (60s list, 60s token info, 15s failure marker),
 * so viewers never multiply CoinGecko calls.
 */
export const SCOUT_LOG_TTL_MS = 60_000;

export interface ScoutLogResult {
  props: ScoutLogCardProps;
  /** Where the feed lives: Postgres (shared by the deployment) or this instance's memory. */
  storageBackend: ScoutStorageBackend;
  /** Findings this call added (0 when it lost the race or nothing changed). */
  added: number;
}

const readFollowUps = globalThis as unknown as {
  /** Bumped each time a mode's log is loaded, so a late follow-up never overwrites a newer result. */
  __anonlScoutLogGeneration?: Record<string, number>;
  __anonlScoutReadFollowUp?: Promise<ScoutFollowUpResult | null> | null;
};

function nextGeneration(mode: PoolScanMode): number {
  const gens = (readFollowUps.__anonlScoutLogGeneration ??= {});
  gens[mode] = (gens[mode] ?? 0) + 1;
  return gens[mode];
}

/** Test hook: forget what this instance has watched and the shared result cache. */
export function resetScoutFeeds(): void {
  resetMemoryFeeds();
  getCoinGeckoCache().invalidate("anonl:scout-log:");
  readFollowUps.__anonlScoutLogGeneration = {};
  readFollowUps.__anonlScoutReadFollowUp = null;
}

/** Tests and scripts: the read path's last background follow-up (null when none started). */
export function lastReadFollowUp(): Promise<ScoutFollowUpResult | null> | null {
  return readFollowUps.__anonlScoutReadFollowUp ?? null;
}

const cacheKey = (mode: PoolScanMode) => `anonl:scout-log:${mode}`;

/**
 * Read-through re-check of followed pools: started only when this read advanced the stored log
 * (so at most once per SCOUT_LOG_TTL_MS per instance, and only by the instance whose
 * compare-and-set won). It reuses the tick's followUpScoutPools with the tick's claim, so a tick
 * and readers on any instance never both send the batched call for the same window, and it
 * re-checks only pools first seen at least a minute ago. The reader never waits for it: the
 * reply is built from the stored state, and when the check lands this instance's cached result
 * for the newest-pools feed is rebuilt from the store, so the next reader sees it.
 */
function startReadFollowUp(args: {
  mode: PoolScanMode;
  generation: number;
  loadedAt: number;
  scan: PoolScanCardProps;
  status: ScoutLogCardProps["status"];
  added: number;
  backend: ScoutStorageBackend;
  opts: FetchScoutLogOptions;
}): void {
  const { mode, generation, loadedAt, scan, status, added, backend, opts } = args;
  const task = (async (): Promise<ScoutFollowUpResult | null> => {
    const out = await followUpScoutPools({
      mode: SCOUT_OUTCOMES_MODE,
      ...(opts.client !== undefined ? { client: opts.client } : {}),
      ...(opts.now ? { now: opts.now } : {}),
      minAgeMs: SCOUT_FOLLOW_UP_MIN_INTERVAL_MS,
      claim: true,
    });
    if (out.status === "checked" && mode === SCOUT_OUTCOMES_MODE) {
      // Let the cache store this load's own result first, then replace it with the checked feed.
      await new Promise((resolve) => setImmediate(resolve));
      const remaining = SCOUT_LOG_TTL_MS - (Date.now() - loadedAt);
      const again = await readScoutFeed(mode);
      if (remaining > 0 && again.backend === backend && readFollowUps.__anonlScoutLogGeneration?.[mode] === generation) {
        const scope = backend === "postgres" ? "database" : "server";
        const now = opts.now?.() ?? Date.now();
        const refreshed: ScoutLogResult = { props: buildScoutLogProps(again.feed, scan, status, added, { scope, now }), storageBackend: backend, added };
        getCoinGeckoCache().set(cacheKey(mode), refreshed, remaining);
      }
    }
    return out;
  })().catch(() => null);
  readFollowUps.__anonlScoutReadFollowUp = task;
  try {
    // Keeps a serverless function alive until the check is stored (no-op outside a request).
    after(task);
  } catch {
    /* outside a request scope (tests, scripts): the promise still runs */
  }
}

export interface FetchScoutLogOptions {
  mode?: PoolScanMode;
  now?: () => number;
  /** Tests only. */
  client?: Coingecko | null;
  /** false: do not start the read-through follow-up (the tick runs its own first). */
  followUp?: boolean;
}

/**
 * Advance the Scout log for `mode` once (at most once per SCOUT_LOG_TTL_MS per instance) and
 * return it. Runs server-side from the /scan scanner, needs no wallet and posts nothing. Without a
 * CoinGecko key the scan is the labelled saved sample and nothing is compared.
 *
 * With DATABASE_URL the feed is read from and written to `anonl_scout_feed` with a
 * compare-and-set, so instances share one baseline; an instance that loses the race serves the
 * stored feed. Any database error falls back to this instance's memory.
 *
 * A read that advances the stored log also starts the follow-up re-check of followed pools in
 * the background (see startReadFollowUp): the same step the cron tick runs, without the reader
 * waiting for it. Without CRON_SECRET this is what keeps "Then vs now" and the scorecard moving.
 */
export async function fetchScoutLog(opts: FetchScoutLogOptions = {}): Promise<ScoutLogResult> {
  const mode = opts.mode ?? "new";
  const { value } = await getCoinGeckoCache().getOrLoad(cacheKey(mode), SCOUT_LOG_TTL_MS, async (): Promise<ScoutLogResult> => {
    const generation = nextGeneration(mode);
    const loadedAt = Date.now();
    const stored = await readScoutFeed(mode);
    const scan = await fetchPoolScanProps({ mode, ...(opts.client !== undefined ? { client: opts.client } : {}), now: opts.now });
    const now = opts.now?.() ?? Date.now();
    const step = advanceScoutFeed(stored.feed, scan, now);
    let { feed, status, added } = step;
    let backend = stored.backend;

    if (step.feed !== stored.feed) {
      if (backend === "postgres") {
        const write = await writeScoutFeed(step.feed, stored.version);
        if (write === "lost_race") {
          // Another instance advanced the feed between our read and write: serve what it stored.
          const again = await readScoutFeed(mode);
          if (again.backend === "postgres") {
            feed = again.feed;
            status = "from_store";
            added = 0;
          } else {
            // The re-read failed: nothing stored can be shown, so serve this scan from memory.
            backend = "memory";
          }
        } else if (write === "error") {
          backend = "memory";
        }
      }
      rememberFeedInMemory(feed);
    }

    const scope = backend === "postgres" ? "database" : "server";
    // This read advanced the stored log (a live, newer scan whose write won): re-check followed pools.
    if (step.feed !== stored.feed && status !== "from_store" && opts.followUp !== false) {
      startReadFollowUp({ mode, generation, loadedAt, scan, status, added, backend, opts });
    }
    return { props: buildScoutLogProps(feed, scan, status, added, { scope, now }), storageBackend: backend, added };
  });
  return value;
}

/** The card props only (chat and tests). */
export async function fetchScoutLogProps(opts: FetchScoutLogOptions = {}): Promise<ScoutLogCardProps> {
  return (await fetchScoutLog(opts)).props;
}
