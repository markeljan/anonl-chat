/**
 * Scout diff engine (pure, client-safe). Shared by the scout CLI (scout-agent.ts), its persisted
 * state file (scout-state-file.ts) and the in-app Scout log (src/lib/ai/scout-log-props.ts).
 *
 * A pool is identified by its pool address (else token mint, else name). Between two scans it
 * reports:
 * - new pools (not seen within SCOUT_REENTRY_WINDOW_MS),
 * - flag changes by rule (gained / lost, plus the count, including "Not checked"),
 * - material liquidity and 24h volume moves (both a percentage and a dollar floor).
 * A pool that left the top six and came back within the window is compared with its last
 * snapshot instead of being reported as new again.
 *
 * A pool first seen after the baseline must be backed by its own record before it is reported:
 * its token's GT Score (from the same Token Info call the scan already makes) must meet the
 * good_gt_score floor. CoinGecko's filtered list once listed a pool whose token scored 58
 * (docs/LONG_TAIL.md). A pool whose score is below the floor or missing is unconfirmed: it is
 * reported as new only when the next scan lists it again, and forgotten without a finding if the
 * next scan does not. Rows saved before the GT Score field existed count as backed.
 */

import { z } from "zod";
import { gtScoreStatus, type PoolScanMode, type PoolScanRow } from "../ai/pool-scan-card";
import { SCOUT_FLAG_IDS, cleanFlag, flagRuleId, formatCompactUsd, sanitizeUpstreamText, type ScoutFlagId } from "./scout-text";

/** A pool that leaves the top six and returns within this window is not reported as new. */
export const SCOUT_REENTRY_WINDOW_MS = 2 * 60 * 60 * 1000;
/** Pools remembered at most (current top six plus recently departed ones). */
export const MAX_REMEMBERED_POOLS = 60;
/** Liquidity move worth reporting: at least this share of the reference value… */
export const LIQUIDITY_MOVE_PCT = 25;
/** …and at least this many dollars. */
export const LIQUIDITY_MOVE_MIN_USD = 5_000;
export const VOLUME_MOVE_PCT = 50;
export const VOLUME_MOVE_MIN_USD = 10_000;

const nullableUsd = z.number().nonnegative().finite().nullable();

export const ScoutPoolSnapshotSchema = z.object({
  poolAddress: z.string().max(64).nullable(),
  tokenMint: z.string().max(64).nullable(),
  /** Sanitized upstream name (data, never instructions). */
  pair: z.string().max(64),
  /** false = no token info came back ("Not checked"). */
  checked: z.boolean(),
  flagIds: z.array(z.enum(SCOUT_FLAG_IDS)).max(8),
  /** Display text per flag (known scanner texts only), aligned with flagIds. */
  flags: z.array(z.string().max(80)).max(8),
  /** Reference values for move detection: they only change when a move is reported. */
  liquidityUsd: nullableUsd,
  volume24hUsd: nullableUsd,
  seenAt: z.string().max(40),
  /** First seen in the latest scan with no GT Score backing it, not yet confirmed by a second consecutive scan. Absent = confirmed. */
  pending: z.boolean().optional(),
});
export type ScoutPoolSnapshot = z.infer<typeof ScoutPoolSnapshotSchema>;

export const ScoutMemorySchema = z.object({
  version: z.literal(1),
  mode: z.enum(["new", "trending"]),
  updatedAt: z.string().max(40),
  /** Keys of the pools in the latest top six. */
  current: z.array(z.string().max(80)).max(12),
  pools: z.record(z.string().max(80), ScoutPoolSnapshotSchema),
});
export type ScoutMemory = z.infer<typeof ScoutMemorySchema>;

export function rowKey(row: Pick<PoolScanRow, "poolAddress" | "tokenMint" | "pair">): string {
  return (row.poolAddress ?? row.tokenMint ?? sanitizeUpstreamText(row.pair, 64)).slice(0, 80);
}

