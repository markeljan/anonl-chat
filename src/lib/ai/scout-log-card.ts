/**
 * Scout log card (client-safe schema plus the pure feed logic behind it). The server keeps one
 * feed per scan mode (src/lib/ai/scout-log-props.ts) and advances it from the same scanner code
 * as /scan, with the same diff rules as the scout CLI (src/lib/agents/scout-diff.ts).
 *
 * Read-only: the log never posts anywhere and never says it did.
 */

import { z } from "zod";
import { countNoun } from "./count-noun";
import {
  baselineFrom,
  changeNotes,
  changedPools,
  diffScan,
  rowKey,
  type ScoutMemory,
} from "@/lib/agents/scout-diff";
import { cleanFlag, formatCompactUsd, quotedPoolName, shortMint } from "@/lib/agents/scout-text";
import {
  POOL_SCAN_COMPUTED_DISCLAIMER,
  GOOD_GT_SCORE_FLOOR,
  formatGtScore,
  formatPoolAge,
  formatPoolRiskTag,
  gtScoreStatus,
  gtScoreUnbacked,
  type PoolScanCardProps,
  type PoolScanMode,
  type PoolScanRow,
} from "./pool-scan-card";
import { SCOUT_OUTCOMES_MODE, ScoutOutcomesSchema, buildScoutOutcomes, followNewPools, pruneFollowed, type ScoutFollowedPool } from "./scout-outcomes";
import { ScoutScorecardSchema, buildScoutScorecard } from "./scout-scorecard";

export const SCOUT_LOG_MAX_EVENTS = 24;

/**
 * Event time for display: "13:21 UTC" when it falls on the same UTC day as `reference` (the scan
 * time), otherwise "2026-12-04 13:21 UTC", so a finding from yesterday never reads as today's.
 */
export function formatScoutEventTime(iso: string | null, reference: string | null): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "n/a";
  const at = new Date(iso).toISOString();
  const ref = reference && Number.isFinite(Date.parse(reference)) ? new Date(reference).toISOString() : null;
  return ref && ref.slice(0, 10) === at.slice(0, 10) ? `${at.slice(11, 16)} UTC` : `${at.slice(0, 10)} ${at.slice(11, 16)} UTC`;
}
export const SCOUT_LOG_READ_ONLY_NOTE = "Read-only log: nothing here is posted to the Board or anywhere else." as const;

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const ScoutLogEventSchema = z.object({
  at: z.string().max(40),
  kind: z.enum(["new_pool", "flag_change", "metric_move"]),
  /** `pool name "…"` or the withheld marker: upstream names are quoted data. */
  pool: z.string().max(80),
  /** `mint ABCD…WXYZ` or `mint n/a`. */
  mint: z.string().max(24),
  /** Full mint for Inspect; base58-checked, else null. */
  tokenMint: z.string().max(64).nullable(),
  /** App-composed facts, e.g. "flags 1 → 2", "gained: Liquidity under $10K", "liq $84.2K → $40.1K". */
  notes: z.array(z.string().max(200)).max(6),
});
export type ScoutLogEvent = z.infer<typeof ScoutLogEventSchema>;

export const ScoutLogWatchedSchema = z.object({
  pool: z.string().max(80),
  mint: z.string().max(24),
  tokenMint: z.string().max(64).nullable(),
  /** "N of 6 flags", "Not checked"… (app-computed). */
  tag: z.string().max(40),
  flags: z.array(z.string().max(80)).max(8),
  liquidityUsd: z.number().nonnegative().nullable(),
  volume24hUsd: z.number().nonnegative().nullable(),
  age: z.string().max(24),
  /** Set when the row's own GT Score does not back the good_gt_score listing, or the pool is unconfirmed. */
  note: z.string().max(200).optional(),
});
export type ScoutLogWatched = z.infer<typeof ScoutLogWatchedSchema>;

