import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import type { Coingecko } from "@coingecko/coingecko-typescript";

import { WRAPPED_SOL_MINT } from "@/contracts/solana";

mock.module("server-only", () => ({}));

const { applyLocalNeonPoolConfig, getReadySqlClient, isConcurrentCreateError, localNeonFetchEndpoint, localNeonWsProxy, isRealDatabaseBlockedForTests, setSqlClientFactoryForTests } = await import("@/lib/db/neon");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");
const { readScoutFeed, writeScoutFeed, resetMemoryFeeds } = await import("./scout-feed-store");
const { advanceScoutFeed, buildScoutLogProps, createScoutFeed, isNewerScan, staleScanLabel, SCOUT_STALE_AFTER_MS } = await import("./scout-log-card");
const { fetchScoutLog, resetScoutFeeds, SCOUT_LOG_TTL_MS } = await import("./scout-log-props");
const { isAuthorizedCronRequest, runScoutTick, MIN_CRON_SECRET_LENGTH, SCOUT_TICK_BUDGET_MS } = await import("./scout-tick");
const { GET: tickGet } = await import("@/app/api/scout/tick/route");
const { handleMcpRequest } = await import("@/lib/agents/mcp");
type SqlClient = import("@/lib/db/neon").SqlClient;
type PoolScanRow = import("./pool-scan-card").PoolScanRow;

const FAKE_URL = "postgres://fake:fake@localhost:5432/fake";
const ORIGINAL_DATABASE_URL = process.env.DATABASE_URL;
const T0 = Date.parse("2026-12-05T12:00:00.000Z");

interface Row {
  mode: string;
  version: number;
  feed: unknown;
  last_scan_at: unknown;
}

/**
 * Fake Neon: an in-memory `anonl_scout_feed` table driven by the SQL text (JSONB stored parsed,
 * like Neon returns it). `beforeWrite` runs just before an INSERT/UPDATE, to simulate another
 * instance writing between this instance's read and write.
 */
function createFakeNeon(options: { failOn?: RegExp; beforeWrite?: (table: Map<string, Row>) => void } = {}) {
  const table = new Map<string, Row>();
  const calls: string[] = [];
  const client: SqlClient = async (strings, ...values) => {
    const text = strings.join("$").replace(/\s+/g, " ").trim();
    calls.push(text);
    if (options.failOn?.test(text)) throw new Error("connection refused");
    if (text.startsWith("CREATE TABLE")) return [];
    if (text.startsWith("SELECT version, feed FROM anonl_scout_feed")) {
      const row = table.get(String(values[0]));
      return row ? [{ version: row.version, feed: row.feed }] : [];
    }
    if (text.startsWith("INSERT INTO anonl_scout_feed")) {
      options.beforeWrite?.(table);
      const [mode, json, lastScanAt] = values;
      expect(text).toContain("ON CONFLICT (mode) DO NOTHING");
      if (table.has(String(mode))) return [];
      table.set(String(mode), { mode: String(mode), version: 1, feed: JSON.parse(String(json)), last_scan_at: lastScanAt });
      return [{ version: 1 }];
    }
    if (text.startsWith("UPDATE anonl_scout_feed")) {
      options.beforeWrite?.(table);
      const [json, lastScanAt, mode, expected] = values;
      expect(text).toContain("WHERE mode = $ AND version = $");
      const row = table.get(String(mode));
      if (!row || row.version !== expected) return [];
      row.version += 1;
      row.feed = JSON.parse(String(json));
      row.last_scan_at = lastScanAt;
      return [{ version: row.version }];
    }
    throw new Error(`unexpected query: ${text}`);
  };
  return { table, calls, factory: () => client };
}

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
const live = (rows: PoolScanRow[], at = T0) => ({ mode: "new" as const, dataFreshness: "live" as const, asOf: new Date(at).toISOString(), rows });

const POOL_A = { address: "TestPoolAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", mint: "TestMintAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", reserve: "84000" };
const POOL_B = { address: "TestPoolBbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", mint: "TestMintBbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", reserve: "50000" };