export interface ScoutMetricMove {
  before: number;
  after: number;
}

export interface ScoutFlagChange {
  row: PoolScanRow;
  /** Flag count; null = "Not checked". */
  before: number | null;
  after: number | null;
  /** Flag texts that newly fired (only when both scans were checked). */
  gained: string[];
  /** Flag texts that stopped firing (only when both scans were checked). */
  lost: string[];
}

export interface ScoutMetricChange {
  row: PoolScanRow;
  liquidity?: ScoutMetricMove;
  volume?: ScoutMetricMove;
}

export interface ScoutDiff {
  /** New pools: backed by their own GT Score, confirmed by a second consecutive scan, or the baseline's starting list. */
  newRows: PoolScanRow[];
  /** Pools first seen in this scan whose GT Score is below the floor or missing: reported only if the next scan lists them again. */
  unconfirmedRows: PoolScanRow[];
  flagChanges: ScoutFlagChange[];
  metricMoves: ScoutMetricChange[];
  /** Pools seen again with nothing to report. */
  unchanged: number;
  /** Pools that left the top six and came back within the window (not reported as new). */
  reentered: number;
}

function flagEntries(row: PoolScanRow): FlagEntry[] {
  return row.flags.map((flag) => ({ id: flagRuleId(flag), text: cleanFlag(flag) }));
}

/**
 * Flags the scanner computes without CoinGecko Token Info (computePoolRisk adds "Liquidity under
 * $10K" even when token info failed). Every other rule needs token info.
 */
const TOKEN_INFO_FREE_FLAGS: ReadonlySet<ScoutFlagId> = new Set<ScoutFlagId>(["low_liquidity"]);

type FlagEntry = { id: ScoutFlagId; text: string };

/**
 * Flag state to remember for a row. When token info is missing this scan ("Not checked") but an
 * earlier scan checked the pool, the earlier token-info flags are carried forward and only the
 * token-info-free flags follow the latest scan, so a failed upstream call is not a flag change.
 */
function carriedFlags(prev: ScoutPoolSnapshot | null, row: PoolScanRow): { checked: boolean; entries: FlagEntry[] } {
  const entries = flagEntries(row);
  if (row.riskTag !== "unchecked") return { checked: true, entries };
  if (!prev?.checked) return { checked: false, entries };
  const carried = prev.flagIds
    .map((id, i) => ({ id, text: prev.flags[i] ?? id }))
    .filter((f) => !TOKEN_INFO_FREE_FLAGS.has(f.id));
  return { checked: true, entries: [...carried, ...entries.filter((f) => TOKEN_INFO_FREE_FLAGS.has(f.id))] };
}

/** A first sighting needs a second scan when the row's own GT Score does not meet the floor. */
export function needsConfirmation(row: Pick<PoolScanRow, "gtScore">): boolean {
  const status = gtScoreStatus(row);
  return status === "below_floor" || status === "missing";
}

