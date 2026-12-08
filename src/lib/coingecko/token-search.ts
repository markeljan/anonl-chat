import "server-only";

import type { Coingecko } from "@coingecko/coingecko-typescript";

import { isValidSolanaMint } from "@/lib/ai/token-dossier-card";
import {
  TOKEN_SEARCH_MAX_CANDIDATES,
  isThinVolumePool,
  normalizeTokenSearchQuery,
  type TokenSearchCandidate,
} from "@/lib/ai/token-search-card";
import { sanitizeUpstreamText } from "@/lib/http/text";
import { getTokenDossierCache } from "./cache";
import { getCoinGeckoClient } from "./client";
import {
  DOSSIER_FAILURE_TTL_MS,
  TOP_POOL_MIN_VOLUME_TO_RESERVE,
  TOP_POOL_RESERVE_CHECK_USD,
  admitDossierLookup,
  isDossierBreakerOpen,
  openDossierBreaker,
} from "./token-dossier";

/** Thrown for a query with fewer than two letters or digits after sanitizing. Its message is fixed. */
export class InvalidTokenSearchQueryError extends Error {
  constructor() {
    super("Expected a token name or ticker (at least 2 letters or digits)");
    this.name = "InvalidTokenSearchQueryError";
  }
}

/** CoinGecko caches /onchain/search/pools for 30s on paid plans (docs CacheInfo). */
export const TOKEN_SEARCH_TTL_MS = 30_000;

export interface ParsedTokenSearch {
  candidates: TokenSearchCandidate[];
  /** Distinct tokens matched before the cap. */
  total: number;
}

export type SolanaTokenSearchResult =
  | ({ kind: "ok"; query: string; asOf: string } & ParsedTokenSearch)
  | { kind: "no_match"; query: string; asOf: string }
  | { kind: "busy"; query: string; retryAfterSeconds: number }
  /**
   * Nothing to show. cause no_key: this server has no CoinGecko key, so nothing was searched.
   * cause upstream: a keyed server asked CoinGecko and it did not answer (network error, 5xx,
   * 429, or the shared 429 breaker / failure cache is still open): worth retrying.
   */
  | { kind: "unavailable"; query: string; rateLimited: boolean; cause: "no_key" | "upstream" };

