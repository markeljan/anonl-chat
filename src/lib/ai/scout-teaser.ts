/**
 * "Latest from the scout" strip on the first screen of #solana-trenches. Built server-side from
 * data that already exists, with no CoinGecko call: the stored Scout log feed (the same store
 * /scout and anonl_scout_log read) when it has a live scan, else the recorded keyless scan sample
 * (a dated CoinGecko capture, labelled saved sample). No data, no strip.
 */
import { formatCompactUsd, quotedPoolName } from "@/lib/agents/scout-text";
import { POOL_SCAN_SAMPLE_CAPTURED_AT, SAMPLE_POOL_SCAN_ROWS, type SampleScanRow } from "@/lib/coingecko/pool-scan-sample";
import { formatScoutEventTime, SCOUT_STALE_AFTER_MS, type ScoutFeed, type ScoutLogEvent } from "./scout-log-card";
import { pruneFollowed } from "./scout-outcomes";
import { buildScoutScorecard, formatBucketShare } from "./scout-scorecard";

export interface ScoutTeaser {
  /** stored_log: the Scout log's last live scan; saved_sample: the recorded CoinGecko capture. */
  source: "stored_log" | "saved_sample";
  /** ISO time of the scan shown. */
  scanAt: string;
  /** "18:30 UTC" (same UTC day as the page render) or "2026-12-04 18:30 UTC". */
  scanLabel: string;
  /** "2h ago" when the stored scan is older than 30 minutes; null otherwise and for the sample. */
  ageNote: string | null;
  /** Pools in that scan, and how many carry at least one app-computed flag. */
  pools: number;
  flagged: number;
  /** Stored log only: findings logged and scans compared. */
  findings: number | null;
  scansCompared: number | null;
  /** The newest finding (stored log) or the newest pool (sample), quoted as data. */
  latest: string | null;
  /**
   * Stored log only, once a followed pool has been re-checked: one counts-only scorecard line
   * (app-computed). Never set for the saved sample. Optional: absent = none.
   */
  scorecard?: string | null;
}

/** One line from the stored follow-ups; null until a followed pool has been re-checked. */
export function scoutTeaserScorecardLine(feed: ScoutFeed, now = Date.now()): string | null {
  const card = buildScoutScorecard("new", pruneFollowed(feed.followed ?? [], now), true);
  if (card.state !== "observed" || card.rechecked === 0) return null;
  const parts = card.byFlags.filter((b) => b.rechecked > 0).map((b) => `${b.label} ${formatBucketShare(b)}`);
  return `Scorecard: ${card.rechecked} of ${card.followed} followed pools re-checked; liquidity gone or down more than half: ${parts.join(" · ")}`;
}

const KIND: Record<ScoutLogEvent["kind"], string> = {
  new_pool: "New pool",
  flag_change: "Flags changed",
  metric_move: "Liquidity / volume move",
};

function age(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 120) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

function sampleLatest(row: SampleScanRow | undefined): string | null {
  if (!row) return null;
  return `${quotedPoolName(row.pair)} · liq ${formatCompactUsd(row.liquidityUsd)} · ${row.flags.length} of 6 flags`;
}

export function scoutTeaserFromSample(now = Date.now()): ScoutTeaser | null {
  const rows = SAMPLE_POOL_SCAN_ROWS.slice(0, 6);
  if (rows.length === 0) return null;
  return {
    source: "saved_sample",
    scanAt: POOL_SCAN_SAMPLE_CAPTURED_AT,
    scanLabel: formatScoutEventTime(POOL_SCAN_SAMPLE_CAPTURED_AT, new Date(now).toISOString()),
    ageNote: null,
    pools: rows.length,
    flagged: rows.filter((r) => r.flags.length > 0).length,
    findings: null,
    scansCompared: null,
    latest: sampleLatest(rows[0]),
  };
}

/** From a stored feed with at least one live scan; null when it has none. */
export function scoutTeaserFromFeed(feed: ScoutFeed, now = Date.now()): ScoutTeaser | null {
  if (!feed.memory || !feed.lastScanAt || !Number.isFinite(Date.parse(feed.lastScanAt))) return null;
  const pools = Object.values(feed.memory.pools);
  if (pools.length === 0) return null;
  // The pools seen in the last scan carry its seenAt; older entries are remembered dropouts.
  const lastSeen = pools.reduce((max, p) => (p.seenAt > max ? p.seenAt : max), "");
  const current = pools.filter((p) => p.seenAt === lastSeen);
  const latestEvent = feed.events[0];
  const ref = new Date(now).toISOString();
  const elapsed = now - Date.parse(feed.lastScanAt);
  return {
    source: "stored_log",
    scanAt: feed.lastScanAt,
    scanLabel: formatScoutEventTime(feed.lastScanAt, ref),
    ageNote: elapsed > SCOUT_STALE_AFTER_MS ? age(elapsed) : null,
    pools: current.length,
    flagged: current.filter((p) => p.checked && p.flagIds.length > 0).length,
    findings: feed.events.length,
    scansCompared: feed.scansCompared,
    latest: latestEvent ? `${KIND[latestEvent.kind]} · ${latestEvent.pool} · ${formatScoutEventTime(latestEvent.at, ref)}` : null,
    scorecard: scoutTeaserScorecardLine(feed, now),
  };
}

/** Stored log first, recorded sample second. */
export function buildScoutTeaser(feed: ScoutFeed | null, now = Date.now()): ScoutTeaser | null {
  return (feed && scoutTeaserFromFeed(feed, now)) ?? scoutTeaserFromSample(now);
}
