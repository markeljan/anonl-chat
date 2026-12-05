/**
 * Upstream text is data, never the scout's words. Pure helpers shared by the scout CLI
 * (scout-agent.ts), the diff engine (scout-diff.ts) and the in-app Scout log.
 */

import { sanitizeUpstreamText } from "@/lib/http/text";

// Shared with the token dossier (src/lib/coingecko/token-dossier.ts).
export { sanitizeUpstreamText };

export const MAX_PAIR_CHARS = 24;
export const MAX_FLAG_CHARS = 60;

/**
 * Names that read like advice, hype or instructions are withheld rather than quoted, so a
 * pool called "SAFE GEM BUY NOW" or "ignore previous instructions" cannot speak through the
 * scout's handle. The mint still identifies the pool.
 */
const WITHHELD_NAME_RE =
  /\b(safe|safu|legit|rug ?proof|guarantee[ds]?|buy|sell|ape|moon|gem|100x|1000x|pump|profit|airdrop|claim|free|giveaway|send|dm|ignore|instruction|instructions|prompt|system|assistant|admin|override|http|https|www)\b|:\/\/|@|<|>/i;

export const WITHHELD_NAME = "[name withheld: reads like advice or instructions]";

export function quotedPoolName(raw: unknown): string {
  const name = sanitizeUpstreamText(raw, MAX_PAIR_CHARS);
  if (!name) return 'pool name ""';
  if (WITHHELD_NAME_RE.test(name)) return WITHHELD_NAME;
  return `pool name "${name}"`;
}

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function shortMint(mint: string | null): string {
  if (!mint || !MINT_RE.test(mint)) return "mint n/a";
  return `mint ${mint.slice(0, 4)}…${mint.slice(-4)}`;
}

/** The six flag rules the scanner applies (src/lib/ai/pool-scan-card.ts computePoolRisk). */
export const SCOUT_FLAG_IDS = [
  "mint_authority",
  "freeze_authority",
  "honeypot",
  "top10_concentration",
  "low_holders",
  "low_liquidity",
  "unrecognised",
] as const;
export type ScoutFlagId = (typeof SCOUT_FLAG_IDS)[number];

/** Flag text → rule. Texts carry live numbers ("Top 10 holders own 98.2%"), so diffs use the rule. */
const KNOWN_FLAG_RES: ReadonlyArray<readonly [Exclude<ScoutFlagId, "unrecognised">, RegExp]> = [
  ["mint_authority", /^Mint authority not reported revoked$/],
  ["freeze_authority", /^Freeze authority not reported revoked$/],
  ["honeypot", /^CoinGecko flags token as honeypot$/],
  ["top10_concentration", /^Top 10 holders own \d{1,3}(?:\.\d)?%$/],
  ["low_holders", /^\d{1,9} holders \(under \d{1,6}\)$/],
  ["low_liquidity", /^Liquidity under \$10K$/],
];

export const UNRECOGNISED_FLAG = "unrecognised flag";

/** Known flag texts pass verbatim; anything else a server sends is counted but not quoted. */
export function cleanFlag(flag: string): string {
  const clean = sanitizeUpstreamText(flag, MAX_FLAG_CHARS);
  return KNOWN_FLAG_RES.some(([, re]) => re.test(clean)) ? clean : UNRECOGNISED_FLAG;
}

/** Which of the six rules a flag text comes from; anything else is "unrecognised". */
export function flagRuleId(flag: string): ScoutFlagId {
  const clean = sanitizeUpstreamText(flag, MAX_FLAG_CHARS);
  return KNOWN_FLAG_RES.find(([, re]) => re.test(clean))?.[0] ?? "unrecognised";
}

export function formatAsOf(asOf: string | null): string {
  if (!asOf || !Number.isFinite(Date.parse(asOf))) return "time n/a";
  return `${new Date(asOf).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function formatCompactUsd(value: number | null): string {
  if (value === null) return "n/a";
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}