export const ScoutLogCardPropsSchema = z.object({
  title: z.string().min(1).max(80),
  mode: z.enum(["new", "trending"]),
  network: z.literal("solana"),
  dataFreshness: z.enum(["live", "partly_saved", "saved_sample"]),
  /** Time of the scan shown, or the capture time of the saved sample. */
  asOf: z.string().nullable(),
  /** First live scan the feed compared against (stored per deployment when Postgres is set). */
  watchingSince: z.string().nullable(),
  scansCompared: z.number().int().nonnegative(),
  /** Last live scan that advanced the feed; null until one arrives. */
  lastScanAt: z.string().nullable(),
  /** "Last live scan 2h ago…" when that scan is older than SCOUT_STALE_AFTER_MS; else null. */
  staleNote: z.string().max(200).nullable(),
  /**
   * baseline: first live look, nothing to compare yet. changes: this scan added events.
   * no_changes: compared, nothing new. not_live: saved or partly saved data, not compared.
   * from_store: another instance of the deployment advanced the stored feed first; this is its log.
   */
  status: z.enum(["baseline", "changes", "no_changes", "not_live", "from_store"]),
  events: z.array(ScoutLogEventSchema).max(SCOUT_LOG_MAX_EVENTS),
  watched: z.array(ScoutLogWatchedSchema).max(6),
  note: z.string().max(400),
  readOnlyNote: z.literal(SCOUT_LOG_READ_ONLY_NOTE),
  attribution: z.string().max(80),
  computedDisclaimer: z.literal(POOL_SCAN_COMPUTED_DISCLAIMER),
  /** Then vs now for pools the scout logged as new (optional: props recorded before it existed have none). */
  outcomes: ScoutOutcomesSchema.optional(),
  /** Followed pools grouped by flags and GT Score at first sight (optional: older props have none). */
  scorecard: ScoutScorecardSchema.optional(),
});
export type ScoutLogCardProps = z.infer<typeof ScoutLogCardPropsSchema>;

/** Server-held feed for one mode. */
export interface ScoutFeed {
  mode: PoolScanMode;
  memory: ScoutMemory | null;
  events: ScoutLogEvent[];
  watchingSince: string | null;
  scansCompared: number;
  /** Last live scan that advanced the feed. */
  lastScanAt: string | null;
  /** Pools logged as new that the scout re-checks on a tick or a log read (absent in feeds stored before outcomes existed). */
  followed?: ScoutFollowedPool[];
  /** Last successful batched follow-up check. */
  followCheckedAt?: string | null;
  /** A follow-up check in progress (tick or reader): no other caller sends the call until it expires. */
  followClaimedAt?: string | null;
}

export function createScoutFeed(mode: PoolScanMode): ScoutFeed {
  return { mode, memory: null, events: [], watchingSince: null, scansCompared: 0, lastScanAt: null };
}

/** After this long without a live scan the card says how old the last one is. */
export const SCOUT_STALE_AFTER_MS = 30 * 60 * 1000;

function ago(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 120) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/** "Last live scan 2h ago (2026-12-05 11:00 UTC)…" when the feed's last live scan is stale; else null. */
export function staleScanLabel(lastScanAt: string | null, now = Date.now()): string | null {
  if (!lastScanAt || !Number.isFinite(Date.parse(lastScanAt))) return null;
  const age = now - Date.parse(lastScanAt);
  if (age <= SCOUT_STALE_AFTER_MS) return null;
  return `Last live scan ${ago(age)} ago (${formatScoutEventTime(lastScanAt, null)}): the findings below are not current.`;
}

/** database: stored in Postgres, shared by every deployment using that DATABASE_URL; server: this instance only. */
export type ScoutWatchScope = "database" | "server";

function fullMint(mint: string | null): string | null {
  return mint && MINT_RE.test(mint) ? mint : null;
}

/** Short GT Score fact for a row, or null when the score is not recorded. */
export function gtScoreFact(row: Pick<PoolScanRow, "gtScore"> & Partial<Pick<PoolScanRow, "riskTag">>): string | null {
  switch (gtScoreStatus(row)) {
    case "meets_floor":
      return `GT Score ${formatGtScore(row.gtScore)}`;
    case "below_floor":
      return `GT Score ${formatGtScore(row.gtScore)}, below the ${GOOD_GT_SCORE_FLOOR} good_gt_score asks for`;
    case "missing":
      return "CoinGecko token info returned no GT Score";
    case "info_unavailable":
      return "token info unavailable, GT Score unknown";
    default:
      return null;
  }
}

export const SCOUT_UNCONFIRMED_NOTE =
  "Unconfirmed: listed once and its own GT Score does not back the listing; logged as new only if the next scan lists it again." as const;

function newPoolNotes(row: PoolScanRow, asOf: string | null, confirmedBySecondScan = false): string[] {
  const flags = row.flags.map(cleanFlag);
  const gt = gtScoreFact(row);
  return [
    confirmedBySecondScan
      ? `listed in two consecutive scans · age ${formatPoolAge(row.poolCreatedAt, asOf)}`
      : `first seen · age ${formatPoolAge(row.poolCreatedAt, asOf)}`,
    `liq ${formatCompactUsd(row.liquidityUsd)} · 24h vol ${formatCompactUsd(row.volume24hUsd)}`,
    flags.length ? `${formatPoolRiskTag(row)}: ${flags.join("; ")}` : formatPoolRiskTag(row),
    ...(gt ? [gt] : []),
  ];
}

