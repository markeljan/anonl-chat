import "server-only";

import type { Coingecko } from "@coingecko/coingecko-typescript";
import { parseUsdOrNull } from "./pool-scan";

/** The endpoint accepts up to 50 pool addresses per request (Analyst plan and above). */
export const POOL_MULTI_MAX_ADDRESSES = 50;

export interface PoolMultiReading {
  liquidityUsd: number | null;
  /** USD price of the pool's side whose token id is `solana_<mint>`; null when neither side matches. */
  priceUsd: number | null;
}

interface RawMultiItem {
  attributes?: {
    address?: unknown;
    reserve_in_usd?: unknown;
    base_token_price_usd?: unknown;
    quote_token_price_usd?: unknown;
  } | null;
  relationships?: {
    base_token?: { data?: { id?: unknown } | null } | null;
    quote_token?: { data?: { id?: unknown } | null } | null;
  } | null;
}

/**
 * Parse `/onchain/networks/solana/pools/multi/{addresses}`. Returns null when the payload has no
 * `data` array (treated as a failed, non-live call). Pools CoinGecko did not return are simply
 * absent from the map ("Addresses not found in GeckoTerminal will be ignored").
 */
export function parsePoolMultiResponse(
  response: unknown,
  mintByAddress: ReadonlyMap<string, string | null>,
): Map<string, PoolMultiReading> | null {
  const data = (response as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return null;
  const out = new Map<string, PoolMultiReading>();
  for (const raw of data as RawMultiItem[]) {
    const address = raw?.attributes?.address;
    if (typeof address !== "string" || !mintByAddress.has(address)) continue;
    const mint = mintByAddress.get(address) ?? null;
    const id = mint ? `solana_${mint}` : null;
    const base = raw.relationships?.base_token?.data?.id;
    const quote = raw.relationships?.quote_token?.data?.id;
    const priceUsd =
      id && base === id
        ? parseUsdOrNull(raw.attributes?.base_token_price_usd)
        : id && quote === id
          ? parseUsdOrNull(raw.attributes?.quote_token_price_usd)
          : null;
    out.set(address, { liquidityUsd: parseUsdOrNull(raw.attributes?.reserve_in_usd), priceUsd });
  }
  return out;
}

/**
 * ONE batched call for up to POOL_MULTI_MAX_ADDRESSES Solana pools. Throws on an upstream error
 * (the caller treats that as not live and stores nothing).
 */
export async function fetchSolanaPoolsMulti(
  client: Coingecko,
  pools: ReadonlyArray<{ poolAddress: string; tokenMint: string | null }>,
): Promise<Map<string, PoolMultiReading> | null> {
  const batch = pools.slice(0, POOL_MULTI_MAX_ADDRESSES);
  if (batch.length === 0) return new Map();
  const mintByAddress = new Map(batch.map((p) => [p.poolAddress, p.tokenMint]));
  const response = await client.onchain.networks.pools.multi.getAddresses(batch.map((p) => p.poolAddress).join(","), { network: "solana" });
  return parsePoolMultiResponse(response, mintByAddress);
}
