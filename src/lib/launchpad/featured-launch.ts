import { DEFAULT_FEE_CONFIG, type TokenLaunchCardProps } from "@/contracts";
import {
  QUOTE_ASSET_CONFIGS,
  buildLaunchBlinkUrl,
  computeCurveProgress,
  computeLaunchQuote,
  computeTransferFeeBps,
  deriveDeterministicMintAddress,
} from "./bonding-curve";

const CRCL_GAP_QUOTES_RAISED_UI = 248;
const CRCL_GAP_FEE_BPS = computeTransferFeeBps(DEFAULT_FEE_CONFIG.totalFeeBps);
const CRCL_GAP_MINT = deriveDeterministicMintAddress("anonl:launch:launch-crcl-gap:CRCLGAP");

/**
 * Client-safe featured #launchpad room card matching the canonical seeded CRCLGAP launch
 * (`SEEDED_LAUNCHES[0]` in `src/lib/launchpad/store.ts`) so its Blink URL resolves HTTP 200.
 */
export const FEATURED_LAUNCH_CARD: TokenLaunchCardProps = {
  launchId: "launch-crcl-gap",
  name: "Circle Gap Alpha",
  symbol: "CRCLGAP",
  quoteAsset: "CRCL",
  mintAddress: CRCL_GAP_MINT,
  bondingCurveProgressPct: computeCurveProgress(
    CRCL_GAP_QUOTES_RAISED_UI,
    QUOTE_ASSET_CONFIGS.CRCL.graduationTargetQuoteUi,
  ),
  virtualMarketCapUsd: computeLaunchQuote({
    quoteAsset: "CRCL",
    amountUi: 0,
    currentQuoteRaisedUi: CRCL_GAP_QUOTES_RAISED_UI,
    transferFeeBps: CRCL_GAP_FEE_BPS,
  }).virtualMarketCapBeforeUsd,
  creatorHandle: "anon#8814",
  blinkUrl: buildLaunchBlinkUrl({
    launchId: "launch-crcl-gap",
    quoteMint: QUOTE_ASSET_CONFIGS.CRCL.mint,
    mintAddress: CRCL_GAP_MINT,
    quoteAsset: "CRCL",
    symbol: "CRCLGAP",
    transferFeeBps: CRCL_GAP_FEE_BPS,
  }),
};
