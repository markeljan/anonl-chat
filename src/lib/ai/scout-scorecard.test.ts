import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import type { Coingecko } from "@coingecko/coingecko-typescript";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";

import { WRAPPED_SOL_MINT } from "@/contracts/solana";

mock.module("server-only", () => ({}));

const { setSqlClientFactoryForTests } = await import("@/lib/db/neon");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");
const { rememberFeedInMemory } = await import("./scout-feed-store");
const { advanceScoutFeed, buildScoutLogProps, createScoutFeed, ScoutLogCardPropsSchema } = await import("./scout-log-card");
const { fetchScoutLog, resetScoutFeeds } = await import("./scout-log-props");
const { followUpScoutPools } = await import("./scout-follow-up");
const { followNewPools, ScoutFollowedPoolSchema } = await import("./scout-outcomes");
const { buildScoutTeaser } = await import("./scout-teaser");
const { handleMcpRequest } = await import("@/lib/agents/mcp");
const { ScoutLogCard } = await import("@/components/cards/ScoutLogCard");
const { ScoutTeaserStrip } = await import("@/components/cards/ScoutTeaserStrip");
const sc = await import("./scout-scorecard");
const { buildScoutScorecard, flagBucket, gtBucket, median, scorecardBucket, SCORECARD_MIN_SAMPLE, formatBucketShare } = sc;
type ScoutFollowedPool = import("./scout-outcomes").ScoutFollowedPool;
type PoolScanRow = import("./pool-scan-card").PoolScanRow;
type ScoutScorecard = import("./scout-scorecard").ScoutScorecard;

const T0 = Date.parse("2026-12-05T12:00:00.000Z");
const iso = (t: number) => new Date(t).toISOString();
/** Words the scorecard must never use: it measures, it does not judge or advise. */
const VERDICT = /\b(accuracy|accurate|win rate|winrate|safe|safer|rug|rugged|scam|buy|sell|avoid|recommend)/i;

const ORIGINAL_DATABASE_URL = process.env.DATABASE_URL;
beforeEach(() => {
  delete process.env.DATABASE_URL;
  setSqlClientFactoryForTests(null);
});
afterEach(() => {
  if (ORIGINAL_DATABASE_URL !== undefined) process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;
});

function addr(prefix: string, n: number): string {
  return `${prefix}${"ABCDEFGHJKMNPQRSTUVWXYZ"[n % 23]}${String(n).replace(/0/g, "z")}`.padEnd(44, "x").slice(0, 44);
}

let seq = 0;
/** A re-checked followed pool: liquidity 100K -> `liq`, price 1 -> `price` (null = not checked yet). */
function pool(
  flags: number | null,
  gt: number | null | undefined,
  liq: number | null,
  price: number | null = 1,
  overrides: Partial<ScoutFollowedPool> = {},
): ScoutFollowedPool {
  const n = ++seq;
  const checked = liq !== null || overrides.status === "liquidity_gone";
  return {
    poolAddress: addr("Paws", n),
    tokenMint: addr("Mint", n),
    pool: `pool name "T${n} / SOL"`,
    mint: "mint Mint…xxxx",
    firstSeenAt: iso(T0 + n * 60_000),
    firstFlagCount: flags,
    firstTag: flags === null ? "Not checked" : `${flags} of 6 flags`,
    ...(gt === undefined ? {} : { firstGtScore: gt }),
    firstLiquidityUsd: 100_000,
    firstPriceUsd: 1,
    lastLiquidityUsd: liq,
    lastPriceUsd: checked ? price : null,
    lastCheckedAt: checked ? iso(T0 + 3 * 60 * 60_000 + n * 1000) : null,
    status: checked ? "tracked" : "awaiting_check",
    ...overrides,
  };
}

function bucket(card: ScoutScorecard, id: string) {
  const b = [...card.byFlags, ...card.byGtScore].find((x) => x.id === id);
  if (!b) throw new Error(`no bucket ${id}`);
  return b;
}

