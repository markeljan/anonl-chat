/**
 * Scout feed store against a REAL Postgres, through the `pg` driver. Runs only when
 * TEST_DATABASE_URL points at a loopback database (a throwaway cluster: `bun run test:pg` makes
 * one); skipped otherwise, so `bun test` and CI are unchanged. Every test drops and recreates
 * `anonl_scout_feed` in that database.
 *
 * Production uses the Neon serverless HTTP driver; this file proves the SQL, the table bootstrap
 * and the compare-and-set semantics on Postgres itself, including across separate processes.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { isLoopbackPostgresUrl } from "../../../scripts/pg/loopback";
import { createPgSqlClient } from "../../../scripts/pg/sql-client";
import { fakeCoinGecko, fakePool, type FakePool } from "../../../scripts/pg/fake-coingecko";

mock.module("server-only", () => ({}));

const TEST_URL = process.env.TEST_DATABASE_URL;
const ENABLED = isLoopbackPostgresUrl(TEST_URL);
const T0 = Date.parse("2026-12-05T12:00:00.000Z");
const ROUND_MS = 60_001; // Past the 60s Scout log cache.

interface TickResult {
  storageBackend: string;
  status: string;
  added: number;
  scansCompared: number;
  watchingSince: string | null;
  lastScanAt: string | null;
  events: string[];
}

/** Run `count` worker processes that start together at a shared barrier; returns their JSON lines. */
async function runWorkers<T>(count: number, env: Record<string, string>): Promise<T[]> {
  const startAt = Date.now() + 1_500; // Leaves time for every process to boot before the barrier.
  const procs = Array.from({ length: count }, () =>
    Bun.spawn(["bun", "--no-env-file", "--preload", "./scripts/pg/server-only-shim.ts", "scripts/pg/scout-worker.ts"], {
      cwd: process.cwd(),
      // Only what the worker needs: never the parent's env (which may hold other database URLs).
      env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", TEST_DATABASE_URL: TEST_URL ?? "", WORKER_START_AT: String(startAt), ...env },
      stdout: "pipe",
      stderr: "pipe",
    }),
  );
  return Promise.all(
    procs.map(async (proc) => {
      const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      if (code !== 0) throw new Error(`worker exited ${code}: ${err.slice(0, 500)}`);
      const line = out.trim().split("\n").pop() ?? "";
      return JSON.parse(line) as T;
    }),
  );
}

const tick = (count: number, asOf: number, pools: FakePool[], delayMs = 400) =>
  runWorkers<TickResult>(count, { WORKER_ACTION: "tick", WORKER_AS_OF: String(asOf), WORKER_POOLS: JSON.stringify(pools), WORKER_DELAY_MS: String(delayMs) });

