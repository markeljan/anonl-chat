import { LAUNCH_SOURCE_LABEL } from "./attribution";
import {
  QUOTE_ASSET_CONFIGS,
  formatReferencePriceUsd,
  isLaunchQuoteAvailable,
  type LaunchQuoteAsset,
} from "./bonding-curve";

/** The amount, in the launch's quote asset, a purchase preview uses when the entry has no amount picker. */
export const DEFAULT_LAUNCH_BUY_AMOUNT = 0.5;

export const LAUNCH_APP_COMPUTED_LABEL = "App-computed — not a CoinGecko field.";

export interface LaunchBuyEstimate {
  quoteAsset: LaunchQuoteAsset;
  amountUi: number;
  /** "0.5 CRCL" */
  amountLabel: string;
  /** The saved quote price the dollar figure is multiplied from. */
  referencePriceUsd: number;
  amountUsd: number;
  /** "$20.50", with the pay dialog's own rounding (3 decimals under $1, else 2). */
  amountUsdLabel: string;
  /** "0.5 CRCL × $41 = $20.50" */
  derivation: string;
}

/**
 * The dollar value of a launch buy, from the saved quote price only. Returns null when the app has
 * no price for the quote asset ($ANONL has no pool) or the amount is not positive: callers must then
 * show no dollar figure at all rather than a made-up one.
 */
export function estimateLaunchBuyUsd(quoteAsset: string, amountUi: number): LaunchBuyEstimate | null {
  if (!Object.hasOwn(QUOTE_ASSET_CONFIGS, quoteAsset)) return null;
  const cfg = QUOTE_ASSET_CONFIGS[quoteAsset as LaunchQuoteAsset];
  if (!isLaunchQuoteAvailable(cfg.symbol)) return null;
  if (!Number.isFinite(amountUi) || amountUi <= 0) return null;
  const amountUsd = Number((amountUi * cfg.referencePriceUsd).toFixed(6));
  if (!(amountUsd > 0)) return null;
  // The amount as entered ("0.5", not "0.500"), so it matches the button that opened the preview.
  const amountLabel = `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(amountUi)} ${cfg.symbol}`;
  const amountUsdLabel = `$${amountUsd.toFixed(amountUsd < 1 ? 3 : 2)}`;
  return {
    quoteAsset: cfg.symbol,
    amountUi,
    amountLabel,
    referencePriceUsd: cfg.referencePriceUsd,
    amountUsd,
    amountUsdLabel,
    derivation: `${amountLabel} × ${formatReferencePriceUsd(cfg.referencePriceUsd)} = ${amountUsdLabel}`,
  };
}

/** Why a launch buy has no dollar estimate, in one sentence. */
export function launchBuyUnpricedReason(quoteAsset: string): string {
  return `The app has no saved price for ${quoteAsset}, so it shows no dollar estimate and no payment preview for this pair.`;
}

export interface LaunchBuyPayIntent {
  title: string;
  subtitle: string;
  amountUsd: number;
}

/**
 * Title, subtitle and dollar value for the pay dialog opened from a launch buy preview. The subtitle
 * carries the arithmetic, the saved price's date and credit, and the app-computed disclaimer, because
 * the dialog itself only prints the dollar value.
 */
export function buildLaunchBuyPayIntent(params: {
  symbol: string;
  quoteAsset: string;
  amountUi: number;
}): LaunchBuyPayIntent | null {
  const estimate = estimateLaunchBuyUsd(params.quoteAsset, params.amountUi);
  if (!estimate) return null;
  return {
    title: `Preview buy · ${estimate.amountLabel} of $${params.symbol}`,
    subtitle: `${estimate.derivation}. ${LAUNCH_SOURCE_LABEL}. ${LAUNCH_APP_COMPUTED_LABEL}`,
    amountUsd: estimate.amountUsd,
  };
}