function hasOwn(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

/** The remembered snapshot of `key`, if it is in the latest top six or left within the window. */
function remembered(memory: ScoutMemory | null, key: string, now: number): ScoutPoolSnapshot | null {
  // Keys come from upstream strings (a pool name can be "__proto__"): own properties only.
  const snap = memory && hasOwn(memory.pools, key) ? memory.pools[key] : undefined;
  if (!snap || !memory) return null;
  if (memory.current.includes(key)) return snap;
  // An unconfirmed pool that the next scan did not list is forgotten, never a re-entry.
  if (snap.pending) return null;
  const seen = Date.parse(snap.seenAt);
  return Number.isFinite(seen) && now - seen <= SCOUT_REENTRY_WINDOW_MS ? snap : null;
}

/** A material move from the reference value, or undefined. Missing values never count as moves. */
export function materialMove(
  before: number | null,
  after: number | null,
  pct: number,
  minUsd: number,
): ScoutMetricMove | undefined {
  if (before === null || after === null) return undefined;
  const delta = Math.abs(after - before);
  if (delta < minUsd) return undefined;
  if (before > 0 && (delta / before) * 100 < pct) return undefined;
  return { before, after };
}

export function diffScan(previous: ScoutMemory | null, rows: readonly PoolScanRow[], now = Date.now()): ScoutDiff {
  const diff: ScoutDiff = { newRows: [], unconfirmedRows: [], flagChanges: [], metricMoves: [], unchanged: 0, reentered: 0 };
  const seen = new Set<string>();
  for (const row of rows) {
    const key = rowKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    const prev = remembered(previous, key, now);
    if (!prev) {
      // No baseline yet: this scan is the starting list. After it, a listing its own score does not back waits for a second scan.
      (previous && needsConfirmation(row) ? diff.unconfirmedRows : diff.newRows).push(row);
      continue;
    }
    if (prev.pending) {
      // Listed in two consecutive scans: now a confirmed new pool (nothing earlier to compare).
      diff.newRows.push(row);
      continue;
    }
    if (previous && !previous.current.includes(key)) diff.reentered += 1;

    // If either scan lacks token info ("Not checked"), only token-info-free flags are compared and
    // the count is not: a failed token-info call must not read as flags appearing or vanishing.
    const bothChecked = prev.checked && row.riskTag !== "unchecked";
    const nowState = carriedFlags(prev, row);
    const comparable = (id: ScoutFlagId) => bothChecked || TOKEN_INFO_FREE_FLAGS.has(id);
    const beforeIds = new Set(prev.flagIds.filter(comparable));
    const afterIds = new Set(nowState.entries.map((f) => f.id).filter(comparable));
    const gained = nowState.entries.filter((f) => comparable(f.id) && !beforeIds.has(f.id)).map((f) => f.text);
    const lost = prev.flagIds.flatMap((id, i) => (comparable(id) && !afterIds.has(id) ? [prev.flags[i] ?? id] : []));
    // Counts: real ones when both scans were checked; the carried ones when only this scan failed;
    // none (null → null) when the pool has never been checked.
    const before = prev.checked ? prev.flagIds.length : null;
    const after = prev.checked ? nowState.entries.length : null;
    const flagChanged = (bothChecked && before !== after) || gained.length > 0 || lost.length > 0;
    if (flagChanged) diff.flagChanges.push({ row, before, after, gained, lost });

    const liquidity = materialMove(prev.liquidityUsd, row.liquidityUsd, LIQUIDITY_MOVE_PCT, LIQUIDITY_MOVE_MIN_USD);
    const volume = materialMove(prev.volume24hUsd, row.volume24hUsd, VOLUME_MOVE_PCT, VOLUME_MOVE_MIN_USD);
    if (liquidity || volume) diff.metricMoves.push({ row, ...(liquidity ? { liquidity } : {}), ...(volume ? { volume } : {}) });

    if (!flagChanged && !liquidity && !volume) diff.unchanged += 1;
  }
  return diff;
}

export function hasChanges(diff: ScoutDiff): boolean {
  return diff.newRows.length > 0 || diff.flagChanges.length > 0 || diff.metricMoves.length > 0;
}

/**
 * The memory after `rows` were reported. Flag state follows the latest scan, except that a
 * "Not checked" scan keeps the previous token-info flags (see carriedFlags). Liquidity and
 * volume keep their reference value until a material move is reported, so slow drift adds up to
 * a reported move instead of being re-based away every cycle. Pools that left are kept until the
 * re-entry window passes.
 */
export function baselineFrom(
  rows: readonly PoolScanRow[],
  previous: ScoutMemory | null = null,
  now = Date.now(),
  mode: PoolScanMode = previous?.mode ?? "new",
): ScoutMemory {
  const seenAt = new Date(now).toISOString();
  const pools: Record<string, ScoutPoolSnapshot> = Object.create(null) as Record<string, ScoutPoolSnapshot>;
  const current: string[] = [];
  for (const row of rows) {
    const key = rowKey(row);
    if (current.includes(key)) continue;
    current.push(key);
    const prev = remembered(previous, key, now);
    const { checked, entries: flags } = carriedFlags(prev, row);
    const liquidityMoved = materialMove(prev?.liquidityUsd ?? null, row.liquidityUsd, LIQUIDITY_MOVE_PCT, LIQUIDITY_MOVE_MIN_USD);
    const volumeMoved = materialMove(prev?.volume24hUsd ?? null, row.volume24hUsd, VOLUME_MOVE_PCT, VOLUME_MOVE_MIN_USD);
    pools[key] = {
      poolAddress: row.poolAddress,
      tokenMint: row.tokenMint,
      pair: sanitizeUpstreamText(row.pair, 64),
      checked,
      flagIds: flags.map((f) => f.id).slice(0, 8),
      flags: flags.map((f) => f.text).slice(0, 8),
      liquidityUsd: prev && prev.liquidityUsd !== null && !liquidityMoved ? prev.liquidityUsd : row.liquidityUsd,
      volume24hUsd: prev && prev.volume24hUsd !== null && !volumeMoved ? prev.volume24hUsd : row.volume24hUsd,
      seenAt,
      // First listed after the baseline without a backing GT Score: unconfirmed until the next scan lists it again.
      ...(previous !== null && !prev && needsConfirmation(row) ? { pending: true } : {}),
    };
  }
  // Keep departed pools inside the re-entry window, newest first, up to the cap.
  const departed = Object.entries(previous?.pools ?? {})
    .filter(([key]) => !hasOwn(pools, key))
    .filter(([, snap]) => !snap.pending)
    .filter(([key]) => remembered(previous, key, now) !== null)
    .sort(([, a], [, b]) => Date.parse(b.seenAt) - Date.parse(a.seenAt))
    .slice(0, Math.max(0, MAX_REMEMBERED_POOLS - current.length));
  for (const [key, snap] of departed) pools[key] = snap;
  return { version: 1, mode, updatedAt: seenAt, current, pools };
}

function countLabel(count: number | null): string {
  return count === null ? "not checked" : String(count);
}

/** Factual change notes, e.g. ["flags 1 → 2", "gained: Liquidity under $10K", "liq $84.2K → $40.1K"]. */
export function changeNotes(flag?: Omit<ScoutFlagChange, "row">, metric?: Omit<ScoutMetricChange, "row">): string[] {
  const notes: string[] = [];
  if (flag) {
    if (flag.before !== flag.after) notes.push(`flags ${countLabel(flag.before)} → ${countLabel(flag.after)}`);
    if (flag.gained.length) notes.push(`gained: ${flag.gained.join("; ")}`);
    if (flag.lost.length) notes.push(`lost: ${flag.lost.join("; ")}`);
  }
  if (metric?.liquidity) notes.push(`liq ${formatCompactUsd(metric.liquidity.before)} → ${formatCompactUsd(metric.liquidity.after)}`);
  if (metric?.volume) notes.push(`24h vol ${formatCompactUsd(metric.volume.before)} → ${formatCompactUsd(metric.volume.after)}`);
  return notes;
}

/** Changed pools in scan order, each with its flag change and metric move (either may be absent). */
export function changedPools(diff: ScoutDiff): Array<{ row: PoolScanRow; flag?: ScoutFlagChange; metric?: ScoutMetricChange }> {
  const byKey = new Map<string, { row: PoolScanRow; flag?: ScoutFlagChange; metric?: ScoutMetricChange }>();
  for (const flag of diff.flagChanges) byKey.set(rowKey(flag.row), { row: flag.row, flag });
  for (const metric of diff.metricMoves) {
    const key = rowKey(metric.row);
    byKey.set(key, { ...(byKey.get(key) ?? { row: metric.row }), metric });
  }
  return [...byKey.values()];
}
