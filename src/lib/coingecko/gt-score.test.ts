import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { Coingecko } from "@coingecko/coingecko-typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { WRAPPED_SOL_MINT } from "@/contracts/solana";

mock.module("server-only", () => ({}));

const { getCoinGeckoCache } = await import("./cache");
const { extractSafetyFacts, parseGtScore, scanSolanaLongTailPools, SAMPLE_POOL_SCAN_ROWS } = await import("./pool-scan");
const { buildPoolScanCardProps, poolScanSummary } = await import("@/lib/ai/pool-scan-props");
const { GOOD_GT_SCORE_FLOOR, gtScoreRowNote, gtScoreStatus, PoolScanRowSchema } = await import("@/lib/ai/pool-scan-card");
const { PoolScanCard } = await import("@/components/cards/PoolScanCard");
const { ScoutLogCard } = await import("@/components/cards/ScoutLogCard");
const { baselineFrom, diffScan, needsConfirmation } = await import("@/lib/agents/scout-diff");
const { composeScoutPost, formatCycle, unconfirmedLine } = await import("@/lib/agents/scout-agent");
const { advanceScoutFeed, buildScoutLogProps, createScoutFeed, SCOUT_UNCONFIRMED_NOTE } = await import("@/lib/ai/scout-log-card");
type PoolScanRow = import("@/lib/ai/pool-scan-card").PoolScanRow;

const T0 = Date.parse("2026-12-05T18:00:00.000Z");
const MIN = 60_000;

function row(n: number, overrides: Partial<PoolScanRow> = {}): PoolScanRow {
  const id = String.fromCharCode(64 + n).repeat(36);
  return {
    pair: `T${n} / SOL`,
    dexName: "PumpSwap",
    poolAddress: `Pool${id}`.slice(0, 44),
    tokenSymbol: `T${n}`,
    tokenMint: `Mint${id}`.slice(0, 44),
    poolCreatedAt: "2026-12-05T17:00:00Z",
    liquidityUsd: 100_000,
    volume24hUsd: 200_000,
    mintAuthority: "revoked",
    freezeAuthority: "revoked",
    top10HoldersPct: 40,
    holdersCount: 900,
    gtScore: 80.2,
    riskTag: "no_flags",
    flags: [],
    swapSymbol: null,
    ...overrides,
  };
}

beforeEach(() => getCoinGeckoCache().invalidate());