function cgClient(pools: () => Array<{ address: string; mint: string; reserve: string }>): Coingecko {
  return {
    onchain: {
      pools: {
        megafilter: {
          get: async () => {
            const list = pools();
            return {
              data: list.map((p) => ({
                id: `solana_${p.address}`,
                type: "pool",
                attributes: { address: p.address, name: "AAA / SOL", pool_created_at: "2026-12-05T10:00:00Z", reserve_in_usd: p.reserve, volume_usd: { h24: "50000" } },
                relationships: {
                  base_token: { data: { id: `solana_${p.mint}`, type: "token" } },
                  quote_token: { data: { id: `solana_${WRAPPED_SOL_MINT}`, type: "token" } },
                  dex: { data: { id: "raydium", type: "dex" } },
                },
              })),
              included: [
                ...list.map((p) => ({ id: `solana_${p.mint}`, type: "token", attributes: { address: p.mint, symbol: "AAA" } })),
                { id: `solana_${WRAPPED_SOL_MINT}`, type: "token", attributes: { address: WRAPPED_SOL_MINT, symbol: "SOL" } },
              ],
            };
          },
        },
      },
      networks: {
        tokens: {
          info: {
            get: async (mint: string) => ({
              data: { id: `solana_${mint}`, type: "token", attributes: { address: mint, gt_score: 80.5, mint_authority: "no", freeze_authority: "no", holders: { count: 1234, distribution_percentage: { top_10: "20" } } } },
            }),
          },
        },
      },
    },
  } as unknown as Coingecko;
}

const realNow = Date.now;
let now = T0;

beforeEach(() => {
  now = T0;
  Date.now = () => now;
  process.env.DATABASE_URL = FAKE_URL;
  getCoinGeckoCache().invalidate();
  resetScoutFeeds();
});

afterEach(() => {
  Date.now = realNow;
  setSqlClientFactoryForTests(null);
  if (ORIGINAL_DATABASE_URL === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;
  resetScoutFeeds();
});

describe("scout feed store (mocked Postgres)", () => {
  it("round-trips a feed: insert at version 1, compare-and-set update, read back", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);

    const empty = await readScoutFeed("new");
    expect(empty).toMatchObject({ backend: "postgres", version: null });
    expect(empty.feed).toEqual(createScoutFeed("new"));
    expect(db.calls.some((c) => c.startsWith("CREATE TABLE IF NOT EXISTS anonl_scout_feed"))).toBe(true);

    const base = advanceScoutFeed(empty.feed, live([row(1)]), T0).feed;
    expect(await writeScoutFeed(base, null)).toBe("written");
    const first = await readScoutFeed("new");
    expect(first).toEqual({ backend: "postgres", feed: base, version: 1 });
    expect(db.table.get("new")?.last_scan_at).toBe(new Date(T0).toISOString());

    const step = advanceScoutFeed(first.feed, live([row(1), row(2)], T0 + 60_000), T0 + 60_000);
    expect(step.added).toBe(1);
    expect(await writeScoutFeed(step.feed, 1)).toBe("written");
    const second = await readScoutFeed("new");
    expect(second.version).toBe(2);
    expect(second.feed).toEqual(step.feed);
    expect(second.feed.events).toHaveLength(1);
    expect(second.feed.watchingSince).toBe(new Date(T0).toISOString());
    expect(second.feed.lastScanAt).toBe(new Date(T0 + 60_000).toISOString());
    // The other mode is a separate row.
    expect((await readScoutFeed("trending")).version).toBeNull();
  });

  it("reports lost_race when the row moved on (stale version, or a row appeared before the insert)", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const base = advanceScoutFeed(createScoutFeed("new"), live([row(1)]), T0).feed;
    expect(await writeScoutFeed(base, null)).toBe("written");
    expect(await writeScoutFeed(base, null)).toBe("lost_race");
    expect(await writeScoutFeed(base, 7)).toBe("lost_race");
    expect(db.table.get("new")?.version).toBe(1);
  });

  it("treats an unreadable stored row as a fresh baseline but keeps its version for the next write", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    db.table.set("new", { mode: "new", version: 4, feed: { garbage: true }, last_scan_at: null });
    const read = await readScoutFeed("new");
    expect(read).toEqual({ backend: "postgres", feed: createScoutFeed("new"), version: 4 });
  });

  it("falls back to memory on a database error, both when reading and when writing", async () => {
    const readFails = createFakeNeon({ failOn: /^SELECT/ });
    setSqlClientFactoryForTests(readFails.factory);
    expect(await readScoutFeed("new")).toMatchObject({ backend: "memory", version: null });

    const writeFails = createFakeNeon({ failOn: /^(INSERT|UPDATE)/ });
    setSqlClientFactoryForTests(writeFails.factory);
    const base = advanceScoutFeed(createScoutFeed("new"), live([row(1)]), T0).feed;
    expect(await writeScoutFeed(base, null)).toBe("error");

    const bootFails = createFakeNeon({ failOn: /^CREATE TABLE/ });
    setSqlClientFactoryForTests(bootFails.factory);
    expect((await readScoutFeed("new")).backend).toBe("memory");
  });

  it("uses memory without DATABASE_URL", async () => {
    delete process.env.DATABASE_URL;
    expect(await readScoutFeed("trending")).toMatchObject({ backend: "memory", version: null });
  });
});

