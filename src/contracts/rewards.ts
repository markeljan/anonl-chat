import { z } from "zod";
import { AnonlCreditTierSchema } from "./rooms";

export const PaymentRailSchema = z.enum([
  "crypto",
  "x402",
  "anonl_credits",
]);
export type PaymentRail = z.infer<typeof PaymentRailSchema>;

export const SourceTypeSchema = z.enum([
  "alpha",
  "coingecko",
  "fomo",
  "pump",
  "stonkfun",
  "rwa",
  "news",
  "tweet",
  "bin",
]);
export type SourceType = z.infer<typeof SourceTypeSchema>;

export const ContextSourceRefSchema = z.object({
  messageId: z.string(),
  authorAnonId: z.string(),
  authorHandle: z.string().optional(),
  authorWallet: z.string().optional(),
  sourceType: SourceTypeSchema,
  weight: z.number().positive(),
  snippet: z.string().max(280),
});
export type ContextSourceRef = z.infer<typeof ContextSourceRefSchema>;

/**
 * Protocol Fee Config — configurable up to 500 bps (5.00%) total.
 * Default: 200 bps (2.00%) split 100 bps Protocol / 50 bps Creator / 50 bps Alpha Context.
 */
export const FeeConfigSchema = z
  .object({
    totalFeeBps: z.number().int().min(0).max(500).default(200),
    protocolShareBps: z.number().int().min(0).max(500).default(100),
    creatorShareBps: z.number().int().min(0).max(500).default(50),
    alphaShareBps: z.number().int().min(0).max(500).default(50),
    moderatorShareOfProtocolBps: z.number().int().min(0).max(500).default(20),
    referrerShareOfFeePct: z.number().min(0).max(50).default(25),
    inviteeDiscountPct: z.number().min(0).max(50).default(10),
    dynamicSpamBaseFeeUsd: z.number().nonnegative().default(0.002),
    promoFreePostLimit: z.number().int().nonnegative().default(15),
    referralOnlyNewUsers: z.boolean().default(false),
    updatedAt: z.string().optional(),
  })
  .refine(
    (v) => v.protocolShareBps + v.creatorShareBps + v.alphaShareBps === v.totalFeeBps,
    { message: "protocolShareBps + creatorShareBps + alphaShareBps must equal totalFeeBps" },
  );
export type FeeConfig = z.infer<typeof FeeConfigSchema>;

export const DEFAULT_FEE_CONFIG: FeeConfig = {
  totalFeeBps: 200,
  protocolShareBps: 100,
  creatorShareBps: 50,
  alphaShareBps: 50,
  moderatorShareOfProtocolBps: 20,
  referrerShareOfFeePct: 25,
  inviteeDiscountPct: 10,
  dynamicSpamBaseFeeUsd: 0.002,
  promoFreePostLimit: 15,
  referralOnlyNewUsers: false,
};

export const BlinkCardRecordSchema = z.object({
  cardId: z.string(),
  room: z.string(),
  inputMint: z.string(),
  outputMint: z.string(),
  inputSymbol: z.string(),
  outputSymbol: z.string(),
  suggestedAmounts: z.array(z.number().positive()).default([0.1, 0.5, 1]),
  creatorAnonId: z.string(),
  creatorHandle: z.string(),
  creatorWallet: z.string().optional(),
  feeBps: z.number().int().min(0).max(500).default(200),
  protocolBps: z.number().int().min(0).max(500).default(100),
  creatorBps: z.number().int().min(0).max(500).default(50),
  alphaBps: z.number().int().min(0).max(500).default(50),
  contextSources: z.array(ContextSourceRefSchema).default([]),
  blinkUrl: z.string(),
  actionUrl: z.string(),
  createdAt: z.string(),
});
export type BlinkCardRecord = z.infer<typeof BlinkCardRecordSchema>;

export const FeeRecipientPayoutSchema = z.object({
  recipientAnonId: z.string(),
  recipientWallet: z.string().optional(),
  role: z.enum(["protocol", "moderator", "creator", "alpha", "referrer"]),
  bpsOrShare: z.number().nonnegative(),
  amountBaseUnits: z.string(),
  amountUsd: z.number().nonnegative(),
  claimedConfidentially: z.boolean().default(false),
});
export type FeeRecipientPayout = z.infer<typeof FeeRecipientPayoutSchema>;

export const FeeSplitBreakdownSchema = z.object({
  grossAmountBaseUnits: z.string(),
  effectiveFeeBps: z.number().int().min(0).max(500),
  discountAppliedPct: z.number().min(0).max(50).default(0),
  totalFeeBaseUnits: z.string(),
  netSwapBaseUnits: z.string(),
  protocolNetBaseUnits: z.string(),
  moderatorBaseUnits: z.string(),
  creatorBaseUnits: z.string(),
  alphaPoolBaseUnits: z.string(),
  referrerBaseUnits: z.string(),
  payouts: z.array(FeeRecipientPayoutSchema),
});
export type FeeSplitBreakdown = z.infer<typeof FeeSplitBreakdownSchema>;

export const RewardLedgerEntrySchema = z.object({
  id: z.string(),
  txSignature: z.string().optional(),
  cardId: z.string(),
  payerAnonId: z.string().optional(),
  payerWallet: z.string().optional(),
  referralCode: z.string().optional(),
  feeMint: z.string(),
  feeDecimals: z.number().int().min(0).max(18).default(6),
  paymentRail: PaymentRailSchema,
  breakdown: FeeSplitBreakdownSchema,
  createdAt: z.string(),
});
export type RewardLedgerEntry = z.infer<typeof RewardLedgerEntrySchema>;

export const ReferralRecordSchema = z.object({
  code: z.string().min(3),
  ownerAnonId: z.string(),
  ownerWallet: z.string().optional(),
  invitesCount: z.number().int().nonnegative().default(0),
  totalVolumeUsd: z.number().nonnegative().default(0),
  totalEarnedUsd: z.number().nonnegative().default(0),
  bonusCreditsGrantedUsd: z.number().nonnegative().default(0),
  createdAt: z.string(),
});
export type ReferralRecord = z.infer<typeof ReferralRecordSchema>;

export const AnonlCreditScheduleItemSchema = z.object({
  tier: AnonlCreditTierSchema,
  label: z.string(),
  minAnonlBalance: z.number().nonnegative(),
  minSupplyPct: z.number().nonnegative(),
  dailyCreditUsd: z.number().positive(),
});
export type AnonlCreditScheduleItem = z.infer<typeof AnonlCreditScheduleItemSchema>;

export const ANONL_CREDIT_SCHEDULE: AnonlCreditScheduleItem[] = [
  {
    tier: "starter",
    label: "Anon Starter (Promo)",
    minAnonlBalance: 0,
    minSupplyPct: 0,
    dailyCreditUsd: 0.05,
  },
  {
    tier: "holder",
    label: "$ANONL Holder (100+)",
    minAnonlBalance: 100,
    minSupplyPct: 0.0001,
    dailyCreditUsd: 0.25,
  },
  {
    tier: "top_1pct",
    label: "Top 1% Circulating Supply",
    minAnonlBalance: 100_000,
    minSupplyPct: 1,
    dailyCreditUsd: 10,
  },
  {
    tier: "top_0_1pct",
    label: "Top 0.1% Whale Tier",
    minAnonlBalance: 1_000_000,
    minSupplyPct: 0.1,
    dailyCreditUsd: 100,
  },
];
