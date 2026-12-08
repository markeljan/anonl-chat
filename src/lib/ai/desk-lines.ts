import type { NewsTweetCardProps, RawBinDropCardProps, TokenLaunchCardProps } from "@/contracts/cards";
import { isSampleBinDrop } from "@/lib/bin/sample-card";
import type { AlphaNewsFreshness } from "./data-sources";

// Deterministic desk prose. Sample or illustrative data is named as such in the first sentence.

export function alphaDeskLine(props: NewsTweetCardProps, dataFreshness: AlphaNewsFreshness): string {
  const symbolPart = props.symbol ? ` (${props.symbol})` : "";
  const core = `alpha signal from ${props.handle}${symbolPart}: ${props.headline}. Click "Cite as Alpha & Build Blink" to route trade fees back to this source.`;
  if (dataFreshness === "live") return `Surfaced the latest ${core}`;
  if (dataFreshness === "partly_saved") return `Partly saved sample data, not fully live. Surfaced an ${core}`;
  return `Saved sample, not live data. Surfaced an ${core}`;
}

export { isSampleBinDrop };

export function binDeskLine(props: RawBinDropCardProps): string {
  const core = `Raw Bin drop "${props.title}" (${props.cid}) — status: ${props.status.toUpperCase()}, unlock $${props.unlockPriceUsd.toFixed(2)} via 3-Way Pay or submit a sandboxed Pass/Fail verdict.`;
  return isSampleBinDrop(props) ? `Saved sample drop, not a live submission. Showing ${core}` : `Retrieved ${core}`;
}

/** Launch cards are previews of tokens that do not trade, so their figures are never market values. */
export function launchDeskLine(props: TokenLaunchCardProps): string {
  return `Illustrative launch preview, not a live token. $${props.symbol} paired to ${props.quoteAsset} sits at ${props.bondingCurveProgressPct}% of an example bonding curve; its $${props.virtualMarketCapUsd.toLocaleString("en-US")} virtual mcap is an illustrative curve figure, not a market value.`;
}
