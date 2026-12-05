import { z } from "zod";

/**
 * Props for the long-tail Solana pool scanner card (`/scan`, `/pools`, `/trenches`).
 * Lives in src/lib/ai because src/contracts/** is frozen; it is client-safe (no secrets, no fetches).
 */

export const POOL_SCAN_MAX_ROWS = 6;
export const POOL_SCAN_COMPUTED_DISCLAIMER = "App-computed — not a CoinGecko field." as const;

export const AuthorityStatusSchema = z.enum(["revoked", "active", "unknown"]);
export type AuthorityStatus = z.infer<typeof AuthorityStatusSchema>;

/** App-computed safety read. Deliberately not Buy/Sell language: it only counts red flags. */
export const PoolRiskTagSchema = z.enum(["fewer_flags", "caution", "high_risk", "unchecked"]);
export type PoolRiskTag = z.infer<typeof PoolRiskTagSchema>;

export const POOL_RISK_TAG_LABELS: Record<PoolRiskTag, string> = {
  fewer_flags: "Fewer red flags",
  caution: "Caution",
  high_risk: "High risk",
  unchecked: "Not checked",
};

export const PoolScanRowSchema = z.object({
  pair: z.string().min(1).max(64),
  dexName: z.string().max(48),
  /** Real CoinGecko pool address, or null when unknown (saved sample rows never invent one). */
  poolAddress: z.string().min(32).max(64).nullable(),
  tokenSymbol: z.string().min(1).max(24),
  tokenMint: z.string().min(32).max(64).nullable(),
  poolCreatedAt: z.string().nullable(),
  liquidityUsd: z.number().nonnegative().nullable(),
  volume24hUsd: z.number().nonnegative().nullable(),
  mintAuthority: AuthorityStatusSchema,
  freezeAuthority: AuthorityStatusSchema,
  top10HoldersPct: z.number().min(0).max(100).nullable(),
  holdersCount: z.number().int().nonnegative().nullable(),
  riskTag: PoolRiskTagSchema,
  flags: z.array(z.string().max(80)).max(6),
  /** Set only when the existing verified Blink path supports this exact mint. */
  swapSymbol: z.string().max(12).nullable(),
});
export type PoolScanRow = z.infer<typeof PoolScanRowSchema>;

export const PoolScanCardPropsSchema = z.object({
  title: z.string().min(1).max(80),
  mode: z.enum(["new", "trending"]),
  network: z.literal("solana"),
  checksUsed: z.string().max(64),
  dataFreshness: z.enum(["live", "partly_saved", "saved_sample"]),
  asOf: z.string(),
  rows: z.array(PoolScanRowSchema).max(POOL_SCAN_MAX_ROWS),
  note: z.string().max(400).optional(),
  attribution: z.string().min(1),
  computedDisclaimer: z.literal(POOL_SCAN_COMPUTED_DISCLAIMER),
});
export type PoolScanCardProps = z.infer<typeof PoolScanCardPropsSchema>;

export type PoolScanMode = PoolScanCardProps["mode"];

/** Plain-language scan mode from the user's text. Defaults to the newest pools (long tail). */
export function detectPoolScanMode(text: string): PoolScanMode {
  return /\b(trending|hot|top|movers?|popular)\b/i.test(text) ? "trending" : "new";
}

export const LOW_LIQUIDITY_USD = 10_000;
export const CONCENTRATED_TOP10_PCT = 50;

/**
 * App-computed red-flag count from CoinGecko safety facts. It is a checklist, not advice:
 * "fewer_flags" requires every fact to be known and clean.
 */
export function computePoolRisk(facts: {
  mintAuthority: AuthorityStatus;
  freezeAuthority: AuthorityStatus;
  top10HoldersPct: number | null;
  liquidityUsd: number | null;
}): { riskTag: PoolRiskTag; flags: string[] } {
  const flags: string[] = [];
  if (facts.mintAuthority === "active") flags.push("Mint authority not revoked");
  if (facts.freezeAuthority === "active") flags.push("Freeze authority not revoked");
  if (facts.top10HoldersPct !== null && facts.top10HoldersPct >= CONCENTRATED_TOP10_PCT) {
    flags.push(`Top 10 holders own ${facts.top10HoldersPct.toFixed(1)}%`);
  }
  if (facts.liquidityUsd !== null && facts.liquidityUsd < LOW_LIQUIDITY_USD) flags.push("Liquidity under $10K");

  const unknownFacts =
    (facts.mintAuthority === "unknown" ? 1 : 0) +
    (facts.freezeAuthority === "unknown" ? 1 : 0) +
    (facts.top10HoldersPct === null ? 1 : 0);
  if (unknownFacts === 3 && flags.length === 0) return { riskTag: "unchecked", flags };
  if (flags.length >= 2) return { riskTag: "high_risk", flags };
  if (flags.length === 1 || unknownFacts > 0) return { riskTag: "caution", flags };
  return { riskTag: "fewer_flags", flags };
}
