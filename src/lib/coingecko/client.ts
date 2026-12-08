import "server-only";

import { Coingecko } from "@coingecko/coingecko-typescript";
import type { NewsGetResponse } from "@coingecko/coingecko-typescript/resources/news";
import type { TrendingGetResponse } from "@coingecko/coingecko-typescript/resources/search/trending";

import type { DataSourceHealth } from "@/contracts/board";
import type { UnifiedAlphaFeedItem } from "@/contracts/coingecko";
import { isLoopbackHttpUrl } from "@/lib/http/loopback-url";
import { getCoinGeckoCache } from "./cache";
import {
  COINGECKO_ATTRIBUTION,
  SAMPLE_COINGECKO_NEWS,
  SAMPLE_COINGECKO_TRENDING,
  SAMPLE_SNAPSHOT_TIMESTAMP,
  resolveSampleFallbackForPath,
} from "./sample-fallback";

export const COINGECKO_PRO_BASE_URL = "https://pro-api.coingecko.com/api/v3";

/**
 * Pro API origin used by `cgFetchJson` and the SDK client.
 * `COINGECKO_PRO_BASE_URL` is honored only when it is a loopback HTTP URL; anything else
 * (including look-alike hosts) keeps the public Pro host so the real key is not redirected.
 */
export function resolveCoinGeckoProBaseUrl(): string {
  const override = process.env.COINGECKO_PRO_BASE_URL?.trim();
  if (override && isLoopbackHttpUrl(override)) return override.replace(/\/+$/, "");
  return COINGECKO_PRO_BASE_URL;
}

export type DataFreshness = "live" | "partly_saved" | "saved_sample";