describe("scorecard grouping", () => {
  it("buckets flag counts as 0, 1-2, 3+ and not checked", () => {
    expect([0, 1, 2, 3, 6, null].map((f) => flagBucket({ firstFlagCount: f }))).toEqual([
      "flags_0",
      "flags_1_2",
      "flags_1_2",
      "flags_3_plus",
      "flags_3_plus",
      "flags_not_checked",
    ]);
  });

  it("buckets GT Score at the 75 floor, null as missing, absent as not recorded", () => {
    expect([100, 75, 74.9, 0, null, undefined].map((g) => gtBucket({ firstGtScore: g }))).toEqual([
      "gt_75_plus",
      "gt_75_plus",
      "gt_under_75",
      "gt_under_75",
      "gt_missing",
      "gt_not_recorded",
    ]);
  });

  it("median of odd and even lists, null when empty", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });

  it("counts gone and lost-half separately, keeps unchecked pools out of re-checked, and gives the window", () => {
    const list = [
      pool(0, 80, 120_000, 1.5), // +20% liq, +50% price
      pool(0, 80, 40_000, 0.5), // -60%: lost more than half
      pool(0, 80, null), // awaiting check
      pool(3, 40, 500, 0.1, { status: "liquidity_gone", goneReason: "under_floor" }), // gone (also -99.5%, counted once)
      pool(4, null, 80_000, 0.9, { status: "liquidity_gone", goneReason: "not_returned", lastLiquidityUsd: 80_000 }), // gone, no change measured
      pool(1, undefined, 100_000, 1),
    ];
    const card = buildScoutScorecard("new", list, true);
    expect(card).toMatchObject({ state: "observed", followed: 6, rechecked: 5 });
    expect(card.window.firstSeenFrom).toBe(list[0]!.firstSeenAt);
    expect(card.window.lastCheckedTo).toBe(list[5]!.lastCheckedAt);

    expect(bucket(card, "flags_0")).toMatchObject({ followed: 3, rechecked: 2, liquidityGone: 0, lostMoreThanHalf: 1, goneOrLostHalf: 1, liquidityMeasured: 2, smallSample: true });
    expect(bucket(card, "flags_3_plus")).toMatchObject({ followed: 2, rechecked: 2, liquidityGone: 2, lostMoreThanHalf: 0, goneOrLostHalf: 2, liquidityMeasured: 1, priceMeasured: 1 });
    expect(bucket(card, "flags_1_2")).toMatchObject({ followed: 1, rechecked: 1, goneOrLostHalf: 0 });
    expect(card.byFlags.map((b) => b.id)).toEqual(["flags_0", "flags_1_2", "flags_3_plus"]); // no "not checked" pool: bucket omitted

    expect(bucket(card, "gt_75_plus").followed).toBe(3);
    expect(bucket(card, "gt_under_75").followed).toBe(1);
    expect(bucket(card, "gt_missing").followed).toBe(1);
    expect(bucket(card, "gt_not_recorded").followed).toBe(1);

    expect(card.headline).toBe(
      "Liquidity gone or down more than half since first sight, by flags at first sight: 0 flags 1 of 2 · 1–2 flags 0 of 1 · 3+ flags 2 of 2 re-checked.",
    );
    expect(JSON.stringify(card)).not.toMatch(VERDICT);
    expect(sc.ScoutScorecardSchema.parse(card)).toEqual(card);
  });

  it("small-sample rule: no share and no median under 5 pools; both from 5", () => {
    const four = [pool(0, 80, 40_000), pool(0, 80, 90_000), pool(0, 80, 110_000), pool(0, 80, 130_000)];
    const small = scorecardBucket("flags_0", "0 flags", four);
    expect(small).toMatchObject({ rechecked: 4, goneOrLostHalf: 1, goneOrLostHalfPct: null, medianLiquidityChangePct: null, medianPriceChangePct: null, smallSample: true });
    expect(formatBucketShare(small)).toBe("1 of 4");

    const five = scorecardBucket("flags_0", "0 flags", [...four, pool(0, 80, 20_000, 0.5)]);
    expect(SCORECARD_MIN_SAMPLE).toBe(5);
    expect(five).toMatchObject({ rechecked: 5, goneOrLostHalf: 2, goneOrLostHalfPct: 40, smallSample: false });
    expect(five.medianLiquidityChangePct).toBeCloseTo(-10, 10); // -80, -60, -10, +10, +30
    expect(five.medianPriceChangePct).toBe(0); // 0, 0, 0, 0, -50
    expect(formatBucketShare(five)).toBe("2 of 5 (40%)");

    // Five followed but only four re-checked: still counts only.
    const fourChecked = scorecardBucket("flags_0", "0 flags", [...four, pool(0, 80, null)]);
    expect(fourChecked).toMatchObject({ followed: 5, rechecked: 4, goneOrLostHalfPct: null, smallSample: true });

    // Five re-checked but one not returned: the share is given, the medians (4 measured) are not.
    const notReturned = scorecardBucket("flags_0", "0 flags", [...four, pool(0, 80, 0, 1, { status: "liquidity_gone", goneReason: "not_returned" })]);
    expect(notReturned).toMatchObject({ rechecked: 5, liquidityMeasured: 4, goneOrLostHalfPct: 40, medianLiquidityChangePct: null });
  });

  it("no stored follow-ups, keyless, saved sample and trending give no numbers", () => {
    for (const card of [
      buildScoutScorecard("new", [], true),
      buildScoutScorecard("new", [pool(0, 80, 40_000)], false),
      buildScoutScorecard("trending", [pool(0, 80, 40_000)], true),
    ]) {
      expect(card).toMatchObject({ followed: 0, rechecked: 0, byFlags: [], byGtScore: [], headline: null, window: { firstSeenFrom: null, lastCheckedTo: null } });
      expect(card.attribution).toBe("Data by CoinGecko API");
      expect(card.computedDisclaimer).toBe("App-computed — not a CoinGecko field.");
    }
    expect(buildScoutScorecard("new", [], true).state).toBe("none_yet");
    expect(buildScoutScorecard("new", [], true).note).toContain("No followed pools yet");
    expect(buildScoutScorecard("new", [pool(0, 80, 40_000)], false)).toMatchObject({ state: "no_live_data" });
    expect(buildScoutScorecard("new", [pool(0, 80, 40_000)], false).note).toContain("never from the saved sample");
  });
});