export interface SolanaTokenSearchOptions {
  client?: Coingecko | null;
  apiKey?: string | null;
  bypassCache?: boolean;
  now?: () => number;
  /** Per-caller budget key (the route's per-IP rate-limit key), shared with the dossier budget. */
  callerKey?: string;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function nonNegative(raw: unknown): number {
  if (typeof raw !== "string" && typeof raw !== "number") return 0;
  if (typeof raw === "string" && raw.trim() === "") return 0;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Letters and digits only, lowercased: "Moo Deng" and "MOODENG" compare equal. */
function matchKey(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function relId(rel: unknown): string {
  const id = isObj(rel) && isObj(rel.data) ? rel.data.id : undefined;
  return typeof id === "string" ? id : "";
}

interface SideToken {
  mint: string;
  symbol: string;
  name: string;
  coingeckoCoinId: string | null;
}

interface PoolFact {
  address: string;
  name: string;
  dexId: string;
  liquidityUsd: number;
  volume24hUsd: number;
  createdAt: string | null;
  unbacked: boolean;
}

function sideToken(rel: unknown, included: Map<string, Obj>): SideToken | null {
  const id = relId(rel);
  if (!id.startsWith("solana_")) return null;
  const inc = included.get(id);
  const mint = typeof inc?.address === "string" ? inc.address : id.slice("solana_".length);
  if (!isValidSolanaMint(mint)) return null;
  const coinId = typeof inc?.coingecko_coin_id === "string" && /^[a-z0-9-]{1,120}$/.test(inc.coingecko_coin_id) ? inc.coingecko_coin_id : null;
  return {
    mint,
    symbol: sanitizeUpstreamText(inc?.symbol, 40) || "?",
    name: sanitizeUpstreamText(inc?.name, 80),
    coingeckoCoinId: coinId,
  };
}

/**
 * Stated liquidity with almost no trading behind it: the dossier's TOP_POOL_RULE (over $10M, under
 * 1% traded in 24h) or the thin-volume rule ($100K or more, under 0.01% traded in 24h).
 */
function isUnbacked(liquidityUsd: number, volume24hUsd: number): boolean {
  return (
    (liquidityUsd > TOP_POOL_RESERVE_CHECK_USD && volume24hUsd < liquidityUsd * TOP_POOL_MIN_VOLUME_TO_RESERVE) ||
    isThinVolumePool(liquidityUsd, volume24hUsd)
  );
}

/** Ticker collision key: uppercase, ignoring a leading `$` so `$WIF` and `Wif` count as the same ticker. */
function tickerKey(symbol: string): string {
  return symbol.replace(/^\$+/, "").trim().toUpperCase() || symbol.toUpperCase();
}

/**
 * CoinGecko search results (pools) to de-duplicated candidate tokens. A pool side (base or quote)
 * is a candidate when every word of the query appears in its symbol or name (letters and digits
 * only, any case); tokens that merely share a pool with a match are not listed. Each candidate
 * keeps its deepest counted pool; see TOKEN_SEARCH_RANKING_RULE for the order (the sort below is
 * that rule, key for key). Malformed entries
 * are skipped.
 */
export function parseTokenSearchResponse(raw: unknown, query: string): ParsedTokenSearch {
  const data = isObj(raw) && Array.isArray(raw.data) ? raw.data : [];
  const included = new Map<string, Obj>();
  if (isObj(raw) && Array.isArray(raw.included)) {
    for (const item of raw.included) {
      if (isObj(item) && typeof item.id === "string" && isObj(item.attributes)) included.set(item.id, item.attributes);
    }
  }
  const words = query.split(/\s+/).map(matchKey).filter(Boolean);
  const whole = matchKey(query);
  const isExact = (t: SideToken) => whole !== "" && (matchKey(t.symbol) === whole || matchKey(t.name) === whole);
  const isMatch = (t: SideToken) => {
    const symbol = matchKey(t.symbol);
    const name = matchKey(t.name);
    return words.length > 0 && words.every((w) => symbol.includes(w) || name.includes(w));
  };
  const matched = new Map<string, { token: SideToken; pools: PoolFact[] }>();

  for (const item of data) {
    if (!isObj(item) || typeof item.id !== "string" || !item.id.startsWith("solana_")) continue;
    const attr = isObj(item.attributes) ? item.attributes : null;
    const rel = isObj(item.relationships) ? item.relationships : null;
    if (!attr || !rel || typeof attr.address !== "string" || !isValidSolanaMint(attr.address)) continue;
    const liquidityUsd = nonNegative(attr.reserve_in_usd);
    const volume24hUsd = nonNegative(isObj(attr.volume_usd) ? attr.volume_usd.h24 : undefined);
    const created = typeof attr.pool_created_at === "string" && Number.isFinite(Date.parse(attr.pool_created_at)) ? attr.pool_created_at.slice(0, 40) : null;
    const pool: PoolFact = {
      address: attr.address,
      name: sanitizeUpstreamText(attr.name, 80),
      dexId: sanitizeUpstreamText(relId(rel.dex), 64) || "unknown",
      liquidityUsd,
      volume24hUsd,
      createdAt: created,
      unbacked: isUnbacked(liquidityUsd, volume24hUsd),
    };
    const sides = [sideToken(rel.base_token, included), sideToken(rel.quote_token, included)].filter((t): t is SideToken => t !== null);
    for (const token of sides) {
      if (!isMatch(token)) continue;
      const entry = matched.get(token.mint) ?? { token, pools: [] };
      if (!entry.pools.some((p) => p.address === pool.address)) entry.pools.push(pool);
      matched.set(token.mint, entry);
    }
  }

  const all = [...matched.values()].map(({ token, pools }) => {
    const counted = pools.filter((p) => !p.unbacked);
    const pickFrom = counted.length > 0 ? counted : pools;
    const deepest = pickFrom.reduce((a, b) => (b.liquidityUsd > a.liquidityUsd ? b : a));
    const listed = token.coingeckoCoinId !== null;
    return {
      token,
      deepest,
      poolsInResults: Math.min(20, pools.length),
      liquidityUnbacked: counted.length === 0,
      listed,
      listedExact: listed && isExact(token),
    };
  });
  all.sort(
    (a, b) =>
      Number(a.liquidityUnbacked) - Number(b.liquidityUnbacked) ||
      Number(b.listed) - Number(a.listed) ||
      Number(b.listedExact) - Number(a.listedExact) ||
      b.deepest.liquidityUsd - a.deepest.liquidityUsd ||
      (a.token.mint < b.token.mint ? -1 : a.token.mint > b.token.mint ? 1 : 0),
  );
  const tickerCounts = new Map<string, number>();
  for (const c of all) {
    const key = tickerKey(c.token.symbol);
    tickerCounts.set(key, (tickerCounts.get(key) ?? 0) + 1);
  }

  const candidates = all.slice(0, TOKEN_SEARCH_MAX_CANDIDATES).map(
    (c): TokenSearchCandidate => ({
      mint: c.token.mint,
      symbol: c.token.symbol,
      name: c.token.name,
      coingeckoCoinId: c.token.coingeckoCoinId,
      poolAddress: c.deepest.address,
      poolName: c.deepest.name,
      dexId: c.deepest.dexId,
      liquidityUsd: c.deepest.liquidityUsd,
      volume24hUsd: c.deepest.volume24hUsd,
      poolCreatedAt: c.deepest.createdAt,
      poolsInResults: c.poolsInResults,
      liquidityUnbacked: c.liquidityUnbacked,
      sameTickerCount: Math.min(20, tickerCounts.get(tickerKey(c.token.symbol)) ?? 1),
    }),
  );
  return { candidates, total: Math.min(40, all.length) };
}

function statusOf(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

interface CachedFailure {
  status: number | undefined;
}

/**
 * One CoinGecko call per search (`GET /onchain/search/pools?query=…&network=solana&include=
 * base_token,quote_token`), cached for TOKEN_SEARCH_TTL_MS per query. Shares the dossier's
 * per-caller budget, failure cache length and account-wide 429 breaker. Upstream error text is
 * never surfaced. Without an API key nothing is searched (`unavailable`): no invented results.
 */
export async function searchSolanaTokens(rawQuery: string, opts: SolanaTokenSearchOptions = {}): Promise<SolanaTokenSearchResult> {
  const query = normalizeTokenSearchQuery(rawQuery);
  if (!query) throw new InvalidTokenSearchQueryError();
  const client = opts.client !== undefined ? opts.client : getCoinGeckoClient({ apiKey: opts.apiKey });
  if (!client) return { kind: "unavailable", query, rateLimited: false, cause: "no_key" };

  const cache = getTokenDossierCache();
  const key = `cg:sol:token-search:${query.toLowerCase()}`;
  const failKey = `${key}:failed`;
  if (!opts.bypassCache) {
    const failed = cache.get<CachedFailure>(failKey);
    if (failed) return { kind: "unavailable", query, rateLimited: failed.status === 429, cause: "upstream" };
  }
  const cached = !opts.bypassCache && cache.get(key) !== undefined;
  if (!cached) {
    if (isDossierBreakerOpen()) return { kind: "unavailable", query, rateLimited: true, cause: "upstream" };
    const retryAfterSeconds = admitDossierLookup(`search:${query.toLowerCase()}`, opts.callerKey, Date.now());
    if (retryAfterSeconds !== undefined) return { kind: "busy", query, retryAfterSeconds };
  }

  try {
    const { value } = await cache.getOrLoad(
      key,
      TOKEN_SEARCH_TTL_MS,
      async () => {
        const response = await client.onchain.search.pools.get({ query, network: "solana", include: "base_token,quote_token", page: 1 });
        return { asOf: new Date(opts.now?.() ?? Date.now()).toISOString(), ...parseTokenSearchResponse(response, query) };
      },
      { bypassCache: opts.bypassCache },
    );
    if (value.candidates.length === 0) return { kind: "no_match", query, asOf: value.asOf };
    return { kind: "ok", query, ...value };
  } catch (err) {
    const status = statusOf(err);
    if (status === 429) openDossierBreaker();
    cache.set<CachedFailure>(failKey, { status }, DOSSIER_FAILURE_TTL_MS);
    return { kind: "unavailable", query, rateLimited: status === 429, cause: "upstream" };
  }
}