describe("real database guard under bun test", () => {
  it("never builds a real client in tests unless a mock factory is injected", async () => {
    expect(process.env.NODE_ENV).toBe("test");
    setSqlClientFactoryForTests(null);
    process.env.DATABASE_URL = FAKE_URL;
    expect(isRealDatabaseBlockedForTests()).toBe(true);
    let bootstrapped = false;
    const client = await getReadySqlClient("anonl_guard_probe", async () => {
      bootstrapped = true;
    });
    expect(client).toBeNull();
    expect(bootstrapped).toBe(false);
    expect(await readScoutFeed("new")).toMatchObject({ backend: "memory", version: null });
    expect(await writeScoutFeed(advanceScoutFeed(createScoutFeed("new"), live([row(1)]), T0).feed, null)).toBe("error");

    setSqlClientFactoryForTests(createFakeNeon().factory);
    expect(isRealDatabaseBlockedForTests()).toBe(false);
    expect((await readScoutFeed("new")).backend).toBe("postgres");
  });
});

describe("concurrent table bootstrap", () => {
  const pgError = (code: string) => Object.assign(new Error("duplicate key value violates unique constraint \"pg_type_typname_nsp_index\""), { code });

  it("retries once when another instance won the CREATE TABLE race, then serves postgres", async () => {
    const db = createFakeNeon();
    let creates = 0;
    const inner = db.factory();
    const client: SqlClient = async (strings, ...values) => {
      if (strings.join("$").trim().startsWith("CREATE TABLE") && ++creates === 1) throw pgError("23505");
      return inner(strings, ...values);
    };
    setSqlClientFactoryForTests(() => client);
    expect(await readScoutFeed("new")).toMatchObject({ backend: "postgres", version: null });
    expect(creates).toBe(2);
  });

  it("honours NEON_LOCAL_FETCH_ENDPOINT only for loopback URLs", () => {
    expect(localNeonFetchEndpoint(undefined)).toBeNull();
    expect(localNeonFetchEndpoint("")).toBeNull();
    expect(localNeonFetchEndpoint("http://localhost:4444/sql")).toBe("http://localhost:4444/sql");
    expect(localNeonFetchEndpoint("http://127.0.0.1:4444/sql")).toBe("http://127.0.0.1:4444/sql");
    expect(localNeonFetchEndpoint("https://api.example.neon.tech/sql")).toBeNull();
    expect(localNeonFetchEndpoint("http://localhost.evil.test/sql")).toBeNull();
    expect(localNeonFetchEndpoint("ftp://localhost/sql")).toBeNull();
    expect(localNeonFetchEndpoint("not a url")).toBeNull();
  });

  it("honours NEON_LOCAL_WS_PROXY only for a loopback host:port", () => {
    expect(localNeonWsProxy(undefined)).toBeNull();
    expect(localNeonWsProxy("")).toBeNull();
    expect(localNeonWsProxy("localhost:5555")).toBe("localhost:5555");
    expect(localNeonWsProxy("127.0.0.1:5555")).toBe("127.0.0.1:5555");
    expect(localNeonWsProxy("ep-x.neon.tech:443")).toBeNull();
    expect(localNeonWsProxy("localhost.evil.test:5555")).toBeNull();
    expect(localNeonWsProxy("localhost:5555/v2")).toBeNull();
    expect(localNeonWsProxy("ws://localhost:5555")).toBeNull();
    expect(applyLocalNeonPoolConfig("ep-x.neon.tech:443")).toBe(false);
  });

  it("recognises the concurrent-create codes only", () => {
    expect(isConcurrentCreateError(pgError("23505"))).toBe(true);
    expect(isConcurrentCreateError(pgError("42P07"))).toBe(true);
    expect(isConcurrentCreateError(pgError("42710"))).toBe(true);
    expect(isConcurrentCreateError(pgError("08006"))).toBe(false);
    expect(isConcurrentCreateError(new Error("connection refused"))).toBe(false);
    expect(isConcurrentCreateError(null)).toBe(false);
  });

  it("does not retry other bootstrap errors, and a second concurrent-create failure still falls back", async () => {
    let creates = 0;
    const failing = (code: string): SqlClient => async () => {
      creates += 1;
      throw pgError(code);
    };
    setSqlClientFactoryForTests(() => failing("08006"));
    expect((await readScoutFeed("new")).backend).toBe("memory");
    expect(creates).toBe(1);
    creates = 0;
    setSqlClientFactoryForTests(() => failing("23505"));
    expect((await readScoutFeed("new")).backend).toBe("memory");
    expect(creates).toBe(2);
  });
});

