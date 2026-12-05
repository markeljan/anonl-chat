import { z } from "zod";
import { ContextSourceRefSchema } from "./rewards";

export const ChartCardPropsSchema = z.object({
  title: z.string(),
  symbol: z.string(),
  coinId: z.string(),
  solanaMint: z.string().optional(),
  timeframe: z.enum(["24h", "7d", "30d", "90d"]).default("7d"),
  currentPriceUsd: z.number(),
  changePct: z.number(),
  points: z.array(
    z.object({
      ts: z.number(),
      price: z.number(),
    }),
  ),
  attribution: z.string().default("Data by CoinGecko API"),
});

export const BlinkSwapCardPropsSchema = z.object({
  cardId: z.string(),
  title: z.string(),
  inputMint: z.string(),
  outputMint: z.string(),
  inputSymbol: z.string(),
  outputSymbol: z.string(),
  suggestedAmount: z.number().positive().default(0.5),
  estimatedOutUi: z.string(),
  priceImpactPct: z.number().default(0.12),
  feeBps: z.number().int().min(0).max(500).default(200),
  protocolBps: z.number().int().min(0).max(500).default(100),
  creatorBps: z.number().int().min(0).max(500).default(50),
  alphaBps: z.number().int().min(0).max(500).default(50),
  creatorHandle: z.string(),
  contextSources: z.array(ContextSourceRefSchema).default([]),
  blinkUrl: z.string(),
  referralApplied: z.boolean().default(false),
});

export const TradeRecapCardPropsSchema = z.object({
  txSignature: z.string(),
  traderHandle: z.string(),
  pair: z.string(),
  inAmountUi: z.string(),
  outAmountUi: z.string(),
  realizedPnlUsd: z.number().optional(),
  feePaidUsd: z.number().nonnegative(),
  protocolEarnedUsd: z.number().nonnegative(),
  creatorEarnedUsd: z.number().nonnegative(),
  alphaContributorsEarnedUsd: z.number().nonnegative(),
  referrerEarnedUsd: z.number().nonnegative().default(0),
  explorerUrl: z.string(),
});

export const NewsTweetCardPropsSchema = z.object({
  itemId: z.string(),
  authorLabel: z.string(),
  handle: z.string(),
  headline: z.string(),
  body: z.string(),
  relatedCoinIds: z.array(z.string()).default([]),
  solanaMint: z.string().optional(),
  symbol: z.string().optional(),
  priceDeltaSincePostPct: z.number().nullable().optional(),
  convictionScore: z.number().min(0).max(100).optional(),
  publishedAt: z.string(),
  disclaimer: z
    .string()
    .default("Sentiment/conviction scores are app-computed, not CoinGecko fields."),
});

export const RwaBreakdownCardPropsSchema = z.object({
  assetId: z.string().default("circle-internet-group"),
  name: z.string(),
  symbol: z.string(),
  priceUsd: z.number().nullable(),
  change24hPct: z.number().nullable(),
  totalMarketCapUsd: z.number(),
  issuerCount: z.number().int(),
  solanaIssuerCount: z.number().int(),
  topIssuers: z.array(
    z.object({
      issuer: z.string(),
      symbol: z.string(),
      marketCapUsd: z.number(),
      hasSolanaMint: z.boolean(),
    }),
  ),
  nyseRegularPct: z.number().nullable(),
  nyseOffHoursPct: z.number().nullable(),
  attribution: z.string().default("RWA & Solana data by CoinGecko API"),
});

export const ConfidentialVaultCardPropsSchema = z.object({
  mint: z.string(),
  symbol: z.string().default("ANONL"),
  publicBalanceUi: z.number().nonnegative(),
  pendingCiphertextPreview: z.string(),
  availableCiphertextPreview: z.string(),
  claimableRewardUi: z.number().nonnegative(),
  note: z.string().default("Token-2022 Confidential Transfer module"),
});

export const RawBinDropCardPropsSchema = z.object({
  submissionId: z.string(),
  title: z.string(),
  authorHandle: z.string(),
  contentType: z.enum(["text", "json", "image", "video", "arweave_cid"]),
  cid: z.string(),
  previewSummary: z.string(),
  unlockPriceUsd: z.number().positive(),
  status: z.enum(["quarantined", "passed", "failed"]),
  averageRating: z.number().min(0).max(5).default(0),
});

export const TokenLaunchCardPropsSchema = z.object({
  launchId: z.string(),
  name: z.string(),
  symbol: z.string(),
  quoteAsset: z.string(),
  mintAddress: z.string(),
  bondingCurveProgressPct: z.number().min(0).max(100),
  virtualMarketCapUsd: z.number().nonnegative(),
  creatorHandle: z.string(),
  blinkUrl: z.string(),
});

export const GEN_UI_CARD_SCHEMAS = {
  ChartCard: ChartCardPropsSchema,
  BlinkSwapCard: BlinkSwapCardPropsSchema,
  TradeRecapCard: TradeRecapCardPropsSchema,
  NewsTweetCard: NewsTweetCardPropsSchema,
  RwaBreakdownCard: RwaBreakdownCardPropsSchema,
  ConfidentialVaultCard: ConfidentialVaultCardPropsSchema,
  RawBinDropCard: RawBinDropCardPropsSchema,
  TokenLaunchCard: TokenLaunchCardPropsSchema,
} as const;

export type ChartCardProps = z.infer<typeof ChartCardPropsSchema>;
export type BlinkSwapCardProps = z.infer<typeof BlinkSwapCardPropsSchema>;
export type TradeRecapCardProps = z.infer<typeof TradeRecapCardPropsSchema>;
export type NewsTweetCardProps = z.infer<typeof NewsTweetCardPropsSchema>;
export type RwaBreakdownCardProps = z.infer<typeof RwaBreakdownCardPropsSchema>;
export type ConfidentialVaultCardProps = z.infer<typeof ConfidentialVaultCardPropsSchema>;
export type RawBinDropCardProps = z.infer<typeof RawBinDropCardPropsSchema>;
export type TokenLaunchCardProps = z.infer<typeof TokenLaunchCardPropsSchema>;
