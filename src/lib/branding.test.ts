import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The product is AnOnL.fun. `src/contracts/**` is frozen and exempt. */
const ROOT = join(import.meta.dir, "..");
const SKIP_DIRS = new Set(["contracts", "node_modules"]);
const STALE = [/anonl\.chat/i, />\s*\.chat\s*</];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : sourceFiles(join(dir, entry.name));
    if (!/\.(ts|tsx|css|md|txt|json)$/.test(entry.name)) return [];
    if (/\.test\.tsx?$/.test(entry.name)) return [];
    return [join(dir, entry.name)];
  });
}

describe("branding", () => {
  test("no source file still shows the old .chat name or wordmark", () => {
    const offenders = sourceFiles(ROOT).filter((file) => {
      const text = readFileSync(file, "utf8");
      return STALE.some((pattern) => pattern.test(text));
    });
    expect(offenders).toEqual([]);
  });
});
