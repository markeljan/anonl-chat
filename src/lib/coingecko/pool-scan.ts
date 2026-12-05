import "server-only";

import type { Coingecko } from "@coingecko/coingecko-typescript";
import type { InfoGetResponse } from "@coingecko/coingecko-typescript/resources/onchain/networks/tokens/info";
import type {
  MegafilterGetParams,
  MegafilterGetResponse,
} from "@coingecko/coingecko-typescript/resources/onchain/pools/megafilter";

import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import {
  POOL_SCAN_MAX_ROWS,
  computePoolRisk,
  type AuthorityStatus,
  type PoolScanMode,
  type PoolScanRow,
} from "@/lib/ai/pool-scan-card";
import { getCoinGeckoCache } from "./cache";
import { type DataFreshness, getCoinGeckoClient, redactErrorMessage, sanitizeMegafilterChecksForNetworks } from "./client";
import { normalizeSolanaPools, type SolanaPoolSummary } from "./solana";

/** A scan row before the AI layer decides whether the verified Blink path can swap it. */
export type ScannedPoolRow = Omit<PoolScanRow, "swapSymbol">;

export interface SolanaPoolScanResult {
  mode: PoolScanMode;
  checksUsed: string;
  rows: ScannedPoolRow[];
  dataFreshness: DataFreshness;
  asOf: string;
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

/** Quote assets: the scanned token is the other side of the pair. */
const QUOTE_MINTS = new Set<string>([
  WRAPPED_SOL_MINT,
  USDC_SOLANA_MINT,
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);

/**
 * CoinGecko reports Solana authorities as "no" when revoked (see the Token Info changelog),
 * an address/"yes" when one is still set, and null when it has no data.
 */
export function parseAuthorityStatus(raw: string | null | undefined): AuthorityStatus {
  if (raw === null || raw === undefined) return "unknown";
  const value = raw.trim().toLowerCase();
  if (!value) return "unknown";
  if (value === "no" || value === "none" || value === "revoked" || value === "false" || value === "null") {
    return "revoked";
  }
  return "active";
}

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
  mintAuthority: AuthorityStatus;
  freezeAuthority: AuthorityStatus;
  top10HoldersPct: number | null;
  holdersCount: number | null;
}

export const UNKNOWN_SAFETY_FACTS: TokenSafetyFacts = {
  mintAuthority: "unknown",
  freezeAuthority: "unknown",
  top10HoldersPct: null,
  holdersCount: null,
};

export function extractSafetyFacts(info: InfoGetResponse): TokenSafetyFacts {
  const a = info.data?.attributes;
  if (!a) return UNKNOWN_SAFETY_FACTS;
  const count = a.holders?.count;
  return {
    mintAuthority: parseAuthorityStatus(a.mint_authority),
    freezeAuthority: parseAuthorityStatus(a.freeze_authority),
    top10HoldersPct: parsePct(a.holders?.distribution_percentage?.top_10),
    holdersCount: typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : null,
  };
}

export function shapeScanRow(pool: SolanaPoolSummary, facts: TokenSafetyFacts): ScannedPoolRow {
  const token = pickScannedToken(pool);
  const liquidityUsd = Number.isFinite(pool.reserveUsd) && pool.reserveUsd >= 0 ? pool.reserveUsd : null;
  const volume24hUsd = Number.isFinite(pool.volume24hUsd) && pool.volume24hUsd >= 0 ? pool.volume24hUsd : null;
  const { riskTag, flags } = computePoolRisk({ ...facts, liquidityUsd });
  return {
    pair: (pool.name || `${pool.baseSymbol} / ${pool.quoteSymbol}`).slice(0, 64),
    dexName: pool.dexName.slice(0, 48),
    poolAddress: pool.address && pool.address.length >= 32 ? pool.address : null,
    tokenSymbol: (token.symbol || "TOKEN").slice(0, 24),
    tokenMint: token.mint && token.mint.length >= 32 ? token.mint : null,
    poolCreatedAt: pool.poolCreatedAt || null,
    liquidityUsd,
    volume24hUsd,
    ...facts,
    riskTag,
    flags,
  };
}

async function loadTokenSafetyFacts(
  client: Coingecko,
  mint: string,
  bypassCache?: boolean,
): Promise<TokenSafetyFacts | null> {
  try {
    const { value } = await getCoinGeckoCache().getOrLoad(
      `cg:sol:scan-token-info:${mint}`,
      TOKEN_INFO_TTL_MS,
      () => client.onchain.networks.tokens.info.get(mint, { network: "solana" }),
      { bypassCache },
    );
    return extractSafetyFacts(value);
  } catch {
    // Never substitute sample facts for a real token: unknown is the honest answer.
    return null;
  }
}

/**
 * Saved sample for no key / rate limits. Only real, widely known Solana mints that the app
 * already lists; no pool addresses (none are invented) and no safety facts (not checked).
 * Liquidity and volume figures are an illustrative saved snapshot, not live values.
 */
export const SAMPLE_POOL_SCAN_ROWS: readonly ScannedPoolRow[] = [
  {
    pair: "WIF / SOL",
    dexName: "Raydium",
    poolAddress: null,
    tokenSymbol: "WIF",
    tokenMint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    poolCreatedAt: "2023-11-20T00:00:00Z",
    liquidityUsd: 12_400_000,
    volume24hUsd: 38_900_000,
    ...UNKNOWN_SAFETY_FACTS,
    riskTag: "unchecked",
    flags: [],
  },
  {
    pair: "BONK / SOL",
    dexName: "Raydium",
    poolAddress: null,
    tokenSymbol: "BONK",
    tokenMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    poolCreatedAt: "2022-12-25T00:00:00Z",
    liquidityUsd: 9_800_000,
    volume24hUsd: 21_300_000,
    ...UNKNOWN_SAFETY_FACTS,
    riskTag: "unchecked",
    flags: [],
  },
  {
    pair: "JUP / SOL",
    dexName: "Meteora",
    poolAddress: null,
    tokenSymbol: "JUP",
    tokenMint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    poolCreatedAt: "2024-01-31T00:00:00Z",
    liquidityUsd: 6_100_000,
    volume24hUsd: 14_700_000,
    ...UNKNOWN_SAFETY_FACTS,
    riskTag: "unchecked",
    flags: [],
  },
];

export const SAMPLE_POOL_SCAN_AS_OF = "2026-12-04T20:00:00.000Z";

function sampleResult(mode: PoolScanMode, checksUsed: string, limit: number, error?: string): SolanaPoolScanResult {
  return {
    mode,
    checksUsed,
    rows: SAMPLE_POOL_SCAN_ROWS.slice(0, limit).map((row) => ({ ...row, flags: [...row.flags] })),
    dataFreshness: "saved_sample",
    asOf: SAMPLE_POOL_SCAN_AS_OF,
    missingSafetyFacts: 0,
    ...(error ? { error } : {}),
  };
}

/**
 * Long-tail Solana pool scan: one megafilter call (`checks=good_gt_score`, never `no_honeypot`
 * on Solana) plus at most `limit` (<= 6) token info calls, all cached for 60s.
 */
export async function scanSolanaLongTailPools(opts: SolanaPoolScanOptions = {}): Promise<SolanaPoolScanResult> {
  const mode = opts.mode ?? "new";
  const limit = Math.max(1, Math.min(POOL_SCAN_MAX_ROWS, Math.floor(opts.limit ?? POOL_SCAN_MAX_ROWS)));
  const checksUsed = sanitizeMegafilterChecksForNetworks("solana", "good_gt_score");
  const client = opts.client !== undefined ? opts.client : getCoinGeckoClient({ apiKey: opts.apiKey });
  if (!client) return sampleResult(mode, checksUsed, limit, "Live market data is unavailable");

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
  try {
    const { value } = await getCoinGeckoCache().getOrLoad<MegafilterGetResponse>(
      `cg:sol:scan:${sort}:${checksUsed}:${MIN_RESERVE_USD}`,
      POOL_LIST_TTL_MS,
      () => client.onchain.pools.megafilter.get(params),
      { bypassCache: opts.bypassCache },
    );
    pools = normalizeSolanaPools(value);
  } catch (err) {
    return sampleResult(mode, checksUsed, limit, redactErrorMessage(err));
  }

  const picked = pools.slice(0, limit);
  const facts = await Promise.all(
    picked.map((pool) => {
      const mint = pickScannedToken(pool).mint;
      return mint ? loadTokenSafetyFacts(client, mint, opts.bypassCache) : Promise.resolve(null);
    }),
  );

  const rows = picked.map((pool, i) => shapeScanRow(pool, facts[i] ?? UNKNOWN_SAFETY_FACTS));
  return {
    mode,
    checksUsed,
    rows,
    dataFreshness: "live",
    asOf: new Date(opts.now?.() ?? Date.now()).toISOString(),
    missingSafetyFacts: facts.filter((f) => f === null).length,
  };
}
