import { z } from "zod";
import { FeeSplitBreakdownSchema } from "./rewards";

export const SOLANA_MAINNET_CHAIN_ID = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
export const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";
export const NATIVE_SOL_WALLET_ADDRESS = "11111111111111111111111111111111";
export const USDC_SOLANA_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export const JupiterQuotePreviewSchema = z.object({
  inputMint: z.string(),
  outputMint: z.string(),
  inAmountBaseUnits: z.string(),
  outAmountBaseUnits: z.string(),
  priceImpactPct: z.number(),
  platformFeeBps: z.number().int().min(0).max(500),
  routeLabels: z.array(z.string()),
  feeBreakdown: FeeSplitBreakdownSchema,
  quoteSource: z.enum(["jupiter_v2_live", "simulated_quote"]),
});
export type JupiterQuotePreview = z.infer<typeof JupiterQuotePreviewSchema>;

export const ConfidentialBalanceStateSchema = z.object({
  mint: z.string(),
  symbol: z.string(),
  ownerWallet: z.string(),
  publicBalanceUi: z.number().nonnegative(),
  pendingEncryptedCiphertext: z.string(),
  availableEncryptedCiphertext: z.string(),
  decryptedRewardClaimableUi: z.number().nonnegative(),
  lastInstructionType: z.string().optional(),
  mode: z.enum(["token2022_mainnet", "token2022_plan_preview"]),
});
export type ConfidentialBalanceState = z.infer<typeof ConfidentialBalanceStateSchema>;

export const TokenLaunchSpecSchema = z.object({
  launchId: z.string(),
  name: z.string().min(2).max(32),
  symbol: z.string().min(2).max(10),
  description: z.string().max(280),
  mintAddress: z.string(),
  quoteAsset: z.enum(["SOL", "USDC", "CRCL", "NVDA", "SPY", "ANONL"]),
  quoteMint: z.string(),
  creatorAnonId: z.string(),
  creatorHandle: z.string(),
  sourceAlphaMessageId: z.string().optional(),
  bondingCurveProgressPct: z.number().min(0).max(100),
  virtualMarketCapUsd: z.number().nonnegative(),
  transferFeeBps: z.number().int().min(0).max(500).default(200),
  confidentialEnabled: z.boolean().default(true),
  blinkUrl: z.string(),
  createdAt: z.string(),
});
export type TokenLaunchSpec = z.infer<typeof TokenLaunchSpecSchema>;
