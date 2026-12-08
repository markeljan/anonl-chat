import "server-only";

import type { Coingecko } from "@coingecko/coingecko-typescript";
import type { InfoGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/info";
import type {
  MegafilterGetParams,
  MegafilterGetResponse,
} from "@coingecko/coingecko-typescript/resources/onchain/pools/megafilter";

import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import { sanitizeUpstreamText } from "@/lib/http/text";
import {
  POOL_SCAN_MAX_ROWS,
  computePoolRisk,
  type PoolScanLiveLookups,
  type PoolScanMode,
  type PoolScanRow,
} from "@/lib/ai/pool-scan-card";
import { parseAuthorityStatus } from "./authority";
import { getCoinGeckoCache } from "./cache";
import { type DataFreshness, getCoinGeckoClient, redactErrorMessage, sanitizeMegafilterChecksForNetworks } from "./client";
import { SAMPLE_POOL_SCAN_ROWS, POOL_SCAN_SAMPLE_CAPTURED_AT } from "./pool-scan-sample";
import { normalizeSolanaPools, type SolanaPoolSummary } from "./solana";

export { SAMPLE_POOL_SCAN_ROWS, POOL_SCAN_SAMPLE_CAPTURED_AT, poolScanSampleCaptureLabel } from "./pool-scan-sample";

/** A scan row before the AI layer decides whether the verified Blink path can swap it. */
export type ScannedPoolRow = Omit<PoolScanRow, "swapSymbol">;

export interface SolanaPoolScanResult {
  mode: PoolScanMode;
  checksUsed: string;
  rows: ScannedPoolRow[];
  dataFreshness: DataFreshness;
  /** Whether this server has CoinGecko configured for live lookups (never a key). */
  liveLookups?: PoolScanLiveLookups;
  /** Scan time for live data, or the capture time of the saved sample. */
  asOf: string | null;
  /** Number of rows whose token info call failed (safety facts shown as unknown). */
  missingSafetyFacts: number;
  error?: string;
}

export interface SolanaPoolScanOptions {
  mode?: PoolScanMode;
  limit?: number;
  client?: Coingecko | null;
  apiKey?: string | null;
  bypassCache?: boolean;
  now?: () => number;
}

const POOL_LIST_TTL_MS = 60_000;
/** CoinGecko caches token info for 60s, so a shorter TTL only spends credits. */
const TOKEN_INFO_TTL_MS = 60_000;
const MIN_RESERVE_USD = 5_000;
/**
 * After an upstream failure (429, 5xx, timeout) the same request is not retried for this long,
 * so a burst of /scan or MCP calls cannot re-fire up to 1 + 6 CoinGecko requests each time.
 */
export const UPSTREAM_FAILURE_TTL_MS = 15_000;

function failureKey(key: string): string {
  return `${key}:failed`;
}

/** A cached success wins over a failure marker; the marker only stops re-firing a cold request. */
function recentlyFailed(key: string, bypassCache?: boolean): boolean {
  if (bypassCache) return false;
  const cache = getCoinGeckoCache();
  return cache.get(key) === undefined && cache.get<string>(failureKey(key)) !== undefined;
}

function rememberFailure(key: string, message: string): void {
  getCoinGeckoCache().set(failureKey(key), message, UPSTREAM_FAILURE_TTL_MS);
}

function clearFailure(key: string): void {
  getCoinGeckoCache().invalidate(failureKey(key));
}

/** Pools where both sides are SOL/USDC/USDT carry no long-tail token to scan. */
export function isQuoteOnlyPool(pool: Pick<SolanaPoolSummary, "baseTokenAddress" | "quoteTokenAddress">): boolean {
  return (
    pool.baseTokenAddress !== null && QUOTE_MINTS.has(pool.baseTokenAddress) &&
    pool.quoteTokenAddress !== null && QUOTE_MINTS.has(pool.quoteTokenAddress)
  );
}

/** Quote assets: the scanned token is the other side of the pair. */
const QUOTE_MINTS = new Set<string>([
  WRAPPED_SOL_MINT,
  USDC_SOLANA_MINT,
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);

export { parseAuthorityStatus };

function parsePct(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(num) && num >= 0 && num <= 100 ? num : null;
}

/** The long-tail token of a pool: the side that is not SOL/USDC/USDT. */
export function pickScannedToken(pool: SolanaPoolSummary): { mint: string | null; symbol: string } {
  const baseIsQuote = pool.baseTokenAddress !== null && QUOTE_MINTS.has(pool.baseTokenAddress);
  const quoteIsQuote = pool.quoteTokenAddress !== null && QUOTE_MINTS.has(pool.quoteTokenAddress);
  if (baseIsQuote && !quoteIsQuote) return { mint: pool.quoteTokenAddress, symbol: pool.quoteSymbol };
  return { mint: pool.baseTokenAddress, symbol: pool.baseSymbol };
}

export interface TokenSafetyFacts {
  /** false when no token info came back at all. */
  safetyChecked: boolean;
  mintAuthority: PoolScanRow["mintAuthority"];
  freezeAuthority: PoolScanRow["freezeAuthority"];
  isHoneypot: boolean;
  top10HoldersPct: number | null;
  holdersCount: number | null;
  /** Token Info `gt_score` as returned (0-100), else null. */
  gtScore: number | null;
}

export const UNKNOWN_SAFETY_FACTS: TokenSafetyFacts = {
  safetyChecked: false,
  isHoneypot: false,
  mintAuthority: "unknown",
  freezeAuthority: "unknown",
  top10HoldersPct: null,
  holdersCount: null,
  gtScore: null,
};

/**
 * Token Info documents is_honeypot as true, false or "unknown". Only true is a flag; a string
 * "true"/"yes" is accepted defensively (it can only add a flag, never clear one).
 */
export function parseHoneypot(raw: unknown): boolean {
  if (raw === true) return true;
  return typeof raw === "string" && ["true", "yes"].includes(raw.trim().toLowerCase());
}

export function extractSafetyFacts(info: InfoGetResponse): TokenSafetyFacts {
  const a = info.data?.attributes;
  if (!a) return UNKNOWN_SAFETY_FACTS;
  const count = a.holders?.count;
  return {
    safetyChecked: true,
    isHoneypot: parseHoneypot(a.is_honeypot),
    mintAuthority: parseAuthorityStatus(a.mint_authority),
    freezeAuthority: parseAuthorityStatus(a.freeze_authority),
    top10HoldersPct: parsePct(a.holders?.distribution_percentage?.top_10),
    holdersCount: typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : null,
    gtScore: parseGtScore(a.gt_score),
  };
}

/** GT Score is documented as 0-100; anything else (missing, string, out of range) is null. */
export function parseGtScore(raw: unknown): number | null {
  return typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw <= 100 ? raw : null;
}

/** USD amount from the raw payload; missing or malformed stays null instead of becoming $0. */
export function parseUsdOrNull(raw: unknown): number | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/** Amounts read from the raw pool payload (never coerced to 0). */
export interface RawPoolAmounts {
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  /** USD price of each side as returned; absent when the payload was not read for prices. */
  basePriceUsd?: number | null;
  quotePriceUsd?: number | null;
}

/**
 * normalizeSolanaPools coerces missing reserve/volume to 0, so the scanner reads them from the
 * raw megafilter payload by pool id.
 */
export function rawPoolAmounts(response: { data?: ReadonlyArray<{ id: string; attributes?: unknown }> | null }): Map<string, RawPoolAmounts> {
  const map = new Map<string, RawPoolAmounts>();
  for (const item of response.data ?? []) {
    const attr = (item.attributes ?? {}) as {
      reserve_in_usd?: unknown;
      volume_usd?: { h24?: unknown } | null;
      base_token_price_usd?: unknown;
      quote_token_price_usd?: unknown;
    };
    map.set(item.id, {
      liquidityUsd: parseUsdOrNull(attr.reserve_in_usd),
      volume24hUsd: parseUsdOrNull(attr.volume_usd?.h24),
      basePriceUsd: parseUsdOrNull(attr.base_token_price_usd),
      quotePriceUsd: parseUsdOrNull(attr.quote_token_price_usd),
    });
  }
  return map;
}

/** True when the scanned (long-tail) token is the quote side of the pool (see pickScannedToken). */
export function scannedSideIsQuote(pool: Pick<SolanaPoolSummary, "baseTokenAddress" | "quoteTokenAddress">): boolean {
  const baseIsQuote = pool.baseTokenAddress !== null && QUOTE_MINTS.has(pool.baseTokenAddress);
  const quoteIsQuote = pool.quoteTokenAddress !== null && QUOTE_MINTS.has(pool.quoteTokenAddress);
  return baseIsQuote && !quoteIsQuote;
}

export function shapeScanRow(
  pool: SolanaPoolSummary,
  facts: TokenSafetyFacts,
  amounts: RawPoolAmounts,
): ScannedPoolRow {
  const token = pickScannedToken(pool);
  const { liquidityUsd, volume24hUsd } = amounts;
  const sidePrice = scannedSideIsQuote(pool) ? amounts.quotePriceUsd : amounts.basePriceUsd;
  const { riskTag, flags } = computePoolRisk({ ...facts, liquidityUsd, volume24hUsd });
  const pair = sanitizeUpstreamText(pool.name || `${pool.baseSymbol} / ${pool.quoteSymbol}`, 64) || "Pool";
  const dexName = sanitizeUpstreamText(pool.dexName, 48);
  const tokenSymbol = sanitizeUpstreamText(token.symbol, 24) || "TOKEN";
  return {
    pair,
    dexName,
    poolAddress: pool.address && pool.address.length >= 32 ? pool.address : null,
    tokenSymbol,
    tokenMint: token.mint && token.mint.length >= 32 ? token.mint : null,
    poolCreatedAt: pool.poolCreatedAt || null,
    liquidityUsd,
    volume24hUsd,
    ...(sidePrice !== undefined ? { priceUsd: sidePrice } : {}),
    mintAuthority: facts.mintAuthority,
    freezeAuthority: facts.freezeAuthority,
    top10HoldersPct: facts.top10HoldersPct,
    holdersCount: facts.holdersCount,
    gtScore: facts.gtScore,
    riskTag,
    flags,
  };
}

async function loadTokenSafetyFacts(
  client: Coingecko,
  mint: string,
  bypassCache?: boolean,
): Promise<TokenSafetyFacts | null> {
  const key = `cg:sol:scan-token-info:${mint}`;
  if (recentlyFailed(key, bypassCache)) return null;
  try {
    const { value } = await getCoinGeckoCache().getOrLoad(
      key,
      TOKEN_INFO_TTL_MS,
      () => client.onchain.networks.tokens.info.get(mint, { network: "solana" }),
      { bypassCache },
    );
    clearFailure(key);
    return extractSafetyFacts(value);
  } catch (err) {
    rememberFailure(key, redactErrorMessage(err));
    // Never substitute sample facts for a real token: unknown is the honest answer.
    return null;
  }
}

function sampleResult(
  mode: PoolScanMode,
  checksUsed: string,
  limit: number,
  error?: string,
  liveLookups?: PoolScanLiveLookups,
): SolanaPoolScanResult {
  return {
    mode,
    checksUsed,
    rows: SAMPLE_POOL_SCAN_ROWS.slice(0, limit).map((row) => ({ ...row, flags: [...row.flags] })),
    dataFreshness: "saved_sample",
    ...(liveLookups ? { liveLookups } : {}),
    asOf: POOL_SCAN_SAMPLE_CAPTURED_AT,
    missingSafetyFacts: 0,
    ...(error ? { error } : {}),
  };
}

/**
 * Long-tail Solana pool scan: one megafilter call (`checks=good_gt_score`, never `no_honeypot`
 * on Solana) plus at most `limit` (<= 6) token info calls, all cached for 60s. Each row carries its
 * token's own GT Score from that same token info call (no extra request), because the filtered
 * list and the score can disagree.
 */
export async function scanSolanaLongTailPools(opts: SolanaPoolScanOptions = {}): Promise<SolanaPoolScanResult> {
  const mode = opts.mode ?? "new";
  const limit = Math.max(1, Math.min(POOL_SCAN_MAX_ROWS, Math.floor(opts.limit ?? POOL_SCAN_MAX_ROWS)));
  const checksUsed = sanitizeMegafilterChecksForNetworks("solana", "good_gt_score");
  const client = opts.client !== undefined ? opts.client : getCoinGeckoClient({ apiKey: opts.apiKey });
  const liveLookups: PoolScanLiveLookups = client ? "available" : "no_key";
  if (!client) return sampleResult(mode, checksUsed, limit, "Live market data is unavailable", liveLookups);

  const sort: MegafilterGetParams["sort"] = mode === "new" ? "pool_created_at_desc" : "h24_trending";
  const params: MegafilterGetParams = {
    networks: "solana",
    checks: checksUsed,
    include: "base_token,quote_token,dex",
    sort,
    page: 1,
    reserve_in_usd_min: MIN_RESERVE_USD,
  };

  let pools: SolanaPoolSummary[];
  let amounts: Map<string, RawPoolAmounts>;
  const listKey = `cg:sol:scan:${sort}:${checksUsed}:${MIN_RESERVE_USD}`;
  if (recentlyFailed(listKey, opts.bypassCache)) {
    return sampleResult(mode, checksUsed, limit, getCoinGeckoCache().get<string>(failureKey(listKey)), liveLookups);
  }
  try {
    const { value } = await getCoinGeckoCache().getOrLoad<MegafilterGetResponse>(
      listKey,
      POOL_LIST_TTL_MS,
      () => client.onchain.pools.megafilter.get(params),
      { bypassCache: opts.bypassCache },
    );
    clearFailure(listKey);
    pools = normalizeSolanaPools(value);
    amounts = rawPoolAmounts(value);
  } catch (err) {
    const message = redactErrorMessage(err);
    rememberFailure(listKey, message);
    return sampleResult(mode, checksUsed, limit, message, liveLookups);
  }

  // Trending lists often lead with SOL/USDC-style pools; they have no long-tail side to scan.
  const picked = pools.filter((pool) => !isQuoteOnlyPool(pool)).slice(0, limit);
  const facts = await Promise.all(
    picked.map((pool) => {
      const mint = pickScannedToken(pool).mint;
      return mint ? loadTokenSafetyFacts(client, mint, opts.bypassCache) : Promise.resolve(null);
    }),
  );

  const rows = picked.map((pool, i) =>
    shapeScanRow(pool, facts[i] ?? UNKNOWN_SAFETY_FACTS, amounts.get(pool.id) ?? { liquidityUsd: null, volume24hUsd: null }),
  );
  return {
    mode,
    checksUsed,
    rows,
    dataFreshness: "live",
    liveLookups,
    asOf: new Date(opts.now?.() ?? Date.now()).toISOString(),
    missingSafetyFacts: facts.filter((f) => f === null).length,
  };
}