describe("fetchScoutLog with a stored feed", () => {
  it("persists across instances: a fresh instance continues the stored baseline", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    let pools = [POOL_A];
    const c = cgClient(() => pools);

    const first = await fetchScoutLog({ client: c });
    expect(first.storageBackend).toBe("postgres");
    expect(first.props.status).toBe("baseline");
    expect(first.props.note).toContain("recorded in this database");

    // A new instance: memory and the shared cache are empty, the row is not.
    resetScoutFeeds();
    resetMemoryFeeds();
    pools = [POOL_A, POOL_B];
    now += SCOUT_LOG_TTL_MS + 1;
    const second = await fetchScoutLog({ client: c });
    expect(second.storageBackend).toBe("postgres");
    expect(second.props.status).toBe("changes");
    expect(second.added).toBe(1);
    expect(second.props.watchingSince).toBe(new Date(T0).toISOString());
    expect(db.table.get("new")?.version).toBe(2);
  });

  it("lost race: re-reads and serves the stored feed, never logging the change twice", async () => {
    // Another instance compares the same new scan and wins, between our read and our write.
    let raced = false;
    let winner: ReturnType<typeof createScoutFeed> | null = null;
    const db = createFakeNeon({
      beforeWrite: (table) => {
        if (raced || !winner) return;
        raced = true;
        const r = table.get("new");
        if (r) Object.assign(r, { version: 2, feed: JSON.parse(JSON.stringify(winner)), last_scan_at: winner.lastScanAt });
      },
    });
    setSqlClientFactoryForTests(db.factory);
    const c = cgClient(() => [POOL_A, POOL_B]);
    // Stored baseline from an earlier scan that saw only POOL_A (the race hook is off for it).
    const first = await fetchScoutLog({ client: cgClient(() => [POOL_A]) });
    expect(first.props.status).toBe("baseline");
    const base = (await readScoutFeed("new")).feed;
    winner = advanceScoutFeed(base, live([row(1), row(2)], T0 + 30_000), T0 + 30_000).feed;
    expect(winner.events.length).toBeGreaterThan(0);
    getCoinGeckoCache().invalidate();
    now += SCOUT_LOG_TTL_MS + 1;

    const result = await fetchScoutLog({ client: c });
    expect(raced).toBe(true);
    expect(result.storageBackend).toBe("postgres");
    expect(result.props.status).toBe("from_store");
    expect(result.added).toBe(0);
    expect(result.props.events.map((e) => e.at)).toEqual(winner.events.map((e) => e.at));
    expect(result.props.note).toContain("Showing the stored log");
    // The winner's row is intact: version 2, its findings only (ours were not appended on top).
    const stored = db.table.get("new");
    expect(stored?.version).toBe(2);
    expect((stored?.feed as { events: unknown[] }).events).toHaveLength(winner.events.length);
    expect((stored?.feed as { scansCompared: number }).scansCompared).toBe(winner.scansCompared);
  });

  it("lost race whose re-read fails: serves this scan from memory, not from_store", async () => {
    let raced = false;
    let winner: ReturnType<typeof createScoutFeed> | null = null;
    let failReads = false;
    const base = createFakeNeon({
      beforeWrite: (table) => {
        if (raced || !winner) return;
        raced = true;
        failReads = true;
        const r = table.get("new");
        if (r) Object.assign(r, { version: 2, feed: JSON.parse(JSON.stringify(winner)), last_scan_at: winner.lastScanAt });
      },
    });
    const inner = base.factory();
    const client: SqlClient = async (strings, ...values) => {
      if (failReads && strings.join("$").trim().startsWith("SELECT")) throw new Error("connection reset");
      return inner(strings, ...values);
    };
    setSqlClientFactoryForTests(() => client);
    await fetchScoutLog({ client: cgClient(() => [POOL_A]) });
    winner = advanceScoutFeed((await readScoutFeed("new")).feed, live([row(1)], T0 + 30_000), T0 + 30_000).feed;
    getCoinGeckoCache().invalidate();
    now += SCOUT_LOG_TTL_MS + 1;

    const result = await fetchScoutLog({ client: cgClient(() => [POOL_A, POOL_B]) });
    expect(raced).toBe(true);
    expect(result.storageBackend).toBe("memory");
    expect(result.props.status).toBe("changes");
    expect(result.added).toBe(1);
    expect(result.props.note).not.toContain("stored log");
    // The winner's row was not overwritten.
    expect(base.table.get("new")?.version).toBe(2);
  });

  it("does not diff a scan older than the stored last scan (serves the stored log, writes nothing)", async () => {
    const db = createFakeNeon();
    setSqlClientFactoryForTests(db.factory);
    // Stored by another instance from a scan 5 minutes in the future of this instance's data.
    const future = advanceScoutFeed(createScoutFeed("new"), live([row(1)], T0 + 300_000), T0 + 300_000).feed;
    expect(await writeScoutFeed(future, null)).toBe("written");
    const result = await fetchScoutLog({ client: cgClient(() => [POOL_A, POOL_B]) });
    expect(result.storageBackend).toBe("postgres");
    expect(result.props.status).toBe("from_store");
    expect(result.added).toBe(0);
    expect(result.props.events).toEqual([]);
    expect(result.props.lastScanAt).toBe(new Date(T0 + 300_000).toISOString());
    expect(db.table.get("new")?.version).toBe(1);
    expect(db.calls.some((c) => c.startsWith("UPDATE"))).toBe(false);
  });

  it("serves from memory (and says so) when the database write fails", async () => {
    const db = createFakeNeon({ failOn: /^(INSERT|UPDATE)/ });
    setSqlClientFactoryForTests(db.factory);
    const result = await fetchScoutLog({ client: cgClient(() => [POOL_A]) });
    expect(result.storageBackend).toBe("memory");
    expect(result.props.status).toBe("baseline");
    expect(result.props.note).toContain("on this server instance");
    // The baseline survives in memory, so the next scan still compares.
    getCoinGeckoCache().invalidate("anonl:scout-log:");
    now += SCOUT_LOG_TTL_MS + 1;
    setSqlClientFactoryForTests(createFakeNeon({ failOn: /^SELECT/ }).factory);
    const next = await fetchScoutLog({ client: cgClient(() => [POOL_A, POOL_B]) });
    expect(next.storageBackend).toBe("memory");
    expect(next.props.status).toBe("changes");
  });

  it("reports storageBackend in the MCP result, not on the card", async () => {
    delete process.env.DATABASE_URL;
    const prev = { key: process.env.COINGECKO_API_KEY, pro: process.env.COINGECKO_PRO_API_KEY };
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    try {
      const res = await handleMcpRequest({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "anonl_scout_log", arguments: {} } });
      const result = (res.json as { result: { structuredContent: Record<string, unknown> } }).result;
      expect(result.structuredContent.storageBackend).toBe("memory");
      const card = (await fetchScoutLog({ client: null })).props as Record<string, unknown>;
      expect("storageBackend" in card).toBe(false);
    } finally {
      if (prev.key !== undefined) process.env.COINGECKO_API_KEY = prev.key;
      if (prev.pro !== undefined) process.env.COINGECKO_PRO_API_KEY = prev.pro;
    }
  });
});

