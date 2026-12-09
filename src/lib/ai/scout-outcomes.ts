/**
 * Scout outcomes (pure, client-safe): what became of the pools the scout logged as new.
 *
 * When the scout logs a new pool it starts following it with the values it had at first sight
 * (liquidity, the scanned token's price, its flag tag). The scout tick, or a read that advances the
 * log, then re-reads the followed pools with ONE batched CoinGecko call (`/onchain/networks/solana/pools/multi/{addresses}`, see
 * src/lib/ai/scout-follow-up.ts) and stores the latest values here. Only a fully successful call
 * updates anything; a failed or partial call leaves the stored values as they were.
 *
 * Every change shown is measured, never interpreted: no pool is called a rug or a scam.
 */

import { z } from "zod";
import { formatPoolRiskTag, type PoolScanRow } from "./pool-scan-card";
import { quotedPoolName, shortMint } from "@/lib/agents/scout-text";
import { countNoun } from "./count-noun";

/** Pools followed at most (the most recent first sightings). Below the endpoint's 50-address cap. */
export const SCOUT_FOLLOW_MAX = 30;
/** A pool is followed for this long after it was first seen, then dropped. */
export const SCOUT_FOLLOW_MAX_AGE_MS = 48 * 60 * 60 * 1000;
/** Reserves under this many dollars count as liquidity gone. */
export const SCOUT_LIQUIDITY_GONE_FLOOR_USD = 1_000;
/** A follow-up check is not repeated sooner than this (the endpoint's own cache is 10-60s). */
export const SCOUT_FOLLOW_UP_MIN_INTERVAL_MS = 60_000;
/** "Lost more than half its liquidity" in the summary line. */
export const SCOUT_LIQUIDITY_HALF = 0.5;

const POOL_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const usd = z.number().nonnegative().finite().nullable();

export const ScoutFollowedPoolSchema = z.object({
  poolAddress: z.string().regex(POOL_ADDRESS_RE),
  tokenMint: z.string().max(64).nullable(),
  /** `pool name "…"` (quoted upstream data) or the withheld marker. */
  pool: z.string().max(80),
  /** `mint ABCD…WXYZ` or `mint n/a`. */
  mint: z.string().max(24),
  firstSeenAt: z.string().max(40),
  /** Flags that fired at first sight; null = not checked (no token info that scan). */
  firstFlagCount: z.number().int().min(0).max(8).nullable(),
  /** "2 of 6 flags", "Not checked"… as shown at first sight (app-computed). */
  firstTag: z.string().max(40),
  /**
   * The token's own GT Score at first sight (CoinGecko token info `gt_score`). null = no score
   * (token info had none, or the call failed: see firstFlagCount null). Absent = followed before
   * this field existed. Optional so stored feeds written before it still parse.
   */
  firstGtScore: z.number().min(0).max(100).nullable().optional(),
  firstLiquidityUsd: usd,
  /** Price of the scanned token at first sight; null when the scan row had none. */
  firstPriceUsd: usd,
  lastLiquidityUsd: usd,
  lastPriceUsd: usd,
  /** Last successful follow-up check; null until the first one. */
  lastCheckedAt: z.string().max(40).nullable(),
  /** awaiting_check: not re-read yet. liquidity_gone: not returned, or reserves under the floor. */
  status: z.enum(["awaiting_check", "tracked", "liquidity_gone"]),
  goneReason: z.enum(["not_returned", "under_floor"]).optional(),
});
export type ScoutFollowedPool = z.infer<typeof ScoutFollowedPoolSchema>;

/** One follow-up reading for a pool address (from the batched call). */
export interface ScoutPoolReading {
  liquidityUsd: number | null;
  /** Price of the followed (scanned) token, picked by its mint. */
  priceUsd: number | null;
}

function time(iso: string): number {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY;
}

/** Drop pools first seen more than SCOUT_FOLLOW_MAX_AGE_MS ago, keep the SCOUT_FOLLOW_MAX most recent. */
export function pruneFollowed(list: readonly ScoutFollowedPool[], now: number): ScoutFollowedPool[] {
  return list
    .filter((p) => now - time(p.firstSeenAt) <= SCOUT_FOLLOW_MAX_AGE_MS)
    .sort((a, b) => time(b.firstSeenAt) - time(a.firstSeenAt))
    .slice(0, SCOUT_FOLLOW_MAX);
}

