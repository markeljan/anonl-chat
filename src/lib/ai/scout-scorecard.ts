/**
 * Scout scorecard (pure, client-safe): how the pools the scout followed fared, grouped by what the
 * scout saw at first sight. One view by flag count, one by the token's own GT Score.
 *
 * Computed only from the stored follow-up rows (`ScoutFeed.followed`): no CoinGecko call. Counts
 * are always shown; a share of pools ("n%") is never given on fewer than SCORECARD_MIN_SAMPLE
 * pools, and neither is a median change. Every number is a measured change, never a verdict: the
 * scorecard does not say which pools were good, bad, or worth anything.
 */

import { z } from "zod";
import { GOOD_GT_SCORE_FLOOR, POOL_SCAN_COMPUTED_DISCLAIMER } from "./pool-scan-card";
import { SCOUT_LIQUIDITY_HALF, pctChange, plausiblePriceChangePct, type ScoutFollowedPool } from "./scout-outcomes";

/** Below this many pools a bucket shows counts only: no share, no median. */
export const SCORECARD_MIN_SAMPLE = 5;

export const SCORECARD_ATTRIBUTION = "Data by CoinGecko API" as const;
export const SCORECARD_ATTRIBUTION_URL = "https://www.coingecko.com" as const;
export const SCORECARD_NO_POOLS = "No followed pools yet" as const;

export const FLAG_BUCKETS = [
  { id: "flags_0", label: "0 flags" },
  { id: "flags_1_2", label: "1–2 flags" },
  { id: "flags_3_plus", label: "3+ flags" },
  { id: "flags_not_checked", label: "Flags not checked" },
] as const;

export const GT_BUCKETS = [
  { id: "gt_75_plus", label: `GT Score ${GOOD_GT_SCORE_FLOOR}+` },
  { id: "gt_under_75", label: `GT Score under ${GOOD_GT_SCORE_FLOOR}` },
  { id: "gt_missing", label: "GT Score missing or unavailable" },
  { id: "gt_not_recorded", label: "GT Score not recorded" },
] as const;

export type FlagBucketId = (typeof FLAG_BUCKETS)[number]["id"];
export type GtBucketId = (typeof GT_BUCKETS)[number]["id"];

const pct = z.number().finite().nullable();
const iso = z.string().max(40).nullable();

export const ScorecardBucketSchema = z.object({
  id: z.string().max(24),
  label: z.string().max(40),
  /** Pools in this bucket that the scout is following (first seen within 48 h, at most 30). */
  followed: z.number().int().nonnegative(),
  /** Of those, re-checked at least once (by a scout tick or a read that advanced the log). */
  rechecked: z.number().int().nonnegative(),
  /** Re-checked and status liquidity_gone (not returned, or reserves under $1,000). */
  liquidityGone: z.number().int().nonnegative(),
  /** Re-checked, not liquidity_gone, and liquidity down more than half since first sight. */
  lostMoreThanHalf: z.number().int().nonnegative(),
  /** liquidityGone + lostMoreThanHalf. */
  goneOrLostHalf: z.number().int().nonnegative(),
  /** Share of re-checked pools in goneOrLostHalf, in percent; null when rechecked < SCORECARD_MIN_SAMPLE. */
  goneOrLostHalfPct: pct,
  /** Pools with a measured liquidity change (then and now both known). */
  liquidityMeasured: z.number().int().nonnegative(),
  /** Median liquidity change in percent; null when liquidityMeasured < SCORECARD_MIN_SAMPLE. */
  medianLiquidityChangePct: pct,
  priceMeasured: z.number().int().nonnegative(),
  /** Median price change in percent; null when priceMeasured < SCORECARD_MIN_SAMPLE. */
  medianPriceChangePct: pct,
  /** True when rechecked < SCORECARD_MIN_SAMPLE: counts only. */
  smallSample: z.boolean(),
  /** Earliest first sight and latest re-check in this bucket (UTC ISO); null when none. */
  firstSeenFrom: iso,
  lastCheckedTo: iso,
});
export type ScorecardBucket = z.infer<typeof ScorecardBucketSchema>;