describe("stored GT Score", () => {
  it("followNewPools stores the token's GT Score at first sight; rows stored without it still parse", () => {
    const rows = [
      { pair: "A / SOL", poolAddress: addr("Paws", 91), tokenMint: addr("Mint", 91), liquidityUsd: 1, priceUsd: 1, riskTag: "no_flags" as const, flags: [], gtScore: 82 },
      { pair: "B / SOL", poolAddress: addr("Paws", 92), tokenMint: addr("Mint", 92), liquidityUsd: 1, priceUsd: 1, riskTag: "unchecked" as const, flags: [], gtScore: null },
      { pair: "C / SOL", poolAddress: addr("Paws", 93), tokenMint: addr("Mint", 93), liquidityUsd: 1, priceUsd: 1, riskTag: "no_flags" as const, flags: [] },
    ];
    const list = followNewPools([], rows, iso(T0), T0);
    const by = new Map(list.map((p) => [p.poolAddress, p]));
    expect(by.get(addr("Paws", 91))!.firstGtScore).toBe(82);
    expect(by.get(addr("Paws", 92))!.firstGtScore).toBeNull();
    expect("firstGtScore" in by.get(addr("Paws", 93))!).toBe(false);

    const legacy = { ...list[0]! } as Record<string, unknown>;
    delete legacy.firstGtScore;
    expect(ScoutFollowedPoolSchema.safeParse(legacy).success).toBe(true);
    expect(gtBucket(ScoutFollowedPoolSchema.parse(legacy))).toBe("gt_not_recorded");
  });
});

