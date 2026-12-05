import { z } from "zod";

export const AttributionSchema = z.object({
  provider: z.literal("CoinGecko"),
  url: z.string().default("https://www.coingecko.com"),
  sourceLabel: z.string().default("Powered by CoinGecko API"),
  computedDisclaimer: z.string().optional(),
});
export type Attribution = z.infer<typeof AttributionSchema>;

export const RWA_TRACKED_ASSETS = [
  { id: "circle-internet-group", name: "Circle", ticker: "CRCL" },
  { id: "nvidia", name: "NVIDIA", ticker: "NVDA" },
  { id: "tesla", name: "Tesla", ticker: "TSLA" },
  { id: "spdr-s-p-500-etf-trust", name: "S&P 500", ticker: "SPY" },
  { id: "invesco-qqq-etf", name: "Nasdaq 100", ticker: "QQQ" },
  { id: "gold", name: "Gold", ticker: "XAU" },
] as const;

export const RwaIssuerTokenSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  issuer: z.string(),
  issuerId: z.string().optional(),
  chains: z.array(z.string()),
  solanaMint: z.string().nullable(),
  marketCapUsd: z.number(),
  priceUsd: z.number().nullable(),
  imageUrl: z.string().optional(),
  dupSymbol: z.boolean().default(false),
});
export type RwaIssuerToken = z.infer<typeof RwaIssuerTokenSchema>;

export const NyseSessionSplitSchema = z.object({
  regularSessionReturnPct: z.number(),
  offHoursReturnPct: z.number(),
  totalReturnPct: z.number(),
  regularHoursCount: z.number().int(),
  offHoursCount: z.number().int(),
  windowDays: z.number().int(),
  computedNote: z.literal("App-computed from CoinGecko hourly market chart — not a CoinGecko field"),
});
export type NyseSessionSplit = z.infer<typeof NyseSessionSplitSchema>;

export const RwaAnalyticsSnapshotSchema = z.object({
  assetId: z.string(),
  name: z.string(),
  symbol: z.string(),
  assetClass: z.string(),
  totalMarketCapUsd: z.number(),
  priceUsd: z.number().nullable(),
  change24hPct: z.number().nullable(),
  issuerCount: z.number().int(),
  tokens: z.array(RwaIssuerTokenSchema),
  solTokens: z.array(RwaIssuerTokenSchema),
  chartSeries: z.array(z.tuple([z.number(), z.number()])),
  solPools: z.array(
    z.object({
      address: z.string(),
      name: z.string(),
      dexName: z.string(),
      reserveUsd: z.number(),
      volume24hUsd: z.number(),
      priceUsd: z.number().nullable(),
    }),
  ),
  recentTrades: z.array(
    z.object({
      txHash: z.string(),
      kind: z.enum(["buy", "sell"]),
      amountUsd: z.number(),
      priceUsd: z.number(),
      timestamp: z.string(),
    }),
  ),
  nyseSplit: NyseSessionSplitSchema.nullable(),
  dataFreshness: z.enum(["live", "partly_saved", "saved_sample"]),
  attribution: AttributionSchema,
});
export type RwaAnalyticsSnapshot = z.infer<typeof RwaAnalyticsSnapshotSchema>;

export const UnifiedAlphaFeedItemSchema = z.object({
  id: z.string(),
  source: z.enum(["coingecko_news", "coingecko_trending", "fomo", "pump", "stonkfun", "x_alpha"]),
  title: z.string(),
  summary: z.string(),
  handle: z.string().optional(),
  relatedCoinIds: z.array(z.string()).default([]),
  solanaMint: z.string().optional(),
  symbol: z.string().optional(),
  priceDeltaSincePostPct: z.number().nullable().optional(),
  convictionScore: z.number().min(0).max(100).optional(),
  url: z.string().optional(),
  publishedAt: z.string(),
  attributionLabel: z.string(),
});
export type UnifiedAlphaFeedItem = z.infer<typeof UnifiedAlphaFeedItemSchema>;
