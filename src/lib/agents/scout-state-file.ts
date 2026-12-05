/**
 * Scout snapshot persisted between CLI runs, so `--once` diffs against the previous run.
 * The file holds pool snapshots only (schema-checked on read and write): never the session key.
 */

import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import type { PoolScanMode } from "../ai/pool-scan-card";
import { ScoutMemorySchema, type ScoutMemory } from "./scout-diff";

/** Default path, relative to the working directory. Git-ignored. */
export const DEFAULT_SCOUT_STATE_PATH = ".scout-state.json";
/** A state file larger than this is refused rather than parsed. */
export const MAX_SCOUT_STATE_BYTES = 512 * 1024;

const ScoutStateFileSchema = z.object({
  version: z.literal(1),
  savedAt: z.string().max(40),
  memories: z.object({ new: ScoutMemorySchema.optional(), trending: ScoutMemorySchema.optional() }),
});
type ScoutStateFile = z.infer<typeof ScoutStateFileSchema>;

/**
 * `refused` is set when a file exists at `path` but is not a scout state file (or is too large).
 * Such a file is never overwritten: `--state package.json` must not destroy package.json.
 */
function readStateFile(path: string): { file: ScoutStateFile | null; refused?: string } {
  let size: number;
  try {
    const stat = statSync(path);
    if (!stat.isFile()) return { file: null, refused: `${path} exists and is not a file` };
    size = stat.size;
  } catch {
    return { file: null }; // No file yet: first run.
  }
  if (size > MAX_SCOUT_STATE_BYTES) {
    return { file: null, refused: `${path} is larger than ${MAX_SCOUT_STATE_BYTES} bytes, so it is not a scout state file` };
  }
  try {
    const parsed = ScoutStateFileSchema.safeParse(JSON.parse(readFileSync(path, "utf8")));
    if (parsed.success) return { file: parsed.data };
  } catch {
    // Fall through to the refusal below.
  }
  return { file: null, refused: `${path} exists but is not a scout state file` };
}

export const SCOUT_STATE_REFUSED_HINT = "The scout will not overwrite it: pass --state with another path, or --no-state.";

export function loadScoutMemory(path: string, mode: PoolScanMode): { memory: ScoutMemory | null; refused?: string } {
  const { file, refused } = readStateFile(path);
  const memory = file?.memories[mode] ?? null;
  return { memory: memory && memory.mode === mode ? memory : null, ...(refused ? { refused } : {}) };
}

/**
 * Write atomically (temp file + rename), keeping the other mode's snapshot. Throws, leaving the
 * file untouched, when `path` holds something that is not a scout state file.
 */
export function saveScoutMemory(
  path: string,
  memory: ScoutMemory,
  now = Date.now(),
  /** Tests only: stands in for fs.renameSync. */
  rename: (from: string, to: string) => void = renameSync,
): void {
  const checked = ScoutMemorySchema.parse(memory);
  const { file: existing, refused } = readStateFile(path);
  if (refused) throw new Error(`${refused}. ${SCOUT_STATE_REFUSED_HINT}`);
  const next: ScoutStateFile = {
    version: 1,
    savedAt: new Date(now).toISOString(),
    memories: { ...(existing?.memories ?? {}), [checked.mode]: checked },
  };
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
    rename(tmp, path);
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch {
      // Already gone.
    }
    throw err;
  }
}
