import { z } from "zod";

/**
 * Props for the long-tail Solana pool scanner card (`/scan`, `/pools`, `/trenches`).
 * Lives in src/lib/ai because src/contracts/** is frozen; it is client-safe (no secrets, no fetches).
 */

export const POOL_SCAN_MAX_ROWS = 6;
export const POOL_SCAN_COMPUTED_DISCLAIMER = "App-computed — not a CoinGecko field." as const;

/**
 * "revoked" only when CoinGecko reports "no" (the one value its docs show). Anything else,
 * including null, is "unknown": the docs do not define it.
 */
export const AuthorityStatusSchema = z.enum(["revoked", "unknown"]);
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
  /** Empty in saved-sample rows, which carry no venue data. */
  dexName: z.string().max(48),
  /** Real CoinGecko pool address, or null when unknown (saved sample rows never invent one). */
  poolAddress: z.string().min(32).max(64).nullable(),
  tokenSymbol: z.string().min(1).max(24),
  tokenMint: z.string().min(32).max(64).nullable(),
  poolCreatedAt: z.string().nullable(),
  /** null = CoinGecko gave no value (live) or the row is a saved sample. Never coerced to 0. */
  liquidityUsd: z.number().nonnegative().nullable(),
  volume24hUsd: z.number().nonnegative().nullable(),
  mintAuthority: AuthorityStatusSchema,
  freezeAuthority: AuthorityStatusSchema,
  top10HoldersPct: z.number().min(0).max(100).nullable(),
  holdersCount: z.number().int().nonnegative().nullable(),
  riskTag: PoolRiskTagSchema,
  flags: z.array(z.string().max(80)).max(8),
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
  /** Scan time for live data; null for the saved sample, which has no capture time to claim. */
  asOf: z.string().nullable(),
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
export const LOW_HOLDER_COUNT = 100;

/** Shown on the card so every threshold behind the tag is visible. */
export const POOL_RISK_RULES =
  `Red flags: mint or freeze authority not reported revoked, top 10 holders ≥ ${CONCENTRATED_TOP10_PCT}%, ` +
  `under ${LOW_HOLDER_COUNT} holders, liquidity under $10K. Missing values block "Fewer red flags". ` +
  "Top-10 share can include pool and bonding-curve accounts.";

/**
 * App-computed red-flag count from CoinGecko facts. It is a checklist, not advice.
 * "fewer_flags" requires every fact to be present and clean; `safetyChecked: false`
 * (no token info at all) yields "unchecked".
 */
export function computePoolRisk(facts: {
  safetyChecked: boolean;
  mintAuthority: AuthorityStatus;
  freezeAuthority: AuthorityStatus;
  top10HoldersPct: number | null;
  holdersCount: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
}): { riskTag: PoolRiskTag; flags: string[] } {
  const flags: string[] = [];
  if (facts.safetyChecked) {
    if (facts.mintAuthority !== "revoked") flags.push("Mint authority not reported revoked");
    if (facts.freezeAuthority !== "revoked") flags.push("Freeze authority not reported revoked");
    if (facts.top10HoldersPct !== null && facts.top10HoldersPct >= CONCENTRATED_TOP10_PCT) {
      flags.push(`Top 10 holders own ${facts.top10HoldersPct.toFixed(1)}%`);
    }
    if (facts.holdersCount !== null && facts.holdersCount < LOW_HOLDER_COUNT) {
      flags.push(`${facts.holdersCount} holders (under ${LOW_HOLDER_COUNT})`);
    }
  }
  if (facts.liquidityUsd !== null && facts.liquidityUsd < LOW_LIQUIDITY_USD) flags.push("Liquidity under $10K");

  if (!facts.safetyChecked) return { riskTag: "unchecked", flags };
  const missing =
    facts.top10HoldersPct === null ||
    facts.holdersCount === null ||
    facts.liquidityUsd === null ||
    facts.volume24hUsd === null;
  if (flags.length >= 2) return { riskTag: "high_risk", flags };
  if (flags.length === 1 || missing) return { riskTag: "caution", flags };
  return { riskTag: "fewer_flags", flags };
}