export const ScoutScorecardSchema = z.object({
  /**
   * observed: computed from stored live follow-ups. none_yet: live, nothing followed yet (no numbers).
   * no_live_data: no live CoinGecko data, so nothing is computed (never from the saved sample).
   * newest_feed_only: the trending feed, where pools are not followed.
   */
  state: z.enum(["observed", "none_yet", "no_live_data", "newest_feed_only"]),
  followed: z.number().int().nonnegative(),
  rechecked: z.number().int().nonnegative(),
  minSample: z.literal(SCORECARD_MIN_SAMPLE),
  /** Observation window over all followed pools: earliest first sight to latest re-check (UTC ISO). */
  window: z.object({ firstSeenFrom: iso, lastCheckedTo: iso }),
  byFlags: z.array(ScorecardBucketSchema).max(FLAG_BUCKETS.length),
  byGtScore: z.array(ScorecardBucketSchema).max(GT_BUCKETS.length),
  /** One counts-only sentence; null when nothing has been re-checked. */
  headline: z.string().max(400).nullable(),
  note: z.string().max(600),
  attribution: z.literal(SCORECARD_ATTRIBUTION),
  attributionUrl: z.literal(SCORECARD_ATTRIBUTION_URL),
  computedDisclaimer: z.literal(POOL_SCAN_COMPUTED_DISCLAIMER),
});
export type ScoutScorecard = z.infer<typeof ScoutScorecardSchema>;

export function flagBucket(pool: Pick<ScoutFollowedPool, "firstFlagCount">): FlagBucketId {
  const n = pool.firstFlagCount;
  if (n === null) return "flags_not_checked";
  if (n === 0) return "flags_0";
  return n <= 2 ? "flags_1_2" : "flags_3_plus";
}

export function gtBucket(pool: Pick<ScoutFollowedPool, "firstGtScore">): GtBucketId {
  const score = pool.firstGtScore;
  if (score === undefined) return "gt_not_recorded";
  if (score === null) return "gt_missing";
  return score >= GOOD_GT_SCORE_FLOOR ? "gt_75_plus" : "gt_under_75";
}