describe("GT Score on scan rows", () => {
  it("reads gt_score from token info as returned, and only a 0-100 number", () => {
    const info = (gt: unknown) => ({ data: { attributes: { gt_score: gt, mint_authority: "no", freeze_authority: "no", holders: { count: 10 } } } });
    expect(extractSafetyFacts(info(58.16740259740259) as never).gtScore).toBe(58.16740259740259);
    expect(extractSafetyFacts(info(80) as never).gtScore).toBe(80);
    for (const bad of [undefined, null, "80", -1, 101, Number.NaN]) expect(extractSafetyFacts(info(bad) as never).gtScore).toBeNull();
    expect(parseGtScore(75)).toBe(75);
  });

  it("classifies the row's own score against the documented floor of 75", () => {
    expect(GOOD_GT_SCORE_FLOOR).toBe(75);
    expect(gtScoreStatus({ gtScore: 75 })).toBe("meets_floor");
    expect(gtScoreStatus({ gtScore: 74.99 })).toBe("below_floor");
    expect(gtScoreStatus({ gtScore: null })).toBe("missing");
    expect(gtScoreStatus({})).toBe("not_recorded");
    expect(gtScoreRowNote({ gtScore: 58.17 })).toBe(
      "GT Score 58.2 is below the 75 that checks=good_gt_score asks for; CoinGecko listed the pool anyway. The score is this token's own GT Score; good_gt_score is CoinGecko's filter on the pool list.",
    );
    expect(gtScoreRowNote({ gtScore: null })).toContain("not confirmed");
    expect(gtScoreRowNote({ gtScore: 80 })).toBeNull();
    expect(gtScoreRowNote({})).toBeNull();
  });

  it("carries each row's GT Score from the token info call it already makes: still 1 megafilter + at most 6 token info calls", async () => {
    const pools = Array.from({ length: 8 }, (_, i) => {
      const addr = `TestPoolG${i}`.padEnd(44, "g");
      const mint = `TestMintG${i}`.padEnd(44, "g");
      return {
        id: `solana_${addr}`, type: "pool",
        attributes: { address: addr, name: `G${i} / SOL`, pool_created_at: "2026-12-05T17:00:00Z", reserve_in_usd: "90000", volume_usd: { h24: "50000" }, price_change_percentage: {}, transactions: {} },
        relationships: { base_token: { data: { id: `solana_${mint}` } }, quote_token: { data: { id: `solana_${WRAPPED_SOL_MINT}` } }, dex: { data: { id: "pumpswap" } } },
      };
    });
    let megafilter = 0;
    const info: string[] = [];
    const client = {
      onchain: {
        pools: { megafilter: { get: async () => { megafilter += 1; return { data: pools, included: [] }; } } },
        networks: {
          tokens: {
            info: {
              get: async (mint: string) => {
                info.push(mint);
                const gt = mint.startsWith("TestMintG0") ? 58.17 : mint.startsWith("TestMintG1") ? undefined : 80.5;
                return { data: { attributes: { address: mint, gt_score: gt, mint_authority: "no", freeze_authority: "no", holders: { count: 500, distribution_percentage: { top_10: "20" } } } } };
              },
            },
          },
        },
      },
    } as unknown as Coingecko;
    const result = await scanSolanaLongTailPools({ client, mode: "new" });
    expect(megafilter).toBe(1);
    expect(info).toHaveLength(6);
    expect(result.rows.map((r) => r.gtScore)).toEqual([58.17, null, 80.5, 80.5, 80.5, 80.5]);
    const props = buildPoolScanCardProps(result);
    for (const r of props.rows) expect(PoolScanRowSchema.safeParse(r).success).toBe(true);
    expect(props.note).toContain("2 row(s) have their own GT Score below 75 or missing");
    expect(poolScanSummary(props)).toContain("2 of them have their own GT Score below 75 or missing");
  });

  it("the /scan card shows the score and says so on a row that does not meet the floor", () => {
    const props = buildPoolScanCardProps({
      mode: "new", checksUsed: "good_gt_score", dataFreshness: "live", asOf: "2026-12-05T18:33:51.000Z", missingSafetyFacts: 0,
      rows: [row(1, { gtScore: 58.17 }), row(2, { gtScore: null }), row(3, { gtScore: 80.25 })],
    });
    const html = renderToStaticMarkup(createElement(PoolScanCard, props));
    expect(html).toContain("GT Score");
    expect(html).toContain("58.2 &lt; 75");
    expect(html).toContain("GT Score 58.2 is below the 75 that checks=good_gt_score asks for; CoinGecko listed the pool anyway.");
    expect(html).toContain("Token GT Score");
    expect(html).toContain("Not returned");
    expect(html).toContain("80.3");
    expect(html).toContain("Data by CoinGecko API");
    expect(html).toContain("https://www.coingecko.com");
    expect(html).toContain("App-computed — not a CoinGecko field.");
  });

  it("the keyless recorded sample still renders, labelled, with its GT Score marked as not in the sample", () => {
    const props = buildPoolScanCardProps({
      mode: "new", checksUsed: "good_gt_score", dataFreshness: "saved_sample", asOf: "2026-12-05T18:30:30Z", missingSafetyFacts: 0,
      rows: SAMPLE_POOL_SCAN_ROWS.map((r) => ({ ...r, flags: [...r.flags] })),
    });
    const html = renderToStaticMarkup(createElement(PoolScanCard, props));
    expect(props.rows.length).toBeGreaterThan(0);
    expect(html).toContain("Saved sample · not live");
    expect(html).toContain("Not in sample");
    expect(html).not.toContain("CoinGecko listed the pool anyway");
    expect(html).toContain("Data by CoinGecko API");
    expect(html).toContain("App-computed — not a CoinGecko field.");
  });
});

