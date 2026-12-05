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
 */

import { z } from "zod";
import type { PoolScanMode, PoolScanRow } from "../ai/pool-scan-card";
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
  newRows: PoolScanRow[];
  flagChanges: ScoutFlagChange[];
  metricMoves: ScoutMetricChange[];
  /** Pools seen again with nothing to report. */
  unchanged: number;
  /** Pools that left the top six and came back within the window (not reported as new). */
  reentered: number;
}

function flagCount(row: PoolScanRow): number | null {
  return row.riskTag === "unchecked" ? null : row.flags.length;
}

function flagEntries(row: PoolScanRow): Array<{ id: ScoutFlagId; text: string }> {
  return row.flags.map((flag) => ({ id: flagRuleId(flag), text: cleanFlag(flag) }));
}

/** The remembered snapshot of `key`, if it is in the latest top six or left within the window. */
function remembered(memory: ScoutMemory | null, key: string, now: number): ScoutPoolSnapshot | null {
  const snap = memory?.pools[key];
  if (!snap || !memory) return null;
  if (memory.current.includes(key)) return snap;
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
  const diff: ScoutDiff = { newRows: [], flagChanges: [], metricMoves: [], unchanged: 0, reentered: 0 };
  const seen = new Set<string>();
  for (const row of rows) {
    const key = rowKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    const prev = remembered(previous, key, now);
    if (!prev) {
      diff.newRows.push(row);
      continue;
    }
    if (previous && !previous.current.includes(key)) diff.reentered += 1;

    const before = prev.checked ? prev.flagIds.length : null;
    const after = flagCount(row);
    let gained: string[] = [];
    let lost: string[] = [];
    if (prev.checked && after !== null) {
      const entries = flagEntries(row);
      const beforeIds = new Set(prev.flagIds);
      const afterIds = new Set(entries.map((f) => f.id));
      gained = entries.filter((f) => !beforeIds.has(f.id)).map((f) => f.text);
      lost = prev.flagIds.flatMap((id, i) => (afterIds.has(id) ? [] : [prev.flags[i] ?? id]));
    }
    const flagChanged = before !== after || gained.length > 0 || lost.length > 0;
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
 * The memory after `rows` were reported. Flag state always follows the latest scan. Liquidity and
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
  const pools: Record<string, ScoutPoolSnapshot> = {};
  const current: string[] = [];
  for (const row of rows) {
    const key = rowKey(row);
    if (current.includes(key)) continue;
    current.push(key);
    const prev = remembered(previous, key, now);
    const flags = flagEntries(row);
    const liquidityMoved = materialMove(prev?.liquidityUsd ?? null, row.liquidityUsd, LIQUIDITY_MOVE_PCT, LIQUIDITY_MOVE_MIN_USD);
    const volumeMoved = materialMove(prev?.volume24hUsd ?? null, row.volume24hUsd, VOLUME_MOVE_PCT, VOLUME_MOVE_MIN_USD);
    pools[key] = {
      poolAddress: row.poolAddress,
      tokenMint: row.tokenMint,
      pair: sanitizeUpstreamText(row.pair, 64),
      checked: row.riskTag !== "unchecked",
      flagIds: flags.map((f) => f.id).slice(0, 8),
      flags: flags.map((f) => f.text).slice(0, 8),
      liquidityUsd: prev && prev.liquidityUsd !== null && !liquidityMoved ? prev.liquidityUsd : row.liquidityUsd,
      volume24hUsd: prev && prev.volume24hUsd !== null && !volumeMoved ? prev.volume24hUsd : row.volume24hUsd,
      seenAt,
    };
  }
  // Keep departed pools inside the re-entry window, newest first, up to the cap.
  const departed = Object.entries(previous?.pools ?? {})
    .filter(([key]) => !(key in pools))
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
