import "server-only";

import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import { liveJupiterEstimate } from "./data-sources";
import { SEED_QUOTE_SERVER_BUDGET_MS, SEED_SWAP_AMOUNT, type SeedQuoteResponse } from "./seed-swap";
import { SWAP_ASSETS } from "./swap-assets";

/** One Jupiter call per fee tier per 30 s at most, however many visitors load the page. */
export const SEED_QUOTE_TTL_MS = 30_000;

const cache = new Map<number, { at: number; value: Promise<SeedQuoteResponse> }>();

/** Test hook. */
export function resetSeedQuoteCache(): void {
  cache.clear();
}

/** A live Jupiter quote (not CoinGecko data) for the seeded 0.5 SOL → USDC card, or `{ live: false }`. */
export function fetchSeedSwapQuote(
  feeBps: number,
  now = Date.now(),
  quote: typeof liveJupiterEstimate = liveJupiterEstimate,
): Promise<SeedQuoteResponse> {
  const hit = cache.get(feeBps);
  if (hit && now - hit.at < SEED_QUOTE_TTL_MS) return hit.value;
  const sol = SWAP_ASSETS.SOL;
  const usdc = SWAP_ASSETS.USDC;
  const value = quote({
    inputMint: WRAPPED_SOL_MINT,
    outputMint: USDC_SOLANA_MINT,
    inBaseUnits: BigInt(Math.round(SEED_SWAP_AMOUNT * 10 ** sol.decimals)),
    feeBps,
    outDecimals: usdc.decimals,
    outUnit: "USDC",
    timeoutMs: SEED_QUOTE_SERVER_BUDGET_MS,
  })
    .then((live): SeedQuoteResponse => (live ? { live: true, ...live } : { live: false }))
    .catch((): SeedQuoteResponse => ({ live: false }));
  cache.set(feeBps, { at: now, value });
  return value;
}
