import type { NewsTweetCardProps } from "@/contracts/cards";

/**
 * Sample room card for `#whale-tape`. The `"sample:"` itemId prefix ensures `NewsTweetCard`
 * marks it `Saved sample · not live` and labels its CoinGecko credit as a saved sample.
 */
export const FEATURED_WHALE_TAPE_CARD: NewsTweetCardProps = {
  itemId: "sample:alpha-crcl-whale-01",
  authorLabel: "Whale Tape Wire",
  handle: "anon#9910",
  headline: "Top Solana FOMO wallets rotating +$410k into CRCL tokenized pools during NYSE off-hours",
  body: "3 top-50 FOMO PnL wallets accumulated Solana CRCL pools with zero mint/freeze authority risk flagged on CoinGecko Token Info.",
  relatedCoinIds: ["circle-internet-group", "solana"],
  symbol: "CRCL",
  priceDeltaSincePostPct: 3.4,
  convictionScore: 86,
  publishedAt: "2026-12-04T20:00:00.000Z",
  disclaimer: "Sentiment/conviction scores are app-computed, not CoinGecko fields.",
};
