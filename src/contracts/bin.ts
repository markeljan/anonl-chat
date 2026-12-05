import { z } from "zod";

export const BinContentTypeSchema = z.enum([
  "text",
  "json",
  "image",
  "video",
  "arweave_cid",
]);
export type BinContentType = z.infer<typeof BinContentTypeSchema>;

export const BinStorageKindSchema = z.enum([
  "encrypted_vault",
  "arweave_cid",
]);
export type BinStorageKind = z.infer<typeof BinStorageKindSchema>;

export const BinStatusSchema = z.enum([
  "quarantined",
  "passed",
  "failed",
]);
export type BinStatus = z.infer<typeof BinStatusSchema>;

export const PromptInjectionRiskSchema = z.enum([
  "none",
  "low",
  "medium",
  "high",
]);
export type PromptInjectionRisk = z.infer<typeof PromptInjectionRiskSchema>;

export const BinVerificationVerdictSchema = z.object({
  id: z.string(),
  submissionId: z.string(),
  verifierAnonId: z.string(),
  verifierHandle: z.string(),
  verifierWallet: z.string().optional(),
  verdict: z.enum(["pass", "fail"]),
  rating: z.number().int().min(1).max(5),
  promptInjectionRisk: PromptInjectionRiskSchema,
  sandboxNotes: z.string().max(1000),
  comment: z.string().max(500),
  createdAt: z.string(),
});
export type BinVerificationVerdict = z.infer<typeof BinVerificationVerdictSchema>;

export const RawBinSubmissionSchema = z.object({
  id: z.string(),
  authorAnonId: z.string(),
  authorHandle: z.string(),
  authorWallet: z.string().optional(),
  room: z.string().default("raw-bin"),
  title: z.string().min(2).max(160),
  contentType: BinContentTypeSchema,
  storageKind: BinStorageKindSchema,
  cid: z.string(),
  arweaveUrl: z.string().optional(),
  encryptedCiphertext: z.string(),
  iv: z.string(),
  authTag: z.string(),
  keyFingerprint: z.string(),
  previewSummary: z.string().max(240),
  assetTags: z.array(z.string()).default([]),
  unlockPriceUsd: z.number().positive().default(0.01),
  status: BinStatusSchema.default("quarantined"),
  averageRating: z.number().min(0).max(5).default(0),
  verifications: z.array(BinVerificationVerdictSchema).default([]),
  promotedMessageId: z.string().optional(),
  createdAt: z.string(),
});
export type RawBinSubmission = z.infer<typeof RawBinSubmissionSchema>;