/**
 * Advance the feed with one scan. Only fully live data is compared or becomes the baseline.
 * The first live scan is the baseline (no events: there is nothing to compare it with).
 */
/** True when `asOf` is strictly later than `lastScanAt` (or either is missing or unreadable). */
export function isNewerScan(asOf: string | null, lastScanAt: string | null): boolean {
  if (!asOf || !lastScanAt) return true;
  const a = Date.parse(asOf);
  const b = Date.parse(lastScanAt);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return true;
  return a > b;
}

function wasPending(memory: ScoutMemory | null, row: PoolScanRow): boolean {
  const key = rowKey(row);
  return Boolean(memory && Object.prototype.hasOwnProperty.call(memory.pools, key) && memory.pools[key]?.pending);
}

/** Watched-row note: unconfirmed first, else a GT Score that does not back the listing. */
function watchedNote(memory: ScoutMemory | null, row: PoolScanRow): string | undefined {
  if (wasPending(memory, row)) return SCOUT_UNCONFIRMED_NOTE;
  return gtScoreUnbacked(row) ? (gtScoreFact(row) ?? undefined) : undefined;
}

export function advanceScoutFeed(
  feed: ScoutFeed,
  scan: Pick<PoolScanCardProps, "mode" | "dataFreshness" | "asOf" | "rows">,
  now = Date.now(),
): { feed: ScoutFeed; status: ScoutLogCardProps["status"]; added: number } {
  if (scan.dataFreshness !== "live") return { feed, status: "not_live", added: 0 };
  // A scan that is not newer than the last one compared (for example a pool list another
  // instance cached up to 60s ago) is never diffed against the newer baseline: that would log
  // reversed moves. The stored log is served unchanged.
  if (!isNewerScan(scan.asOf, feed.lastScanAt)) return { feed, status: "from_store", added: 0 };
  const at = new Date(now).toISOString();
  const scanAt = scan.asOf ?? at;
  if (!feed.memory) {
    return {
      feed: { ...feed, memory: baselineFrom(scan.rows, null, now, scan.mode), watchingSince: at, scansCompared: 1, lastScanAt: scanAt },
      status: "baseline",
      added: 0,
    };
  }
  const diff = diffScan(feed.memory, scan.rows, now);
  const event = (row: PoolScanRow, kind: ScoutLogEvent["kind"], notes: string[]): ScoutLogEvent => ({
    at,
    kind,
    pool: quotedPoolName(row.pair),
    mint: shortMint(row.tokenMint),
    tokenMint: fullMint(row.tokenMint),
    notes: notes.slice(0, 6),
  });
  const fresh: ScoutLogEvent[] = [
    ...diff.newRows.map((row) => event(row, "new_pool", newPoolNotes(row, scan.asOf, wasPending(feed.memory, row)))),
    ...changedPools(diff).map(({ row, flag, metric }) => event(row, flag ? "flag_change" : "metric_move", changeNotes(flag, metric))),
  ];
  return {
    feed: {
      ...feed,
      // Outcomes are followed on the newest-pools feed only: that is the feed the follow-up re-checks.
      ...(scan.mode === SCOUT_OUTCOMES_MODE && diff.newRows.length > 0 ? { followed: followNewPools(feed.followed ?? [], diff.newRows, at, now) } : {}),
      memory: baselineFrom(scan.rows, feed.memory, now, scan.mode),
      events: [...fresh, ...feed.events].slice(0, SCOUT_LOG_MAX_EVENTS),
      scansCompared: feed.scansCompared + 1,
      lastScanAt: scanAt,
    },
    status: fresh.length ? "changes" : "no_changes",
    added: fresh.length,
  };
}

