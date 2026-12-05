import "server-only";

export interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  createdAt: number;
}

export interface CacheLoadResult<T> {
  value: T;
  cacheHit: boolean;
}

export class ShortTtlCache {
  private readonly store = new Map<string, CacheEntry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 500) {
    this.maxEntries = Math.max(16, maxEntries);
  }

  get<T>(key: string, now = Date.now()): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs: number, now = Date.now()): void {
    if (ttlMs <= 0) return;

    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      this.evictOldestOrExpired(now);
    }

    this.store.set(key, {
      value,
      createdAt: now,
      expiresAt: now + ttlMs,
    });
  }

  async getOrLoad<T>(
    key: string,
    ttlMs: number,
    loader: () => Promise<T>,
    options?: { bypassCache?: boolean; shouldCache?: (value: T) => boolean },
  ): Promise<CacheLoadResult<T>> {
    const bypass = options?.bypassCache ?? false;
    if (!bypass && ttlMs > 0) {
      const cached = this.get<T>(key);
      if (cached !== undefined) {
        return { value: cached, cacheHit: true };
      }
    }

    const pending = this.inflight.get(key);
    if (pending && !bypass) {
      const value = (await pending) as T;
      return { value, cacheHit: false };
    }

    const promise = (async () => {
      try {
        const value = await loader();
        const allowCache = options?.shouldCache ? options.shouldCache(value) : true;
        if (allowCache && ttlMs > 0) {
          this.set(key, value, ttlMs);
        }
        return value;
      } finally {
        this.inflight.delete(key);
      }
    })();

    if (!bypass) {
      this.inflight.set(key, promise);
    }

    const value = await promise;
    return { value, cacheHit: false };
  }

  invalidate(prefix?: string): void {
    if (!prefix) {
      this.store.clear();
      return;
    }
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  stats(now = Date.now()): { size: number; keys: string[] } {
    for (const [key, entry] of this.store.entries()) {
      if (entry.expiresAt <= now) {
        this.store.delete(key);
      }
    }
    return {
      size: this.store.size,
      keys: Array.from(this.store.keys()),
    };
  }

  private evictOldestOrExpired(now: number): void {
    for (const [key, entry] of this.store.entries()) {
      if (entry.expiresAt <= now) {
        this.store.delete(key);
      }
    }
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
  }
}

const globalCaches = globalThis as unknown as {
  __anonlCgCache?: ShortTtlCache;
  __anonlX4o2Cache?: ShortTtlCache;
  __anonlDossierCache?: ShortTtlCache;
};

export function getCoinGeckoCache(): ShortTtlCache {
  if (!globalCaches.__anonlCgCache) {
    globalCaches.__anonlCgCache = new ShortTtlCache(600);
  }
  return globalCaches.__anonlCgCache;
}

export function getX4o2Cache(): ShortTtlCache {
  if (!globalCaches.__anonlX4o2Cache) {
    globalCaches.__anonlX4o2Cache = new ShortTtlCache(300);
  }
  return globalCaches.__anonlX4o2Cache;
}

/**
 * Up to 7 entries per mint (info, pools, trades, OHLCV, top holders, top traders, holders chart) for
 * a full minute of the dossier's global new-mint budget (60), plus headroom, so an entry expires
 * (60s TTL) before FIFO eviction reaches it.
 */
export const DOSSIER_CACHE_ENTRIES = 520;

/**
 * Token dossier lookups take any mint, so they get their own small bounded cache: spraying mints
 * evicts only other dossier entries, never RWA, chart or scan data in the shared cache.
 */
export function getTokenDossierCache(): ShortTtlCache {
  if (!globalCaches.__anonlDossierCache) {
    globalCaches.__anonlDossierCache = new ShortTtlCache(DOSSIER_CACHE_ENTRIES);
  }
  return globalCaches.__anonlDossierCache;
}
