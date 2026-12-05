import "server-only";

import type { Coingecko } from "@coingecko/coingecko-typescript";
import { getCoinGeckoCache } from "@/lib/coingecko/cache";
import type { PoolScanMode } from "./pool-scan-card";
import { fetchPoolScanProps } from "./pool-scan-props";
import {
  readScoutFeed,
  rememberFeedInMemory,
  resetMemoryFeeds,
  writeScoutFeed,
  type ScoutStorageBackend,
} from "./scout-feed-store";
import { advanceScoutFeed, buildScoutLogProps, type ScoutLogCardProps } from "./scout-log-card";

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

/** Test hook: forget what this instance has watched and the shared result cache. */
export function resetScoutFeeds(): void {
  resetMemoryFeeds();
  getCoinGeckoCache().invalidate("anonl:scout-log:");
}

/**
 * Advance the Scout log for `mode` once (at most once per SCOUT_LOG_TTL_MS per instance) and
 * return it. Runs server-side from the /scan scanner, needs no wallet and posts nothing. Without a
 * CoinGecko key the scan is the labelled saved sample and nothing is compared.
 *
 * With DATABASE_URL the feed is read from and written to `anonl_scout_feed` with a
 * compare-and-set, so instances share one baseline; an instance that loses the race serves the
 * stored feed. Any database error falls back to this instance's memory.
 */
export async function fetchScoutLog(
  opts: { mode?: PoolScanMode; now?: () => number; /** Tests only. */ client?: Coingecko | null } = {},
): Promise<ScoutLogResult> {
  const mode = opts.mode ?? "new";
  const { value } = await getCoinGeckoCache().getOrLoad(`anonl:scout-log:${mode}`, SCOUT_LOG_TTL_MS, async (): Promise<ScoutLogResult> => {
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
    return { props: buildScoutLogProps(feed, scan, status, added, { scope, now }), storageBackend: backend, added };
  });
  return value;
}

/** The card props only (chat and tests). */
export async function fetchScoutLogProps(
  opts: { mode?: PoolScanMode; now?: () => number; client?: Coingecko | null } = {},
): Promise<ScoutLogCardProps> {
  return (await fetchScoutLog(opts)).props;
}