describe("scan ordering", () => {
  it("advances only on a strictly newer scan", () => {
    expect(isNewerScan("2026-12-05T12:01:00Z", "2026-12-05T12:00:00Z")).toBe(true);
    expect(isNewerScan("2026-12-05T12:00:00Z", "2026-12-05T12:00:00Z")).toBe(false);
    expect(isNewerScan("2026-12-05T11:59:00Z", "2026-12-05T12:00:00Z")).toBe(false);
    expect(isNewerScan(null, "2026-12-05T12:00:00Z")).toBe(true);
    expect(isNewerScan("2026-12-05T12:00:00Z", null)).toBe(true);
    const base = advanceScoutFeed(createScoutFeed("new"), live([row(1)], T0), T0).feed;
    expect(base.lastScanAt).toBe(new Date(T0).toISOString());
    // Older data with a liquidity drop must not be logged as a move.
    const older = advanceScoutFeed(base, live([row(1, { liquidityUsd: 10_000 }), row(2)], T0 - 30_000), T0 + 60_000);
    expect(older).toEqual({ feed: base, status: "from_store", added: 0 });
    const newer = advanceScoutFeed(base, live([row(1), row(2)], T0 + 60_000), T0 + 60_000);
    expect(newer.status).toBe("changes");
  });
});

