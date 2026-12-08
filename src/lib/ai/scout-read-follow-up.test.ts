/**
 * The read-through follow-up: a read that advances the stored Scout log also re-checks followed
 * pools (the tick's own followUpScoutPools), without the reader waiting for it, so "Then vs now"
 * and the scorecard move on a deployment without CRON_SECRET.
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import type { Coingecko } from "@coingecko/coingecko-typescript";

import { WRAPPED_SOL_MINT } from "@/contracts/solana";

mock.module("server-only", () => ({}));

// Record what the read path hands to Next.js after() (on Vercel, after() passes it to the
// platform's waitUntil, which keeps the function alive until the re-check is stored).
const afterCalls: unknown[] = [];
const nextServer = await import("next/server");
mock.module("next/server", () => ({ ...nextServer, after: (task: unknown) => void afterCalls.push(task) }));

const { setSqlClientFactoryForTests } = await import("@/lib/db/neon");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");
const { readScoutFeed, writeScoutFeed } = await import("./scout-feed-store");
const { createScoutFeed } = await import("./scout-log-card");
const { fetchScoutLog, lastReadFollowUp, resetScoutFeeds, SCOUT_LOG_TTL_MS } = await import("./scout-log-props");
const { followUpScoutPools } = await import("./scout-follow-up");
const { runScoutTick } = await import("./scout-tick");
const { SCOUT_FOLLOW_UP_MIN_INTERVAL_MS } = await import("./scout-outcomes");
type SqlClient = import("@/lib/db/neon").SqlClient;
type ScoutFollowedPool = import("./scout-outcomes").ScoutFollowedPool;

const T0 = Date.parse("2026-12-05T12:00:00.000Z");
const iso = (t: number) => new Date(t).toISOString();
const ORIGINAL_DATABASE_URL = process.env.DATABASE_URL;

function addr(prefix: string, n: number): string {
  return `${prefix}${"ABCDEFGHJKMNPQRSTUVWXYZ"[n % 23]}${String(n).replace(/0/g, "z")}`.padEnd(44, "x").slice(0, 44);
}

interface Row {
  version: number;
  feed: unknown;
}

/** The same in-memory stand-in for `anonl_scout_feed` as scout-outcomes.test.ts. */
function fakeNeon(options: { beforeUpdate?: (table: Map<string, Row>) => void } = {}) {
  const table = new Map<string, Row>();
  let updates = 0;
  const client: SqlClient = async (strings, ...values) => {
    const text = strings.join("$").replace(/\s+/g, " ").trim();
    if (text.startsWith("CREATE TABLE")) return [];
    if (text.startsWith("SELECT version, feed FROM anonl_scout_feed")) {
      const r = table.get(String(values[0]));
      return r ? [{ version: r.version, feed: JSON.parse(JSON.stringify(r.feed)) }] : [];
    }
    if (text.startsWith("INSERT INTO anonl_scout_feed")) {
      const [mode, json] = values;
      if (table.has(String(mode))) return [];
      table.set(String(mode), { version: 1, feed: JSON.parse(String(json)) });
      return [{ version: 1 }];
    }
    if (text.startsWith("UPDATE anonl_scout_feed")) {
      updates += 1;
      options.beforeUpdate?.(table);
      const [json, , mode, expected] = values;
      const r = table.get(String(mode));
      if (!r || r.version !== expected) return [];
      r.version += 1;
      r.feed = JSON.parse(String(json));
      return [{ version: r.version }];
    }
    throw new Error(`unexpected query: ${text}`);
  };
  return { table, factory: () => client, updates: () => updates };
}

const POOL_A = { address: addr("Paws", 11), mint: addr("Mint", 11), reserve: "84000", price: "0.004" };
const POOL_B = { address: addr("Paws", 12), mint: addr("Mint", 12), reserve: "50000", price: "0.010" };
type FakePool = typeof POOL_A;