const live = (rows: PoolScanRow[], at = T0) => ({ mode: "new" as const, dataFreshness: "live" as const, asOf: iso(at), rows });
const sample = { mode: "new" as const, dataFreshness: "saved_sample" as const, asOf: "2026-12-01T00:00:00.000Z", rows: [] as PoolScanRow[] };

describe("scorecard on the /scout card", () => {
  it("observed: Scorecard section below then vs now, counts, attribution and disclaimer", () => {
    const list = [pool(0, 80, 40_000), pool(0, 80, 120_000), pool(2, 60, 500, 0.1, { status: "liquidity_gone", goneReason: "under_floor" }), pool(null, null, null)];
    const now = T0 + 4 * 60 * 60_000;
    const feed = { ...createScoutFeed("new"), followed: list, followCheckedAt: iso(now) };
    const props = buildScoutLogProps(feed, live([], now), "no_changes", 0, { now });
    expect(ScoutLogCardPropsSchema.parse(props).scorecard?.state).toBe("observed");
    expect(props.scorecard).toMatchObject({ followed: 4, rechecked: 3 });

    const html = renderToStaticMarkup(React.createElement(ScoutLogCard, props));
    expect(html).toContain('data-testid="scout-scorecard" data-state="observed"');
    expect(html.indexOf('data-testid="scout-scorecard"')).toBeGreaterThan(html.indexOf('data-testid="scout-outcomes"'));
    expect(html).toContain("By flags at first sight");
    expect(html).toContain("By the token&#x27;s GT Score at first sight");
    expect(html).toContain('data-bucket="flags_not_checked"');
    expect(html).toContain("small sample: counts only");
    expect(html).toContain("together 1 of 2");
    expect(html).not.toMatch(/together \d+ of \d+ \(\d+%/); // no share on fewer than 5
    expect(html).not.toContain("median liq");
    expect(html).toContain(`window ${sc.formatScorecardTime(list[0]!.firstSeenAt)} to 2026-12-05 15:00 UTC`);
    const section = html.slice(html.indexOf('data-testid="scout-scorecard"'));
    expect(section).toContain('href="https://www.coingecko.com"');
    expect(section).toContain("Data by CoinGecko API");
    expect(section).toContain("App-computed — not a CoinGecko field.");
    expect(section.slice(0, section.indexOf("</section>"))).not.toMatch(VERDICT);
  });

  it("no stored follow-ups: 'No followed pools yet' and no numbers", () => {
    const props = buildScoutLogProps(createScoutFeed("new"), live([], T0), "baseline", 0, { now: T0 });
    const html = renderToStaticMarkup(React.createElement(ScoutLogCard, props));
    expect(html).toContain('data-testid="scout-scorecard" data-state="none_yet"');
    expect(html).toContain("No followed pools yet");
    expect(html).not.toContain('data-testid="scout-scorecard-bucket"');
    expect(html).not.toContain(" re-checked ·");
    const section = html.slice(html.indexOf('data-testid="scout-scorecard"'));
    expect(section).toContain("Data by CoinGecko API");
    expect(section).toContain("App-computed — not a CoinGecko field.");
  });

  it("saved sample: stored follow-ups are never scored next to recorded rows", () => {
    const feed = { ...createScoutFeed("new"), followed: [pool(0, 80, 40_000)], followCheckedAt: iso(T0) };
    const props = buildScoutLogProps(feed, sample, "not_live", 0, { now: T0 });
    expect(props.scorecard).toMatchObject({ state: "no_live_data", followed: 0, byFlags: [] });
    const html = renderToStaticMarkup(React.createElement(ScoutLogCard, props));
    expect(html).toContain("No followed pools yet");
    expect(html).not.toContain('data-testid="scout-scorecard-bucket"');
  });

  it("props recorded before the scorecard existed still parse and render", () => {
    const props = buildScoutLogProps(createScoutFeed("new"), live([], T0), "baseline", 0, { now: T0 });
    const legacy = { ...props } as Record<string, unknown>;
    delete legacy.scorecard;
    const parsed = ScoutLogCardPropsSchema.parse(legacy);
    expect(parsed.scorecard).toBeUndefined();
    expect(renderToStaticMarkup(React.createElement(ScoutLogCard, parsed))).not.toContain("scout-scorecard");
  });
});

describe("scorecard in the first-screen strip", () => {
  it("one line from the stored feed, hidden below sm so the 390 px first screen does not move; never for the sample", () => {
    const base = advanceScoutFeed(createScoutFeed("new"), live([]), T0).feed;
    const scanned = { ...base, lastScanAt: iso(T0), memory: { pools: { x: { seenAt: iso(T0), checked: true, flagIds: [] } } } } as unknown as typeof base;
    const noFollow = buildScoutTeaser(scanned, T0)!;
    expect(noFollow.source).toBe("stored_log");
    expect(noFollow.scorecard).toBeNull();

    const withFollow = buildScoutTeaser({ ...scanned, followed: [pool(0, 80, 40_000), pool(3, 40, 90_000)] }, T0 + 60 * 60_000)!;
    expect(withFollow.scorecard).toBe("Scorecard: 2 of 2 followed pools re-checked; liquidity gone or down more than half: 0 flags 1 of 1 · 3+ flags 0 of 1");
    const html = renderToStaticMarkup(React.createElement(ScoutTeaserStrip, { teaser: withFollow, onRun: () => {} }));
    expect(html).toMatch(/data-testid="scout-teaser-scorecard" class="[^"]*\bhidden\b[^"]*\bsm:block\b/);
    expect(html).toContain("Data by CoinGecko API");
    expect(html).toContain("App-computed — not a CoinGecko field.");

    const fromSample = buildScoutTeaser(null, T0)!;
    expect(fromSample.source).toBe("saved_sample");
    expect(fromSample.scorecard ?? null).toBeNull();
    expect(renderToStaticMarkup(React.createElement(ScoutTeaserStrip, { teaser: fromSample, onRun: () => {} }))).not.toContain("scout-teaser-scorecard");
  });
});

// ---------------------------------------------------------------------------
// MCP: anonl_scout_log carries `scorecard`, computed from the stored follow-ups (no extra call)
// ---------------------------------------------------------------------------

const POOL_A = { address: addr("Paws", 41), mint: addr("Mint", 41), reserve: "84000", price: "0.004" };
const POOL_B = { address: addr("Paws", 42), mint: addr("Mint", 42), reserve: "50000", price: "0.010" };
type FakePool = typeof POOL_A;

function cgClient(pools: () => FakePool[], multi: () => FakePool[]) {
  const counts = { calls: 0 };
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
            counts.calls += 1;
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
              counts.calls += 1;
              return {
                data: { id: `solana_${mint}`, type: "token", attributes: { address: mint, gt_score: 80.5, mint_authority: "no", freeze_authority: "no", holders: { count: 1234, distribution_percentage: { top_10: "20" } } } },
              };
            },
          },
        },
        pools: {
          multi: {
            getAddresses: async () => {
              counts.calls += 1;
              return { data: multi().map(item) };
            },
          },
        },
      },
    },
  } as unknown as Coingecko;
  return { client, counts };
}

