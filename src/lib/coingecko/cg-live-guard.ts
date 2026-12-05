import "server-only";

import { ShortTtlCache } from "./cache";

/**
 * How long one `/api/cg-live/...` answer is shared. It matches the tape's 5s poll, so any number of
 * viewers of one tape (or one mint) cost at most one upstream round per interval.
 */
export const CG_LIVE_RESPONSE_TTL_MS = 5_000;

/**
 * Cache misses (upstream-capable answers) this route may start per minute, across all callers.
 * Six tracked RWA tapes polled every 5s need 72; the rest is headroom for token trade lookups.
 */
export const CG_LIVE_UPSTREAM_PER_MINUTE = 90;

/** Distinct paths kept; any mint can be asked for, so this cache is separate from the shared one. */
const CG_LIVE_CACHE_ENTRIES = 256;

export interface CgLiveCachedResponse {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

type CgLiveGuards = { cache: ShortTtlCache; windowUntil: number; used: number };
const store = globalThis as typeof globalThis & { __anonlCgLiveGuards?: CgLiveGuards };

function fresh(): CgLiveGuards {
  return { cache: new ShortTtlCache(CG_LIVE_CACHE_ENTRIES), windowUntil: 0, used: 0 };
}

function guards(): CgLiveGuards {
  store.__anonlCgLiveGuards ??= fresh();
  return store.__anonlCgLiveGuards;
}

export function resetCgLiveGuardsForTests(): void {
  store.__anonlCgLiveGuards = fresh();
}

/** Thrown inside the loader when the minute's upstream budget is spent. */
export class CgLiveBudgetError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super("cg-live upstream budget spent");
  }
}

/** Spends one unit of the route's per-minute budget, or throws with the seconds until it resets. */
function spendBudget(now: number): void {
  const g = guards();
  if (now >= g.windowUntil) {
    g.windowUntil = now + 60_000;
    g.used = 0;
  }
  if (g.used >= CG_LIVE_UPSTREAM_PER_MINUTE) {
    throw new CgLiveBudgetError(Math.max(1, Math.ceil((g.windowUntil - now) / 1000)));
  }
  g.used += 1;
}

/**
 * Serves `path` from the short shared cache, or builds it once (concurrent callers share the
 * in-flight build). Only a miss spends budget, and only when `spendsUpstream` (a keyless server
 * answers from saved samples, so it never spends or gets refused). Only 200 answers are cached.
 */
export async function loadCgLiveResponse(
  path: string,
  build: () => Promise<CgLiveCachedResponse>,
  opts: { spendsUpstream: boolean; now?: () => number },
): Promise<{ response: CgLiveCachedResponse; cacheHit: boolean }> {
  const { value, cacheHit } = await guards().cache.getOrLoad(
    `cg-live:${path}`,
    CG_LIVE_RESPONSE_TTL_MS,
    async () => {
      if (opts.spendsUpstream) spendBudget(opts.now?.() ?? Date.now());
      return build();
    },
    { shouldCache: (response) => response.status === 200 },
  );
  return { response: value, cacheHit };
}