export function buildScoutLogProps(
  feed: ScoutFeed,
  scan: Pick<PoolScanCardProps, "mode" | "dataFreshness" | "asOf" | "rows">,
  status: ScoutLogCardProps["status"],
  added = 0,
  /** database: the feed is stored in Postgres (shared by every deployment using it); server: this instance only. */
  opts: { scope?: ScoutWatchScope; now?: number } = {},
): ScoutLogCardProps {
  const saved = scan.dataFreshness === "saved_sample";
  const where = opts.scope === "database" ? "recorded in this database" : "on this server instance";
  const label = scan.mode === "new" ? "newest" : "trending";
  const note =
    status === "not_live"
      ? saved
        ? "Saved sample, not live: live CoinGecko data is unavailable, so nothing was compared. Rows are a recorded scan, not a live look."
        : "Partly saved data: some CoinGecko calls failed, so this scan was not compared or used as the baseline."
      : status === "baseline"
        ? `First live look ${where}: watching the ${scan.rows.length} ${label} ${scan.rows.length === 1 ? "pool" : "pools"} below. New pools, flag changes and liquidity or volume moves appear here as later scans differ.`
        : status === "from_store"
          ? `Showing the stored log: a scan at least this recent was already compared, so nothing new was compared now.`
          : status === "no_changes"
          ? `Compared with the previous scan: no new pools, flag changes or material liquidity/volume moves.`
          : `This scan added ${countNoun(added, "finding")} since the previous scan.`;
  return ScoutLogCardPropsSchema.parse({
    title: saved ? "Scout log · saved sample" : `Scout log · ${label} Solana pools`,
    mode: scan.mode,
    network: "solana",
    dataFreshness: scan.dataFreshness,
    asOf: scan.asOf,
    watchingSince: feed.watchingSince,
    scansCompared: feed.scansCompared,
    lastScanAt: feed.lastScanAt,
    staleNote: staleScanLabel(feed.lastScanAt, opts.now ?? Date.now()),
    status,
    events: feed.events,
    watched: scan.rows.slice(0, 6).map((row) => ({
      pool: quotedPoolName(row.pair),
      mint: shortMint(row.tokenMint),
      tokenMint: fullMint(row.tokenMint),
      tag: formatPoolRiskTag(row),
      flags: row.flags.map(cleanFlag).slice(0, 8),
      liquidityUsd: row.liquidityUsd,
      volume24hUsd: row.volume24hUsd,
      age: saved ? "sample" : formatPoolAge(row.poolCreatedAt, scan.asOf).slice(0, 24),
      ...(saved ? {} : (() => {
        const note = watchedNote(feed.memory, row);
        return note ? { note } : {};
      })()),
    })),
    note,
    readOnlyNote: SCOUT_LOG_READ_ONLY_NOTE,
    attribution: saved
      ? "Data by CoinGecko API · saved sample"
      : scan.dataFreshness === "partly_saved"
        ? "Data by CoinGecko API · partly saved"
        : "Data by CoinGecko API",
    computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
    outcomes: buildScoutOutcomes(scan.mode, feed.followed, feed.followCheckedAt, scan.dataFreshness !== "saved_sample", opts.now ?? Date.now()),
    scorecard: buildScoutScorecard(
      scan.mode,
      scan.dataFreshness !== "saved_sample" ? pruneFollowed(feed.followed ?? [], opts.now ?? Date.now()) : [],
      scan.dataFreshness !== "saved_sample",
    ),
  });
}

export function scoutLogSummary(props: ScoutLogCardProps): string {
  const base = scoutLogSummaryBase(props);
  return props.staleNote ? `${base} ${props.staleNote}` : base;
}

function scoutLogSummaryBase(props: ScoutLogCardProps): string {
  if (props.status === "not_live") {
    return props.dataFreshness === "saved_sample"
      ? "Live CoinGecko pool data is unavailable, so the scout log shows a saved sample and compares nothing."
      : "This scan was only partly live, so the scout did not compare it.";
  }
  if (props.status === "baseline") return `The scout took its first live look and is watching ${countNoun(props.watched.length, "pool")}. Findings appear as later scans differ. Flags are app-computed, not advice.`;
  const outcomes = props.outcomes?.summary ? ` ${props.outcomes.summary}` : "";
  return `The scout has compared ${props.scansCompared} live ${props.scansCompared === 1 ? "scan" : "scans"} and logged ${countNoun(props.events.length, "finding")}.${outcomes} Flags, moves and outcome changes are app-computed, not advice. Nothing was posted.`;
}

/** "/scout", "/scout trending", "scout log", "what did the scout find". */
const SCOUT_LOG_PATTERN = /\b(?:scout\s+(?:log|feed|findings?)|what\s+(?:did|has)\s+the\s+scout\s+(?:find|found|seen|see))\b/i;

export function isScoutLogRequest(text: string): boolean {
  return SCOUT_LOG_PATTERN.test(text);
}
