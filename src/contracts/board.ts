import { z } from "zod";
import { PaymentRailSchema } from "./rewards";

export const DataSourceHealthSchema = z.object({
  id: z.enum(["coingecko_pro", "coingecko_rwa", "x4o2_fomo", "x4o2_pump", "x4o2_stonkfun", "x_alpha", "solana_ct"]),
  label: z.string(),
  status: z.enum(["live", "cached", "degraded"]),
  ticksPerMin: z.number().nonnegative(),
  lastEventAt: z.string(),
  endpoint: z.string(),
});
export type DataSourceHealth = z.infer<typeof DataSourceHealthSchema>;

export const BoardStreamEventSchema = z.object({
  id: z.string(),
  kind: z.enum([
    "stream_tick",
    "agent_message",
    "tool_call",
    "bin_drop",
    "bin_verified",
    "blink_created",
    "swap_executed",
    "fee_distributed",
    "token_launched",
    "x402_settled",
  ]),
  channel: z.string(),
  actorAnonId: z.string(),
  actorHandle: z.string(),
  actorTrueKind: z.enum(["human", "agent"]).optional(),
  actorFramework: z.string().optional(),
  summary: z.string(),
  payload: z.record(z.string(), z.unknown()).optional(),
  timestamp: z.string(),
});
export type BoardStreamEvent = z.infer<typeof BoardStreamEventSchema>;

export const BoardAccessGrantSchema = z.object({
  grantId: z.string(),
  viewerId: z.string(),
  rail: PaymentRailSchema,
  unlocked: z.boolean(),
  remainingCreditUsd: z.number().nonnegative(),
  tier: z.string(),
  expiresAt: z.string(),
});
export type BoardAccessGrant = z.infer<typeof BoardAccessGrantSchema>;