describe.skipIf(!ENABLED)("scout feed store on a real Postgres (pg driver)", () => {
  const admin = ENABLED ? createPgSqlClient(TEST_URL as string) : null;
  let neonModule: typeof import("@/lib/db/neon");
  let store: typeof import("./scout-feed-store");
  let props: typeof import("./scout-log-props");
  let cache: typeof import("@/lib/coingecko/cache");
  let inProcess: ReturnType<typeof createPgSqlClient> | null = null;

  const row = async () =>
    (await admin!.sql`SELECT version, feed, last_scan_at FROM anonl_scout_feed WHERE mode = ${"new"}`)[0] as
      | { version: number; feed: { scansCompared: number; events: Array<{ kind: string; mint: string; at: string }>; watchingSince: string; lastScanAt: string }; last_scan_at: Date | null }
      | undefined;
  const tableExists = async () =>
    ((await admin!.sql`SELECT to_regclass('public.anonl_scout_feed') IS NOT NULL AS present`)[0] as { present: boolean }).present;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL; // The store reads DATABASE_URL; here it is the throwaway one.
    neonModule = await import("@/lib/db/neon");
    store = await import("./scout-feed-store");
    props = await import("./scout-log-props");
    cache = await import("@/lib/coingecko/cache");
    inProcess = createPgSqlClient(TEST_URL as string);
    neonModule.setSqlClientFactoryForTests(() => inProcess!.sql);
  });

  beforeEach(async () => {
    await admin!.sql`DROP TABLE IF EXISTS anonl_scout_feed`;
    neonModule.setSqlClientFactoryForTests(() => inProcess!.sql); // Clears the bootstrap memo.
    props.resetScoutFeeds();
    cache.getCoinGeckoCache().invalidate();
  });

  afterAll(async () => {
    neonModule?.setSqlClientFactoryForTests(null);
    delete process.env.DATABASE_URL;
    if (admin) await admin.sql`DROP TABLE IF EXISTS anonl_scout_feed`;
    await inProcess?.end();
    await admin?.end();
  });

  it("bootstraps the table on an empty database and reads an empty feed", async () => {
    expect(await tableExists()).toBe(false);
    const read = await store.readScoutFeed("new");
    expect(read).toMatchObject({ backend: "postgres", version: null });
    expect(read.feed.scansCompared).toBe(0);
    expect(await tableExists()).toBe(true);
    const columns = (await admin!.sql`
      SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'anonl_scout_feed' ORDER BY ordinal_position
    `).map((c) => `${c.column_name}:${c.data_type}`);
    expect(columns).toEqual(["mode:text", "version:integer", "feed:jsonb", "last_scan_at:timestamp with time zone", "updated_at:timestamp with time zone"]);
    // The bootstrap is idempotent.
    neonModule.setSqlClientFactoryForTests(() => inProcess!.sql);
    expect((await store.readScoutFeed("trending")).backend).toBe("postgres");
  });

  it("separate cold processes racing CREATE TABLE IF NOT EXISTS all end up on postgres", async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      await admin!.sql`DROP TABLE IF EXISTS anonl_scout_feed`;
      const reads = await runWorkers<{ backend: string; version: number | null }>(4, { WORKER_ACTION: "read" });
      expect(reads.map((r) => r.backend)).toEqual(["postgres", "postgres", "postgres", "postgres"]);
      expect(await tableExists()).toBe(true);
    }
  }, 60_000);

  it("baseline then compare, stored in Postgres (in process)", async () => {
    let pools = [fakePool(1), fakePool(2)];
    let now = T0;
    const client = fakeCoinGecko(() => pools);
    const first = await props.fetchScoutLog({ client, now: () => now });
    expect(first).toMatchObject({ storageBackend: "postgres", added: 0 });
    expect(first.props.status).toBe("baseline");
    expect((await row())?.version).toBe(1);
    expect((await row())?.last_scan_at?.toISOString()).toBe(new Date(T0).toISOString());

    pools = [fakePool(1), fakePool(2), fakePool(3)];
    now += ROUND_MS;
    cache.getCoinGeckoCache().invalidate();
    const second = await props.fetchScoutLog({ client, now: () => now });
    expect(second.props.status).toBe("changes");
    expect(second.added).toBe(1);
    expect(second.props.events.map((e) => e.kind)).toEqual(["new_pool"]);
    const stored = await row();
    expect(stored?.version).toBe(2);
    expect(stored?.feed.scansCompared).toBe(2);
    expect(stored?.feed.events).toHaveLength(1);
    expect(stored?.feed.watchingSince).toBe(new Date(T0).toISOString());
  });

  it("compare-and-set under concurrent processes: one winner per round, no skipped count, no lost or duplicated finding", async () => {
    const WORKERS = 3;
    const ROUNDS = 5;
    const winners: string[] = [];
    let lostOrSkipped = 0;
    // Round r scans [P1, P(r+2)]: every round after the baseline brings exactly one new pool.
    for (let r = 0; r <= ROUNDS; r++) {
      const asOf = T0 + r * ROUND_MS;
      const results = await tick(WORKERS, asOf, [fakePool(1), fakePool(r + 2)]);
      expect(results.every((x) => x.storageBackend === "postgres")).toBe(true);
      const compared = results.filter((x) => x.status !== "from_store");
      expect(compared).toHaveLength(1); // Exactly one process advanced the feed this round.
      winners.push(compared[0]!.status);
      lostOrSkipped += results.length - compared.length;
      // Every process, winner or not, serves the same stored state.
      expect(new Set(results.map((x) => x.scansCompared))).toEqual(new Set([r + 1]));
      expect(new Set(results.map((x) => JSON.stringify(x.events))).size).toBe(1);
      expect(new Set(results.map((x) => x.watchingSince))).toEqual(new Set([new Date(T0).toISOString()]));
      const stored = await row();
      expect(stored?.version).toBe(r + 1);
      expect(stored?.feed.scansCompared).toBe(r + 1);
      expect(stored?.feed.lastScanAt).toBe(new Date(asOf).toISOString());
      expect(stored?.feed.events).toHaveLength(r);
    }
    expect(winners).toEqual(["baseline", "changes", "changes", "changes", "changes", "changes"]);
    expect(lostOrSkipped).toBe((WORKERS - 1) * (ROUNDS + 1));
    const events = (await row())!.feed.events;
    expect(events.every((e) => e.kind === "new_pool")).toBe(true);
    // One finding per new pool, newest first, none twice.
    const mints = events.map((e) => e.mint);
    expect(new Set(mints).size).toBe(ROUNDS);
    expect(events.map((e) => e.at)).toEqual(
      Array.from({ length: ROUNDS }, (_, i) => new Date(T0 + (ROUNDS - i) * ROUND_MS).toISOString()),
    );
  }, 120_000);

  it("a replayed or older scan is served from the store and writes nothing", async () => {
    const asOf = T0 + ROUND_MS;
    await tick(1, T0, [fakePool(1)], 0);
    await tick(1, asOf, [fakePool(1), fakePool(2)], 0);
    const before = await row();
    expect(before?.version).toBe(2);

    const [replayed] = await tick(1, asOf, [fakePool(1), fakePool(2), fakePool(3)], 0);
    expect(replayed).toMatchObject({ storageBackend: "postgres", status: "from_store", added: 0, scansCompared: 2 });
    const [older] = await tick(1, asOf - 30_000, [fakePool(4)], 0);
    expect(older).toMatchObject({ storageBackend: "postgres", status: "from_store", added: 0, scansCompared: 2 });
    expect(older?.events).toEqual(replayed?.events);

    const after = await row();
    expect(after?.version).toBe(2);
    expect(after?.feed).toEqual(before!.feed);
  }, 60_000);

  it("a restarted process reads what the old one wrote and continues the same log", async () => {
    const [first] = await tick(1, T0, [fakePool(1), fakePool(2)], 0);
    expect(first?.status).toBe("baseline");
    // Each tick() is a brand-new process: nothing survives in memory between them.
    const [second] = await tick(1, T0 + ROUND_MS, [fakePool(1), fakePool(3)], 0);
    expect(second).toMatchObject({ status: "changes", added: 1, scansCompared: 2, watchingSince: new Date(T0).toISOString() });
    const [reader] = await runWorkers<{ backend: string; version: number | null }>(1, { WORKER_ACTION: "read" });
    expect(reader).toEqual({ backend: "postgres", version: 2 });
    // And this process (another "instance") sees the same row through the store.
    const read = await store.readScoutFeed("new");
    expect(read.version).toBe(2);
    expect(second?.events).toHaveLength(1);
    expect(read.feed.events).toHaveLength(1);
    expect(read.feed.events[0]?.at).toBe(new Date(T0 + ROUND_MS).toISOString());
    expect(read.feed.watchingSince).toBe(new Date(T0).toISOString());
  }, 60_000);
});
