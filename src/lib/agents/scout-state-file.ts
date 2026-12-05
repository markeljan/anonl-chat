/**
 * Scout snapshot persisted between CLI runs, so `--once` diffs against the previous run.
 * The file holds pool snapshots only (schema-checked on read and write): never the session key.
 */

import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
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

function readStateFile(path: string): { file: ScoutStateFile | null; warning?: string } {
  let size: number;
  try {
    size = statSync(path).size;
  } catch {
    return { file: null }; // No file yet: first run.
  }
  if (size > MAX_SCOUT_STATE_BYTES) {
    return { file: null, warning: `scout state file ${path} is larger than ${MAX_SCOUT_STATE_BYTES} bytes; ignored (it will be replaced)` };
  }
  try {
    const parsed = ScoutStateFileSchema.safeParse(JSON.parse(readFileSync(path, "utf8")));
    if (parsed.success) return { file: parsed.data };
  } catch {
    // Fall through to the warning below.
  }
  return { file: null, warning: `scout state file ${path} is not a valid scout snapshot; ignored (it will be replaced)` };
}

export function loadScoutMemory(path: string, mode: PoolScanMode): { memory: ScoutMemory | null; warning?: string } {
  const { file, warning } = readStateFile(path);
  const memory = file?.memories[mode] ?? null;
  return { memory: memory && memory.mode === mode ? memory : null, ...(warning ? { warning } : {}) };
}

/** Write atomically (temp file + rename), keeping the other mode's snapshot. */
export function saveScoutMemory(path: string, memory: ScoutMemory, now = Date.now()): void {
  const checked = ScoutMemorySchema.parse(memory);
  const existing = readStateFile(path).file;
  const next: ScoutStateFile = {
    version: 1,
    savedAt: new Date(now).toISOString(),
    memories: { ...(existing?.memories ?? {}), [checked.mode]: checked },
  };
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, path);
}
