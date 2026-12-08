import "server-only";

import type { Coingecko } from "@coingecko/coingecko-typescript";
import type { InfoGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/info";
import type { OhlcvGetTimeframeResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/pools/ohlcv";
import type { PoolGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/pools";
import type { TradeGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/trades";
import type { TopHolderGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/top-holders";
import type { TopTraderGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/top-traders";
import type { HoldersChartGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/holders-chart";

import { computePoolRisk, type AuthorityStatus, type PoolRiskTag } from "@/lib/ai/pool-scan-card";
import {
  HOLDERS_TRADERS_COMPUTED_NOTE,
  TOKEN_DOSSIER_MAX_CANDLES,
  TOKEN_DOSSIER_MAX_HOLDER_POINTS,
  TOKEN_DOSSIER_MAX_HOLDERS,
  TOKEN_DOSSIER_MAX_TRADERS,
  TOKEN_DOSSIER_MAX_TRADES,
  isValidSolanaMint,
  type DossierCandle,
  type DossierHolder,
  type DossierHolderPoint,
  type DossierHoldersTraders,
  type DossierTrader,
  type HoldersPartStatus,
  type DossierPool,
  type DossierSection,
  type DossierSocials,
  type DossierTrade,
} from "@/lib/ai/token-dossier-card";
import { sanitizeUpstreamText } from "@/lib/http/text";
import { getCoinGeckoCache, getTokenDossierCache } from "./cache";
import { type DataFreshness, getCoinGeckoClient } from "./client";
import {
  UNKNOWN_SAFETY_FACTS,
  extractSafetyFacts,
  parseUsdOrNull,
  pickScannedToken,
  rawPoolAmounts,
  type TokenSafetyFacts,
} from "./pool-scan";
import { normalizeSolanaPools, type SolanaPoolSummary } from "./solana";
import { TOKEN_DOSSIER_SAMPLE, TOKEN_DOSSIER_SAMPLE_CAPTURED_AT } from "./token-dossier-sample";

/** Thrown for a mint that is not 32 to 44 base58 characters. Its message is fixed. */
export class InvalidSolanaMintError extends Error {
  constructor() {
    super("Expected a Solana mint address (32 to 44 base58 characters)");
    this.name = "InvalidSolanaMintError";
  }
}

/** Fixed, caller-safe reasons. Upstream error text is never surfaced. */
export const DOSSIER_UNAVAILABLE = "Live market data is unavailable";
export const DOSSIER_RATE_LIMITED = "CoinGecko rate limit reached";
export const DOSSIER_BUSY = "Too many new token lookups right now";
export const DOSSIER_NOT_FOUND = "CoinGecko has no token data for this mint";

/**
 * CoinGecko has no token info and no pools for the mint (404s, or info missing and an empty pool
 * list): a typo, a wallet, or an unindexed mint.
 */
export interface SolanaTokenDossierNotFound {
  notFound: true;
  busy?: false;
  requestedMint: string;
}

/** The new-mint budget refused this lookup. No card and no sample: the caller retries later. */
export interface SolanaTokenDossierBusy {
  busy: true;
  notFound?: false;
  requestedMint: string;
  retryAfterSeconds: number;
}

export interface SolanaTokenDossier {
  notFound?: false;
  busy?: false;
  requestedMint: string;
  mint: string;
  symbol: string;
  name: string;
  dataFreshness: DataFreshness;
  /** Fetch time (live) or the capture time of the saved sample. */
  asOf: string | null;
  pool: DossierPool | null;
  candleTimeframe: string;
  candles: DossierCandle[];
  trades: DossierTrade[];
  mintAuthority: AuthorityStatus;
  freezeAuthority: AuthorityStatus;
  isHoneypot: boolean;
  top10HoldersPct: number | null;
  holdersCount: number | null;
  /**
   * Token Info `gt_score` (0-100) from the token info call the dossier already makes; null when
   * token info had none or failed. Absent for the saved sample (not recorded in that capture).
   */
  gtScore?: number | null;
  socials: DossierSocials;
  riskTag: PoolRiskTag;
  flags: string[];
  missing: DossierSection[];
  /** Live CoinGecko holders and traders; null for the saved sample. */
  holdersTraders: DossierHoldersTraders | null;
  /** Pools ahead of the chosen one in CoinGecko's order that TOP_POOL_RULE skipped. */
  poolsSkipped: number;
  error?: string;
}

export interface SolanaTokenDossierOptions {
  client?: Coingecko | null;
  apiKey?: string | null;
  bypassCache?: boolean;
  now?: () => number;
  /** Per-caller budget key (the route's per-IP rate-limit key). Without one only the global cap applies. */
  callerKey?: string;
}

/** CoinGecko caches onchain token info and pools for about 60s, so shorter TTLs only spend credits. */
const TOKEN_INFO_TTL_MS = 60_000;
const TOKEN_POOLS_TTL_MS = 60_000;
const OHLCV_TTL_MS = 60_000;
const TRADES_TTL_MS = 15_000;
/** top_holders, top_traders and holders_chart are cached by CoinGecko for 60s (docs CacheInfo). */
const HOLDERS_TTL_MS = 60_000;
/** A failed upstream call is not retried for this long (per endpoint and mint). */
export const DOSSIER_FAILURE_TTL_MS = 30_000;

interface CachedFailure {
  status: number | undefined;
}

class DossierUpstreamError extends Error {
  constructor(readonly status: number | undefined) {
    super(status === 429 ? DOSSIER_RATE_LIMITED : DOSSIER_UNAVAILABLE);
    this.name = "DossierUpstreamError";
  }
  get rateLimited(): boolean {
    return this.status === 429;
  }
}

function statusOf(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

/** After a real upstream 429, uncached dossier lookups for every mint pause this long. */
export const DOSSIER_BREAKER_MS = 30_000;
/** Distinct uncached mints one instance looks up per minute, across all callers. */
export const DOSSIER_NEW_MINTS_PER_MINUTE = 60;
/** Distinct uncached mints one caller (per-IP key from the chat or MCP route) looks up per minute. */
export const DOSSIER_NEW_MINTS_PER_CALLER_PER_MINUTE = 15;
/** Caller buckets kept per window; beyond this, new callers share the global budget only. */
const MAX_CALLER_BUCKETS = 5_000;

type OptionalEndpoint = "top_holders" | "top_traders" | "holders_chart";
type DossierGuards = {
  breakerUntil: number;
  windowUntil: number;
  mints: Set<string>;
  callers: Map<string, Set<string>>;
  /** Endpoints this server's CoinGecko plan refused (401/403): skipped for every mint until then. */
  notOnPlanUntil: Partial<Record<OptionalEndpoint, number>>;
};
const guardStore = globalThis as typeof globalThis & { __anonlDossierGuards?: DossierGuards };
function freshGuards(): DossierGuards {
  return { breakerUntil: 0, windowUntil: 0, mints: new Set(), callers: new Map(), notOnPlanUntil: {} };
}
function guards(): DossierGuards {
  guardStore.__anonlDossierGuards ??= freshGuards();
  return guardStore.__anonlDossierGuards;
}

export function resetTokenDossierGuardsForTests(): void {
  guardStore.__anonlDossierGuards = freshGuards();
}

/**
 * Spends new-mint budget for an uncached lookup. Returns undefined when admitted, otherwise the
 * seconds until the window resets. A caller over its own cap cannot use up the global budget.
 */
function admitMint(mint: string, callerKey: string | undefined, now: number): number | undefined {
  const g = guards();
  if (now >= g.windowUntil) {
    g.windowUntil = now + 60_000;
    g.mints = new Set();
    g.callers = new Map();
  }
  const retryAfter = Math.max(1, Math.ceil((g.windowUntil - now) / 1000));
  let mine = callerKey ? g.callers.get(callerKey) : undefined;
  if (callerKey && !mine && g.callers.size < MAX_CALLER_BUCKETS) {
    mine = new Set();
    g.callers.set(callerKey, mine);
  }
  if (mine?.has(mint)) return undefined;
  if (mine && mine.size >= DOSSIER_NEW_MINTS_PER_CALLER_PER_MINUTE) return retryAfter;
  if (!g.mints.has(mint) && g.mints.size >= DOSSIER_NEW_MINTS_PER_MINUTE) return retryAfter;
  g.mints.add(mint);
  mine?.add(mint);
  return undefined;
}

/**
 * Shared with the name/ticker search (`./token-search`): the same per-caller and global budget
 * (a search spends one slot keyed by its query) and the same account-wide 429 breaker.
 */
export function admitDossierLookup(key: string, callerKey: string | undefined, now: number): number | undefined {
  return admitMint(key, callerKey, now);
}
export function isDossierBreakerOpen(now: number = Date.now()): boolean {
  return now < guards().breakerUntil;
}
export function openDossierBreaker(now: number = Date.now()): void {
  guards().breakerUntil = Math.max(guards().breakerUntil, now + DOSSIER_BREAKER_MS);
}

/** Thrown inside the loader while the breaker is open; it never re-arms the breaker. */
class BreakerOpenError extends Error {
  readonly status = 429;
  constructor() {
    super("breaker open");
  }
}

function answerableFromCache(key: string, peekShared?: string): boolean {
  const cache = getTokenDossierCache();
  if (cache.get(key) !== undefined || cache.get(`${key}:failed`) !== undefined) return true;
  return peekShared !== undefined && getCoinGeckoCache().get(peekShared) !== undefined;
}

/**
 * Cached load with a short failure cache and a global breaker. A failure is remembered for
 * DOSSIER_FAILURE_TTL_MS per endpoint and mint; any 429 opens the breaker so uncached calls for
 * every mint stop for DOSSIER_BREAKER_MS. Only a fixed DossierUpstreamError leaves this function.
 * Dossier entries live in their own bounded cache; `peekShared` lets token info reuse a fresh
 * scanner entry without writing to the shared cache.
 */
async function loadWithFailureCache<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
  bypassCache?: boolean,
  peekShared?: string,
  failureTtlMs: number = DOSSIER_FAILURE_TTL_MS,
): Promise<T> {
  const cache = getTokenDossierCache();
  const failKey = `${key}:failed`;
  if (!bypassCache) {
    const failed = cache.get<CachedFailure>(failKey);
    if (failed) throw new DossierUpstreamError(failed.status);
    if (peekShared) {
      const shared = getCoinGeckoCache().get<T>(peekShared);
      if (shared !== undefined) return shared;
    }
  }
  const guarded = async () => {
    if (Date.now() < guards().breakerUntil) throw new BreakerOpenError();
    return loader();
  };
  try {
    const { value } = await cache.getOrLoad(key, ttlMs, guarded, { bypassCache });
    return value;
  } catch (err) {
    // Rejected by the open breaker: no upstream call happened, so nothing to remember or extend.
    if (err instanceof BreakerOpenError) throw new DossierUpstreamError(429);
    const status = statusOf(err);
    // On purpose: a 429 from any dossier endpoint, the beta holders/traders ones included, opens the
    // shared breaker, because CoinGecko's rate limit is account-wide, not per endpoint.
    if (status === 429) guards().breakerUntil = Math.max(guards().breakerUntil, Date.now() + DOSSIER_BREAKER_MS);
    cache.set<CachedFailure>(failKey, { status }, failureTtlMs);
    throw new DossierUpstreamError(status);
  }
}

function finiteOrNull(raw: unknown): number | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

/** Deployer-chosen text (names, symbols, tx hashes): control/format chars stripped, capped. */
function cleanText(raw: unknown, max: number): string | null {
  const clean = sanitizeUpstreamText(raw, max);
  return clean ? clean : null;
}

/** Only https links from token info are kept (no credentials in the URL); everything else is dropped. */
function cleanUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 400 || /[\p{Cc}\p{Cf}\s]/u.test(raw.trim())) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.href.length <= 200 ? url.href : null;
  } catch {
    return null;
  }
}

const TWITTER_HANDLE = /^[A-Za-z0-9_]{1,15}$/;
const TELEGRAM_HANDLE = /^[A-Za-z0-9_]{5,32}$/;

function cleanHandle(raw: unknown, pattern: RegExp): string | null {
  if (typeof raw !== "string") return null;
  const handle = raw.trim().replace(/^@/, "");
  return pattern.test(handle) ? handle : null;
}

export function extractSocials(info: InfoGetResponse | null): DossierSocials {
  const a = (info?.data?.attributes ?? {}) as Record<string, unknown>;
  const websites = Array.isArray(a.websites)
    ? [...new Set(a.websites.map(cleanUrl).filter((u): u is string => u !== null))].slice(0, 3)
    : [];
  return {
    websites,
    twitterHandle: cleanHandle(a.twitter_handle, TWITTER_HANDLE),
    telegramHandle: cleanHandle(a.telegram_handle, TELEGRAM_HANDLE),
    discordUrl: cleanUrl(a.discord_url),
  };
}

/** OHLCV rows `[ts, o, h, l, c, v]` (newest first upstream) to oldest-first candles; bad rows are dropped. */
export function mapOhlcv(response: OhlcvGetTimeframeResponse | null): DossierCandle[] {
  const raw: unknown = response?.data?.attributes?.ohlcv_list;
  const list = Array.isArray(raw) ? raw : [];
  const candles: DossierCandle[] = [];
  for (const row of list) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const [t, o, h, l, c, v] = row.map(Number);
    if (![t, o, h, l, c, v].every((n) => Number.isFinite(n) && n >= 0)) continue;
    candles.push({ t: Math.floor(t), o, h, l, c, v });
  }
  candles.sort((a, b) => a.t - b.t);
  return candles.slice(-TOKEN_DOSSIER_MAX_CANDLES);
}

/** Trade side and price from this token's point of view (it is the "to" side of a buy). */
export function mapTrades(response: TradeGetResponse | null, mint: string): DossierTrade[] {
  const trades: DossierTrade[] = [];
  const items: unknown = response?.data;
  for (const item of Array.isArray(items) ? (items as TradeGetResponse["data"]) : []) {
    const a = item && typeof item === "object" ? item.attributes : undefined;
    if (!a || typeof a !== "object") continue;
    const side: DossierTrade["side"] =
      a.to_token_address === mint ? "buy" : a.from_token_address === mint ? "sell" : a.kind === "sell" ? "sell" : "buy";
    const price = side === "buy" ? a.price_to_in_usd : a.price_from_in_usd;
    trades.push({
      side,
      volumeUsd: parseUsdOrNull(a.volume_in_usd),
      priceUsd: parseUsdOrNull(price),
      timestamp: typeof a.block_timestamp === "string" ? a.block_timestamp.slice(0, 40) : "",
      txHash: cleanText(a.tx_hash, 100),
    });
    if (trades.length >= TOKEN_DOSSIER_MAX_TRADES) break;
  }
  return trades;
}

function attributesOf(response: unknown): Record<string, unknown> | null {
  const data = (response as { data?: unknown } | null)?.data;
  const attrs = data && typeof data === "object" ? (data as { attributes?: unknown }).attributes : undefined;
  return attrs && typeof attrs === "object" ? (attrs as Record<string, unknown>) : null;
}

/** A non-negative safe integer, or null (1e20 would fail the card schema's .int()). */
function intOrNull(raw: unknown): number | null {
  const n = finiteOrNull(raw);
  if (n === null || n < 0) return null;
  const int = Math.floor(n);
  return Number.isSafeInteger(int) ? int : null;
}

/** Chart timestamps outside this range are dropped (toISOString throws past year 275760). */
const MIN_CHART_MS = Date.UTC(2015, 0, 1);
const MAX_CHART_SKEW_MS = 86_400_000;

/** CoinGecko top_holders. null when the payload is malformed (the section is then missing). */
export function mapTopHolders(response: TopHolderGetResponse | null): { holders: DossierHolder[]; updatedAt: string | null } | null {
  const attrs = attributesOf(response);
  if (!attrs || !Array.isArray(attrs.holders)) return null;
  const holders: DossierHolder[] = [];
  for (const raw of attrs.holders as unknown[]) {
    if (!raw || typeof raw !== "object") continue;
    const h = raw as Record<string, unknown>;
    if (!isValidSolanaMint(h.address)) continue;
    const rank = intOrNull(h.rank);
    // No usable CoinGecko rank (missing, 0, or not a safe integer): drop the row rather than guess one.
    if (!rank) continue;
    const share = finiteOrNull(h.percentage);
    holders.push({
      rank,
      address: h.address,
      label: cleanText(h.label, 40),
      sharePct: share !== null && share >= 0 && share <= 100 ? share : null,
      valueUsd: parseUsdOrNull(h.value),
      realizedPnlUsd: finiteOrNull(h.realized_pnl_usd),
      unrealizedPnlUsd: finiteOrNull(h.unrealized_pnl_usd),
    });
    if (holders.length >= TOKEN_DOSSIER_MAX_HOLDERS) break;
  }
  holders.sort((a, b) => a.rank - b.rank);
  const updated = typeof attrs.last_updated_at === "string" ? attrs.last_updated_at.slice(0, 40) : null;
  return { holders, updatedAt: updated };
}

/** CoinGecko top_traders, in CoinGecko's order. null when the payload is malformed. */
export function mapTopTraders(response: TopTraderGetResponse | null): DossierTrader[] | null {
  const attrs = attributesOf(response);
  if (!attrs || !Array.isArray(attrs.traders)) return null;
  const traders: DossierTrader[] = [];
  for (const raw of attrs.traders as unknown[]) {
    if (!raw || typeof raw !== "object") continue;
    const t = raw as Record<string, unknown>;
    if (!isValidSolanaMint(t.address)) continue;
    // Only CoinGecko's own label fields, joined; we never add one.
    const labelParts = [t.label, t.name, t.type].map((v) => cleanText(v, 40)).filter((v): v is string => Boolean(v));
    const balance = finiteOrNull(t.token_balance);
    traders.push({
      address: t.address,
      label: labelParts.length > 0 ? [...new Set(labelParts)].join(" · ").slice(0, 40) : null,
      realizedPnlUsd: finiteOrNull(t.realized_pnl_usd),
      unrealizedPnlUsd: finiteOrNull(t.unrealized_pnl_usd),
      tokenBalance: balance !== null && balance >= 0 ? balance : null,
      buyCount: intOrNull(t.total_buy_count),
      sellCount: intOrNull(t.total_sell_count),
    });
    if (traders.length >= TOKEN_DOSSIER_MAX_TRADERS) break;
  }
  return traders;
}

/** CoinGecko holders_chart, oldest first, thinned evenly to at most 48 points (the last kept). */
export function mapHoldersChart(response: HoldersChartGetResponse | null): DossierHolderPoint[] | null {
  const attrs = attributesOf(response);
  if (!attrs || !Array.isArray(attrs.token_holders_list)) return null;
  const points: Array<DossierHolderPoint & { ms: number }> = [];
  for (const row of attrs.token_holders_list as unknown[]) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const [rawT, rawCount] = row;
    const ms = typeof rawT === "string" ? Date.parse(rawT) : typeof rawT === "number" ? rawT * (rawT < 1e12 ? 1000 : 1) : Number.NaN;
    const count = intOrNull(rawCount);
    if (!Number.isFinite(ms) || ms < MIN_CHART_MS || ms > Date.now() + MAX_CHART_SKEW_MS || count === null) continue;
    points.push({ t: new Date(ms).toISOString(), count, ms });
  }
  points.sort((a, b) => a.ms - b.ms);
  const max = TOKEN_DOSSIER_MAX_HOLDER_POINTS;
  const thinned =
    points.length <= max
      ? points
      : Array.from({ length: max }, (_, i) => points[Math.round((i * (points.length - 1)) / (max - 1))]);
  return thinned.map(({ t, count }) => ({ t, count }));
}

/** App-computed holder change over the span the chart points actually cover (labelled where shown). */
export function computeHoldersTraders(trend: DossierHolderPoint[]): DossierHoldersTraders["computed"] {
  const first = trend[0];
  const last = trend[trend.length - 1];
  const windowMs = first && last ? Date.parse(last.t) - Date.parse(first.t) : Number.NaN;
  const ok = trend.length >= 2 && first.count > 0 && Number.isFinite(windowMs) && windowMs > 0;
  return {
    holderChangePct: ok ? ((last.count - first.count) / first.count) * 100 : null,
    holderChangeWindowMinutes: ok ? Math.round(windowMs / 60_000) : null,
    note: HOLDERS_TRADERS_COMPUTED_NOTE,
  };
}

/** Plan refusals (401/403) are remembered for an hour, for every mint. */
const NOT_ON_PLAN_MS = 3_600_000;

type OptionalPart<T> = { status: "ok"; value: T } | { status: Exclude<HoldersPartStatus, "ok"> };

/**
 * One holders/traders call. Failures are failure-cached as long as a success (60s), so a cached
 * dossier never re-fires them early. 404 on top_traders means CoinGecko does not cover the token.
 */
async function loadOptionalPart<T>(
  endpoint: OptionalEndpoint,
  key: string,
  loader: () => Promise<T>,
  bypassCache: boolean | undefined,
): Promise<OptionalPart<T>> {
  const g = guards();
  if ((g.notOnPlanUntil[endpoint] ?? 0) > Date.now()) return { status: "not_on_plan" };
  try {
    return { status: "ok", value: await loadWithFailureCache<T>(key, HOLDERS_TTL_MS, loader, bypassCache, undefined, HOLDERS_TTL_MS) };
  } catch (err) {
    const status = err instanceof DossierUpstreamError ? err.status : undefined;
    if (status === 401 || status === 403) {
      g.notOnPlanUntil[endpoint] = Date.now() + NOT_ON_PLAN_MS;
      return { status: "not_on_plan" };
    }
    if (status === 404 && endpoint === "top_traders") return { status: "not_covered" };
    return { status: "unavailable" };
  }
}

/** Runs a mapper; a throw or a malformed payload (null) marks the part unavailable. */
function mapPart<T, R>(part: OptionalPart<T>, mapper: (value: T) => R | null): { status: HoldersPartStatus; value: R | null } {
  if (part.status !== "ok") return { status: part.status, value: null };
  try {
    const value = mapper(part.value);
    return value === null ? { status: "unavailable", value: null } : { status: "ok", value };
  } catch {
    return { status: "unavailable", value: null };
  }
}

const UNAVAILABLE_PART = { status: "unavailable" } as const;

/**
 * Top pool rule (app-computed). Walk CoinGecko's own pool order for the token and skip any pool
 * whose stated liquidity is not backed by trading: reserve_in_usd above $10M with 24h volume
 * under 1% of it. Seen live 2026-12-05: USDC's and wSOL's first pools were day-old Raydium CLMM
 * pools stating $0.7B-$9.6B reserves on at most 0.2% daily turnover and a few hundred trades,
 * ahead of SOL / USDC ($12.8M reserve, $240M volume). Pools under $10M are never skipped, so
 * long-tail mints keep CoinGecko's first pool (checked on 17 live mints, all unchanged). If every
 * pool is skipped, CoinGecko's first pool is kept.
 */
export const TOP_POOL_RESERVE_CHECK_USD = 10_000_000;
export const TOP_POOL_MIN_VOLUME_TO_RESERVE = 0.01;
export const TOP_POOL_RULE =
  "Top pool: CoinGecko's first pool for this token, skipping pools that state over $10M liquidity but traded under 1% of it in 24h.";

export function pickTopPool(pools: SolanaPoolSummary[]): { pool: SolanaPoolSummary | null; skipped: number } {
  const backed = (p: SolanaPoolSummary) =>
    !(p.reserveUsd > TOP_POOL_RESERVE_CHECK_USD && p.volume24hUsd < p.reserveUsd * TOP_POOL_MIN_VOLUME_TO_RESERVE);
  const index = pools.findIndex(backed);
  if (index === -1) return { pool: pools[0] ?? null, skipped: 0 };
  return { pool: pools[index], skipped: index };
}

const DAY_MS = 86_400_000;

/** Pools under a day old get 15-minute candles over 24h; older pools get hourly candles over 48h. */
export function pickCandleTimeframe(createdAt: string | null, nowMs: number) {
  const age = createdAt ? nowMs - Date.parse(createdAt) : Number.NaN;
  return Number.isFinite(age) && age >= 0 && age < DAY_MS
    ? { timeframe: "minute" as const, aggregate: "15", limit: 96, label: "15m" }
    : { timeframe: "hour" as const, aggregate: "1", limit: 48, label: "1h" };
}

function emptySocials(): DossierSocials {
  return { websites: [], twitterHandle: null, telegramHandle: null, discordUrl: null };
}

/** The saved WIF capture, labelled as such. It never describes the requested mint. */
export function sampleDossier(requestedMint: string, error: string): SolanaTokenDossier {
  const s = TOKEN_DOSSIER_SAMPLE;
  const { riskTag, flags } = computePoolRisk({
    safetyChecked: true,
    mintAuthority: s.mintAuthority,
    freezeAuthority: s.freezeAuthority,
    isHoneypot: s.isHoneypot,
    top10HoldersPct: s.top10HoldersPct,
    holdersCount: s.holdersCount,
    liquidityUsd: s.pool.liquidityUsd,
    volume24hUsd: s.pool.volume24hUsd,
  });
  return {
    requestedMint,
    mint: s.mint,
    symbol: s.symbol,
    name: s.name,
    dataFreshness: "saved_sample",
    asOf: TOKEN_DOSSIER_SAMPLE_CAPTURED_AT,
    pool: { ...s.pool },
    candleTimeframe: s.candleTimeframe,
    candles: s.candles.map((c) => ({ ...c })),
    trades: s.trades.map((t) => ({ ...t })),
    mintAuthority: s.mintAuthority,
    freezeAuthority: s.freezeAuthority,
    isHoneypot: s.isHoneypot,
    top10HoldersPct: s.top10HoldersPct,
    holdersCount: s.holdersCount,
    socials: { websites: [...s.socials.websites], twitterHandle: s.socials.twitterHandle, telegramHandle: s.socials.telegramHandle, discordUrl: s.socials.discordUrl },
    riskTag,
    flags,
    missing: [],
    // The saved capture has no holders section: nothing is shown rather than a stale list.
    holdersTraders: null,
    poolsSkipped: 0,
    error,
  };
}

/**
 * One Solana token, drilled down: token info (authorities, holders, socials), its top pool
 * (CoinGecko's default sort, h24 volume and liquidity), that pool's OHLCV for this token in USD,
 * and its recent trades. Flags come from the scanner's computePoolRisk.
 *
 * Token info and the pool list are required: if both fail (or no key is set) the result is the
 * labelled saved sample. A failed optional call leaves its section empty and listed in `missing`.
 */
export async function loadSolanaTokenDossier(
  mint: string,
  opts: SolanaTokenDossierOptions = {},
): Promise<SolanaTokenDossier | SolanaTokenDossierNotFound | SolanaTokenDossierBusy> {
  if (!isValidSolanaMint(mint)) throw new InvalidSolanaMintError();
  const client = opts.client !== undefined ? opts.client : getCoinGeckoClient({ apiKey: opts.apiKey });
  if (!client) return sampleDossier(mint, DOSSIER_UNAVAILABLE);
  const nowMs = opts.now?.() ?? Date.now();

  const infoKey = `cg:sol:dossier-token-info:${mint}`;
  const poolsKey = `cg:sol:dossier-pools:${mint}`;
  // An Inspect right after /scan reuses the scanner's fresh token info call.
  const scanInfoKey = `cg:sol:scan-token-info:${mint}`;
  // A mint whose required calls are cached (or failure-cached) needs no budget and no breaker check.
  const cached = !opts.bypassCache && answerableFromCache(infoKey, scanInfoKey) && answerableFromCache(poolsKey);
  if (!cached) {
    if (Date.now() < guards().breakerUntil) return sampleDossier(mint, DOSSIER_RATE_LIMITED);
    const retryAfterSeconds = admitMint(mint, opts.callerKey, Date.now());
    if (retryAfterSeconds !== undefined) return { busy: true, requestedMint: mint, retryAfterSeconds };
  }

  const [infoRes, poolsRes, tradesRes] = await Promise.allSettled([
    loadWithFailureCache<InfoGetResponse>(
      infoKey,
      TOKEN_INFO_TTL_MS,
      () => client.onchain.networks.tokens.info.get(mint, { network: "solana" }),
      opts.bypassCache,
      scanInfoKey,
    ),
    loadWithFailureCache<PoolGetResponse>(
      poolsKey,
      TOKEN_POOLS_TTL_MS,
      () => client.onchain.networks.tokens.pools.get(mint, { network: "solana", include: "base_token,quote_token,dex", page: 1 }),
      opts.bypassCache,
    ),
    loadWithFailureCache<TradeGetResponse>(
      `cg:sol:dossier-trades:${mint}`,
      TRADES_TTL_MS,
      () => client.onchain.networks.tokens.trades.get(mint, { network: "solana", per_page: TOKEN_DOSSIER_MAX_TRADES }),
      opts.bypassCache,
    ),
  ]);

  const is404 = (r: unknown) => r instanceof DossierUpstreamError && r.status === 404;
  if (infoRes.status === "rejected" && poolsRes.status === "rejected") {
    if (is404(infoRes.reason) && is404(poolsRes.reason)) return { notFound: true, requestedMint: mint };
    const rateLimited = [infoRes.reason, poolsRes.reason].some((r) => r instanceof DossierUpstreamError && r.rateLimited);
    return sampleDossier(mint, rateLimited ? DOSSIER_RATE_LIMITED : DOSSIER_UNAVAILABLE);
  }

  const missing: DossierSection[] = [];
  const info = infoRes.status === "fulfilled" ? infoRes.value : null;
  if (!info?.data?.attributes) missing.push("token_info");
  const facts: TokenSafetyFacts = info ? extractSafetyFacts(info) : UNKNOWN_SAFETY_FACTS;

  // A malformed payload (data not an array, or entries without attributes) is treated as no pool.
  const rawPools = poolsRes.status === "fulfilled" ? poolsRes.value : null;
  const poolsResponse: PoolGetResponse | null =
    rawPools && Array.isArray(rawPools.data)
      ? {
          ...rawPools,
          data: rawPools.data.filter(
            (p) => p && typeof p === "object" && typeof p.id === "string" && p.attributes && typeof p.attributes === "object",
          ),
        }
      : null;
  const picked = poolsResponse ? pickTopPool(normalizeSolanaPools(poolsResponse)) : { pool: null, skipped: 0 };
  const topPool = picked.pool;
  if (!topPool) missing.push("pool");
  // No token info (404 or an empty record) and no pool (404 or an empty list) is the same answer
  // as both 404s: CoinGecko does not know this mint, so there is nothing live to show.
  const infoGone = infoRes.status === "rejected" ? is404(infoRes.reason) : !info?.data?.attributes;
  const poolsGone = poolsRes.status === "rejected" ? is404(poolsRes.reason) : !topPool;
  if (infoGone && poolsGone) return { notFound: true, requestedMint: mint };
  const amounts = poolsResponse && topPool ? rawPoolAmounts(poolsResponse).get(topPool.id) : undefined;

  let pool: DossierPool | null = null;
  let fallbackSymbol: string | null = null;
  if (topPool) {
    const raw = (poolsResponse?.data?.find((p) => p?.id === topPool.id)?.attributes ?? {}) as Record<string, unknown>;
    const isBase = topPool.baseTokenAddress === mint;
    fallbackSymbol =
      topPool.baseTokenAddress === mint ? topPool.baseSymbol : topPool.quoteTokenAddress === mint ? topPool.quoteSymbol : pickScannedToken(topPool).symbol;
    const priceRaw =
      topPool.baseTokenAddress === mint ? raw.base_token_price_usd : topPool.quoteTokenAddress === mint ? raw.quote_token_price_usd : raw.token_price_usd;
    pool = {
      address: topPool.address && isValidSolanaMint(topPool.address) ? topPool.address : null,
      name: cleanText(topPool.name || `${topPool.baseSymbol} / ${topPool.quoteSymbol}`, 64) ?? "Pool",
      dexName: cleanText(topPool.dexName, 48) ?? "",
      createdAt: typeof topPool.poolCreatedAt === "string" && topPool.poolCreatedAt ? topPool.poolCreatedAt.slice(0, 40) : null,
      priceUsd: parseUsdOrNull(priceRaw),
      liquidityUsd: amounts?.liquidityUsd ?? null,
      volume24hUsd: amounts?.volume24hUsd ?? null,
      // Pools-by-token fdv_usd is the queried token's FDV on either side (checked live 2026-12-05:
      // USDC as quote against ACR, MONERO, SOL, STELLAR, HYPE, APT all gave ~8.09B = /tokens/USDC;
      // wSOL as quote against MONERO, XRP, WETH and as base in SOL / USDC all gave ~755M = /tokens/wSOL).
      fdvUsd: parseUsdOrNull(raw.fdv_usd),
      // price_change_percentage is the pool's (base token) move: the same value comes back
      // whichever side is queried, so it is shown only when this mint is the base token.
      priceChange24hPct: isBase ? finiteOrNull((raw.price_change_percentage as { h24?: unknown } | undefined)?.h24) : null,
    };
  }

  // Holders and traders start only once info or pools returned real data for the mint (no credits
  // on a not-found, sample or unknown result) and run beside OHLCV, so the dossier is not slower.
  // Same cache, breaker and per-mint budget; optional: only an "unavailable" part marks it missing.
  const mintKnown = Boolean(info?.data?.attributes) || Boolean(topPool);
  const holdersTradersCalls: Promise<[OptionalPart<TopHolderGetResponse>, OptionalPart<TopTraderGetResponse>, OptionalPart<HoldersChartGetResponse>]> =
    mintKnown
      ? Promise.all([
          loadOptionalPart(
            "top_holders",
            `cg:sol:dossier-top-holders:${mint}`,
            () => client.onchain.networks.tokens.topHolders.get(mint, { network: "solana", holders: String(TOKEN_DOSSIER_MAX_HOLDERS), include_pnl_details: true }),
            opts.bypassCache,
          ),
          loadOptionalPart(
            "top_traders",
            `cg:sol:dossier-top-traders:${mint}`,
            () => client.onchain.networks.tokens.topTraders.get(mint, { network_id: "solana", traders: String(TOKEN_DOSSIER_MAX_TRADERS), include_address_label: true }),
            opts.bypassCache,
          ),
          loadOptionalPart(
            "holders_chart",
            `cg:sol:dossier-holders-chart:${mint}:7`,
            () => client.onchain.networks.tokens.holdersChart.get(mint, { network: "solana", days: "7" }),
            opts.bypassCache,
          ),
        ])
      : Promise.resolve([UNAVAILABLE_PART, UNAVAILABLE_PART, UNAVAILABLE_PART]);
  const tf = pickCandleTimeframe(pool?.createdAt ?? null, nowMs);
  let candles: DossierCandle[] = [];
  if (pool?.address) {
    const poolAddress = pool.address;
    try {
      candles = mapOhlcv(
        await loadWithFailureCache<OhlcvGetTimeframeResponse>(
          `cg:sol:dossier-ohlcv:${poolAddress}:${mint}:${tf.timeframe}:${tf.aggregate}:${tf.limit}`,
          OHLCV_TTL_MS,
          () =>
            client.onchain.networks.pools.ohlcv.getTimeframe(tf.timeframe, {
              network: "solana",
              pool_address: poolAddress,
              aggregate: tf.aggregate,
              limit: tf.limit,
              currency: "usd",
              // Chart this token whichever side of the pair it is on.
              token: mint,
            }),
          opts.bypassCache,
        ),
      );
    } catch {
      candles = [];
    }
  }
  if (candles.length === 0) missing.push("candles");
  const [holdersRes, tradersRes, chartRes] = await holdersTradersCalls;

  const trades = tradesRes.status === "fulfilled" ? mapTrades(tradesRes.value, mint) : [];
  if (tradesRes.status === "rejected") missing.push("trades");

  const holderPart = mapPart(holdersRes, mapTopHolders);
  const traderPart = mapPart(tradersRes, mapTopTraders);
  const chartPart = mapPart(chartRes, mapHoldersChart);
  if (holderPart.status === "unavailable") missing.push("holders");
  if (traderPart.status === "unavailable") missing.push("top_traders");
  if (chartPart.status === "unavailable") missing.push("holders_chart");
  const trend = chartPart.value ?? [];
  const holdersTraders: DossierHoldersTraders = {
    holders: holderPart.value?.holders ?? [],
    holdersUpdatedAt: holderPart.value?.updatedAt ?? null,
    traders: traderPart.value ?? [],
    holdersTrend: trend,
    status: { holders: holderPart.status, topTraders: traderPart.status, holdersChart: chartPart.status },
    computed: computeHoldersTraders(trend),
  };

  const { riskTag, flags } = computePoolRisk({
    ...facts,
    liquidityUsd: pool?.liquidityUsd ?? null,
    volume24hUsd: pool?.volume24hUsd ?? null,
  });

  const attrs = info?.data?.attributes;
  return {
    requestedMint: mint,
    mint,
    symbol: cleanText(attrs?.symbol, 24) ?? cleanText(fallbackSymbol, 24) ?? "TOKEN",
    name: cleanText(attrs?.name, 80) ?? "",
    dataFreshness: "live",
    asOf: new Date(nowMs).toISOString(),
    pool,
    candleTimeframe: tf.label,
    candles,
    trades,
    mintAuthority: facts.mintAuthority,
    freezeAuthority: facts.freezeAuthority,
    isHoneypot: facts.isHoneypot,
    top10HoldersPct: facts.top10HoldersPct,
    holdersCount: facts.holdersCount,
    gtScore: facts.gtScore,
    socials: info ? extractSocials(info) : emptySocials(),
    riskTag,
    flags,
    missing,
    holdersTraders,
    poolsSkipped: picked.skipped,
  };
}