describe("scout: a new pool is reported only when its own record backs the listing", () => {
  const base = () => baselineFrom([row(1), row(2)], null, T0, "new");

  it("a first-seen pool whose GT Score meets the floor is new at once", () => {
    const diff = diffScan(base(), [row(1), row(2), row(3, { gtScore: 75 })], T0 + MIN);
    expect(diff.newRows.map((r) => r.pair)).toEqual(["T3 / SOL"]);
    expect(diff.unconfirmedRows).toEqual([]);
  });

  it("below the floor or missing: unconfirmed, then new when the next scan lists it again", () => {
    for (const gtScore of [58.17, null]) {
      const steady = row(3, { gtScore });
      expect(needsConfirmation(steady)).toBe(true);
      const first = diffScan(base(), [row(1), row(2), steady], T0 + MIN);
      expect(first.newRows).toEqual([]);
      expect(first.unconfirmedRows.map((r) => r.pair)).toEqual(["T3 / SOL"]);
      const memory = baselineFrom([row(1), row(2), steady], base(), T0 + MIN);
      expect(memory.pools[steady.poolAddress as string]?.pending).toBe(true);
      const second = diffScan(memory, [row(1), row(2), steady], T0 + 16 * MIN);
      expect(second.newRows.map((r) => r.pair)).toEqual(["T3 / SOL"]);
      expect(second.unconfirmedRows).toEqual([]);
      // Reported once: the scan after that sees it as unchanged.
      const after = baselineFrom([row(1), row(2), steady], memory, T0 + 16 * MIN);
      expect(after.pools[steady.poolAddress as string]?.pending).toBeUndefined();
      const third = diffScan(after, [row(1), row(2), steady], T0 + 31 * MIN);
      expect(third.newRows).toEqual([]);
      expect(third.unchanged).toBe(3);
    }
  });

  it("an unconfirmed pool missing from the next scan is forgotten: no finding, no re-entry", () => {
    const steady = row(3, { gtScore: 58.17 });
    const memory = baselineFrom([row(1), row(2), steady], base(), T0 + MIN);
    const gone = diffScan(memory, [row(1), row(2)], T0 + 16 * MIN);
    expect(gone.newRows).toEqual([]);
    expect(gone.unconfirmedRows).toEqual([]);
    const forgotten = baselineFrom([row(1), row(2)], memory, T0 + 16 * MIN);
    expect(Object.keys(forgotten.pools)).not.toContain(steady.poolAddress);
    // Back later: unconfirmed again, never counted as "back in the top six".
    const back = diffScan(forgotten, [row(1), row(2), steady], T0 + 31 * MIN);
    expect(back.reentered).toBe(0);
    expect(back.unconfirmedRows.map((r) => r.pair)).toEqual(["T3 / SOL"]);
  });

  it("the baseline scan still lists its starting pools, whatever their score", () => {
    const first = diffScan(null, [row(1, { gtScore: 58 }), row(2)], T0);
    expect(first.newRows).toHaveLength(2);
    expect(first.unconfirmedRows).toEqual([]);
  });

  it("CLI: an unconfirmed pool is printed as unconfirmed and never posted; a backed new pool shows nothing extra", () => {
    const scan = { mode: "new" as const, dataFreshness: "live" as const, asOf: "2026-12-05T18:33:51.000Z", rows: [row(1), row(2), row(3, { gtScore: 58.17 })] };
    const diff = diffScan(base(), scan.rows, T0 + MIN);
    expect(composeScoutPost(scan, diff, false)).toEqual({ post: null, reason: "no_changes" });
    const line = unconfirmedLine(scan.rows[2] as PoolScanRow, scan.asOf);
    expect(line).toContain("GT Score 58.2 is below the 75 good_gt_score asks for");
    expect(line).toContain("unconfirmed: listed in this scan only");
    const text = formatCycle(
      { ok: true, dataFreshness: "live", rows: 3, diff: { new: 0, flagChanges: 0, metricMoves: 0, unchanged: 2, reentered: 0, unconfirmed: 1 }, unconfirmed: [line], post: null, reason: "no_changes" },
      { post: false },
    );
    expect(text).toContain("1 unconfirmed (listed once; reported if the next scan lists it again)");
    expect(text).toContain("unconfirmed, not posted:");
    const backed = composeScoutPost(scan, diffScan(base(), [row(1), row(2), row(4)], T0 + MIN), false);
    expect(backed.post).toContain('pool name "T4 / SOL"');
    expect(backed.post).not.toContain("GT Score");
  });

  it("in-app scout log: no event while unconfirmed, the watched row says so, one event once confirmed", () => {
    const steady = row(3, { gtScore: 58.17 });
    const scanAt = (min: number, rows: PoolScanRow[]) => ({ mode: "new" as const, dataFreshness: "live" as const, asOf: new Date(T0 + min * MIN).toISOString(), rows });
    let feed = advanceScoutFeed(createScoutFeed("new"), scanAt(0, [row(1), row(2)]), T0).feed;
    const first = advanceScoutFeed(feed, scanAt(1, [row(1), row(2), steady]), T0 + MIN);
    expect(first.added).toBe(0);
    expect(first.status).toBe("no_changes");
    const props = buildScoutLogProps(first.feed, scanAt(1, [row(1), row(2), steady]), first.status, first.added, { now: T0 + MIN });
    expect(props.watched[2]?.note).toBe(SCOUT_UNCONFIRMED_NOTE);
    const html = renderToStaticMarkup(createElement(ScoutLogCard, props));
    expect(html).toContain("Unconfirmed: listed once");
    feed = first.feed;
    const second = advanceScoutFeed(feed, scanAt(2, [row(1), row(2), steady]), T0 + 2 * MIN);
    expect(second.added).toBe(1);
    expect(second.feed.events[0]?.kind).toBe("new_pool");
    expect(second.feed.events[0]?.notes).toContain("GT Score 58.2, below the 75 good_gt_score asks for");
    expect(second.feed.events[0]?.notes[0]).toContain("listed in two consecutive scans");
    const confirmed = buildScoutLogProps(second.feed, scanAt(2, [row(1), row(2), steady]), second.status, second.added, { now: T0 + 2 * MIN });
    expect(confirmed.watched[2]?.note).toBe("GT Score 58.2, below the 75 good_gt_score asks for");
  });
});