describe("stale scan label", () => {
  it("is null for a fresh scan and plain for an old one", () => {
    expect(staleScanLabel(null, T0)).toBeNull();
    expect(staleScanLabel(new Date(T0 - 5 * 60_000).toISOString(), T0)).toBeNull();
    expect(staleScanLabel(new Date(T0 - SCOUT_STALE_AFTER_MS).toISOString(), T0)).toBeNull();
    expect(staleScanLabel(new Date(T0 - 45 * 60_000).toISOString(), T0)).toContain("Last live scan 45 min ago");
    const twoHours = staleScanLabel(new Date(T0 - 2 * 3_600_000).toISOString(), T0);
    expect(twoHours).toContain("Last live scan 2h ago");
    expect(twoHours).toContain("not current");
    expect(staleScanLabel(new Date(T0 - 3 * 86_400_000).toISOString(), T0)).toContain("3d ago");
  });

  it("appears on the card when a stored feed's last scan is over 30 minutes old", () => {
    const feed = advanceScoutFeed(createScoutFeed("new"), live([row(1)], T0 - 2 * 3_600_000), T0 - 2 * 3_600_000).feed;
    const sample = { mode: "new" as const, dataFreshness: "saved_sample" as const, asOf: null, rows: [row(1)] };
    const props = buildScoutLogProps(feed, sample, "not_live", 0, { scope: "database", now: T0 });
    expect(props.staleNote).toContain("2h ago");
    expect(props.lastScanAt).toBe(new Date(T0 - 2 * 3_600_000).toISOString());
    expect(props.watchingSince).toBe(new Date(T0 - 2 * 3_600_000).toISOString());
    const fresh = buildScoutLogProps(feed, sample, "not_live", 0, { scope: "database", now: T0 - 2 * 3_600_000 + 60_000 });
    expect(fresh.staleNote).toBeNull();
  });
});

