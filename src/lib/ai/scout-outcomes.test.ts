import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import type { Coingecko } from "@coingecko/coingecko-typescript";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";

import { WRAPPED_SOL_MINT } from "@/contracts/solana";

mock.module("server-only", () => ({}));

const { setSqlClientFactoryForTests } = await import("@/lib/db/neon");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");
const { readScoutFeed, writeScoutFeed, resetMemoryFeeds } = await import("./scout-feed-store");
const { advanceScoutFeed, buildScoutLogProps, createScoutFeed, scoutLogSummary } = await import("./scout-log-card");
const { fetchScoutLog, resetScoutFeeds, SCOUT_LOG_TTL_MS } = await import("./scout-log-props");
const { followUpScoutPools } = await import("./scout-follow-up");
const { runScoutTick } = await import("./scout-tick");
const { parsePoolMultiResponse, fetchSolanaPoolsMulti, POOL_MULTI_MAX_ADDRESSES } = await import("@/lib/coingecko/pool-multi");
const { shapeScanRow, rawPoolAmounts, UNKNOWN_SAFETY_FACTS } = await import("@/lib/coingecko/pool-scan");
const { ScoutLogCard } = await import("@/components/cards/ScoutLogCard");
const outcomes = await import("./scout-outcomes");
const {
  SCOUT_FOLLOW_MAX,
  SCOUT_FOLLOW_MAX_AGE_MS,
  SCOUT_LIQUIDITY_GONE_FLOOR_USD,
  applyFollowUp,
  buildScoutOutcomes,
  followAge,
  followNewPools,
  formatPctChange,
  formatTokenPriceUsd,
  SCOUT_OUTCOMES_NEWEST_ONLY_NOTE,
  outcomesSummary,
  pctChange,
  pruneFollowed,
} = outcomes;
type SqlClient = import("@/lib/db/neon").SqlClient;
type PoolScanRow = import("./pool-scan-card").PoolScanRow;
type ScoutFollowedPool = import("./scout-outcomes").ScoutFollowedPool;

const T0 = Date.parse("2026-12-05T12:00:00.000Z");
const iso = (t: number) => new Date(t).toISOString();
const ORIGINAL_DATABASE_URL = process.env.DATABASE_URL;

/** A base58-looking 44-char address unique per n (no 0, O, I, l). */
function addr(prefix: string, n: number): string {
  return `${prefix}${"ABCDEFGHJKMNPQRSTUVWXYZ"[n % 23]}${String(n).replace(/0/g, "z")}`.padEnd(44, "x").slice(0, 44);
}

function row(n: number, overrides: Partial<PoolScanRow> = {}): PoolScanRow {
  return {
    pair: `T${n} / SOL`,
    dexName: "PumpSwap",
    poolAddress: addr("Paws", n),
    tokenSymbol: `T${n}`,
    tokenMint: addr("Mint", n),
    poolCreatedAt: "2026-12-05T09:00:00Z",
    liquidityUsd: 100_000,
    volume24hUsd: 200_000,
    priceUsd: 0.002,
    mintAuthority: "revoked",
    freezeAuthority: "revoked",
    top10HoldersPct: 40,
    holdersCount: 900,
    gtScore: 80,
    riskTag: "no_flags",
    flags: [],
    swapSymbol: null,
    ...overrides,
  };
}

const live = (rows: PoolScanRow[], at = T0) => ({ mode: "new" as const, dataFreshness: "live" as const, asOf: iso(at), rows });

function followed(n: number, firstSeenAt: number, overrides: Partial<ScoutFollowedPool> = {}): ScoutFollowedPool {
  return {
    poolAddress: addr("Paws", n),
    tokenMint: addr("Mint", n),
    pool: `pool name "T${n} / SOL"`,
    mint: "mint Mint…xxxx",
    firstSeenAt: iso(firstSeenAt),
    firstFlagCount: 0,
    firstTag: "0 of 6 flags",
    firstLiquidityUsd: 100_000,
    firstPriceUsd: 0.002,
    lastLiquidityUsd: null,
    lastPriceUsd: null,
    lastCheckedAt: null,
    status: "awaiting_check",
    ...overrides,
  };
}