/** Median of finite values; null when empty. */
export function median(values: readonly number[]): number | null {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function isoMin(values: Array<string | null>): string | null {
  const times = values.map((v) => (v ? Date.parse(v) : Number.NaN)).filter(Number.isFinite);
  return times.length ? new Date(Math.min(...times)).toISOString() : null;
}

function isoMax(values: Array<string | null>): string | null {
  const times = values.map((v) => (v ? Date.parse(v) : Number.NaN)).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

function liquidityChange(pool: ScoutFollowedPool): number | null {
  if (pool.status === "awaiting_check" || pool.goneReason === "not_returned") return null;
  return pctChange(pool.firstLiquidityUsd, pool.lastLiquidityUsd);
}

function priceChange(pool: ScoutFollowedPool): number | null {
  if (pool.status === "awaiting_check" || pool.goneReason === "not_returned") return null;
  // A bad first-sight price reading is not a price change: it is left out of the medians.
  return plausiblePriceChangePct(pctChange(pool.firstPriceUsd, pool.lastPriceUsd), liquidityChange(pool));
}

/** Stats for one group of followed pools. */
export function scorecardBucket(id: string, label: string, pools: readonly ScoutFollowedPool[]): ScorecardBucket {
  const rechecked = pools.filter((p) => p.status !== "awaiting_check");
  const gone = rechecked.filter((p) => p.status === "liquidity_gone").length;
  const half = rechecked.filter((p) => {
    if (p.status === "liquidity_gone") return false;
    const change = liquidityChange(p);
    return change !== null && change < -SCOUT_LIQUIDITY_HALF * 100;
  }).length;
  const liq = rechecked.map(liquidityChange).filter((v): v is number => v !== null);
  const price = rechecked.map(priceChange).filter((v): v is number => v !== null);
  const enough = (n: number) => n >= SCORECARD_MIN_SAMPLE;
  return {
    id,
    label,
    followed: pools.length,
    rechecked: rechecked.length,
    liquidityGone: gone,
    lostMoreThanHalf: half,
    goneOrLostHalf: gone + half,
    goneOrLostHalfPct: enough(rechecked.length) ? ((gone + half) / rechecked.length) * 100 : null,
    liquidityMeasured: liq.length,
    medianLiquidityChangePct: enough(liq.length) ? median(liq) : null,
    priceMeasured: price.length,
    medianPriceChangePct: enough(price.length) ? median(price) : null,
    smallSample: !enough(rechecked.length),
    firstSeenFrom: isoMin(pools.map((p) => p.firstSeenAt)),
    lastCheckedTo: isoMax(rechecked.map((p) => p.lastCheckedAt)),
  };
}

function group<Id extends string>(
  defs: ReadonlyArray<{ id: Id; label: string }>,
  pools: readonly ScoutFollowedPool[],
  key: (p: ScoutFollowedPool) => Id,
  /** Buckets shown even when empty; the rest appear only when they hold a pool. */
  always: ReadonlySet<Id>,
): ScorecardBucket[] {
  return defs
    .map((d) => scorecardBucket(d.id, d.label, pools.filter((p) => key(p) === d.id)))
    .filter((b) => b.followed > 0 || always.has(b.id as Id));
}

const ALWAYS_FLAGS = new Set<FlagBucketId>(["flags_0", "flags_1_2", "flags_3_plus"]);
const ALWAYS_GT = new Set<GtBucketId>(["gt_75_plus", "gt_under_75", "gt_missing"]);

/** "1 of 3", plus " (33%)" only when the bucket has at least SCORECARD_MIN_SAMPLE re-checked pools. */
export function formatBucketShare(bucket: Pick<ScorecardBucket, "goneOrLostHalf" | "rechecked" | "goneOrLostHalfPct">): string {
  const share = bucket.goneOrLostHalfPct === null ? "" : ` (${Math.round(bucket.goneOrLostHalfPct)}%)`;
  return `${bucket.goneOrLostHalf} of ${bucket.rechecked}${share}`;
}

function headline(byFlags: readonly ScorecardBucket[], rechecked: number): string | null {
  if (rechecked === 0) return null;
  const parts = byFlags.filter((b) => b.rechecked > 0).map((b) => `${b.label} ${formatBucketShare(b)}`);
  return `Liquidity gone or down more than half since first sight, by flags at first sight: ${parts.join(" · ")} re-checked.`;
}

const SMALL_SAMPLE_NOTE = `Groups with fewer than ${SCORECARD_MIN_SAMPLE} re-checked pools show counts only, with no share and no median.`;

/** Pools followed before the scout stored GT Scores have none and are grouped as "not recorded". */
export function buildScoutScorecard(
  mode: "new" | "trending",
  /** Already pruned to the followed window (see pruneFollowed). */
  followed: readonly ScoutFollowedPool[],
  /** false for the saved sample or no key: nothing is computed. */
  live: boolean,
): ScoutScorecard {
  const base = {
    minSample: SCORECARD_MIN_SAMPLE,
    attribution: SCORECARD_ATTRIBUTION,
    attributionUrl: SCORECARD_ATTRIBUTION_URL,
    computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
  } as const;
  const empty = (state: ScoutScorecard["state"], note: string): ScoutScorecard => ({
    ...base,
    state,
    followed: 0,
    rechecked: 0,
    window: { firstSeenFrom: null, lastCheckedTo: null },
    byFlags: [],
    byGtScore: [],
    headline: null,
    note,
  });
  if (mode !== "new") return empty("newest_feed_only", "The scorecard covers the newest-pools feed only (/scout), where the scout follows pools.");
  if (!live) return empty("no_live_data", `${SCORECARD_NO_POOLS}: no live CoinGecko data, so no scorecard is computed (never from the saved sample).`);
  if (followed.length === 0) {
    return empty("none_yet", `${SCORECARD_NO_POOLS}: the scorecard fills in once the scout has logged new pools and re-checked them (on a scout tick or a log read).`);
  }
  const rechecked = followed.filter((p) => p.status !== "awaiting_check");
  const byFlags = group(FLAG_BUCKETS, followed, flagBucket, ALWAYS_FLAGS);
  return {
    ...base,
    state: "observed",
    followed: followed.length,
    rechecked: rechecked.length,
    window: { firstSeenFrom: isoMin(followed.map((p) => p.firstSeenAt)), lastCheckedTo: isoMax(rechecked.map((p) => p.lastCheckedAt)) },
    byFlags,
    byGtScore: group(GT_BUCKETS, followed, gtBucket, ALWAYS_GT),
    headline: headline(byFlags, rechecked.length),
    note:
      `Pools the scout logged as new and is still following (first seen within 48 hours, at most 30), grouped by what it saw at first sight. ` +
      `Then = first sight; now = the last re-check. liquidityGone = not returned by CoinGecko or reserves under $1,000; lostMoreThanHalf = liquidity down >50% (not price); medians leave out pools not returned. ` +
      `${SMALL_SAMPLE_NOTE} Measured changes only, not a judgement of any pool. Not investment advice.`,
  };
}

/** "2026-12-07 17:07 UTC". */
export function formatScorecardTime(value: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "n/a";
  const at = new Date(value).toISOString();
  return `${at.slice(0, 10)} ${at.slice(11, 16)} UTC`;
}
