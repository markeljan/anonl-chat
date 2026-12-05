import "server-only";

import { cgFetchJson } from "@/lib/coingecko/client";
import { getRwaAnalyticsSnapshot } from "@/lib/coingecko/rwa";
import { getMintInfo } from "@/lib/solana/jupiter";
import {
  SWAP_ASSETS,
  isExecutableSolanaMint,
  parseSolanaTokenDecimals,
  rwaSwapLegFromSnapshot,
  trackedRwaAssetId,
  type ResolvedSwapLeg,
} from "./swap-assets";

const TOKEN_DECIMALS_TTL_MS = 45_000;

function decimalsFromCgTokenPayload(data: unknown): number | null {
  if (!data || typeof data !== "object") return null;
  const root = data as {
    data?: { attributes?: { decimals?: unknown } };
    attributes?: { decimals?: unknown };
  };
  return parseSolanaTokenDecimals(root.data?.attributes?.decimals ?? root.attributes?.decimals);
}

/**
 * Live CoinGecko on-chain decimals for a Solana mint.
 * Cached. Saved-sample fallbacks are ignored so we never assume a value.
 */
export async function resolveSolanaMintDecimals(mint: string): Promise<number | null> {
  if (!isExecutableSolanaMint(mint)) return null;
  try {
    const result = await cgFetchJson<unknown>(
      `onchain/networks/solana/tokens/${mint}`,
      undefined,
      { ttlMs: TOKEN_DECIMALS_TTL_MS, fallback: () => null },
    );
    if (result.dataFreshness !== "live" || result.data == null) return null;
    return decimalsFromCgTokenPayload(result.data);
  } catch {
    return null;
  }
}

/**
 * Resolve a swap leg to a real Solana mint.
 * Tracked RWA tickers read the CoinGecko RWA snapshot (top Solana-mint token by
 * market cap, AGENTS.md 5D dedupe order). Saved samples, sample market-cap
 * ranking, missing Solana tokens, and mints whose decimals cannot be read live
 * return null so the chat card stays a no-route preview.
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
    const pick = rwaSwapLegFromSnapshot(snapshot, upper);
    if (!pick) return null;
    if (givenMint && givenMint !== pick.mint) return null;
    const [cgDecimals, chainDecimals] = await Promise.all([
      resolveSolanaMintDecimals(pick.mint),
      getMintInfo(pick.mint)
        .then((info) => parseSolanaTokenDecimals(info.decimals))
        .catch(() => null),
    ]);
    if (cgDecimals == null || chainDecimals == null || chainDecimals !== cgDecimals) return null;
    return { ...pick, decimals: chainDecimals };
  } catch {
    return null;
  }
}