describe("following new pools", () => {
  it("records first-sight liquidity, price and flag tag; skips rows without a pool address and pools already followed", () => {
    const flagged = row(2, { riskTag: "caution", flags: ["Top 10 holders own 61%", "Liquidity under $10K"], liquidityUsd: 9_000, priceUsd: null });
    const list = followNewPools([], [row(1), flagged, row(3, { poolAddress: null })], iso(T0), T0);
    expect(list.map((p) => p.poolAddress)).toEqual([addr("Paws", 1), addr("Paws", 2)]);
    expect(list[0]).toMatchObject({ firstLiquidityUsd: 100_000, firstPriceUsd: 0.002, firstFlagCount: 0, firstTag: "0 of 6 flags", status: "awaiting_check", lastCheckedAt: null, pool: 'pool name "T1 / SOL"' });
    expect(list[1]).toMatchObject({ firstLiquidityUsd: 9_000, firstPriceUsd: null, firstFlagCount: 2, firstTag: "2 of 6 flags" });
    const again = followNewPools(list, [row(1, { liquidityUsd: 1 })], iso(T0 + 60_000), T0 + 60_000);
    expect(again).toHaveLength(2);
    expect(again.find((p) => p.poolAddress === addr("Paws", 1))).toMatchObject({ firstLiquidityUsd: 100_000, firstSeenAt: iso(T0) });
    const unchecked = followNewPools([], [row(4, { riskTag: "unchecked", flags: [] })], iso(T0), T0)[0];
    expect(unchecked).toMatchObject({ firstFlagCount: null, firstTag: "Not checked" });
  });

  it("caps the list at the 30 most recent first sightings and drops pools first seen more than 48 h ago", () => {
    expect(SCOUT_FOLLOW_MAX).toBe(30);
    expect(SCOUT_FOLLOW_MAX_AGE_MS).toBe(48 * 60 * 60 * 1000);
    const many = Array.from({ length: 40 }, (_, i) => followed(i + 1, T0 - i * 60_000));
    const capped = pruneFollowed(many, T0);
    expect(capped).toHaveLength(30);
    expect(capped[0]?.poolAddress).toBe(addr("Paws", 1));
    expect(capped.at(-1)?.poolAddress).toBe(addr("Paws", 30));

    const old = followed(90, T0 - SCOUT_FOLLOW_MAX_AGE_MS - 1);
    const edge = followed(91, T0 - SCOUT_FOLLOW_MAX_AGE_MS);
    expect(pruneFollowed([old, edge], T0).map((p) => p.poolAddress)).toEqual([edge.poolAddress]);
    // New sightings push the oldest out.
    const full = Array.from({ length: 30 }, (_, i) => followed(i + 1, T0 - (i + 1) * 60_000));
    const next = followNewPools(full, [row(77)], iso(T0), T0);
    expect(next).toHaveLength(30);
    expect(next[0]?.poolAddress).toBe(addr("Paws", 77));
    expect(next.some((p) => p.poolAddress === addr("Paws", 30))).toBe(false);
  });

  it("starts following only pools logged as new: never the baseline's starting list", () => {
    const base = advanceScoutFeed(createScoutFeed("new"), live([row(1), row(2)]), T0);
    expect(base.status).toBe("baseline");
    expect(base.feed.followed).toBeUndefined();
    const next = advanceScoutFeed(base.feed, live([row(1), row(2), row(3, { liquidityUsd: 42_000, priceUsd: 0.5 })], T0 + 60_001), T0 + 60_001);
    expect(next.status).toBe("changes");
    expect(next.feed.followed?.map((p) => p.poolAddress)).toEqual([addr("Paws", 3)]);
    expect(next.feed.followed?.[0]).toMatchObject({ firstLiquidityUsd: 42_000, firstPriceUsd: 0.5, firstSeenAt: iso(T0 + 60_001) });
    // A scan with no new pool keeps the list as it is.
    const quiet = advanceScoutFeed(next.feed, live([row(1), row(2), row(3)], T0 + 120_002), T0 + 120_002);
    expect(quiet.feed.followed).toBe(next.feed.followed);
  });
});

