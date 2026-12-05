import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

  it("checked → Not checked (token info failed) is not a flag change, and the flags carry forward", () => {
    const flagged = row(1, { riskTag: "high_risk", flags: ["Mint authority not reported revoked", "Top 10 holders own 98.2%"] });
    const before = memoryOf([flagged]);
    const failed = row(1, { riskTag: "unchecked", flags: [] });
    const diff = diffScan(before, [failed], T0 + MIN);
    expect(diff.flagChanges).toEqual([]);
    expect(diff.unchanged).toBe(1);
    // The remembered state keeps the checked flags, so recovery is not a change either.
    const carried = baselineFrom([failed], before, T0 + MIN);
    expect(Object.values(carried.pools)[0]).toMatchObject({ checked: true, flagIds: ["mint_authority", "top10_concentration"] });
    const recovered = diffScan(carried, [flagged], T0 + 2 * MIN);
    expect(recovered.flagChanges).toEqual([]);
    expect(recovered.unchanged).toBe(1);
  });

  it("Not checked → checked (first token info) is not a flag change", () => {
    const before = memoryOf([row(1, { riskTag: "unchecked", flags: [] })]);
    const diff = diffScan(before, [row(1, { riskTag: "caution", flags: ["Top 10 holders own 98.2%"] })], T0 + MIN);
    expect(diff.flagChanges).toEqual([]);
    expect(diff.unchanged).toBe(1);
  });

  it("a flapping token-info call logs nothing, while a real flag change after it is still reported", () => {
    const flagged = row(1, { riskTag: "caution", flags: ["Top 10 holders own 98.2%"] });
    let memory = memoryOf([flagged]);
    const reported: string[][] = [];
    const scans = [
      row(1, { riskTag: "unchecked", flags: [] }),
      flagged,
      row(1, { riskTag: "unchecked", flags: [] }),
      row(1, { riskTag: "high_risk", flags: ["Top 10 holders own 98.2%", "Freeze authority not reported revoked"] }),
    ];
    for (const [i, scan] of scans.entries()) {
      const diff = diffScan(memory, [scan], T0 + (i + 1) * MIN);
      for (const change of diff.flagChanges) reported.push(changeNotes(change));
      memory = baselineFrom([scan], memory, T0 + (i + 1) * MIN);
    }
    expect(reported).toEqual([["flags 1 → 2", "gained: Freeze authority not reported revoked"]]);
  });

  it("still reports the token-info-free liquidity flag while token info is missing, in both directions", () => {
    const checked = row(1, { riskTag: "caution", flags: ["Top 10 holders own 98.2%"] });
    const before = memoryOf([checked]);
    // Token info failed and liquidity fell under $10K in the same scan.
    const failedLow = row(1, { riskTag: "unchecked", flags: ["Liquidity under $10K"], liquidityUsd: 9_000 });
    const diff = diffScan(before, [failedLow], T0 + MIN);
    expect(diff.flagChanges).toHaveLength(1);
    expect(diff.flagChanges[0]).toMatchObject({ before: 1, after: 2, gained: ["Liquidity under $10K"], lost: [] });
    expect(changeNotes(diff.flagChanges[0])).toEqual(["flags 1 → 2", "gained: Liquidity under $10K"]);
    const carried = baselineFrom([failedLow], before, T0 + MIN);
    expect(Object.values(carried.pools)[0]?.flagIds).toEqual(["top10_concentration", "low_liquidity"]);
    // Still no token info, liquidity recovered: the liquidity flag is lost.
    const back = diffScan(carried, [row(1, { riskTag: "unchecked", flags: [], liquidityUsd: 9_500 })], T0 + 2 * MIN);
    expect(back.flagChanges[0]).toMatchObject({ before: 2, after: 1, gained: [], lost: ["Liquidity under $10K"] });
    // A never-checked pool gaining it has no count to report.
    const never = diffScan(memoryOf([row(2, { riskTag: "unchecked", flags: [] })]), [row(2, { riskTag: "unchecked", flags: ["Liquidity under $10K"] })], T0 + MIN);
    expect(never.flagChanges[0]).toMatchObject({ before: null, after: null, gained: ["Liquidity under $10K"] });
    expect(changeNotes(never.flagChanges[0])).toEqual(["gained: Liquidity under $10K"]);
  });

  it("keys pools in a prototype-free record, so names like constructor or __proto__ are just names", () => {
    const odd = (pair: string) => row(1, { pair, poolAddress: null, tokenMint: null });
    const first = diffScan(null, [odd("constructor"), odd("__proto__"), odd("toString")], T0);
    expect(first.newRows).toHaveLength(3);
    const memory = baselineFrom([odd("constructor"), odd("__proto__"), odd("toString")], null, T0);
    expect(Object.getPrototypeOf(memory.pools)).toBeNull();
    expect(Object.keys(memory.pools).sort()).toEqual(["__proto__", "constructor", "toString"]);
    const again = diffScan(memory, [odd("constructor"), odd("hasOwnProperty")], T0 + MIN);
    expect(again.newRows.map((r) => r.pair)).toEqual(["hasOwnProperty"]);
    expect(again.unchanged).toBe(1);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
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

  it("starts empty without a file and refuses, without touching it, a file that is not scout state", () => {
    const path = tmp();
    expect(loadScoutMemory(path, "new")).toEqual({ memory: null });
    mkdirSync(join(path, ".."), { recursive: true });
    const cases: Array<[string, string]> = [
      ["{ not json", "is not a scout state file"],
      [JSON.stringify({ version: 1, savedAt: "x", memories: { new: { version: 2 } } }), "is not a scout state file"],
      [JSON.stringify({ name: "anonl-chat", scripts: { build: "next build" } }, null, 2), "is not a scout state file"],
      ["x".repeat(MAX_SCOUT_STATE_BYTES + 1), "larger than"],
    ];
    for (const [content, reason] of cases) {
      writeFileSync(path, content);
      const loaded = loadScoutMemory(path, "new");
      expect(loaded.memory).toBeNull();
      expect(loaded.refused).toContain(reason);
      expect(() => saveScoutMemory(path, memoryOf([row(1)]), T0)).toThrow("will not overwrite");
      expect(readFileSync(path, "utf8")).toBe(content);
    }
    // A directory is refused too.
    expect(loadScoutMemory(join(path, ".."), "new").refused).toContain("not a file");
  });

  it("cleans up the temp file when the rename fails, and git-ignores temp files", () => {
    const path = tmp();
    const failingRename = () => {
      throw new Error("EXDEV: cross-device link not permitted");
    };
    expect(() => saveScoutMemory(path, memoryOf([row(1)]), T0, failingRename)).toThrow("EXDEV");
    expect(readdirSync(join(path, ".."))).toEqual([]);
    // Same after a good save: a failed rename leaves the previous file and no temp file.
    saveScoutMemory(path, memoryOf([row(1)]), T0);
    const saved = readFileSync(path, "utf8");
    expect(() => saveScoutMemory(path, memoryOf([row(2)]), T0 + MIN, failingRename)).toThrow("EXDEV");
    expect(readdirSync(join(path, ".."))).toEqual(["state.json"]);
    expect(readFileSync(path, "utf8")).toBe(saved);
    const gitignore = readFileSync(".gitignore", "utf8");
    expect(gitignore).toContain("/.scout-state*.json\n");
    expect(gitignore).toContain("/.scout-state*.json.*.tmp");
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
    const posts: string[] = [];
    const run = async (rows: PoolScanRow[], now: number, post = true) => {
      const ctx: ScoutContext = {
        base: "http://localhost:3000",
        mode: "new",
        post,
        fetch: async (input, init = {}) => {
          const path = new URL(String(input)).pathname;
          if ((init.method ?? "GET") === "GET") return Response.json({ tools: ["anonl_scan_pools"] });
          if (path === "/api/board/post") {
            posts.push(JSON.parse(String(init.body)).text);
            return Response.json({ post: { id: `post_${posts.length}` } }, { status: 201 });
          }
          return scan(rows);
        },
        sleep: async () => {},
        log: () => {},
        now: () => now,
        saveBaseline: (memory) => saveScoutMemory(path, memory, now),
      };
      const state = createScoutState({ ANONL_SCOUT_SESSION_KEY: "anonl_sk_testonlyvalue1234567890" });
      state.baseline = loadScoutMemory(path, "new").memory;
      return runScoutCycle(ctx, state);
    };
    const first = await run([row(1), row(2)], T0);
    expect(first.reason).toBe("first_cycle");
    expect(first.posted?.id).toBe("post_1");
    // A separate process later: nothing changed, so nothing to post.
    const second = await run([row(1), row(2)], T0 + 15 * MIN);
    expect(second.reason).toBe("no_changes");
    // Then a flag fires on pool 2.
    const third = await run([row(1), row(2, { riskTag: "caution", flags: ["Freeze authority not reported revoked"] })], T0 + 30 * MIN);
    expect(third.reason).toBe("changes");
    expect(third.post).toContain("gained: Freeze authority not reported revoked");
    expect(third.diff).toMatchObject({ new: 0, flagChanges: 1, unchanged: 1 });
    expect(posts).toHaveLength(2);
    expect(readFileSync(path, "utf8")).not.toContain("anonl_sk_");
  });

  it("a dry-run --once preview never advances the saved state, so the posting run still posts", async () => {
    const path = tmp();
    const scan = (rows: PoolScanRow[]) =>
      Response.json({ jsonrpc: "2.0", id: 2, result: { structuredContent: { mode: "new", dataFreshness: "live", asOf: new Date(T0).toISOString(), rows } } });
    const saves: number[] = [];
    const run = async (rows: PoolScanRow[], now: number, post: boolean) => {
      const ctx: ScoutContext = {
        base: "http://localhost:3000",
        mode: "new",
        post,
        fetch: async (input, init = {}) => {
          const p = new URL(String(input)).pathname;
          if ((init.method ?? "GET") === "GET") return Response.json({ tools: ["anonl_scan_pools"] });
          if (p === "/api/board/post") return Response.json({ post: { id: "post_live" } }, { status: 201 });
          return scan(rows);
        },
        sleep: async () => {},
        log: () => {},
        now: () => now,
        saveBaseline: (memory) => {
          saves.push(now);
          saveScoutMemory(path, memory, now);
        },
      };
      const state = createScoutState({ ANONL_SCOUT_SESSION_KEY: "anonl_sk_testonlyvalue1234567890" });
      state.baseline = loadScoutMemory(path, "new").memory;
      return runScoutCycle(ctx, state);
    };
    await run([row(1)], T0, true); // posted baseline
    const changed = [row(1), row(2)];
    const preview = await run(changed, T0 + MIN, false);
    expect(preview.post).toContain("T2 / SOL");
    expect(preview.posted).toBeUndefined();
    expect(saves).toEqual([T0]);
    // The posting run right after the preview still sees pool 2 as new and posts it.
    const posting = await run(changed, T0 + 2 * MIN, true);
    expect(posting.reason).toBe("changes");
    expect(posting.post).toContain("T2 / SOL");
    expect(posting.posted?.id).toBe("post_live");
    expect(saves).toEqual([T0, T0 + 2 * MIN]);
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
