import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PoolScanRow } from "../ai/pool-scan-card";
import {
  LIQUIDITY_MOVE_MIN_USD,
  LIQUIDITY_MOVE_PCT,
  MAX_REMEMBERED_POOLS,
  SCOUT_REENTRY_WINDOW_MS,
  VOLUME_MOVE_MIN_USD,
  VOLUME_MOVE_PCT,
  baselineFrom,
  changeNotes,
  diffScan,
  materialMove,
  type ScoutMemory,
} from "./scout-diff";
import { MAX_SCOUT_STATE_BYTES, loadScoutMemory, saveScoutMemory } from "./scout-state-file";
import { composeScoutPost, createScoutState, parseScoutArgs, runScoutCycle, type ScoutContext, type ScoutScan } from "./scout-agent";

const T0 = Date.parse("2026-12-05T12:00:00.000Z");
const MIN = 60_000;

function row(n: number, overrides: Partial<PoolScanRow> = {}): PoolScanRow {
  const id = String.fromCharCode(64 + n).repeat(36);
  return {
    pair: `T${n} / SOL`,
    dexName: "PumpSwap",
    poolAddress: `Pool${id}`.slice(0, 44),
    tokenSymbol: `T${n}`,
    tokenMint: `Mint${id}`.slice(0, 44),
    poolCreatedAt: "2026-12-05T09:00:00Z",
    liquidityUsd: 100_000,
    volume24hUsd: 200_000,
    mintAuthority: "revoked",
    freezeAuthority: "revoked",
    top10HoldersPct: 40,
    holdersCount: 900,
    riskTag: "no_flags",
    flags: [],
    swapSymbol: null,
    ...overrides,
  };
}

const memoryOf = (rows: PoolScanRow[], now = T0) => baselineFrom(rows, null, now, "new");

describe("scout diff: pool identity and flag sets", () => {
  it("reports pools not seen before as new and identical pools as unchanged", () => {
    const diff = diffScan(memoryOf([row(1)]), [row(1), row(2)], T0 + MIN);
    expect(diff.newRows.map((r) => r.pair)).toEqual(["T2 / SOL"]);
    expect(diff.unchanged).toBe(1);
    expect(diff.flagChanges).toEqual([]);
    expect(diff.metricMoves).toEqual([]);
  });

  it("reports a swapped flag even when the flag count stays the same", () => {
    const before = memoryOf([row(1, { riskTag: "caution", flags: ["Mint authority not reported revoked"] })]);
    const diff = diffScan(before, [row(1, { riskTag: "caution", flags: ["Liquidity under $10K"] })], T0 + MIN);
    expect(diff.flagChanges).toHaveLength(1);
    expect(diff.flagChanges[0]).toMatchObject({
      before: 1,
      after: 1,
      gained: ["Liquidity under $10K"],
      lost: ["Mint authority not reported revoked"],
    });
    expect(changeNotes(diff.flagChanges[0])).toEqual(["gained: Liquidity under $10K", "lost: Mint authority not reported revoked"]);
  });

  it("does not treat a new number inside the same flag as a change", () => {
    const before = memoryOf([row(1, { riskTag: "caution", flags: ["Top 10 holders own 98.2%", "17 holders (under 100)"] })]);
    const diff = diffScan(before, [row(1, { riskTag: "caution", flags: ["Top 10 holders own 97.1%", "19 holders (under 100)"] })], T0 + MIN);
    expect(diff.flagChanges).toEqual([]);
    expect(diff.unchanged).toBe(1);
  });

  it("reports Not checked → checked as a count change without inventing gained flags", () => {
    const before = memoryOf([row(1, { riskTag: "unchecked", flags: [] })]);
    const diff = diffScan(before, [row(1, { riskTag: "caution", flags: ["Top 10 holders own 98.2%"] })], T0 + MIN);
    expect(diff.flagChanges[0]).toMatchObject({ before: null, after: 1, gained: [], lost: [] });
    expect(changeNotes(diff.flagChanges[0])).toEqual(["flags not checked → 1"]);
  });

  it("counts a pool listed twice in one scan once", () => {
    const diff = diffScan(null, [row(1), row(1)], T0);
    expect(diff.newRows).toHaveLength(1);
  });
});