/** Start following pools just logged as new, with their first-sight values. Already followed pools are kept as they are. */
export function followNewPools(
  list: readonly ScoutFollowedPool[],
  rows: ReadonlyArray<Pick<PoolScanRow, "pair" | "poolAddress" | "tokenMint" | "liquidityUsd" | "priceUsd" | "riskTag" | "flags"> & Partial<Pick<PoolScanRow, "gtScore">>>,
  at: string,
  now: number,
): ScoutFollowedPool[] {
  const known = new Set(list.map((p) => p.poolAddress));
  const added: ScoutFollowedPool[] = [];
  for (const row of rows) {
    if (!row.poolAddress || !POOL_ADDRESS_RE.test(row.poolAddress) || known.has(row.poolAddress)) continue;
    known.add(row.poolAddress);
    added.push({
      poolAddress: row.poolAddress,
      tokenMint: row.tokenMint,
      pool: quotedPoolName(row.pair),
      mint: shortMint(row.tokenMint),
      firstSeenAt: at,
      firstFlagCount: row.riskTag === "unchecked" ? null : Math.min(8, row.flags.length),
      firstTag: formatPoolRiskTag(row).slice(0, 40),
      ...(row.gtScore !== undefined ? { firstGtScore: row.gtScore } : {}),
      firstLiquidityUsd: row.liquidityUsd,
      firstPriceUsd: row.priceUsd ?? null,
      lastLiquidityUsd: null,
      lastPriceUsd: null,
      lastCheckedAt: null,
      status: "awaiting_check",
    });
  }
  return pruneFollowed([...added, ...list], now);
}

/**
 * Apply one fully successful batched reading. A followed pool the call did not return is
 * liquidity_gone (not_returned) and keeps its last values; one returned with reserves under the
 * floor is liquidity_gone (under_floor); otherwise tracked. A pool can return to tracked.
 */
export function applyFollowUp(
  list: readonly ScoutFollowedPool[],
  readings: ReadonlyMap<string, ScoutPoolReading>,
  checkedAt: string,
): ScoutFollowedPool[] {
  return list.map((pool): ScoutFollowedPool => {
    const reading = readings.get(pool.poolAddress);
    const base: ScoutFollowedPool = { ...pool };
    delete base.goneReason;
    if (!reading) return { ...base, lastCheckedAt: checkedAt, status: "liquidity_gone", goneReason: "not_returned" };
    const next = { ...base, lastLiquidityUsd: reading.liquidityUsd, lastPriceUsd: reading.priceUsd, lastCheckedAt: checkedAt };
    return reading.liquidityUsd !== null && reading.liquidityUsd < SCOUT_LIQUIDITY_GONE_FLOOR_USD
      ? { ...next, status: "liquidity_gone", goneReason: "under_floor" }
      : { ...next, status: "tracked" };
  });
}

/** Percent change from `then` to `now`; null when either is missing or `then` is 0. */
export function pctChange(then: number | null, now: number | null): number | null {
  if (then === null || now === null || then <= 0) return null;
  return ((now - then) / then) * 100;
}

/**
 * A price change the scout does not quote or rank, because the first-sight price it is measured
 * from looks like a bad reading rather than a move (seen on anonl.fun on 2026-12-09: a pool logged
 * at $0.000000674 and re-read at $1.30, "+193249951.0%", with liquidity +0.9%).
 *
 * Two rules, both on the gain since first sight:
 * - above SCOUT_IMPLAUSIBLE_PRICE_GAIN_PCT (+100,000%, a 1,001-fold price) whatever liquidity did;
 * - above SCOUT_INCONSISTENT_PRICE_GAIN_PCT (+10,000%, a 101-fold price) while the pool's measured
 *   liquidity rose by less than SCOUT_INCONSISTENT_LIQUIDITY_MAX_PCT (+100%). A real 101-fold price
 *   rise in a pool moves its reserves' dollar value far more than a doubling.
 */
export const SCOUT_IMPLAUSIBLE_PRICE_GAIN_PCT = 100_000;
export const SCOUT_INCONSISTENT_PRICE_GAIN_PCT = 10_000;
export const SCOUT_INCONSISTENT_LIQUIDITY_MAX_PCT = 100;

/** The words every surface uses for such a row (the scout card and the chat replies). */
export const SCOUT_BAD_FIRST_PRICE_TEXT = "first-sight price looks like a bad reading, so no price change is shown" as const;