/** Megafilter + token info + pools/multi; counts every request and can slow pools/multi down. */
function cgClient(pools: () => FakePool[], multi: () => FakePool[], multiDelayMs = 0) {
  const counts = { multi: 0, all: 0 };
  const item = (p: FakePool) => ({
    id: `solana_${p.address}`,
    type: "pool",
    attributes: { address: p.address, name: "AAA / SOL", pool_created_at: "2026-12-05T10:00:00Z", reserve_in_usd: p.reserve, volume_usd: { h24: "50000" }, base_token_price_usd: p.price, quote_token_price_usd: "140" },
    relationships: {
      base_token: { data: { id: `solana_${p.mint}`, type: "token" } },
      quote_token: { data: { id: `solana_${WRAPPED_SOL_MINT}`, type: "token" } },
      dex: { data: { id: "raydium", type: "dex" } },
    },
  });
  const client = {
    onchain: {
      pools: {
        megafilter: {
          get: async () => {
            counts.all += 1;
            const list = pools();
            return {
              data: list.map(item),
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
            get: async (mint: string) => {
              counts.all += 1;
              return { data: { id: `solana_${mint}`, type: "token", attributes: { address: mint, gt_score: 80.5, mint_authority: "no", freeze_authority: "no", holders: { count: 1234, distribution_percentage: { top_10: "20" } } } } };
            },
          },
        },
        pools: {
          multi: {
            getAddresses: async () => {
              counts.multi += 1;
              counts.all += 1;
              if (multiDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, multiDelayMs));
              return { data: multi().map(item) };
            },
          },
        },
      },
    },
  } as unknown as Coingecko;
  return { client, counts };
}

const realNow = Date.now;
let now = T0;

/** Move past the 60s Scout log cache (and the scanner's own caches). */
function nextRound(ms = SCOUT_LOG_TTL_MS + 1) {
  now += ms;
  getCoinGeckoCache().invalidate();
}

const followedOf = (table: Map<string, Row>) => ((table.get("new")?.feed ?? {}) as { followed?: ScoutFollowedPool[] }).followed ?? [];