describe("scout diff: material metric moves", () => {
  it("needs both the percentage and the dollar floor", () => {
    expect(LIQUIDITY_MOVE_PCT).toBe(25);
    expect(materialMove(100_000, 124_000, LIQUIDITY_MOVE_PCT, LIQUIDITY_MOVE_MIN_USD)).toBeUndefined(); // 24%
    expect(materialMove(100_000, 125_000, LIQUIDITY_MOVE_PCT, LIQUIDITY_MOVE_MIN_USD)).toEqual({ before: 100_000, after: 125_000 });
    expect(materialMove(8_000, 4_000, LIQUIDITY_MOVE_PCT, LIQUIDITY_MOVE_MIN_USD)).toBeUndefined(); // 50% but $4K
    expect(materialMove(200_000, 290_000, VOLUME_MOVE_PCT, VOLUME_MOVE_MIN_USD)).toBeUndefined(); // 45%
    expect(materialMove(200_000, 300_000, VOLUME_MOVE_PCT, VOLUME_MOVE_MIN_USD)).toEqual({ before: 200_000, after: 300_000 });
    expect(materialMove(null, 300_000, VOLUME_MOVE_PCT, VOLUME_MOVE_MIN_USD)).toBeUndefined();
    expect(materialMove(300_000, null, VOLUME_MOVE_PCT, VOLUME_MOVE_MIN_USD)).toBeUndefined();
  });

  it("reports liquidity and volume moves with before and after", () => {
    const diff = diffScan(memoryOf([row(1)]), [row(1, { liquidityUsd: 40_000, volume24hUsd: 520_000 })], T0 + MIN);
    expect(diff.metricMoves).toEqual([
      { row: expect.anything(), liquidity: { before: 100_000, after: 40_000 }, volume: { before: 200_000, after: 520_000 } },
    ]);
    expect(changeNotes(undefined, diff.metricMoves[0])).toEqual(["liq $100.0K → $40.0K", "24h vol $200.0K → $520.0K"]);
    expect(diff.unchanged).toBe(0);
  });

  it("keeps the reference value until a move is reported, so slow drift adds up", () => {
    let memory: ScoutMemory = memoryOf([row(1)]);
    const reported: number[] = [];
    // +10% per scan: 110K (10%), 121K (21%), 133.1K (33% of the 100K reference → reported).
    for (const [i, liq] of [110_000, 121_000, 133_100].entries()) {
      const rows = [row(1, { liquidityUsd: liq })];
      const diff = diffScan(memory, rows, T0 + (i + 1) * MIN);
      if (diff.metricMoves.length) reported.push(liq);
      memory = baselineFrom(rows, memory, T0 + (i + 1) * MIN);
    }
    expect(reported).toEqual([133_100]);
    // After the report the reference moves to the reported value.
    expect(Object.values(memory.pools)[0]?.liquidityUsd).toBe(133_100);
  });
});