describe("GT Score when token info failed vs. returned no score", () => {
  it("a failed token info call is info_unavailable, not 'returned no GT Score'", () => {
    expect(gtScoreStatus({ gtScore: null, riskTag: "unchecked" })).toBe("info_unavailable");
    expect(gtScoreStatus({ gtScore: null, riskTag: "no_flags" })).toBe("missing");
    const failed = gtScoreRowNote({ gtScore: null, riskTag: "unchecked" })!;
    expect(failed).toBe(
      "Token info unavailable: the CoinGecko token info call failed, so this token's own GT Score is unknown and passing the checks=good_gt_score pool-list filter is not confirmed.",
    );
    expect(failed).not.toContain("returned no GT Score");
    expect(gtScoreRowNote({ gtScore: null, riskTag: "caution" })).toBe(
      "CoinGecko token info returned no GT Score for this token, so passing the checks=good_gt_score pool-list filter is not confirmed by its own score.",
    );
  });

  it("the scan, card, chat line and scout keep the two apart", async () => {
    const pools = Array.from({ length: 3 }, (_, i) => {
      const addr = `TestPoolF${i}`.padEnd(44, "f");
      const mint = `TestMintF${i}`.padEnd(44, "f");
      return {
        id: `solana_${addr}`, type: "pool",
        attributes: { address: addr, name: `F${i} / SOL`, pool_created_at: "2026-12-05T17:00:00Z", reserve_in_usd: "90000", volume_usd: { h24: "50000" }, price_change_percentage: {}, transactions: {} },
        relationships: { base_token: { data: { id: `solana_${mint}` } }, quote_token: { data: { id: `solana_${WRAPPED_SOL_MINT}` } }, dex: { data: { id: "pumpswap" } } },
      };
    });
    const client = {
      onchain: {
        pools: { megafilter: { get: async () => ({ data: pools, included: [] }) } },
        networks: {
          tokens: {
            info: {
              get: async (mint: string) => {
                if (mint.startsWith("TestMintF0")) throw new Error("upstream 503");
                const gt = mint.startsWith("TestMintF1") ? undefined : 80.5;
                return { data: { attributes: { address: mint, gt_score: gt, mint_authority: "no", freeze_authority: "no", holders: { count: 500, distribution_percentage: { top_10: "20" } } } } };
              },
            },
          },
        },
      },
    } as unknown as Coingecko;
    const result = await scanSolanaLongTailPools({ client, mode: "new", bypassCache: true });
    expect(result.rows.map((r) => gtScoreStatus(r))).toEqual(["info_unavailable", "missing", "meets_floor"]);
    const props = buildPoolScanCardProps(result);
    expect(props.note).toContain("Safety facts unavailable for 1 row(s): token info unavailable, so their own GT Score is unknown too.");
    expect(props.note).toContain("1 row(s) have their own GT Score below 75 or missing from token info");
    const summary = poolScanSummary(props);
    expect(summary).toContain("1 of them have their own GT Score below 75 or missing from token info");
    expect(summary).toContain("Token info unavailable for 1 of them, so their own GT Score is unknown.");
    const html = renderToStaticMarkup(createElement(PoolScanCard, props));
    expect(html).toContain("Info unavailable");
    expect(html).toContain("Not returned");
    expect(html).toContain("Token info unavailable: the CoinGecko token info call failed");
    expect(html).toContain("CoinGecko token info returned no GT Score for this token");
    expect(html).toContain("checks=good_gt_score is CoinGecko&#x27;s filter on the pool list");
    expect(html).toContain("Data by CoinGecko API");
    expect(html).toContain("App-computed — not a CoinGecko field.");
    // A failed call still needs a second scan before the scout calls the pool new.
    expect(needsConfirmation(result.rows[0]!)).toBe(true);
    expect(needsConfirmation(result.rows[1]!)).toBe(true);
    expect(needsConfirmation(result.rows[2]!)).toBe(false);
  });
});
