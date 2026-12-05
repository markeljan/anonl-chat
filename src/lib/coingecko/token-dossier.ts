import "server-only";

import type { Coingecko } from "@coingecko/coingecko-typescript";
import type { InfoGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/info";
import type { OhlcvGetTimeframeResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/pools/ohlcv";
import type { PoolGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/pools";
import type { TradeGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/trades";

import { computePoolRisk, type AuthorityStatus, type PoolRiskTag } from "@/lib/ai/pool-scan-card";
import {
  TOKEN_DOSSIER_MAX_CANDLES,
  TOKEN_DOSSIER_MAX_TRADES,
  isValidSolanaMint,
  type DossierCandle,
  type DossierPool,
  type DossierSection,
  type DossierSocials,
  type DossierTrade,
} from "@/lib/ai/token-dossier-card";
import { getCoinGeckoCache } from "./cache";
import { type DataFreshness, getCoinGeckoClient } from "./client";
import {
  UNKNOWN_SAFETY_FACTS,
  extractSafetyFacts,
  parseUsdOrNull,
  pickScannedToken,
  rawPoolAmounts,
  type TokenSafetyFacts,
} from "./pool-scan";
import { normalizeSolanaPools } from "./solana";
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

export interface SolanaTokenDossier {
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
  socials: DossierSocials;
  riskTag: PoolRiskTag;
  flags: string[];
  missing: DossierSection[];
  error?: string;
}

export interface SolanaTokenDossierOptions {
  client?: Coingecko | null;
  apiKey?: string | null;
  bypassCache?: boolean;
  now?: () => number;
}

/** CoinGecko caches onchain token info and pools for about 60s, so shorter TTLs only spend credits. */
const TOKEN_INFO_TTL_MS = 60_000;
const TOKEN_POOLS_TTL_MS = 60_000;
const OHLCV_TTL_MS = 60_000;
const TRADES_TTL_MS = 15_000;
/** A failed upstream call is not retried for this long (per endpoint and mint). */
export const DOSSIER_FAILURE_TTL_MS = 30_000;

interface CachedFailure {
  rateLimited: boolean;
}

class DossierUpstreamError extends Error {
  constructor(readonly rateLimited: boolean) {
    super(rateLimited ? DOSSIER_RATE_LIMITED : DOSSIER_UNAVAILABLE);
    this.name = "DossierUpstreamError";
  }
}

function statusOf(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

/**
 * Cached load with a short failure cache: a failure is remembered for DOSSIER_FAILURE_TTL_MS so
 * repeated asks for a broken or rate-limited mint do not hammer CoinGecko. Only a fixed
 * DossierUpstreamError leaves this function.
 */
async function loadWithFailureCache<T>(key: string, ttlMs: number, loader: () => Promise<T>, bypassCache?: boolean): Promise<T> {
  const cache = getCoinGeckoCache();
  const failKey = `${key}:failed`;
  if (!bypassCache) {
    const failed = cache.get<CachedFailure>(failKey);
    if (failed) throw new DossierUpstreamError(failed.rateLimited);
  }
  try {
    const { value } = await cache.getOrLoad(key, ttlMs, loader, { bypassCache });
    return value;
  } catch (err) {
    const rateLimited = statusOf(err) === 429;
    cache.set<CachedFailure>(failKey, { rateLimited }, DOSSIER_FAILURE_TTL_MS);
    throw new DossierUpstreamError(rateLimited);
  }
}

function finiteOrNull(raw: unknown): number | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function cleanText(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

/** Only http(s) links from token info are kept; everything else is dropped. */
function cleanUrl(raw: unknown): string | null {
  const text = cleanText(raw, 200);
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href.slice(0, 200) : null;
  } catch {
    return null;
  }
}

export function extractSocials(info: InfoGetResponse | null): DossierSocials {
  const a = (info?.data?.attributes ?? {}) as Record<string, unknown>;
  const websites = Array.isArray(a.websites) ? a.websites.map(cleanUrl).filter((u): u is string => u !== null).slice(0, 3) : [];
  return {
    websites,
    twitterHandle: cleanText(a.twitter_handle, 60),
    telegramHandle: cleanText(a.telegram_handle, 60),
    discordUrl: cleanUrl(a.discord_url),
  };
}

/** OHLCV rows `[ts, o, h, l, c, v]` (newest first upstream) to oldest-first candles; bad rows are dropped. */
export function mapOhlcv(response: OhlcvGetTimeframeResponse | null): DossierCandle[] {
  const list = response?.data?.attributes?.ohlcv_list ?? [];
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
  for (const item of response?.data ?? []) {
    const a = item.attributes;
    if (!a) continue;
    const side: DossierTrade["side"] =
      a.to_token_address === mint ? "buy" : a.from_token_address === mint ? "sell" : a.kind === "sell" ? "sell" : "buy";
    const price = side === "buy" ? a.price_to_in_usd : a.price_from_in_usd;
    trades.push({
      side,
      volumeUsd: parseUsdOrNull(a.volume_in_usd),
      priceUsd: parseUsdOrNull(price),
      timestamp: (a.block_timestamp ?? "").slice(0, 40),
      txHash: cleanText(a.tx_hash, 100),
    });
    if (trades.length >= TOKEN_DOSSIER_MAX_TRADES) break;
  }
  return trades;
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
export async function loadSolanaTokenDossier(mint: string, opts: SolanaTokenDossierOptions = {}): Promise<SolanaTokenDossier> {
  if (!isValidSolanaMint(mint)) throw new InvalidSolanaMintError();
  const client = opts.client !== undefined ? opts.client : getCoinGeckoClient({ apiKey: opts.apiKey });
  if (!client) return sampleDossier(mint, DOSSIER_UNAVAILABLE);
  const nowMs = opts.now?.() ?? Date.now();

  const [infoRes, poolsRes, tradesRes] = await Promise.allSettled([
    loadWithFailureCache<InfoGetResponse>(
      // Same key as the scanner, so an Inspect right after /scan reuses its token info call.
      `cg:sol:scan-token-info:${mint}`,
      TOKEN_INFO_TTL_MS,
      () => client.onchain.networks.tokens.info.get(mint, { network: "solana" }),
      opts.bypassCache,
    ),
    loadWithFailureCache<PoolGetResponse>(
      `cg:sol:dossier-pools:${mint}`,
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

  if (infoRes.status === "rejected" && poolsRes.status === "rejected") {
    const rateLimited = [infoRes.reason, poolsRes.reason].some((r) => r instanceof DossierUpstreamError && r.rateLimited);
    return sampleDossier(mint, rateLimited ? DOSSIER_RATE_LIMITED : DOSSIER_UNAVAILABLE);
  }

  const missing: DossierSection[] = [];
  const info = infoRes.status === "fulfilled" ? infoRes.value : null;
  if (!info?.data?.attributes) missing.push("token_info");
  const facts: TokenSafetyFacts = info ? extractSafetyFacts(info) : UNKNOWN_SAFETY_FACTS;

  const poolsResponse = poolsRes.status === "fulfilled" ? poolsRes.value : null;
  const topPool = poolsResponse ? normalizeSolanaPools(poolsResponse)[0] ?? null : null;
  if (!topPool) missing.push("pool");
  const amounts = poolsResponse && topPool ? rawPoolAmounts(poolsResponse).get(topPool.id) : undefined;

  let pool: DossierPool | null = null;
  let fallbackSymbol: string | null = null;
  if (topPool) {
    const raw = (poolsResponse?.data?.find((p) => p.id === topPool.id)?.attributes ?? {}) as Record<string, unknown>;
    fallbackSymbol =
      topPool.baseTokenAddress === mint ? topPool.baseSymbol : topPool.quoteTokenAddress === mint ? topPool.quoteSymbol : pickScannedToken(topPool).symbol;
    const priceRaw =
      topPool.baseTokenAddress === mint ? raw.base_token_price_usd : topPool.quoteTokenAddress === mint ? raw.quote_token_price_usd : raw.token_price_usd;
    pool = {
      address: topPool.address && isValidSolanaMint(topPool.address) ? topPool.address : null,
      name: (topPool.name || `${topPool.baseSymbol} / ${topPool.quoteSymbol}`).slice(0, 64),
      dexName: topPool.dexName.slice(0, 48),
      createdAt: topPool.poolCreatedAt || null,
      priceUsd: parseUsdOrNull(priceRaw),
      liquidityUsd: amounts?.liquidityUsd ?? null,
      volume24hUsd: amounts?.volume24hUsd ?? null,
      fdvUsd: parseUsdOrNull(raw.fdv_usd),
      priceChange24hPct: finiteOrNull((raw.price_change_percentage as { h24?: unknown } | undefined)?.h24),
    };
  }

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

  const trades = tradesRes.status === "fulfilled" ? mapTrades(tradesRes.value, mint) : [];
  if (tradesRes.status === "rejected") missing.push("trades");

  const { riskTag, flags } = computePoolRisk({
    ...facts,
    liquidityUsd: pool?.liquidityUsd ?? null,
    volume24hUsd: pool?.volume24hUsd ?? null,
  });

  const attrs = info?.data?.attributes;
  return {
    requestedMint: mint,
    mint,
    symbol: (cleanText(attrs?.symbol, 24) ?? fallbackSymbol ?? "TOKEN").slice(0, 24),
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
    socials: info ? extractSocials(info) : emptySocials(),
    riskTag,
    flags,
    missing,
  };
}