describe("scout diff: re-entry window", () => {
  it(`does not re-report a pool that left and came back within ${SCOUT_REENTRY_WINDOW_MS / 3_600_000} h`, () => {
    expect(SCOUT_REENTRY_WINDOW_MS).toBe(2 * 60 * 60 * 1000);
    let memory = memoryOf([row(1), row(2)]);
    // Scan 2: pool 2 drops out of the top six.
    memory = baselineFrom([row(1)], memory, T0 + 30 * MIN);
    expect(memory.current).toHaveLength(1);
    // Scan 3: pool 2 is back, unchanged, 90 minutes after it was last seen.
    const back = diffScan(memory, [row(1), row(2)], T0 + 90 * MIN);
    expect(back.newRows).toEqual([]);
    expect(back.reentered).toBe(1);
    expect(back.unchanged).toBe(2);
  });

  it("compares a returning pool with its last snapshot, so changes while away still show", () => {
    let memory = memoryOf([row(1), row(2)]);
    memory = baselineFrom([row(1)], memory, T0 + 10 * MIN);
    const back = diffScan(memory, [row(1), row(2, { riskTag: "caution", flags: ["Liquidity under $10K"], liquidityUsd: 9_000 })], T0 + 20 * MIN);
    expect(back.newRows).toEqual([]);
    expect(back.flagChanges[0]).toMatchObject({ before: 0, after: 1, gained: ["Liquidity under $10K"] });
    expect(back.metricMoves[0]?.liquidity).toEqual({ before: 100_000, after: 9_000 });
  });

  it("reports the pool as new again once the window has passed (boundary included)", () => {
    let memory = memoryOf([row(1), row(2)]);
    memory = baselineFrom([row(1)], memory, T0 + MIN);
    expect(diffScan(memory, [row(2)], T0 + SCOUT_REENTRY_WINDOW_MS).newRows).toEqual([]);
    expect(diffScan(memory, [row(2)], T0 + SCOUT_REENTRY_WINDOW_MS + 1).newRows).toHaveLength(1);
    // Pruned from memory after the window, too.
    const later = baselineFrom([row(1)], memory, T0 + SCOUT_REENTRY_WINDOW_MS + 1);
    expect(Object.keys(later.pools)).toHaveLength(1);
  });

  it("remembers at most MAX_REMEMBERED_POOLS pools", () => {
    let memory: ScoutMemory | null = null;
    for (let i = 0; i < 20; i += 1) {
      const rows = Array.from({ length: 6 }, (_, j) => row(1, { poolAddress: `P${String(i * 6 + j).padStart(40, "0")}` }));
      memory = baselineFrom(rows, memory, T0 + i * MIN);
    }
    expect(Object.keys(memory?.pools ?? {})).toHaveLength(MAX_REMEMBERED_POOLS);
    expect(memory?.current).toHaveLength(6);
  });
});

describe("scout post with the richer diff", () => {
  it("lists flag gains and metric moves on the changed pool's line", () => {
    const scan: ScoutScan = {
      mode: "new",
      dataFreshness: "live",
      asOf: new Date(T0 + MIN).toISOString(),
      rows: [row(1, { riskTag: "caution", flags: ["Liquidity under $10K"], liquidityUsd: 9_000 })],
    };
    const diff = diffScan(memoryOf([row(1)]), scan.rows, T0 + MIN);
    const { post, reason } = composeScoutPost(scan, diff, false);
    expect(reason).toBe("changes");
    expect(post).toContain("1 flag change, 1 liquidity/volume move");
    expect(post).toContain("(flags 0 → 1) · gained: Liquidity under $10K · liq $100.0K → $9.0K");
    expect(post).not.toMatch(/\b(safe|buy|sell|watch|avoid)\b/i);
  });

  it("posts a metric move on its own", () => {
    const scan: ScoutScan = { mode: "new", dataFreshness: "live", asOf: new Date(T0).toISOString(), rows: [row(1, { volume24hUsd: 900_000 })] };
    const { post } = composeScoutPost(scan, diffScan(memoryOf([row(1)]), scan.rows, T0 + MIN), false);
    expect(post).toContain("1 liquidity/volume move");
    expect(post).toContain("· 24h vol $200.0K → $900.0K");
  });
});