export interface CoinGeckoFetchResult<T> {
  data: T;
  dataFreshness: "live" | "saved_sample";
  status: number;
  cacheHit: boolean;
  rateLimited: boolean;
  error?: string;
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const BLIP_RETRY_MAX_MS = 2_000;
const BLIP_RETRY_STATUSES = new Set([502, 503, 504]);

function isTimeoutOrAbort(err: unknown): boolean {
  let current: unknown = err;
  for (let i = 0; i < 4 && current && typeof current === "object"; i++) {
    const name = (current as { name?: string }).name;
    if (name === "TimeoutError" || name === "AbortError") return true;
    const code = (current as { code?: string }).code;
    if (code === "ABORT_ERR" || code === "UND_ERR_ABORTED" || code === "ETIMEDOUT") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

function isThrownNetworkError(err: unknown): boolean {
  if (isTimeoutOrAbort(err)) return false;
  if (err instanceof TypeError) return true;
  let current: unknown = err;
  for (let i = 0; i < 4 && current && typeof current === "object"; i++) {
    const code = (current as { code?: string }).code;
    if (code === "ECONNRESET" || code === "ECONNREFUSED" || code === "EPIPE" || code === "UND_ERR_SOCKET") {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * One immediate retry for a cheap blip: a thrown network error, or 502/503/504 in under 2s.
 * Never retries 429, 401/403, or a timeout. Backoff is 0ms (must stay ≤300ms). SDK `maxRetries` stays 0.
 */
function wrapFetchWithOneBlipRetry(fetchImpl: FetchLike): FetchLike {
  return async (input, init) => {
    const safeInit: RequestInit = { ...init, redirect: "error" };
    const started = Date.now();
    try {
      const res = await fetchImpl(input, safeInit);
      if (BLIP_RETRY_STATUSES.has(res.status) && Date.now() - started < BLIP_RETRY_MAX_MS) {
        return await fetchImpl(input, safeInit);
      }
      return res;
    } catch (err) {
      if (!isThrownNetworkError(err) || Date.now() - started >= BLIP_RETRY_MAX_MS) throw err;
      return await fetchImpl(input, safeInit);
    }
  };
}

export interface CoinGeckoClientOptions {
  apiKey?: string | null;
  fetchImpl?: FetchLike;
}

export function resolveCoinGeckoApiKey(overrideKey?: string | null): string | null {
  const candidate =
    overrideKey !== undefined
      ? overrideKey
      : process.env.COINGECKO_API_KEY ?? process.env.COINGECKO_PRO_API_KEY;
  const trimmed = candidate?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

export function hasCoinGeckoApiKey(overrideKey?: string | null): boolean {
  return resolveCoinGeckoApiKey(overrideKey) !== null;
}

/**
 * Creates an authenticated CoinGecko Pro SDK client when an API key is present.
 * Returns null without throwing if no key is configured so callers can cleanly
 * fall back to saved_sample snapshots.
 */
export function getCoinGeckoClient(options?: CoinGeckoClientOptions): Coingecko | null {
  const apiKey = resolveCoinGeckoApiKey(options?.apiKey);
  if (!apiKey) {
    return null;
  }

  const baseURL = resolveCoinGeckoProBaseUrl();
  const usingOverride = baseURL !== COINGECKO_PRO_BASE_URL;
  const fetchImpl = wrapFetchWithOneBlipRetry(options?.fetchImpl ?? fetch);
  return new Coingecko({
    proAPIKey: apiKey,
    // An explicit baseURL cannot be combined with `environment`. `baseURL: null` keeps the Pro
    // environment even if COINGECKO_BASE_URL is set in the process (the SDK would otherwise throw).
    ...(usingOverride ? { baseURL } : { environment: "pro" as const, baseURL: null }),
    // SDK does not retry. wrapFetchWithOneBlipRetry covers a cheap network/502–504 blip once.
    maxRetries: 0,
    timeout: 12_000,
    fetch: fetchImpl as typeof fetch,
  });
}

/**
 * Strips `no_honeypot` from megafilter checks when targeting Solana because
 * CoinGecko `/onchain/pools/megafilter` does not support `no_honeypot` on Solana.
 */
export function sanitizeMegafilterChecksForNetworks(
  networks: string | undefined,
  checks: string | undefined,
): string {
  const normalizedNetworks = (networks ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const includesSolana = normalizedNetworks.includes("solana");

  const tokens = (checks ?? "good_gt_score")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const filtered = includesSolana
    ? tokens.filter((check) => check.toLowerCase() !== "no_honeypot")
    : tokens;

  return filtered.length > 0 ? filtered.join(",") : "good_gt_score";
}

export function sanitizeCoinGeckoPath(rawPath: string): string {
  const trimmed = rawPath.trim().replace(/^\/+/, "").replace(/\/+$/, "");
  if (!trimmed || trimmed.includes("..") || /^https?:/i.test(trimmed) || trimmed.includes("\\")) {
    throw new Error("Invalid CoinGecko API path");
  }
  if (!/^[a-zA-Z0-9_./-]+$/.test(trimmed)) {
    throw new Error("Invalid characters in CoinGecko API path");
  }
  return trimmed;
}

export function sanitizeCoinGeckoQuery(
  cleanPath: string,
  params?: Record<string, string | number | boolean | undefined | null>,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!params) return out;

  for (const [key, val] of Object.entries(params)) {
    if (val === undefined || val === null || val === "") continue;
    const lowerKey = key.toLowerCase();
    // Never accept caller-supplied API keys or raw redirect params
    if (
      lowerKey === "x_cg_pro_api_key" ||
      lowerKey === "x_cg_demo_api_key" ||
      lowerKey === "api_key" ||
      lowerKey === "raw"
    ) {
      continue;
    }
    out[key] = String(val);
  }

  if (cleanPath === "onchain/pools/megafilter") {
    const networks = out.networks ?? "solana";
    if (networks.toLowerCase().includes("solana")) {
      const mergedChecks = [out.checks, out["checks[]"]].filter(Boolean).join(",");
      delete out["checks[]"];
      out.checks = sanitizeMegafilterChecksForNetworks(networks, mergedChecks || undefined);
      delete out.include_unknown_honeypot_tokens;
    }
  }

  return out;
}

export function redactErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const apiKey = resolveCoinGeckoApiKey();
  let safe = raw;
  if (apiKey) {
    safe = safe.split(apiKey).join("[REDACTED]");
  }
  return safe.replace(/CG-[A-Za-z0-9_-]+/g, "[REDACTED]");
}

/**
 * How long `cgFetchJson` remembers a 5xx, 429 or network failure for one URL, so a failing upstream
 * path is not refetched on every request. Callers get the saved-sample fallback meanwhile.
 */
export const CG_FETCH_FAILURE_TTL_MS = 8_000;

type CachedFetchFailure = { status: number; error: string };

function cgFetchFailureCacheKey(cacheKey: string): string {
  return `cgfail:${cacheKey}`;
}

/** 429, any 5xx, or no HTTP status at all (network error or timeout, reported as 502). */
export function isTransientUpstreamFailure(status: number): boolean {
  return status === 429 || status >= 500;
}

/** Failures remembered per URL so a 401/403 "not on plan" or a 429/5xx cannot re-fire every request. */
export function isRememberedUpstreamFailure(status: number): boolean {
  return status === 401 || status === 403 || isTransientUpstreamFailure(status);
}

/**
 * Direct Pro API fetch helper with short-TTL caching and automatic fallback
 * to saved_sample snapshots when the API key is missing or upstream fails/rate-limits.
 */
export async function cgFetchJson<T>(
  rawPath: string,
  query?: Record<string, string | number | boolean | undefined | null>,
  options?: {
    ttlMs?: number;
    bypassCache?: boolean;
    apiKey?: string | null;
    fetchImpl?: FetchLike;
    fallback?: () => T;
  },
): Promise<CoinGeckoFetchResult<T | null>> {
  const cleanPath = sanitizeCoinGeckoPath(rawPath);
  const cleanQuery = sanitizeCoinGeckoQuery(cleanPath, query);
  const qs = new URLSearchParams(cleanQuery).toString();
  const cacheKey = `cg:${cleanPath}?${qs}`;
  const ttlMs = options?.ttlMs ?? 15_000;
  const apiKey = resolveCoinGeckoApiKey(options?.apiKey);

  const fallbackValue = (): T | null => {
    if (options?.fallback) return options.fallback();
    return resolveSampleFallbackForPath(cleanPath, cleanQuery) as T | null;
  };

  if (!apiKey) {
    return {
      data: fallbackValue(),
      dataFreshness: "saved_sample",
      status: 200,
      cacheHit: false,
      rateLimited: false,
      error: "Live market data is unavailable",
    };
  }

  const cache = getCoinGeckoCache();
  const fetchFn = options?.fetchImpl ?? fetch;
  const failureKey = cgFetchFailureCacheKey(cacheKey);

  if (!options?.bypassCache) {
    const failed = cache.get<CachedFetchFailure>(failureKey);
    if (failed !== undefined) {
      return {
        data: fallbackValue(),
        dataFreshness: "saved_sample",
        status: failed.status,
        cacheHit: true,
        rateLimited: failed.status === 429,
        error: failed.error,
      };
    }
  }

  try {
    const { value, cacheHit } = await cache.getOrLoad(
      cacheKey,
      ttlMs,
      async () => {
        const url = `${resolveCoinGeckoProBaseUrl()}/${cleanPath}${qs ? `?${qs}` : ""}`;
        const res = await fetchFn(url, {
          method: "GET",
          headers: {
            Accept: "application/json",
            "x-cg-pro-api-key": apiKey,
          },
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
        });

        if (!res.ok) {
          const err = new Error(`CoinGecko Pro upstream returned HTTP ${res.status}`);
          (err as Error & { status?: number }).status = res.status;
          throw err;
        }

        const json = (await res.json()) as T;
        return json;
      },
      {
        bypassCache: options?.bypassCache,
        shouldCache: (v) => v !== null && v !== undefined,
      },
    );

    return {
      data: value,
      dataFreshness: "live",
      status: 200,
      cacheHit,
      rateLimited: false,
    };
  } catch (err) {
    const status = (err as Error & { status?: number }).status ?? 502;
    const error = redactErrorMessage(err);
    // 429/5xx/network and plan refusals (401/403) are remembered; a 404 or other 4xx is never cached.
    if (!options?.bypassCache && isRememberedUpstreamFailure(status)) {
      cache.set<CachedFetchFailure>(failureKey, { status, error }, CG_FETCH_FAILURE_TTL_MS);
    }
    return {
      data: fallbackValue(),
      dataFreshness: "saved_sample",
      status,
      cacheHit: false,
      rateLimited: status === 429,
      error,
    };
  }
}

/** Brief negative cache so a 429/5xx does not re-fire on every 5s client poll. */
export const COINGECKO_UPSTREAM_FAILURE_TTL_MS = 15_000;

function upstreamFailureCacheKey(cacheKey: string): string {
  return `fail:${cacheKey}`;
}

export async function runWithFallback<T>(
  cacheKey: string,
  ttlMs: number,
  liveLoader: (client: Coingecko) => Promise<T>,
  fallbackLoader: () => T,
  options?: {
    bypassCache?: boolean;
    client?: Coingecko | null;
    apiKey?: string | null;
  },
): Promise<{ data: T; dataFreshness: "live" | "saved_sample"; cacheHit: boolean; error?: string }> {
  const client = options?.client !== undefined ? options.client : getCoinGeckoClient({ apiKey: options?.apiKey });
  if (!client) {
    return {
      data: fallbackLoader(),
      dataFreshness: "saved_sample",
      cacheHit: false,
      error: "Live market data is unavailable",
    };
  }

  const cache = getCoinGeckoCache();
  const failureKey = upstreamFailureCacheKey(cacheKey);
  if (!options?.bypassCache) {
    const cachedError = cache.get<string>(failureKey);
    if (cachedError !== undefined) {
      return {
        data: fallbackLoader(),
        dataFreshness: "saved_sample",
        cacheHit: true,
        error: cachedError,
      };
    }
  }

  try {
    const { value, cacheHit } = await cache.getOrLoad(
      cacheKey,
      ttlMs,
      () => liveLoader(client),
      { bypassCache: options?.bypassCache },
    );
    return {
      data: value,
      dataFreshness: "live",
      cacheHit,
    };
  } catch (err) {
    const error = redactErrorMessage(err);
    if (!options?.bypassCache) {
      cache.set(failureKey, error, COINGECKO_UPSTREAM_FAILURE_TTL_MS);
    }
    return {
      data: fallbackLoader(),
      dataFreshness: "saved_sample",
      cacheHit: false,
      error,
    };
  }
}

export async function fetchCoinGeckoAlphaFeeds(options?: {
  client?: Coingecko | null;
  apiKey?: string | null;
  bypassCache?: boolean;
}): Promise<{
  items: UnifiedAlphaFeedItem[];
  dataFreshness: DataFreshness;
  health: DataSourceHealth;
}> {
  const [newsRes, trendingRes] = await Promise.all([
    runWithFallback<NewsGetResponse>(
      "cg:news:en:10",
      60_000,
      (cg) => cg.news.get({ language: "en", per_page: 10 }),
      () => SAMPLE_COINGECKO_NEWS,
      options,
    ),
    runWithFallback<TrendingGetResponse>(
      "cg:search:trending",
      45_000,
      (cg) => cg.search.trending.get(),
      () => SAMPLE_COINGECKO_TRENDING,
      options,
    ),
  ]);

  const items: UnifiedAlphaFeedItem[] = [];
  const newsList = Array.isArray(newsRes.data) ? newsRes.data : [];
  const trendingCoins = Array.isArray(trendingRes.data?.coins) ? trendingRes.data.coins : [];

  for (const article of newsList.slice(0, 8)) {
    const related = Array.isArray(article.related_coin_ids) ? article.related_coin_ids : [];
    items.push({
      id: `cg-news-${Buffer.from(article.url || article.title).toString("base64url").slice(0, 16)}`,
      source: "coingecko_news",
      title: article.title,
      summary: `${article.source_name || "CoinGecko"} (${article.type}) — ${related.slice(0, 3).join(", ") || "Market Update"}`,
      handle: article.author || article.source_name || "CoinGecko",
      relatedCoinIds: related,
      url: article.url,
      publishedAt: article.posted_at || SAMPLE_SNAPSHOT_TIMESTAMP,
      attributionLabel: COINGECKO_ATTRIBUTION.sourceLabel,
    });
  }

  for (const entry of trendingCoins.slice(0, 6)) {
    const c = entry.item;
    if (!c?.id || !c.symbol) continue;
    const change24h = c.data?.price_change_percentage_24h?.usd ?? null;
    items.push({
      id: `cg-trending-${c.id}`,
      source: "coingecko_trending",
      title: `${c.name} (${c.symbol.toUpperCase()}) Trending #${(c.score ?? 0) + 1}`,
      summary: c.data?.content?.description ?? `Market Cap ${c.data?.market_cap ?? "N/A"} • 24h Vol ${c.data?.total_volume ?? "N/A"}`,
      relatedCoinIds: [c.id],
      symbol: c.symbol.toUpperCase(),
      priceDeltaSincePostPct: typeof change24h === "number" ? Number(change24h.toFixed(2)) : null,
      url: `https://www.coingecko.com/en/coins/${encodeURIComponent(c.slug || c.id)}`,
      publishedAt: new Date().toISOString(),
      attributionLabel: COINGECKO_ATTRIBUTION.sourceLabel,
    });
  }

  const bothLive = newsRes.dataFreshness === "live" && trendingRes.dataFreshness === "live";
  const bothSaved = newsRes.dataFreshness === "saved_sample" && trendingRes.dataFreshness === "saved_sample";
  const dataFreshness: DataFreshness = bothLive ? "live" : bothSaved ? "saved_sample" : "partly_saved";

  const health: DataSourceHealth = {
    id: "coingecko_pro",
    label: "CoinGecko Pro",
    status: bothLive ? "live" : bothSaved ? "cached" : "degraded",
    ticksPerMin: bothLive ? 24 : 6,
    lastEventAt: items[0]?.publishedAt ?? SAMPLE_SNAPSHOT_TIMESTAMP,
    endpoint: "/api/coingecko",
  };

  return { items, dataFreshness, health };
}