describe("/api/scout/tick", () => {
  const SECRET = "s".repeat(MIN_CRON_SECRET_LENGTH + 8);
  const ORIGINAL_SECRET = process.env.CRON_SECRET;
  afterEach(() => {
    if (ORIGINAL_SECRET === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = ORIGINAL_SECRET;
  });

  const req = (authorization?: string) =>
    new Request("http://localhost/api/scout/tick", { headers: authorization ? { authorization } : {} }) as unknown as Parameters<typeof tickGet>[0];

  it("compares in constant time and refuses unset, short or wrong secrets", () => {
    expect(isAuthorizedCronRequest(`Bearer ${SECRET}`, SECRET)).toBe(true);
    expect(isAuthorizedCronRequest(null, SECRET)).toBe(false);
    expect(isAuthorizedCronRequest(SECRET, SECRET)).toBe(false);
    expect(isAuthorizedCronRequest(`Bearer ${SECRET}x`, SECRET)).toBe(false);
    expect(isAuthorizedCronRequest("Bearer ", undefined)).toBe(false);
    expect(isAuthorizedCronRequest("Bearer ", "")).toBe(false);
    const short = "x".repeat(MIN_CRON_SECRET_LENGTH - 1);
    expect(isAuthorizedCronRequest(`Bearer ${short}`, short)).toBe(false);
  });

  it("returns 401 when CRON_SECRET is unset or too short, even with a matching header", async () => {
    delete process.env.CRON_SECRET;
    expect((await tickGet(req("Bearer "))).status).toBe(401);
    expect((await tickGet(req("Bearer undefined"))).status).toBe(401);
    process.env.CRON_SECRET = "short-secret";
    expect((await tickGet(req("Bearer short-secret"))).status).toBe(401);
  });

  it("returns 401 without a header or with a wrong secret", async () => {
    process.env.CRON_SECRET = SECRET;
    const none = await tickGet(req());
    expect(none.status).toBe(401);
    expect(await none.json()).toEqual({ ok: false, error: "unauthorized" });
    expect((await tickGet(req(`Bearer ${SECRET.slice(1)}`))).status).toBe(401);
    expect((await tickGet(req(`Basic ${SECRET}`))).status).toBe(401);
  });

  it("returns 200 with counts only for the right secret, advancing both modes", async () => {
    delete process.env.DATABASE_URL;
    process.env.CRON_SECRET = SECRET;
    const prev = { key: process.env.COINGECKO_API_KEY, pro: process.env.COINGECKO_PRO_API_KEY };
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    try {
      const res = await tickGet(req(`Bearer ${SECRET}`));
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = (await res.json()) as { ok: boolean; modes: Array<Record<string, unknown>>; budgetExceeded?: boolean };
      expect(body.ok).toBe(true);
      expect("budgetExceeded" in body).toBe(false);
      expect(body.modes.map((m) => m.mode)).toEqual(["new", "trending"]);
      for (const m of body.modes) {
        expect(Object.keys(m).sort()).toEqual(["added", "dataFreshness", "events", "mode", "scansCompared", "status", "storageBackend"]);
        expect(m).toMatchObject({ dataFreshness: "saved_sample", status: "not_live", added: 0, storageBackend: "memory" });
      }
    } finally {
      if (prev.key !== undefined) process.env.COINGECKO_API_KEY = prev.key;
      if (prev.pro !== undefined) process.env.COINGECKO_PRO_API_KEY = prev.pro;
    }
  });

  it("runScoutTick returns counts from each mode's log", async () => {
    const seen: string[] = [];
    const fake = (async (opts: { mode?: "new" | "trending" }) => {
      seen.push(opts.mode ?? "new");
      const feed = advanceScoutFeed(createScoutFeed(opts.mode ?? "new"), live([row(1)]), T0).feed;
      return { props: buildScoutLogProps(feed, live([row(1)]), "baseline", 0, { scope: "database", now: T0 }), storageBackend: "postgres", added: 0 };
    }) as unknown as Parameters<typeof runScoutTick>[0];
    const out = await runScoutTick(fake);
    expect(seen).toEqual(["new", "trending"]);
    expect(out.modes[0]).toEqual({ mode: "new", status: "baseline", added: 0, events: 0, scansCompared: 1, dataFreshness: "live", storageBackend: "postgres" });
  });

  it("runScoutTick returns labelled saved_sample within the budget when a step hangs", async () => {
    expect(SCOUT_TICK_BUDGET_MS).toBe(15_000);
    const hang = () => new Promise(() => {});
    const started = Date.now();
    const out = await runScoutTick(hang as never, hang as never, 40);
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(out.ok).toBe(true);
    expect(out.budgetExceeded).toBe(true);
    expect(out.coingeckoCalls).toBe(0);
    expect(out.followUp.status).toBe("not_live");
    expect("storageBackend" in out.followUp).toBe(false);
    expect(out.modes.map((m) => m.dataFreshness)).toEqual(["saved_sample", "saved_sample"]);
    expect(out.modes.map((m) => m.status)).toEqual(["not_live", "not_live"]);
    expect(out.modes.every((m) => !("storageBackend" in m))).toBe(true);
  });
});