describe("persisted scout state", () => {
  const dirs: string[] = [];
  const tmp = () => {
    const dir = mkdtempSync(join(tmpdir(), "anonl-scout-"));
    dirs.push(dir);
    return join(dir, "nested", "state.json");
  };
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("round-trips a snapshot and keeps the other mode's snapshot", () => {
    const path = tmp();
    const fresh = memoryOf([row(1), row(2, { riskTag: "caution", flags: ["Liquidity under $10K"] })]);
    saveScoutMemory(path, fresh, T0);
    saveScoutMemory(path, baselineFrom([row(3)], null, T0, "trending"), T0);
    expect(loadScoutMemory(path, "new")).toEqual({ memory: fresh });
    expect(loadScoutMemory(path, "trending").memory?.current).toHaveLength(1);
    // The reloaded snapshot diffs exactly like the in-memory one.
    expect(diffScan(loadScoutMemory(path, "new").memory, [row(1), row(2, { riskTag: "caution", flags: ["Liquidity under $10K"] })], T0 + MIN).unchanged).toBe(2);
  });

  it("starts empty without a file and ignores a corrupt or oversized one with a warning", () => {
    const path = tmp();
    expect(loadScoutMemory(path, "new")).toEqual({ memory: null });
    saveScoutMemory(path, memoryOf([row(1)]), T0);
    writeFileSync(path, "{ not json");
    expect(loadScoutMemory(path, "new").memory).toBeNull();
    expect(loadScoutMemory(path, "new").warning).toContain("not a valid scout snapshot");
    writeFileSync(path, JSON.stringify({ version: 1, savedAt: "x", memories: { new: { version: 2 } } }));
    expect(loadScoutMemory(path, "new").warning).toContain("not a valid scout snapshot");
    writeFileSync(path, "x".repeat(MAX_SCOUT_STATE_BYTES + 1));
    expect(loadScoutMemory(path, "new").warning).toContain("larger than");
    // A save replaces the bad file.
    saveScoutMemory(path, memoryOf([row(1)]), T0);
    expect(loadScoutMemory(path, "new").memory?.current).toHaveLength(1);
  });

  it("stores pool snapshots only, never a session key", () => {
    const path = tmp();
    const smuggled = { ...memoryOf([row(1)]), sessionKey: "anonl_sk_supersecretvalue1234567890abcdef" } as ScoutMemory;
    saveScoutMemory(path, smuggled, T0);
    expect(readFileSync(path, "utf8")).not.toContain("anonl_sk_");
  });

  it("lets --once diff against the previous run's snapshot", async () => {
    const path = tmp();
    const scan = (rows: PoolScanRow[]) =>
      Response.json({ jsonrpc: "2.0", id: 2, result: { structuredContent: { mode: "new", dataFreshness: "live", asOf: new Date(T0).toISOString(), rows } } });
    const run = async (rows: PoolScanRow[], now: number) => {
      const ctx: ScoutContext = {
        base: "http://localhost:3000",
        mode: "new",
        post: false,
        fetch: async (input, init = {}) =>
          (init.method ?? "GET") === "GET" ? Response.json({ tools: ["anonl_scan_pools"] }) : scan(rows),
        sleep: async () => {},
        log: () => {},
        now: () => now,
        saveBaseline: (memory) => saveScoutMemory(path, memory, now),
      };
      const state = createScoutState();
      state.baseline = loadScoutMemory(path, "new").memory;
      return runScoutCycle(ctx, state);
    };
    const first = await run([row(1), row(2)], T0);
    expect(first.reason).toBe("first_cycle");
    // A separate process later: nothing changed, so nothing to post.
    const second = await run([row(1), row(2)], T0 + 15 * MIN);
    expect(second.reason).toBe("no_changes");
    // Then a flag fires on pool 2.
    const third = await run([row(1), row(2, { riskTag: "caution", flags: ["Freeze authority not reported revoked"] })], T0 + 30 * MIN);
    expect(third.reason).toBe("changes");
    expect(third.post).toContain("gained: Freeze authority not reported revoked");
    expect(third.diff).toMatchObject({ new: 0, flagChanges: 1, unchanged: 1 });
  });

  it("uses the state file for --once by default and memory for the loop", () => {
    expect(parseScoutArgs(["--once"]).statePath).toBe(".scout-state.json");
    expect(parseScoutArgs([]).statePath).toBeNull();
    expect(parseScoutArgs(["--once", "--no-state"]).statePath).toBeNull();
    expect(parseScoutArgs(["--state", "tmp/s.json"]).statePath).toBe("tmp/s.json");
    expect(parseScoutArgs(["--once", "--state=tmp/s.json"]).statePath).toBe("tmp/s.json");
    expect(() => parseScoutArgs(["--state"])).toThrow("--state requires a value");
    expect(() => parseScoutArgs(["--no-state=1"])).toThrow();
  });
});
