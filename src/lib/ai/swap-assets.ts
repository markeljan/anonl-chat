import { RWA_TRACKED_ASSETS, type RwaAnalyticsSnapshot, type RwaIssuerToken } from "@/contracts/coingecko";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";

export const SWAP_ASSETS: Record<string, { mint: string; decimals: number; fallbackUsd: number }> = {
  SOL: { mint: WRAPPED_SOL_MINT, decimals: 9, fallbackUsd: 194.82 },
  USDC: { mint: USDC_SOLANA_MINT, decimals: 6, fallbackUsd: 1.0 },
  BONK: { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", decimals: 5, fallbackUsd: 0.000038 },
  JUP: { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", decimals: 6, fallbackUsd: 1.18 },
  WIF: { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", decimals: 6, fallbackUsd: 2.86 },
};

/**
 * RWA issuer tokens do not publish decimals on the CoinGecko RWA snapshot.
 * Tokenized-stock SPL mints (xStocks and peers) use 8; the Jupiter quote is
 * still in base units, so this only affects the preview amount string.
 */
export const RWA_SPL_DECIMALS = 8;

const SOLANA_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type ResolvedSwapLeg = {
  symbol: string;
  mint: string;
  decimals: number;
  fallbackUsd: number;
  /** Null for vanilla SWAP_ASSETS; issuer + token ticker for a CoinGecko RWA mint. */
  issuerLabel: string | null;
  tokenSymbol: string;
};

export function trackedRwaAssetId(symbol: string): string | undefined {
  const upper = symbol.trim().replace(/^\$/, "").toUpperCase();
  return RWA_TRACKED_ASSETS.find((asset) => asset.ticker === upper)?.id;
}

export function isTrackedRwaTicker(symbol: string): boolean {
  return Boolean(trackedRwaAssetId(symbol));
}

/** Real Solana mint. Rejects empty values and the retired Demo111 placeholders. */
export function isExecutableSolanaMint(mint: string): boolean {
  return SOLANA_MINT_RE.test(mint) && !mint.includes("Demo111");
}

export function pickTopSolanaIssuerToken(
  tokens: readonly RwaIssuerToken[],
): RwaIssuerToken | null {
  const sol = tokens.filter(
    (token) => token.solanaMint && isExecutableSolanaMint(token.solanaMint),
  );
  if (sol.length === 0) return null;
  const sorted = [...sol].sort((a, b) => {
    if (b.marketCapUsd !== a.marketCapUsd) return b.marketCapUsd - a.marketCapUsd;
    return a.id.localeCompare(b.id);
  });
  return sorted[0] ?? null;
}

/**
 * Executable RWA swap leg from a CoinGecko RWA snapshot.
 * Saved samples never yield a mint: a missing upstream must keep the honest no-route card.
 */
export function rwaSwapLegFromSnapshot(
  snapshot: Pick<RwaAnalyticsSnapshot, "solTokens" | "dataFreshness">,
  requestedTicker: string,
): ResolvedSwapLeg | null {
  if (snapshot.dataFreshness === "saved_sample") return null;
  const top = pickTopSolanaIssuerToken(snapshot.solTokens);
  if (!top?.solanaMint) return null;
  return {
    symbol: requestedTicker.toUpperCase(),
    mint: top.solanaMint,
    decimals: RWA_SPL_DECIMALS,
    fallbackUsd: top.priceUsd && top.priceUsd > 0 ? top.priceUsd : 0,
    issuerLabel: `${top.issuer} ${top.symbol}`,
    tokenSymbol: top.symbol,
  };
}

export function mintMatchesSwapSymbol(symbol: string, mint: string): boolean {
  if (!symbol || !mint) return false;
  if (SWAP_ASSETS[symbol]?.mint === mint) return true;
  return isTrackedRwaTicker(symbol) && isExecutableSolanaMint(mint);
}

export function supportsSwapPair(
  inputSymbol: string,
  inputMint: string,
  outputSymbol: string,
  outputMint: string,
) {
  return (
    Boolean(inputMint) &&
    Boolean(outputMint) &&
    inputMint !== outputMint &&
    mintMatchesSwapSymbol(inputSymbol, inputMint) &&
    mintMatchesSwapSymbol(outputSymbol, outputMint)
  );
}

export function swapCardTitle(params: {
  inputSymbol: string;
  outputSymbol: string;
  inputLeg: ResolvedSwapLeg | null;
  outputLeg: ResolvedSwapLeg | null;
}): string {
  const { inputSymbol, outputSymbol, inputLeg, outputLeg } = params;
  if (outputLeg?.issuerLabel && inputLeg?.issuerLabel) {
    return `Swap ${inputLeg.tokenSymbol} (${inputLeg.issuerLabel}) -> ${outputLeg.tokenSymbol} (${outputLeg.issuerLabel}) via Jupiter Blink`;
  }
  if (outputLeg?.issuerLabel) {
    return `Swap ${inputSymbol} -> ${outputLeg.tokenSymbol} (${outputLeg.issuerLabel}) via Jupiter Blink`;
  }
  if (inputLeg?.issuerLabel) {
    return `Swap ${inputLeg.tokenSymbol} (${inputLeg.issuerLabel}) -> ${outputSymbol} via Jupiter Blink`;
  }
  if (isTrackedRwaTicker(inputSymbol) || isTrackedRwaTicker(outputSymbol)) {
    return `Swap ${inputSymbol} -> ${outputSymbol}: no Solana route from CoinGecko`;
  }
  return `Swap ${inputSymbol} -> ${outputSymbol} via Jupiter Blink`;
}