export function isImplausibleScoutPriceChange(pricePct: number | null, liquidityPct: number | null): boolean {
  if (pricePct === null || !Number.isFinite(pricePct)) return false;
  if (pricePct > SCOUT_IMPLAUSIBLE_PRICE_GAIN_PCT) return true;
  return pricePct > SCOUT_INCONSISTENT_PRICE_GAIN_PCT && liquidityPct !== null && liquidityPct < SCOUT_INCONSISTENT_LIQUIDITY_MAX_PCT;
}

/** The price change to show for a pool: null when it is missing or fails the plausibility rules above. */
export function plausiblePriceChangePct(pricePct: number | null, liquidityPct: number | null): number | null {
  return isImplausibleScoutPriceChange(pricePct, liquidityPct) ? null : pricePct;
}

/** "45 min", "5h 10m", "1d 3h". */
export function followAge(firstSeenAt: string, now: number): string {
  const ms = Math.max(0, now - time(firstSeenAt));
  if (!Number.isFinite(ms)) return "n/a";
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ${min % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

// ---------------------------------------------------------------------------
// Card / MCP view
// ---------------------------------------------------------------------------

export const ScoutOutcomeRowSchema = z.object({
  pool: z.string().max(80),
  mint: z.string().max(24),
  tokenMint: z.string().max(64).nullable(),
  poolAddress: z.string().max(64),
  firstSeenAt: z.string().max(40),
  /** Time since first seen, at render time. */
  age: z.string().max(24),
  firstTag: z.string().max(40),
  liquidityThenUsd: usd,
  liquidityNowUsd: usd,
  liquidityChangePct: z.number().finite().nullable(),
  priceThenUsd: usd,
  priceNowUsd: usd,
  priceChangePct: z.number().finite().nullable(),
  lastCheckedAt: z.string().max(40).nullable(),
  status: ScoutFollowedPoolSchema.shape.status,
  /** Plain statement of the status, e.g. "Not returned by CoinGecko at the last check". */
  statusText: z.string().max(120),
});
export type ScoutOutcomeRow = z.infer<typeof ScoutOutcomeRowSchema>;

export const SCOUT_OUTCOMES_NOT_ADVICE = "Measured changes only. Not investment advice." as const;

export const ScoutOutcomesSchema = z.object({
  /**
   * tracked: rows below. none_yet: live, nothing followed or checked yet. no_live_data: no key or no
   * live check, nothing invented. newest_feed_only: the trending feed, where outcomes are not tracked.
   */
  state: z.enum(["tracked", "none_yet", "no_live_data", "newest_feed_only"]),
  rows: z.array(ScoutOutcomeRowSchema).max(SCOUT_FOLLOW_MAX),
  /** "Of 7 pools first seen and checked, 2 lost more than half their liquidity…" from stored rows only. */
  summary: z.string().max(300).nullable(),
  lastCheckedAt: z.string().max(40).nullable(),
  note: z.string().max(300),
});
export type ScoutOutcomes = z.infer<typeof ScoutOutcomesSchema>;

function statusText(pool: ScoutFollowedPool): string {
  if (pool.status === "awaiting_check") return "Not re-checked yet";
  if (pool.goneReason === "not_returned") return "Not returned by CoinGecko at the last check";
  if (pool.goneReason === "under_floor") return `Reserves under $${SCOUT_LIQUIDITY_GONE_FLOOR_USD.toLocaleString("en-US")} at the last check`;
  return "Tracked";
}

/** True when the pool's measured liquidity fell by more than half since first sight. */
function lostHalf(pool: ScoutFollowedPool): boolean {
  const change = pctChange(pool.firstLiquidityUsd, pool.lastLiquidityUsd);
  return pool.goneReason !== "not_returned" && change !== null && change < -SCOUT_LIQUIDITY_HALF * 100;
}

/** One summary line computed from stored rows only; null when no pool has been checked yet. */
export function outcomesSummary(list: readonly ScoutFollowedPool[]): string | null {
  const checked = list.filter((p) => p.status !== "awaiting_check");
  if (checked.length === 0) return null;
  const half = checked.filter(lostHalf).length;
  const gone = checked.filter((p) => p.goneReason === "not_returned").length;
  const tail = gone > 0 ? `; ${gone} no longer returned by CoinGecko` : "";
  return `Of ${countNoun(checked.length, "pool")} first seen and re-checked, ${half} lost more than half ${checked.length === 1 ? "its" : "their"} liquidity since first sight${tail}.`;
}

export const SCOUT_OUTCOMES_NEWEST_ONLY_NOTE =
  "Outcomes are tracked on the newest-pools feed only (/scout), not on the trending feed." as const;

/** Outcomes are followed and re-checked on this scan mode only. */
export const SCOUT_OUTCOMES_MODE = "new" as const;

export function buildScoutOutcomes(
  mode: "new" | "trending",
  followed: readonly ScoutFollowedPool[] | undefined,
  followCheckedAt: string | null | undefined,
  /** false for the saved sample (no key): no stored outcome is shown next to recorded rows. */
  live: boolean,
  now: number,
): ScoutOutcomes {
  // A trending row stored before this rule could hold followed pools nothing re-checks: ignored.
  if (mode !== SCOUT_OUTCOMES_MODE) {
    return { state: "newest_feed_only", rows: [], summary: null, lastCheckedAt: null, note: SCOUT_OUTCOMES_NEWEST_ONLY_NOTE };
  }
  const list = live ? pruneFollowed(followed ?? [], now) : [];
  if (list.length === 0) {
    return {
      state: live ? "none_yet" : "no_live_data",
      rows: [],
      summary: null,
      lastCheckedAt: followCheckedAt ?? null,
      note: live
        ? "No followed pools yet: pools the scout logs as new are re-checked for 48 hours, at most once a minute (on a scout tick or a log read)."
        : "No outcomes are tracked without live CoinGecko data, so none are shown.",
    };
  }
  return {
    state: "tracked",
    rows: list.map((p) => {
      const measured = p.status !== "awaiting_check" && p.goneReason !== "not_returned";
      const liquidityChangePct = measured ? pctChange(p.firstLiquidityUsd, p.lastLiquidityUsd) : null;
      return {
      pool: p.pool,
      mint: p.mint,
      tokenMint: p.tokenMint,
      poolAddress: p.poolAddress,
      firstSeenAt: p.firstSeenAt,
      age: followAge(p.firstSeenAt, now),
      firstTag: p.firstTag,
      liquidityThenUsd: p.firstLiquidityUsd,
      liquidityNowUsd: p.status === "awaiting_check" ? null : p.lastLiquidityUsd,
      liquidityChangePct,
      priceThenUsd: p.firstPriceUsd,
      priceNowUsd: p.status === "awaiting_check" ? null : p.lastPriceUsd,
      // An implausible change (a bad first-sight reading) is never stored as a figure: see hasBadFirstPriceReading.
      priceChangePct: measured ? plausiblePriceChangePct(pctChange(p.firstPriceUsd, p.lastPriceUsd), liquidityChangePct) : null,
      lastCheckedAt: p.lastCheckedAt,
      status: p.status,
      statusText: statusText(p),
      };
    }),
    summary: outcomesSummary(list),
    lastCheckedAt: followCheckedAt ?? null,
    note: `Then = first sight; now = last re-check. age = time since first sight; status is awaiting_check, tracked, or liquidity_gone (not returned or reserves < $${SCOUT_LIQUIDITY_GONE_FLOOR_USD.toLocaleString("en-US")}). ${SCOUT_OUTCOMES_NOT_ADVICE}`,
  };
}

/**
 * True for a tracked row whose then-vs-now price fails the plausibility rules. Read from the row's
 * own then and now prices, so it also holds for a row whose `priceChangePct` was already left null
 * and for one recorded before the rule existed (which still carries the figure).
 */
export function hasBadFirstPriceReading(
  row: Pick<ScoutOutcomeRow, "status" | "priceThenUsd" | "priceNowUsd" | "priceChangePct" | "liquidityChangePct">,
): boolean {
  if (row.status !== "tracked") return false;
  return isImplausibleScoutPriceChange(row.priceChangePct ?? pctChange(row.priceThenUsd, row.priceNowUsd), row.liquidityChangePct);
}

const PRICE_FORMAT = new Intl.NumberFormat("en-US", { minimumSignificantDigits: 3, maximumSignificantDigits: 3 });
const PRICE_FORMAT_LARGE = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Token price in plain decimals, never exponent form: always three significant digits below $1, trailing
 * zeros kept so neighbouring rows read at one precision ("$0.0000000467", "$0.000100", "$0.500"), two
 * decimals from $1 ("$1,234.50"). "n/a" when missing.
 */
export function formatTokenPriceUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value < 0) return "n/a";
  return `$${value >= 1 ? PRICE_FORMAT_LARGE.format(value) : PRICE_FORMAT.format(value)}`;
}

/** "+12.3%", "−54.0%", "n/a". */
export function formatPctChange(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return "n/a";
  const sign = pct > 0 ? "+" : pct < 0 ? "−" : "";
  return `${sign}${Math.abs(pct).toFixed(1)}%`;
}