describe("read-through follow-up of followed pools", () => {
  beforeEach(() => {
    now = T0;
    Date.now = () => now;
    process.env.DATABASE_URL = "postgres://fake:fake@localhost:5432/fake";
    getCoinGeckoCache().invalidate();
    resetScoutFeeds();
    afterCalls.length = 0;
  });

  afterEach(async () => {
    await lastReadFollowUp();
    Date.now = realNow;
    setSqlClientFactoryForTests(null);
    if (ORIGINAL_DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;
    resetScoutFeeds();
  });

  it("a read that advances the log re-checks due pools with ONE pools/multi call; the next reader sees then vs now", async () => {
    const db = fakeNeon();
    setSqlClientFactoryForTests(db.factory);
    let pools = [POOL_A];
    let multi: FakePool[] = [];
    const { client, counts } = cgClient(() => pools, () => multi);

    // Baseline: nothing followed, no follow-up call.
    await fetchScoutLog({ client });
    expect(await lastReadFollowUp()).toMatchObject({ status: "nothing_followed", coingeckoCalls: 0 });

    // B is logged as new by this read: first seen just now, so it is not due yet (no call).
    pools = [POOL_A, POOL_B];
    nextRound();
    const second = await fetchScoutLog({ client });
    expect(second.props.status).toBe("changes");
    expect(await lastReadFollowUp()).toMatchObject({ status: "not_due", coingeckoCalls: 0, followed: 1 });
    expect(counts.multi).toBe(0);
    expect(followedOf(db.table)[0]).toMatchObject({ poolAddress: POOL_B.address, status: "awaiting_check" });

    // Ten minutes later a reader advances the log again: B is due and re-checked once.
    nextRound(10 * 60_000);
    multi = [{ ...POOL_B, reserve: "15000", price: "0.006" }];
    const third = await fetchScoutLog({ client });
    expect(third.props.outcomes?.rows[0]?.statusText).toBe("Not re-checked yet"); // the reader got the stored state
    const versionBefore = db.table.get("new")!.version;
    expect(await lastReadFollowUp()).toMatchObject({ status: "checked", coingeckoCalls: 1, followed: 1, tracked: 1, storageBackend: "postgres", storeWrites: 2 });
    expect(db.table.get("new")!.version).toBe(versionBefore + 2); // the claim and the stored check
    expect(counts.multi).toBe(1);
    expect(followedOf(db.table)[0]).toMatchObject({ lastLiquidityUsd: 15_000, lastPriceUsd: 0.006, status: "tracked", lastCheckedAt: iso(now) });
    expect((db.table.get("new")!.feed as Record<string, unknown>).followClaimedAt).toBeUndefined();

    // The next reader (inside the 60s cache) gets the result, with no further CoinGecko request.
    const callsBefore = counts.all;
    const fourth = await fetchScoutLog({ client });
    expect(counts.all).toBe(callsBefore);
    expect(fourth.props.status).toBe(third.props.status);
    expect(fourth.props.scansCompared).toBe(third.props.scansCompared);
    expect(fourth.props.outcomes?.rows[0]).toMatchObject({ liquidityThenUsd: 50_000, liquidityNowUsd: 15_000 });
    expect(fourth.props.scorecard?.state).not.toBe("none_yet");
  });

  it("not-due pools are skipped: a recent check or only fresh pools send no call", async () => {
    const db = fakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const old: ScoutFollowedPool = {
      poolAddress: POOL_B.address, tokenMint: POOL_B.mint, pool: 'pool name "AAA / SOL"', mint: "mint AAAA…AAAA",
      firstSeenAt: iso(T0 - 30 * 60_000), firstFlagCount: 0, firstTag: "0 of 6 flags", firstGtScore: 80.5,
      firstLiquidityUsd: 50_000, firstPriceUsd: 0.01, lastLiquidityUsd: null, lastPriceUsd: null, lastCheckedAt: null, status: "awaiting_check",
    };
    const fresh: ScoutFollowedPool = { ...old, poolAddress: addr("Paws", 13), firstSeenAt: iso(T0 - 5_000) };
    // Checked 30s ago (by the tick or another reader): not due.
    expect(await writeScoutFeed({ ...createScoutFeed("new"), followed: [old], followCheckedAt: iso(T0 - 30_000) }, null)).toBe("written");
    const { client, counts } = cgClient(() => [POOL_A], () => [POOL_B]);
    await fetchScoutLog({ client });
    expect(await lastReadFollowUp()).toMatchObject({ status: "recent", coingeckoCalls: 0 });
    expect(counts.multi).toBe(0);

    // Only a pool first seen 5s ago: not due either.
    const row = db.table.get("new")!;
    row.feed = { ...(row.feed as object), followed: [fresh], followCheckedAt: null };
    expect(await followUpScoutPools({ client, minAgeMs: SCOUT_FOLLOW_UP_MIN_INTERVAL_MS, claim: true })).toMatchObject({ status: "not_due", coingeckoCalls: 0 });

    // Old and fresh together: only the old one is sent and updated; the fresh one keeps waiting.
    row.feed = { ...(row.feed as object), followed: [fresh, old], followCheckedAt: null };
    const out = await followUpScoutPools({ client, minAgeMs: SCOUT_FOLLOW_UP_MIN_INTERVAL_MS, claim: true });
    expect(out).toMatchObject({ status: "checked", coingeckoCalls: 1, tracked: 1 });
    expect(counts.multi).toBe(1);
    const byAddress = new Map(followedOf(db.table).map((p) => [p.poolAddress, p]));
    expect(byAddress.get(old.poolAddress)).toMatchObject({ status: "tracked", lastLiquidityUsd: 50_000 });
    expect(byAddress.get(fresh.poolAddress)).toMatchObject({ status: "awaiting_check", lastCheckedAt: null });
  });

  it("keyless: a read never starts a follow-up, makes no call and computes no figures", async () => {
    const db = fakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const followed: ScoutFollowedPool = {
      poolAddress: POOL_B.address, tokenMint: POOL_B.mint, pool: 'pool name "AAA / SOL"', mint: "mint AAAA…AAAA",
      firstSeenAt: iso(T0 - 30 * 60_000), firstFlagCount: 0, firstTag: "0 of 6 flags", firstGtScore: 80.5,
      firstLiquidityUsd: 50_000, firstPriceUsd: 0.01, lastLiquidityUsd: null, lastPriceUsd: null, lastCheckedAt: null, status: "awaiting_check",
    };
    expect(await writeScoutFeed({ ...createScoutFeed("new"), followed: [followed] }, null)).toBe("written");
    const before = JSON.stringify(db.table.get("new"));
    for (let i = 0; i < 3; i++) {
      const keyless = await fetchScoutLog({ client: null });
      expect(keyless.props.dataFreshness).toBe("saved_sample");
      expect(keyless.props.outcomes).toMatchObject({ state: "no_live_data", rows: [], summary: null });
      expect(keyless.props.scorecard?.state).toBe("no_live_data");
      nextRound();
    }
    expect(lastReadFollowUp()).toBeNull();
    expect(JSON.stringify(db.table.get("new"))).toBe(before);
    // And the step itself refuses without a key.
    expect(await followUpScoutPools({ client: null, claim: true })).toMatchObject({ status: "no_key", coingeckoCalls: 0 });
  });

  it("a slow pools/multi never delays the reader: the reply comes from the stored state, the next reader gets the check", async () => {
    Date.now = realNow;
    now = realNow();
    const db = fakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const SLOW_MS = 1_500;
    let pools = [POOL_A];
    const { client, counts } = cgClient(() => pools, () => [{ ...POOL_B, reserve: "9000" }], SLOW_MS);
    const clock = () => now;

    await fetchScoutLog({ client, now: clock });
    pools = [POOL_A, POOL_B];
    now += SCOUT_LOG_TTL_MS + 1;
    getCoinGeckoCache().invalidate();
    await fetchScoutLog({ client, now: clock }); // B followed
    await lastReadFollowUp();

    now += 10 * 60_000;
    getCoinGeckoCache().invalidate();
    const started = performance.now();
    const read = await fetchScoutLog({ client, now: clock });
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(SLOW_MS / 3);
    expect(read.props.outcomes?.rows[0]?.statusText).toBe("Not re-checked yet");

    // A reader during the call still gets the cached (stored) state at once.
    const during = performance.now();
    expect((await fetchScoutLog({ client, now: clock })).props.outcomes?.rows[0]?.statusText).toBe("Not re-checked yet");
    expect(performance.now() - during).toBeLessThan(100);

    expect(await lastReadFollowUp()).toMatchObject({ status: "checked", coingeckoCalls: 1 });
    const after = await fetchScoutLog({ client, now: clock });
    expect(after.props.outcomes?.rows[0]).toMatchObject({ liquidityNowUsd: 9_000 });
    expect(counts.multi).toBe(1);
  });

  it("concurrent readers on one instance start one follow-up and send one call", async () => {
    const db = fakeNeon();
    setSqlClientFactoryForTests(db.factory);
    let pools = [POOL_A];
    const { client, counts } = cgClient(() => pools, () => [POOL_B], 50);
    await fetchScoutLog({ client });
    pools = [POOL_A, POOL_B];
    nextRound();
    await fetchScoutLog({ client });
    await lastReadFollowUp();
    nextRound(10 * 60_000);
    const views = await Promise.all(Array.from({ length: 8 }, () => fetchScoutLog({ client })));
    expect(new Set(views.map((v) => v.props.scansCompared)).size).toBe(1);
    expect(await lastReadFollowUp()).toMatchObject({ status: "checked", coingeckoCalls: 1 });
    expect(counts.multi).toBe(1);
  });

  it("two instances: a claim stored by one makes the other send no call and count nothing twice", async () => {
    const db = fakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const followed: ScoutFollowedPool = {
      poolAddress: POOL_B.address, tokenMint: POOL_B.mint, pool: 'pool name "AAA / SOL"', mint: "mint AAAA…AAAA",
      firstSeenAt: iso(T0 - 30 * 60_000), firstFlagCount: 0, firstTag: "0 of 6 flags", firstGtScore: 80.5,
      firstLiquidityUsd: 50_000, firstPriceUsd: 0.01, lastLiquidityUsd: null, lastPriceUsd: null, lastCheckedAt: null, status: "awaiting_check",
    };
    expect(await writeScoutFeed({ ...createScoutFeed("new"), followed: [followed] }, null)).toBe("written");
    const { client, counts } = cgClient(() => [], () => [{ ...POOL_B, reserve: "20000" }]);

    // Instance B's claim lands between this instance's read and its claim write.
    let raced = false;
    const racing = fakeNeon({
      beforeUpdate: (table) => {
        if (raced) return;
        raced = true;
        const r = table.get("new")!;
        r.version += 1;
        r.feed = { ...(r.feed as object), followClaimedAt: iso(now - 1_000) };
      },
    });
    racing.table.set("new", JSON.parse(JSON.stringify(db.table.get("new"))));
    setSqlClientFactoryForTests(racing.factory);
    expect(await followUpScoutPools({ client, claim: true })).toMatchObject({ status: "claimed", coingeckoCalls: 0 });
    expect(counts.multi).toBe(0);
    expect(followedOf(racing.table)[0]?.status).toBe("awaiting_check");

    // A claim older than the interval has expired (its holder died): the next caller checks once.
    now += SCOUT_FOLLOW_UP_MIN_INTERVAL_MS + 1;
    expect(await followUpScoutPools({ client, claim: true })).toMatchObject({ status: "checked", coingeckoCalls: 1 });
    expect(await followUpScoutPools({ client, claim: true })).toMatchObject({ status: "recent", coingeckoCalls: 0 });
    expect(counts.multi).toBe(1);
    const stored = followedOf(racing.table);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ status: "tracked", lastLiquidityUsd: 20_000 });
  });

  it("tick and reader at once on one instance: one pools/multi call, and the tick's scans start no follow-up", async () => {
    const db = fakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const followed: ScoutFollowedPool = {
      poolAddress: POOL_B.address, tokenMint: POOL_B.mint, pool: 'pool name "AAA / SOL"', mint: "mint AAAA…AAAA",
      firstSeenAt: iso(T0 - 30 * 60_000), firstFlagCount: 0, firstTag: "0 of 6 flags", firstGtScore: 80.5,
      firstLiquidityUsd: 50_000, firstPriceUsd: 0.01, lastLiquidityUsd: null, lastPriceUsd: null, lastCheckedAt: null, status: "awaiting_check",
    };
    expect(await writeScoutFeed({ ...createScoutFeed("new"), followed: [followed] }, null)).toBe("written");
    const { client, counts } = cgClient(() => [POOL_A], () => [POOL_B], 100);
    // The tick's follow-up (exactly what runScoutTick passes) and a reader advancing the log, at once.
    const [tick] = await Promise.all([followUpScoutPools({ client, claim: true }), fetchScoutLog({ client })]);
    const reader = await lastReadFollowUp();
    expect(tick).toMatchObject({ status: "checked", coingeckoCalls: 1 });
    // The reader either lost the scan's compare-and-set to the tick's claim (no follow-up started)
    // or found the claim / the fresh check: either way it sent nothing.
    if (reader) expect(["claimed", "recent"]).toContain(reader.status);
    expect(reader?.coingeckoCalls ?? 0).toBe(0);
    expect(counts.multi).toBe(1);

    // runScoutTick passes followUp: false to its scan step and claim: true to its follow-up.
    const seen: unknown[] = [];
    const fakeLog = (async (opts: unknown) => {
      seen.push(opts);
      return fetchScoutLog({ ...(opts as object), client: null });
    }) as unknown as Parameters<typeof runScoutTick>[0];
    const fakeFollow = (async (opts: unknown) => {
      seen.push(opts);
      return { mode: "new", status: "recent", followed: 1, coingeckoCalls: 0, tracked: 1, liquidityGone: 0 };
    }) as unknown as Parameters<typeof runScoutTick>[1];
    await runScoutTick(fakeLog, fakeFollow);
    expect(seen[0]).toMatchObject({ mode: "new", claim: true });
    expect(seen.slice(1)).toEqual([expect.objectContaining({ mode: "new", followUp: false }), expect.objectContaining({ mode: "trending", followUp: false })]);
    // The stored check is the tick's, once.
    expect((await readScoutFeed("new")).feed.followed?.[0]).toMatchObject({ status: "tracked" });
  });

  it("the background re-check is handed to after() (waitUntil on Vercel) while the reader returns at once", async () => {
    Date.now = realNow;
    now = realNow();
    setSqlClientFactoryForTests(fakeNeon().factory);
    let pools = [POOL_A];
    const { client } = cgClient(() => pools, () => [POOL_B], 1_000);
    const clock = () => now;
    await fetchScoutLog({ client, now: clock }); // baseline
    expect(afterCalls).toHaveLength(1); // a live baseline advances the log too (nothing followed: no call)
    pools = [POOL_A, POOL_B];
    now += SCOUT_LOG_TTL_MS + 1;
    getCoinGeckoCache().invalidate();
    await fetchScoutLog({ client, now: clock });
    await lastReadFollowUp();
    now += 10 * 60_000;
    getCoinGeckoCache().invalidate();
    afterCalls.length = 0;

    const started = performance.now();
    await fetchScoutLog({ client, now: clock });
    expect(performance.now() - started).toBeLessThan(300);
    // Exactly the re-check promise, still pending when the reader got its reply.
    expect(afterCalls).toHaveLength(1);
    expect(afterCalls[0]).toBe(lastReadFollowUp());
    let settled = false;
    void (afterCalls[0] as Promise<unknown>).then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(await (afterCalls[0] as Promise<unknown>)).toMatchObject({ status: "checked", coingeckoCalls: 1 });

    // A cached read and a keyless read start nothing.
    await fetchScoutLog({ client, now: clock });
    nextRound();
    await fetchScoutLog({ client: null, now: clock });
    expect(afterCalls).toHaveLength(1);
  });
});
