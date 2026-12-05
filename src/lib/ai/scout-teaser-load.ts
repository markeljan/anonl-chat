import "server-only";

import { readScoutFeed } from "./scout-feed-store";
import { buildScoutTeaser, type ScoutTeaser } from "./scout-teaser";

/** The page never waits longer than this for the stored feed; past it, the recorded sample shows. */
export const SCOUT_TEASER_READ_TIMEOUT_MS = 400;

/**
 * One read of the stored Scout log feed (a single SELECT with DATABASE_URL, else this instance's
 * memory). No CoinGecko call. Any error or a slow database falls back to the recorded sample.
 */
export async function loadScoutTeaser(
  now = Date.now(),
  read: typeof readScoutFeed = readScoutFeed,
  timeoutMs = SCOUT_TEASER_READ_TIMEOUT_MS,
): Promise<ScoutTeaser | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    const stored = await Promise.race([read("new").catch(() => null), timeout]);
    return buildScoutTeaser(stored?.feed ?? null, now);
  } catch {
    return buildScoutTeaser(null, now);
  } finally {
    clearTimeout(timer);
  }
}
