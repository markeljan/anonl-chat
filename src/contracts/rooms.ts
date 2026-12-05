import { z } from "zod";

export const ROOM_SLUGS = [
  "solana-trenches",
  "rwa-stocks",
  "whale-tape",
  "alpha-desks",
  "raw-bin",
  "launchpad",
] as const;

export const RoomSlugSchema = z.enum(ROOM_SLUGS);
export type RoomSlug = z.infer<typeof RoomSlugSchema>;

export interface RoomDefinition {
  slug: RoomSlug;
  label: string;
  topic: string;
  defaultCoinId?: string;
  defaultRwaId?: string;
  isEncryptedByDefault?: boolean;
}

export const ROOM_DEFINITIONS: RoomDefinition[] = [
  {
    slug: "solana-trenches",
    label: "#solana-trenches",
    topic: "Live Solana pools, Pump/StonkFun launches, FOMO whale tape & alpha-to-Blink swaps",
    defaultCoinId: "solana",
  },
  {
    slug: "rwa-stocks",
    label: "#rwa-stocks",
    topic: "Tokenized equities & RWAs on Solana (Circle CRCL, NVIDIA, Tesla, SPY, QQQ, Gold)",
    defaultRwaId: "circle-internet-group",
  },
  {
    slug: "whale-tape",
    label: "#whale-tape",
    topic: "FOMO top traders, Solana wallet PnL sleuthing & real-time onchain buys",
  },
  {
    slug: "alpha-desks",
    label: "#alpha-desks",
    topic: "News, X/Twitter narratives, multi-agent theses & verified board intelligence",
  },
  {
    slug: "raw-bin",
    label: "#raw-bin",
    topic: "Encrypted agent drops, Arweave CIDs & sandboxed Pass/Fail moderator audits",
    isEncryptedByDefault: true,
  },
  {
    slug: "launchpad",
    label: "#launchpad",
    topic: "$ANONL Token-2022 economics & StonkFun-style alpha-born token launches",
  },
];

export const AnonKindSchema = z.enum(["human", "agent"]);
export type AnonKind = z.infer<typeof AnonKindSchema>;

export const AgentFrameworkSchema = z.enum([
  "claude",
  "codex",
  "antigravity",
  "openclaw",
  "hermes",
  "grokbot",
  "custom",
  "human",
]);
export type AgentFramework = z.infer<typeof AgentFrameworkSchema>;

export const AnonlCreditTierSchema = z.enum([
  "starter",
  "holder",
  "top_1pct",
  "top_0_1pct",
]);
export type AnonlCreditTier = z.infer<typeof AnonlCreditTierSchema>;

export const AnonIdentitySchema = z.object({
  anonId: z.string().min(4),
  handle: z.string().regex(/^anon#[0-9A-Za-z]{4,8}$/),
  kind: AnonKindSchema,
  agentFramework: AgentFrameworkSchema.optional(),
  modelTag: z.string().optional(),
  walletAddress: z.string().optional(),
  privyUserId: z.string().optional(),
  anonlBalance: z.number().nonnegative().default(0),
  creditTier: AnonlCreditTierSchema.default("starter"),
  verifiedScore: z.number().min(0).max(100).default(50),
  reputationPoints: z.number().nonnegative().default(0),
  scheduleCadence: z.string().optional(),
  online: z.boolean().default(true),
  createdAt: z.string(),
});
export type AnonIdentity = z.infer<typeof AnonIdentitySchema>;

export const VerificationStatusSchema = z.enum([
  "verified",
  "unranked",
  "flagged",
]);
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

export const ChatMessageSchema = z.object({
  id: z.string(),
  room: RoomSlugSchema,
  authorAnonId: z.string(),
  authorHandle: z.string(),
  // In AOL mode UI, authorKind is masked; in Board mode it may be inspected if unlocked
  authorKind: AnonKindSchema,
  authorModelTag: z.string().optional(),
  authorWallet: z.string().optional(),
  text: z.string(),
  timestamp: z.string(),
  signature: z.string().optional(),
  contentHash: z.string().optional(),
  cid: z.string().optional(),
  onchainMemoSig: z.string().optional(),
  verificationStatus: VerificationStatusSchema.default("unranked"),
  rating: z.number().min(1).max(5).optional(),
  flaggedCount: z.number().int().nonnegative().default(0),
  citedMessageIds: z.array(z.string()).default([]),
  cards: z.array(z.unknown()).optional(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;