describe("newest-pools feed only", () => {
  const trending = (rows: PoolScanRow[], at = T0) => ({ mode: "trending" as const, dataFreshness: "live" as const, asOf: iso(at), rows });

  it("a trending scan that logs new pools follows none of them", () => {
    const base = advanceScoutFeed(createScoutFeed("trending"), trending([row(1)]), T0);
    const next = advanceScoutFeed(base.feed, trending([row(1), row(2), row(3)], T0 + 60_001), T0 + 60_001);
    expect(next.status).toBe("changes");
    expect(next.feed.events.filter((e) => e.kind === "new_pool")).toHaveLength(2);
    expect(next.feed.followed).toBeUndefined();
    expect("followed" in next.feed).toBe(false);
  });

  it("the trending card and MCP output say outcomes are tracked on the newest-pools feed only, ignoring any stored trending rows", () => {
    // A trending row stored by the earlier build could hold followed pools: the view ignores them.
    const stale = { ...createScoutFeed("trending"), followed: [followed(1, T0)], followCheckedAt: iso(T0) };
    const props = buildScoutLogProps(stale, trending([row(1)], T0), "no_changes", 0, { now: T0 });
    expect(props.outcomes).toEqual({ state: "newest_feed_only", rows: [], summary: null, lastCheckedAt: null, note: SCOUT_OUTCOMES_NEWEST_ONLY_NOTE });
    expect(SCOUT_OUTCOMES_NEWEST_ONLY_NOTE).toBe("Outcomes are tracked on the newest-pools feed only (/scout), not on the trending feed.");
    const html = renderToStaticMarkup(React.createElement(ScoutLogCard, props));
    expect(html).toContain("Outcomes are tracked on the newest-pools feed only (/scout), not on the trending feed.");
    expect(html).not.toContain("No followed pools yet");
    expect(html).not.toContain('data-testid="scout-outcome-row"');
    expect(buildScoutOutcomes("trending", [followed(1, T0)], iso(T0), true, T0).state).toBe("newest_feed_only");
  });
});

