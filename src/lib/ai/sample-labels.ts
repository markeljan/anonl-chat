/**
 * Client- and server-safe markers for card data that is not live.
 *
 * The card prop schemas in `@/contracts/cards` have no freshness field, so sample
 * data is marked with values the cards can recognise without a contract change.
 */

/** Sentinel signature for the fixed /recap example. It is not base58, so it can never be a real tx. */
export const ILLUSTRATIVE_TRADE_RECAP_SIGNATURE = "illustrative-sample-not-a-real-transaction";

/**
 * Figures for the fixed illustrative /recap example: 2.50 SOL sold for 139.00 USDC (SOL at the
 * saved $55.60) after buying at $52.50, with the 2% fee ($2.78) paid on the swap. Realized PnL is
 * 139.00 − 2.50 × 52.50 − 2.78 = $4.97: about 3.6% of the swap, a plausible single trade.
 */
export const ILLUSTRATIVE_RECAP_FIGURES = {
  inSol: 2.5,
  outUsdc: 139.0,
  entryUsdPerSol: 52.5,
  feeUsd: 2.78,
  realizedPnlUsd: 4.97,
} as const;
export const ILLUSTRATIVE_SAMPLE_LABEL = "Illustrative sample";

const SOLANA_SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

export function isRealSolanaSignature(signature: string | null | undefined): boolean {
  return Boolean(signature && SOLANA_SIGNATURE.test(signature));
}

/** A trade recap is illustrative unless it carries a well-formed Solana signature. */
export function isIllustrativeTradeRecap(props: { txSignature: string }): boolean {
  return props.txSignature === ILLUSTRATIVE_TRADE_RECAP_SIGNATURE || !isRealSolanaSignature(props.txSignature);
}

/** Explorer link only for real signatures. A sample never gets a link. */
export function tradeRecapExplorerUrl(props: { txSignature: string; explorerUrl: string }): string | null {
  if (isIllustrativeTradeRecap(props)) return null;
  const url = props.explorerUrl?.trim();
  if (url && /^https:\/\/(solscan\.io|explorer\.solana\.com)\/tx\//.test(url) && url.includes(props.txSignature)) {
    return url;
  }
  return `https://solscan.io/tx/${props.txSignature}`;
}

/** ChartCard attribution used when CoinGecko is unavailable and the series is a saved sample. */
export const CHART_SAMPLE_ATTRIBUTION = "Saved sample, not live · Data by CoinGecko API";
export const CHART_LIVE_ATTRIBUTION = "Data by CoinGecko API";

export function isSampleChart(props: { attribution?: string }): boolean {
  return (props.attribution ?? "").toLowerCase().startsWith("saved sample");
}

/**
 * Chart freshness from the server's own attribution marker (`fetchChartCardProps`): the live
 * CoinGecko series carries CHART_LIVE_ATTRIBUTION and the recorded series CHART_SAMPLE_ATTRIBUTION.
 * Anything else was not built by that function, so the card states no freshness rather than guess.
 */
export type ChartFreshness = "live" | "saved_sample";
export function chartFreshness(props: { attribution?: string }): ChartFreshness | null {
  if (isSampleChart(props)) return "saved_sample";
  return props.attribution === CHART_LIVE_ATTRIBUTION ? "live" : null;
}
