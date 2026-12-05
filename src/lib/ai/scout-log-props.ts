import "server-only";

import type { Coingecko } from "@coingecko/coingecko-typescript";
import { getCoinGeckoCache } from "@/lib/coingecko/cache";
import type { PoolScanMode } from "./pool-scan-card";
import { fetchPoolScanProps } from "./pool-scan-props";
import {
  advanceScoutFeed,
  buildScoutLogProps,
  createScoutFeed,
  type ScoutFeed,
  type ScoutLogCardProps,
} from "./scout-log-card";

/**
 * One Scout log result per mode is shared by every viewer for this long. The scan underneath
 * uses the pool scanner's own caches (60s list, 60s token info, 15s failure marker), so viewers
 * never multiply CoinGecko calls.
 */
export const SCOUT_LOG_TTL_MS = 60_000;

const globalFeeds = globalThis as unknown as { __anonlScoutFeeds?: Record<PoolScanMode, ScoutFeed> };

function feeds(): Record<PoolScanMode, ScoutFeed> {
  globalFeeds.__anonlScoutFeeds ??= { new: createScoutFeed("new"), trending: createScoutFeed("trending") };
  return globalFeeds.__anonlScoutFeeds;
}

/** Test hook: forget what this server has watched. */
export function resetScoutFeeds(): void {
  delete globalFeeds.__anonlScoutFeeds;
  getCoinGeckoCache().invalidate("anonl:scout-log:");
}

/**
 * Latest Scout log for `mode`. Runs server-side from the /scan scanner, needs no wallet and
 * posts nothing. Without a CoinGecko key the scan is the labelled saved sample and nothing is
 * compared. The feed lives in this server's memory, so a restart starts a new baseline.
 */
export async function fetchScoutLogProps(
  opts: { mode?: PoolScanMode; now?: () => number; /** Tests only. */ client?: Coingecko | null } = {},
): Promise<ScoutLogCardProps> {
  const mode = opts.mode ?? "new";
  const { value } = await getCoinGeckoCache().getOrLoad(`anonl:scout-log:${mode}`, SCOUT_LOG_TTL_MS, async () => {
    const scan = await fetchPoolScanProps({ mode, ...(opts.client !== undefined ? { client: opts.client } : {}), now: opts.now });
    const all = feeds();
    const { feed, status, added } = advanceScoutFeed(all[mode], scan, opts.now?.() ?? Date.now());
    all[mode] = feed;
    return buildScoutLogProps(feed, scan, status, added);
  });
  return value;
}