describe("then vs now", () => {
  const checkedAt = iso(T0 + 3_600_000);

  it("marks tracked, under the floor, and not returned, and lets a pool come back", () => {
    const list = [followed(1, T0), followed(2, T0), followed(3, T0)];
    const readings = new Map([
      [addr("Paws", 1), { liquidityUsd: 40_000, priceUsd: 0.003 }],
      [addr("Paws", 2), { liquidityUsd: SCOUT_LIQUIDITY_GONE_FLOOR_USD - 1, priceUsd: 0.0001 }],
    ]);
    const [a, b, c] = applyFollowUp(list, readings, checkedAt);
    expect(a).toMatchObject({ status: "tracked", lastLiquidityUsd: 40_000, lastPriceUsd: 0.003, lastCheckedAt: checkedAt });
    expect(a?.goneReason).toBeUndefined();
    expect(b).toMatchObject({ status: "liquidity_gone", goneReason: "under_floor", lastLiquidityUsd: 999 });
    // Not returned: the last measured values are kept, not zeroed.
    expect(c).toMatchObject({ status: "liquidity_gone", goneReason: "not_returned", lastLiquidityUsd: null, lastCheckedAt: checkedAt });

    const back = applyFollowUp([b!], new Map([[addr("Paws", 2), { liquidityUsd: 5_000, priceUsd: 0.001 }]]), iso(T0 + 7_200_000))[0];
    expect(back?.status).toBe("tracked");
    expect(back?.goneReason).toBeUndefined();
    // Exactly at the floor is still tracked.
    expect(applyFollowUp([followed(4, T0)], new Map([[addr("Paws", 4), { liquidityUsd: SCOUT_LIQUIDITY_GONE_FLOOR_USD, priceUsd: null }]]), checkedAt)[0]?.status).toBe("tracked");
  });

  it("computes percent changes, the age, and a summary from stored rows only", () => {
    expect(pctChange(100_000, 40_000)).toBeCloseTo(-60, 10);
    expect(pctChange(0.002, 0.003)).toBeCloseTo(50, 10);
    expect(pctChange(0, 5)).toBeNull();
    expect(pctChange(null, 5)).toBeNull();
    expect(pctChange(5, null)).toBeNull();
    expect(formatPctChange(-60)).toBe("−60.0%");
    expect(formatPctChange(12.345)).toBe("+12.3%");
    expect(formatPctChange(null)).toBe("n/a");
    // Plain decimals at any magnitude, never exponent form.
    expect(formatTokenPriceUsd(0.0000000466672456)).toBe("$0.0000000467");
    expect(formatTokenPriceUsd(5.3182574536209e-7)).toBe("$0.000000532");
    expect(formatTokenPriceUsd(0.00024389767)).toBe("$0.000244");
    expect(formatTokenPriceUsd(0.5)).toBe("$0.500");
    // Trailing zeros kept: a then-vs-now pair reads at one precision.
    expect(formatTokenPriceUsd(0.00010018)).toBe("$0.000100");
    expect(formatTokenPriceUsd(0.0000985)).toBe("$0.0000985");
    expect(formatTokenPriceUsd(1234.5)).toBe("$1,234.50");
    expect(formatTokenPriceUsd(0)).toBe("$0.00");
    expect(formatTokenPriceUsd(null)).toBe("n/a");
    for (const v of [1e-6, 4.67e-8, 1e-12, 0.000001234]) expect(formatTokenPriceUsd(v)).not.toMatch(/e/i);
    // The card prints a sub-1e-6 price in plain decimals (the MONA row of the live run).
    const mona = applyFollowUp([followed(7, T0, { firstPriceUsd: 0.00008948713083 })], new Map([[addr("Paws", 7), { liquidityUsd: 0.0113, priceUsd: 0.0000000466672456 }]]), iso(T0 + 600_000));
    const monaProps = buildScoutLogProps({ ...createScoutFeed("new"), followed: mona, followCheckedAt: iso(T0 + 600_000) }, live([row(1)], T0 + 600_000), "no_changes", 0, { now: T0 + 600_000 });
    const monaHtml = renderToStaticMarkup(React.createElement(ScoutLogCard, monaProps));
    expect(monaHtml).toContain("$0.0000895 → $0.0000000467");
    expect(monaHtml).not.toMatch(/\$\d(\.\d+)?e-\d/);
    expect(followAge(iso(T0), T0 + 45 * 60_000)).toBe("45 min");
    expect(followAge(iso(T0), T0 + (5 * 60 + 10) * 60_000)).toBe("5h 10m");
    expect(followAge(iso(T0), T0 + 27 * 3_600_000)).toBe("1d 3h");

    const list = applyFollowUp(
      [followed(1, T0), followed(2, T0), followed(3, T0), followed(4, T0)],
      new Map([
        [addr("Paws", 1), { liquidityUsd: 40_000, priceUsd: 0.001 }], // −60%
        [addr("Paws", 2), { liquidityUsd: 90_000, priceUsd: 0.002 }], // −10%
        [addr("Paws", 4), { liquidityUsd: 500, priceUsd: 0.00001 }], // under the floor, −99.5%
      ]),
      checkedAt,
    );
    expect(outcomesSummary(list)).toBe(
      "Of 4 pool(s) first seen and re-checked, 2 lost more than half their liquidity since first sight; 1 no longer returned by CoinGecko.",
    );
    expect(outcomesSummary([followed(9, T0)])).toBeNull();

    const view = buildScoutOutcomes("new", [...list, followed(5, T0)], checkedAt, true, T0 + 3_600_000);
    expect(view.state).toBe("tracked");
    const byPool = new Map(view.rows.map((r) => [r.poolAddress, r]));
    expect(byPool.get(addr("Paws", 1))).toMatchObject({ liquidityThenUsd: 100_000, liquidityNowUsd: 40_000, priceThenUsd: 0.002, priceNowUsd: 0.001, age: "1h 0m", firstTag: "0 of 6 flags", statusText: "Tracked" });
    expect(byPool.get(addr("Paws", 1))?.liquidityChangePct).toBeCloseTo(-60, 10);
    expect(byPool.get(addr("Paws", 1))?.priceChangePct).toBeCloseTo(-50, 10);
    // Not returned: no invented change.
    expect(byPool.get(addr("Paws", 3))).toMatchObject({ liquidityChangePct: null, priceChangePct: null, statusText: "Not returned by CoinGecko at the last check" });
    expect(byPool.get(addr("Paws", 4))?.statusText).toBe("Reserves under $1,000 at the last check");
    // Not re-checked yet: no "now" values.
    expect(byPool.get(addr("Paws", 5))).toMatchObject({ liquidityNowUsd: null, priceNowUsd: null, liquidityChangePct: null, statusText: "Not re-checked yet" });
    expect(view.note).toContain("Not investment advice");
    expect(JSON.stringify(view)).not.toMatch(/\b(rug|scam)/i);
  });

  it("shows no outcomes without live data or followed pools", () => {
    expect(buildScoutOutcomes("new", undefined, undefined, false, T0)).toMatchObject({ state: "no_live_data", rows: [], summary: null });
    expect(buildScoutOutcomes("new", undefined, undefined, false, T0).note).toContain("No outcomes are tracked without live CoinGecko data");
    expect(buildScoutOutcomes("new", [], null, true, T0)).toMatchObject({ state: "none_yet", rows: [] });
    // Expired entries are not shown.
    expect(buildScoutOutcomes("new", [followed(1, T0 - SCOUT_FOLLOW_MAX_AGE_MS - 1)], null, true, T0).rows).toEqual([]);
    // Saved sample: stored rows are not shown next to recorded data.
    expect(buildScoutOutcomes("new", [followed(1, T0)], iso(T0), false, T0)).toMatchObject({ state: "no_live_data", rows: [] });
  });
});

