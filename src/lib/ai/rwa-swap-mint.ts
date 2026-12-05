import "server-only";

import { getRwaAnalyticsSnapshot } from "@/lib/coingecko/rwa";
import {
  SWAP_ASSETS,
  rwaSwapLegFromSnapshot,
  trackedRwaAssetId,
  type ResolvedSwapLeg,
} from "./swap-assets";

/**
 * Resolve a swap leg to a real Solana mint.
 * Tracked RWA tickers read the CoinGecko RWA snapshot (top Solana-mint token by
 * market cap, AGENTS.md 5D dedupe order). Saved samples and missing Solana
 * tokens return null so the chat card stays a no-route preview.
 */
export async function resolveSwapLeg(
  symbol: string,
  givenMint?: string,
): Promise<ResolvedSwapLeg | null> {
  const upper = symbol.trim().replace(/^\$/, "").toUpperCase();
  const known = SWAP_ASSETS[upper];
  if (known) {
    if (givenMint && givenMint !== known.mint) return null;
    return {
      symbol: upper,
      mint: known.mint,
      decimals: known.decimals,
      fallbackUsd: known.fallbackUsd,
      issuerLabel: null,
      tokenSymbol: upper,
    };
  }

  const assetId = trackedRwaAssetId(upper);
  if (!assetId) return null;

  try {
    const snapshot = await getRwaAnalyticsSnapshot(assetId);
    if (!snapshot || typeof snapshot !== "object") return null;
    const leg = rwaSwapLegFromSnapshot(snapshot, upper);
    if (!leg) return null;
    if (givenMint && givenMint !== leg.mint) return null;
    return leg;
  } catch {
    return null;
  }
}
