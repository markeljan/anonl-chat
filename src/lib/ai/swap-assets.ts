import { RWA_TRACKED_ASSETS, type RwaAnalyticsSnapshot } from "@/contracts/coingecko";
import { USDC_SOLANA_MINT, WRAPPED_SOL_MINT } from "@/contracts/solana";
import { isExecutableSolanaMint, pickTopSolanaIssuerToken } from "@/lib/coingecko/rwa-mint";

export { isExecutableSolanaMint, pickTopSolanaIssuerToken };

/**
 * Saved SOL price for labelled samples (swap fallback, seeded swap card, chart sample). Taken from a
 * live Jupiter SOL→USDC quote on 2026-12-05; it is never shown as live.
 */
export const SOL_SAMPLE_USD = 55.6;

export const SWAP_ASSETS: Record<string, { mint: string; decimals: number; fallbackUsd: number }> = {
  SOL: { mint: WRAPPED_SOL_MINT, decimals: 9, fallbackUsd: SOL_SAMPLE_USD },
  USDC: { mint: USDC_SOLANA_MINT, decimals: 6, fallbackUsd: 1.0 },
  BONK: { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", decimals: 5, fallbackUsd: 0.000038 },
  JUP: { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", decimals: 6, fallbackUsd: 1.18 },
  WIF: { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", decimals: 6, fallbackUsd: 2.86 },
};

/** SPL decimals are 0–18. Reject anything else rather than guessing. */
export function parseSolanaTokenDecimals(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 18) {
    return null;
  }
  return value;
}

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

export type RwaSwapMintPick = Omit<ResolvedSwapLeg, "decimals">;

export type RwaMintSourceSnapshot = Pick<RwaAnalyticsSnapshot, "solTokens" | "dataFreshness"> & {
  /** Freshness of `/rwas/{id}?tokens=true` itself. Missing means fail closed. */
  tokenListFreshness?: "live" | "partly_saved" | "saved_sample";
  /** Freshness of `/coins/markets` used to rank issuers. Missing means fail closed. */
  marketCapFreshness?: "live" | "partly_saved" | "saved_sample";
};

/**
 * Executable RWA swap mint from a CoinGecko RWA snapshot.
 * Both the token list and `/coins/markets` ranking must be live. A live token
 * list ranked by saved-sample caps must not become an executable Blink.
 * Overall snapshot freshness can be partly_saved when a chart falls back.
 * Decimals are filled in later from live CoinGecko + on-chain mint data; never assumed.
 */
export function rwaSwapLegFromSnapshot(
  snapshot: RwaMintSourceSnapshot,
  requestedTicker: string,
): RwaSwapMintPick | null {
  if (snapshot.tokenListFreshness !== "live") return null;
  if (snapshot.marketCapFreshness !== "live") return null;
  const top = pickTopSolanaIssuerToken(snapshot.solTokens);
  if (!top?.solanaMint) return null;
  return {
    symbol: requestedTicker.toUpperCase(),
    mint: top.solanaMint,
    fallbackUsd: top.priceUsd && top.priceUsd > 0 ? top.priceUsd : 0,
    issuerLabel: `${top.issuer} ${top.symbol}`,
    tokenSymbol: top.symbol,
  };
}

export function isCatalogSwapMint(mint: string): boolean {
  return Object.values(SWAP_ASSETS).some((asset) => asset.mint === mint);
}

export function mintMatchesSwapSymbol(symbol: string, mint: string): boolean {
  if (!symbol || !mint) return false;
  return SWAP_ASSETS[symbol]?.mint === mint;
}

/**
 * Server-side quote/register gate. Catalog pairs use `supportsSwapPair`.
 * Live RWA legs carry `issuerLabel` from CoinGecko; those may still quote.
 */
export function canRegisterResolvedSwap(
  inLeg: ResolvedSwapLeg | null,
  outLeg: ResolvedSwapLeg | null,
): boolean {
  if (!inLeg || !outLeg) return false;
  if (!inLeg.mint || !outLeg.mint || inLeg.mint === outLeg.mint) return false;
  if (supportsSwapPair(inLeg.symbol, inLeg.mint, outLeg.symbol, outLeg.mint)) return true;
  if (!inLeg.issuerLabel && !outLeg.issuerLabel) return false;
  return isExecutableSolanaMint(inLeg.mint) && isExecutableSolanaMint(outLeg.mint);
}

/**
 * Client gate for Review/Copy. Catalog pairs need a Blink URL.
 * An RWA card is actionable only when this turn's server-registered Blink
 * URL contains the card id (the same grounding PR #20 uses for swap cards).
 */
export function swapCardIsActionable(props: {
  cardId: string;
  blinkUrl: string;
  inputSymbol: string;
  inputMint: string;
  outputSymbol: string;
  outputMint: string;
}): boolean {
  if (!props.blinkUrl) return false;
  if (supportsSwapPair(props.inputSymbol, props.inputMint, props.outputSymbol, props.outputMint)) {
    return true;
  }
  const rwa = isTrackedRwaTicker(props.inputSymbol) || isTrackedRwaTicker(props.outputSymbol);
  if (!rwa || !props.cardId || !props.blinkUrl.includes(props.cardId)) return false;
  return isExecutableSolanaMint(props.inputMint) && isExecutableSolanaMint(props.outputMint);
}

/** Token ticker shown on the Blink (CRCLX), not the tracked issuer ticker (CRCL). */
export function blinkDisplayedSymbol(
  title: string,
  side: "input" | "output",
  fallback: string,
): string {
  const input = /^Swap ([A-Za-z0-9]+)/.exec(title)?.[1];
  const output = /-> ([A-Za-z0-9]+)/.exec(title)?.[1];
  const value = side === "input" ? input : output;
  return value || fallback;
}

/** Title of the "Review swap options" dialog: same amount and tickers the card shows (CRCLX, not CRCL). */
export function swapReviewTitle(
  card: { title: string; inputSymbol: string; outputSymbol: string },
  amount: number,
): string {
  const pay = blinkDisplayedSymbol(card.title, "input", card.inputSymbol);
  const receive = blinkDisplayedSymbol(card.title, "output", card.outputSymbol);
  return `Prepare ${amount} ${pay} → ${receive} swap`;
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