describe("anonl_scout_log scorecard", () => {
  const realNow = Date.now;
  let now = T0;
  beforeEach(() => {
    now = T0;
    Date.now = () => now;
    getCoinGeckoCache().invalidate();
    resetScoutFeeds();
  });
  afterEach(() => {
    Date.now = realNow;
    resetScoutFeeds();
  });

  async function mcpScoutLog(): Promise<Record<string, unknown>> {
    const res = await handleMcpRequest({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "anonl_scout_log", arguments: { mode: "new" } } });
    const result = (res.json as { result: { structuredContent: Record<string, unknown>; isError: boolean } }).result;
    expect(result.isError).toBe(false);
    return result.structuredContent;
  }

  it("returns the scorecard of the stored follow-ups, with the GT Score recorded at first sight", async () => {
    let pools = [POOL_A];
    const { client, counts } = cgClient(() => pools, () => [{ ...POOL_B, reserve: "15000", price: "0.006" }]);
    await fetchScoutLog({ client }); // baseline
    pools = [POOL_A, POOL_B];
    now += 61_000;
    getCoinGeckoCache().invalidate();
    await fetchScoutLog({ client }); // B logged as new and followed
    now += 30 * 60_000;
    expect(await followUpScoutPools({ client })).toMatchObject({ status: "checked", coingeckoCalls: 1 });
    now += 61_000;
    getCoinGeckoCache().invalidate();
    await fetchScoutLog({ client }); // the result the MCP call reads from the shared 60s cache
    const callsBefore = counts.calls;

    const out = await mcpScoutLog();
    expect(counts.calls).toBe(callsBefore); // no CoinGecko call for the scorecard
    const scorecard = out.scorecard as ScoutScorecard;
    expect(scorecard).toMatchObject({
      state: "observed",
      followed: 1,
      rechecked: 1,
      minSample: 5,
      attribution: "Data by CoinGecko API",
      attributionUrl: "https://www.coingecko.com",
      computedDisclaimer: "App-computed — not a CoinGecko field.",
    });
    expect(bucket(scorecard, "flags_0")).toMatchObject({ followed: 1, rechecked: 1, lostMoreThanHalf: 1, goneOrLostHalf: 1, goneOrLostHalfPct: null, smallSample: true });
    expect(bucket(scorecard, "gt_75_plus")).toMatchObject({ followed: 1 });
    expect(scorecard.window.firstSeenFrom).toBe(iso(T0 + 61_000));
    expect(JSON.stringify(scorecard)).not.toMatch(VERDICT);
    // Field trial 2: when followed pools exist in outcomes.rows, untrustedText.fields covers outcomes.rows[].pool,
    // and outcomes/scorecard notes self-explain lostMoreThanHalf (liquidity, not price) and liquidity_gone ($1,000).
    expect((out.untrustedText as { fields: string[] }).fields).toContain("outcomes.rows[].pool");
    expect((out.outcomes as { note: string }).note).toContain("awaiting_check");
    expect((out.outcomes as { note: string }).note).toContain("$1,000");
    expect(scorecard.note).toContain("lostMoreThanHalf = liquidity down >50% (not price)");
    expect(scorecard.note).toContain("$1,000");
  });

  it("keyless: scorecard says no followed pools and carries no numbers, even with follow-ups in memory", async () => {
    rememberFeedInMemory({ ...createScoutFeed("new"), followed: [pool(0, 80, 40_000)], followCheckedAt: iso(T0) });
    const prev = { key: process.env.COINGECKO_API_KEY, pro: process.env.COINGECKO_PRO_API_KEY };
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    try {
      const out = await mcpScoutLog();
      expect(out.dataFreshness).toBe("saved_sample");
      expect(out.scorecard).toMatchObject({ state: "no_live_data", followed: 0, rechecked: 0, byFlags: [], byGtScore: [], headline: null });
      expect((out.scorecard as ScoutScorecard).note).toContain("No followed pools yet");
    } finally {
      if (prev.key !== undefined) process.env.COINGECKO_API_KEY = prev.key;
      if (prev.pro !== undefined) process.env.COINGECKO_PRO_API_KEY = prev.pro;
    }
  });
});