describe("batched CoinGecko read", () => {
  const A = addr("Paws", 1);
  const B = addr("Paws", 2);
  const mintA = addr("Mint", 1);
  const mintB = addr("Mint", 2);
  const payload = {
    data: [
      {
        id: `solana_${A}`,
        attributes: { address: A, reserve_in_usd: "12345.6", base_token_price_usd: "0.0042", quote_token_price_usd: "140.1" },
        relationships: { base_token: { data: { id: `solana_${mintA}` } }, quote_token: { data: { id: `solana_${WRAPPED_SOL_MINT}` } } },
      },
      {
        // The followed token is the quote side here.
        id: `solana_${B}`,
        attributes: { address: B, reserve_in_usd: "", base_token_price_usd: "140.1", quote_token_price_usd: "0.77" },
        relationships: { base_token: { data: { id: `solana_${WRAPPED_SOL_MINT}` } }, quote_token: { data: { id: `solana_${mintB}` } } },
      },
      { id: "solana_other", attributes: { address: addr("Paws", 9), reserve_in_usd: "1" } },
    ],
  };

  it("picks the followed token's side, keeps missing reserves null, ignores addresses it did not ask for", () => {
    const map = parsePoolMultiResponse(payload, new Map([[A, mintA], [B, mintB]]));
    expect(map?.get(A)).toEqual({ liquidityUsd: 12345.6, priceUsd: 0.0042 });
    expect(map?.get(B)).toEqual({ liquidityUsd: null, priceUsd: 0.77 });
    expect(map?.has(addr("Paws", 9))).toBe(false);
    // No mint: no price guessed.
    expect(parsePoolMultiResponse(payload, new Map([[A, null]]))?.get(A)).toEqual({ liquidityUsd: 12345.6, priceUsd: null });
    expect(parsePoolMultiResponse({}, new Map())).toBeNull();
    expect(parsePoolMultiResponse(null, new Map())).toBeNull();
  });

  it("makes ONE request for every followed pool, comma-separated on the solana network", async () => {
    const calls: Array<{ addresses: string; network: string }> = [];
    const client = {
      onchain: { networks: { pools: { multi: { getAddresses: async (addresses: string, p: { network: string }) => (calls.push({ addresses, network: p.network }), payload) } } } },
    } as unknown as Coingecko;
    const list = Array.from({ length: 30 }, (_, i) => ({ poolAddress: addr("Paws", i + 1), tokenMint: addr("Mint", i + 1) }));
    const map = await fetchSolanaPoolsMulti(client, list);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.network).toBe("solana");
    expect(calls[0]?.addresses.split(",")).toHaveLength(30);
    expect(map?.get(A)?.liquidityUsd).toBe(12345.6);
    expect(POOL_MULTI_MAX_ADDRESSES).toBe(50);
    expect(SCOUT_FOLLOW_MAX).toBeLessThanOrEqual(POOL_MULTI_MAX_ADDRESSES);
  });

  it("scan rows carry the scanned side's price from the same pool list payload", () => {
    const amounts = rawPoolAmounts({ data: [{ id: "p", attributes: { reserve_in_usd: "9000", volume_usd: { h24: "1" }, base_token_price_usd: "140", quote_token_price_usd: "0.5" } }] }).get("p")!;
    const pool = {
      id: "p", address: A, name: "X / SOL", dexName: "Raydium", baseSymbol: "SOL", quoteSymbol: "X",
      baseTokenAddress: WRAPPED_SOL_MINT, quoteTokenAddress: mintA, poolCreatedAt: null,
    } as unknown as Parameters<typeof shapeScanRow>[0];
    expect(shapeScanRow(pool, UNKNOWN_SAFETY_FACTS, amounts).priceUsd).toBe(0.5);
    const flipped = { ...pool, baseSymbol: "X", quoteSymbol: "SOL", baseTokenAddress: mintA, quoteTokenAddress: WRAPPED_SOL_MINT } as typeof pool;
    expect(shapeScanRow(flipped, UNKNOWN_SAFETY_FACTS, amounts).priceUsd).toBe(140);
    // Amounts read without prices (older callers) leave the field absent.
    expect("priceUsd" in shapeScanRow(pool, UNKNOWN_SAFETY_FACTS, { liquidityUsd: 1, volume24hUsd: 1 })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Store: back-compat, compare-and-set, non-live refusal
// ---------------------------------------------------------------------------

interface Row {
  version: number;
  feed: unknown;
}

function fakeNeon(options: { beforeUpdate?: (table: Map<string, Row>) => void } = {}) {
  const table = new Map<string, Row>();
  const client: SqlClient = async (strings, ...values) => {
    const text = strings.join("$").replace(/\s+/g, " ").trim();
    if (text.startsWith("CREATE TABLE")) return [];
    if (text.startsWith("SELECT version, feed FROM anonl_scout_feed")) {
      const r = table.get(String(values[0]));
      return r ? [{ version: r.version, feed: r.feed }] : [];
    }
    if (text.startsWith("INSERT INTO anonl_scout_feed")) {
      const [mode, json] = values;
      if (table.has(String(mode))) return [];
      table.set(String(mode), { version: 1, feed: JSON.parse(String(json)) });
      return [{ version: 1 }];
    }
    if (text.startsWith("UPDATE anonl_scout_feed")) {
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
  return { table, factory: () => client };
}

const POOL_A = { address: addr("Paws", 11), mint: addr("Mint", 11), reserve: "84000", price: "0.004" };
const POOL_B = { address: addr("Paws", 12), mint: addr("Mint", 12), reserve: "50000", price: "0.010" };
type FakePool = typeof POOL_A;

/** Megafilter + token info + pools/multi, counting multi calls. */
function cgClient(pools: () => FakePool[], multi: () => FakePool[] | "fail") {
  const counts = { multi: 0 };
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
            get: async (mint: string) => ({
              data: { id: `solana_${mint}`, type: "token", attributes: { address: mint, gt_score: 80.5, mint_authority: "no", freeze_authority: "no", holders: { count: 1234, distribution_percentage: { top_10: "20" } } } },
            }),
          },
        },
        pools: {
          multi: {
            getAddresses: async () => {
              counts.multi += 1;
              const out = multi();
              if (out === "fail") throw new Error("429 Too Many Requests");
              return { data: out.map(item) };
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

describe("scout outcomes in the store", () => {
  beforeEach(() => {
    now = T0;
    Date.now = () => now;
    process.env.DATABASE_URL = "postgres://fake:fake@localhost:5432/fake";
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

  it("reads a row stored before outcomes existed (no followed fields) and writes followed back", async () => {
    const db = fakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const legacy = advanceScoutFeed(createScoutFeed("new"), live([row(1)]), T0).feed;
    db.table.set("new", { version: 3, feed: JSON.parse(JSON.stringify(legacy)) });
    expect(Object.keys(db.table.get("new")!.feed as object)).not.toContain("followed");

    const read = await readScoutFeed("new");
    expect(read).toMatchObject({ backend: "postgres", version: 3 });
    expect(read.feed.scansCompared).toBe(1);
    expect(read.feed.followed).toBeUndefined();
    expect(buildScoutLogProps(read.feed, live([row(1)]), "from_store").outcomes?.state).toBe("none_yet");

    const withFollowed = { ...read.feed, followed: [followed(1, T0)], followCheckedAt: null };
    expect(await writeScoutFeed(withFollowed, 3)).toBe("written");
    const again = await readScoutFeed("new");
    expect(again.version).toBe(4);
    expect(again.feed.followed).toEqual([followed(1, T0)]);
  });

  it("end to end: a pool logged as new is followed, then re-read by the tick with ONE call and stored then vs now", async () => {
    const db = fakeNeon();
    setSqlClientFactoryForTests(db.factory);
    let pools = [POOL_A];
    let multi: FakePool[] | "fail" = [];
    const { client, counts } = cgClient(() => pools, () => multi);

    await fetchScoutLog({ client }); // baseline
    pools = [POOL_A, POOL_B];
    now += SCOUT_LOG_TTL_MS + 1;
    getCoinGeckoCache().invalidate();
    const second = await fetchScoutLog({ client });
    expect(second.props.status).toBe("changes");
    const storedFollowed = (db.table.get("new")!.feed as { followed: ScoutFollowedPool[] }).followed;
    expect(storedFollowed.map((p) => p.poolAddress)).toEqual([POOL_B.address]);
    expect(storedFollowed[0]).toMatchObject({ firstLiquidityUsd: 50_000, firstPriceUsd: 0.01, firstTag: "0 of 6 flags", status: "awaiting_check" });
    expect(second.props.outcomes?.rows[0]?.statusText).toBe("Not re-checked yet");

    // The tick's follow-up: B lost 70% of its reserves and 40% of its price.
    now += 30 * 60_000;
    multi = [{ ...POOL_B, reserve: "15000", price: "0.006" }];
    const step = await followUpScoutPools({ client });
    expect(step).toMatchObject({ status: "checked", coingeckoCalls: 1, followed: 1, tracked: 1, liquidityGone: 0, storageBackend: "postgres" });
    expect(counts.multi).toBe(1);
    const row3 = db.table.get("new")!;
    expect(row3.version).toBe(3);
    const pool = (row3.feed as { followed: ScoutFollowedPool[]; followCheckedAt: string }).followed[0];
    expect(pool).toMatchObject({ lastLiquidityUsd: 15_000, lastPriceUsd: 0.006, status: "tracked", lastCheckedAt: iso(now) });

    // The card built from the stored feed shows then vs now.
    const feed = (await readScoutFeed("new")).feed;
    const props = buildScoutLogProps(feed, live([row(1)], now), "from_store", 0, { scope: "database", now });
    const r = props.outcomes!.rows[0]!;
    expect(r).toMatchObject({ liquidityThenUsd: 50_000, liquidityNowUsd: 15_000, age: "30 min" });
    expect(r.liquidityChangePct).toBeCloseTo(-70, 10);
    expect(r.priceChangePct).toBeCloseTo(-40, 10);
    expect(props.outcomes!.summary).toBe("Of 1 pool(s) first seen and re-checked, 1 lost more than half their liquidity since first sight.");
    expect(scoutLogSummary(props)).toContain("1 lost more than half their liquidity");

    const html = renderToStaticMarkup(React.createElement(ScoutLogCard, props));
    expect(html).toContain("Then vs now");
    expect(html).toContain("−70.0%");
    expect(html).toContain("−40.0%");
    expect(html).toContain("App-computed — not a CoinGecko field.");
    expect(html).toContain("Not investment advice");
    expect(html).toContain("https://www.coingecko.com");
    expect(html).not.toMatch(/\b(rug|scam)/i);
    expect(html).toContain("$0.0100 → $0.00600");

    // A second check within a minute makes no call.
    now += 30_000;
    expect(await followUpScoutPools({ client })).toMatchObject({ status: "recent", coingeckoCalls: 0 });
    expect(counts.multi).toBe(1);

    // Later CoinGecko no longer returns it.
    now += 10 * 60_000;
    multi = [];
    expect(await followUpScoutPools({ client })).toMatchObject({ status: "checked", liquidityGone: 1, tracked: 0 });
    const gone = (db.table.get("new")!.feed as { followed: ScoutFollowedPool[] }).followed[0];
    expect(gone).toMatchObject({ status: "liquidity_gone", goneReason: "not_returned", lastLiquidityUsd: 15_000 });
  });

  it("refuses non-live data: no key, a failed call or an unreadable payload store nothing", async () => {
    const db = fakeNeon();
    setSqlClientFactoryForTests(db.factory);
    const seeded = { ...createScoutFeed("new"), followed: [followed(1, T0)] };
    expect(await writeScoutFeed(seeded, null)).toBe("written");
    const before = JSON.stringify(db.table.get("new"));

    expect(await followUpScoutPools({ client: null })).toMatchObject({ status: "no_key", coingeckoCalls: 0 });
    const failing = cgClient(() => [], () => "fail");
    expect(await followUpScoutPools({ client: failing.client })).toMatchObject({ status: "not_live", coingeckoCalls: 1 });
    const garbage = { onchain: { networks: { pools: { multi: { getAddresses: async () => ({ error: "nope" }) } } } } } as unknown as Coingecko;
    expect(await followUpScoutPools({ client: garbage })).toMatchObject({ status: "not_live", coingeckoCalls: 1 });
    expect(JSON.stringify(db.table.get("new"))).toBe(before);

    // A keyless scan shows no outcomes at all.
    const keyless = await fetchScoutLog({ client: null });
    expect(keyless.props.dataFreshness).toBe("saved_sample");
    expect(keyless.props.outcomes).toMatchObject({ state: "no_live_data", rows: [], summary: null });
    const keylessHtml = renderToStaticMarkup(React.createElement(ScoutLogCard, keyless.props));
    expect(keylessHtml).toContain("No outcomes are tracked without live CoinGecko data");
    expect(keylessHtml).not.toContain('data-testid="scout-outcome-row"');
  });

  it("nothing followed: no call", async () => {
    setSqlClientFactoryForTests(fakeNeon().factory);
    const { client, counts } = cgClient(() => [], () => []);
    expect(await followUpScoutPools({ client })).toMatchObject({ status: "nothing_followed", coingeckoCalls: 0, followed: 0 });
    expect(counts.multi).toBe(0);
  });

  it("compare-and-set: a write that loses the race is re-applied once on the newer row, keeping the other writer's changes", async () => {
    let raced = false;
    const db = fakeNeon({
      beforeUpdate: (table) => {
        if (raced) return;
        raced = true;
        // Another instance's scan step wrote in between (scansCompared moved on).
        const r = table.get("new")!;
        r.version += 1;
        r.feed = { ...(r.feed as object), scansCompared: 9 };
      },
    });
    setSqlClientFactoryForTests(db.factory);
    expect(await writeScoutFeed({ ...createScoutFeed("new"), scansCompared: 1, followed: [followed(1, T0)] }, null)).toBe("written");
    const { client } = cgClient(() => [], () => [{ ...POOL_A, address: addr("Paws", 1), reserve: "20000" }]);
    now = T0 + 600_000;
    const out = await followUpScoutPools({ client });
    expect(out).toMatchObject({ status: "checked", coingeckoCalls: 1, storageBackend: "postgres" });
    const r = db.table.get("new")!;
    expect(r.version).toBe(3);
    expect(r.feed).toMatchObject({ scansCompared: 9, followCheckedAt: iso(now) });
    expect((r.feed as { followed: ScoutFollowedPool[] }).followed[0]).toMatchObject({ lastLiquidityUsd: 20_000, status: "tracked" });
  });

  it("a lost race against a newer check keeps the stored check (from_store)", async () => {
    const db = fakeNeon({
      beforeUpdate: (table) => {
        const r = table.get("new")!;
        r.version += 1;
        r.feed = { ...(r.feed as object), followCheckedAt: iso(T0 + 3_600_000) };
      },
    });
    setSqlClientFactoryForTests(db.factory);
    expect(await writeScoutFeed({ ...createScoutFeed("new"), followed: [followed(1, T0)] }, null)).toBe("written");
    const { client } = cgClient(() => [], () => []);
    now = T0 + 600_000;
    expect(await followUpScoutPools({ client })).toMatchObject({ status: "from_store", coingeckoCalls: 1 });
    expect((db.table.get("new")!.feed as { followCheckedAt: string }).followCheckedAt).toBe(iso(T0 + 3_600_000));
  });

  it("memory backend without DATABASE_URL", async () => {
    delete process.env.DATABASE_URL;
    resetMemoryFeeds();
    const { client } = cgClient(() => [POOL_A], () => []);
    await fetchScoutLog({ client });
    expect(await followUpScoutPools({ client })).toMatchObject({ status: "nothing_followed", storageBackend: "memory" });
  });

  it("the tick runs the follow-up first, then both modes, and counts every CoinGecko request it sent", async () => {
    delete process.env.DATABASE_URL;
    const order: string[] = [];
    const fakeLog = (async (opts: { mode?: "new" | "trending" }) => {
      order.push(`scan:${opts.mode}`);
      const feed = advanceScoutFeed(createScoutFeed(opts.mode ?? "new"), live([row(1)]), T0).feed;
      return { props: buildScoutLogProps(feed, live([row(1)]), "baseline", 0, { now: T0 }), storageBackend: "memory", added: 0 };
    }) as unknown as Parameters<typeof runScoutTick>[0];
    const fakeFollow = (async (opts: { mode?: string; client?: unknown }) => {
      order.push(`follow:${opts.mode}`);
      return { mode: "new", status: "checked", followed: 2, coingeckoCalls: 1, tracked: 2, liquidityGone: 0, storageBackend: "memory" };
    }) as unknown as Parameters<typeof runScoutTick>[1];
    const out = await runScoutTick(fakeLog, fakeFollow);
    expect(order).toEqual(["follow:new", "scan:new", "scan:trending"]);
    expect(out.followUp).toMatchObject({ status: "checked", coingeckoCalls: 1 });
    // The fakes send no HTTP requests through the tick's counting client.
    expect(out.coingeckoCalls).toBe(0);
  });
});
