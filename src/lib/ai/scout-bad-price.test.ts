/**
 * A price "gain" measured from a bad first-sight reading is never quoted or ranked.
 *
 * Seen on anonl.fun on 2026-12-09 22:05 UTC, after /scout, "which one gained the most?":
 * `"QBTC / SOL" ... price +193249951.0% since first sight 6h 21m ago ($0.000000674 → $1.30); its
 * liquidity +0.9%`. The rule lives in scout-outcomes.ts and is shared by the chat replies, the
 * scout card's outcome rows and the scorecard medians.
 */
import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ScoutLogCard } from "@/components/cards/ScoutLogCard";
import { largestScoutMove, scoutBadPriceNote, scoutMoveReply } from "./follow-up-replies";
import { POOL_SCAN_COMPUTED_DISCLAIMER } from "./pool-scan-card";
import { SCOUT_LOG_READ_ONLY_NOTE, type ScoutLogCardProps } from "./scout-log-card";
import { scoutPickedRow } from "./scout-log-follow-ups";
import {
  SCOUT_BAD_FIRST_PRICE_TEXT,
  SCOUT_IMPLAUSIBLE_PRICE_GAIN_PCT,
  SCOUT_INCONSISTENT_LIQUIDITY_MAX_PCT,
  SCOUT_INCONSISTENT_PRICE_GAIN_PCT,
  buildScoutOutcomes,
  hasBadFirstPriceReading,
  isImplausibleScoutPriceChange,
  plausiblePriceChangePct,
  type ScoutFollowedPool,
  type ScoutOutcomeRow,
} from "./scout-outcomes";
import { scorecardBucket } from "./scout-scorecard";

const POOL_A = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const POOL_B = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const POOL_C = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

const row = (over: Partial<ScoutOutcomeRow>): ScoutOutcomeRow => ({
  pool: 'pool name "AAA / SOL"', mint: "mint AAAA…AAAA", tokenMint: null, poolAddress: POOL_A, firstSeenAt: "2026-12-09T10:00:00.000Z", age: "2h 5m",
  firstTag: "1 of 6 flags", liquidityThenUsd: 80_000, liquidityNowUsd: 88_000, liquidityChangePct: 10, priceThenUsd: 0.001, priceNowUsd: 0.0012,
  priceChangePct: 20, lastCheckedAt: "2026-12-09T12:00:00.000Z", status: "tracked", statusText: "Tracked", ...over,
});
/** The production row, as props recorded before the rule still carry it. */
const QBTC = row({
  pool: 'pool name "QBTC / SOL"', mint: "mint QBTC…QBTC", poolAddress: POOL_B, age: "6h 21m", liquidityThenUsd: 50_000, liquidityNowUsd: 50_450,
  liquidityChangePct: 0.9, priceThenUsd: 0.000000674, priceNowUsd: 1.3, priceChangePct: 193_249_951,
});
const BBB = row({ pool: 'pool name "BBB / SOL"', mint: "mint BBBB…BBBB", poolAddress: POOL_C, priceChangePct: 310, priceNowUsd: 0.0041, liquidityChangePct: 12 });

const log = (rows: ScoutOutcomeRow[], over: Partial<ScoutLogCardProps> = {}): ScoutLogCardProps =>
  ({
    title: "Scout log · newest Solana pools", network: "solana", asOf: "2026-12-09T12:00:00.000Z", watchingSince: "2026-12-09T09:00:00.000Z", scansCompared: 4,
    lastScanAt: "2026-12-09T12:00:00.000Z", staleNote: null, status: "no_changes", events: [], watched: [], note: "", readOnlyNote: SCOUT_LOG_READ_ONLY_NOTE,
    dataFreshness: "live", mode: "new", attribution: "Data by CoinGecko API", computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
    outcomes: { state: rows.length ? "tracked" : "none_yet", rows, summary: null, lastCheckedAt: null, note: "" }, ...over,
  }) as ScoutLogCardProps;

describe("the plausibility rule", () => {
  test("the thresholds are the documented ones", () => {
    expect(SCOUT_IMPLAUSIBLE_PRICE_GAIN_PCT).toBe(100_000);
    expect(SCOUT_INCONSISTENT_PRICE_GAIN_PCT).toBe(10_000);
    expect(SCOUT_INCONSISTENT_LIQUIDITY_MAX_PCT).toBe(100);
  });

  test.each([
    // [price change %, liquidity change %, implausible]
    [193_249_951, 0.9, true],
    [100_000.1, 5_000, true],
    [100_000, 5_000, false],
    [50_000, 0.9, true],
    [50_000, -40, true],
    [10_000.1, 99.9, true],
    [50_000, 100, false],
    [50_000, 900, false],
    // Liquidity not measured: only the absolute ceiling applies.
    [50_000, null, false],
    [10_000, 0, false],
    [310, 12, false],
    [-99, -50, false],
    [null, 0.9, false],
  ] as const)("price %p%%, liquidity %p%% -> %p", (price, liquidity, implausible) => {
    expect(isImplausibleScoutPriceChange(price, liquidity)).toBe(implausible);
    expect(plausiblePriceChangePct(price, liquidity)).toBe(implausible ? null : price);
  });

  test("a row is read from its own then and now prices, with or without the stored figure", () => {
    expect(hasBadFirstPriceReading(QBTC)).toBe(true);
    expect(hasBadFirstPriceReading({ ...QBTC, priceChangePct: null })).toBe(true);
    expect(hasBadFirstPriceReading(BBB)).toBe(false);
    expect(hasBadFirstPriceReading(row({}))).toBe(false);
    // Not re-checked yet, or not returned at the last check: nothing was measured, so nothing is called bad.
    expect(hasBadFirstPriceReading({ ...QBTC, status: "awaiting_check", priceNowUsd: null, priceChangePct: null })).toBe(false);
    expect(hasBadFirstPriceReading({ ...QBTC, status: "liquidity_gone", priceChangePct: null })).toBe(false);
  });
});

describe("the stored outcomes never carry the figure", () => {
  const followed = (over: Partial<ScoutFollowedPool>): ScoutFollowedPool => ({
    poolAddress: POOL_A, tokenMint: null, pool: 'pool name "AAA / SOL"', mint: "mint AAAA…AAAA", firstSeenAt: "2026-12-09T10:00:00.000Z", firstFlagCount: 1,
    firstTag: "1 of 6 flags", firstLiquidityUsd: 80_000, firstPriceUsd: 0.001, lastLiquidityUsd: 88_000, lastPriceUsd: 0.0012,
    lastCheckedAt: "2026-12-09T12:00:00.000Z", status: "tracked", ...over,
  });
  const now = Date.parse("2026-12-09T12:05:00.000Z");
  const bad = followed({ poolAddress: POOL_B, pool: 'pool name "QBTC / SOL"', firstLiquidityUsd: 50_000, lastLiquidityUsd: 50_450, firstPriceUsd: 0.000000674, lastPriceUsd: 1.3 });

  test("buildScoutOutcomes leaves priceChangePct null for the bad reading and keeps every other figure", () => {
    const outcomes = buildScoutOutcomes("new", [followed({}), bad], "2026-12-09T12:00:00.000Z", true, now);
    const [good, qbtc] = [outcomes.rows.find((r) => r.poolAddress === POOL_A), outcomes.rows.find((r) => r.poolAddress === POOL_B)];
    expect(good?.priceChangePct).toBeCloseTo(20, 6);
    expect(good?.liquidityChangePct).toBeCloseTo(10, 6);
    expect(qbtc?.priceChangePct).toBeNull();
    expect(qbtc?.liquidityChangePct).toBeCloseTo(0.9, 6);
    expect(qbtc?.priceThenUsd).toBe(0.000000674);
    expect(qbtc?.priceNowUsd).toBe(1.3);
    expect(qbtc && hasBadFirstPriceReading(qbtc)).toBe(true);
    expect(JSON.stringify(outcomes)).not.toContain("19324");
  });

  test("the scorecard median leaves the bad reading out", () => {
    const pools = [bad, ...[10, 20, 30, 40, 50].map((gain, i) => followed({ poolAddress: `${POOL_C.slice(0, -1)}${i + 1}`, lastPriceUsd: 0.001 * (1 + gain / 100) }))];
    const bucket = scorecardBucket("all", "All", pools);
    expect(bucket.rechecked).toBe(6);
    expect(bucket.liquidityMeasured).toBe(6);
    expect(bucket.priceMeasured).toBe(5);
    expect(bucket.medianPriceChangePct).toBeCloseTo(30, 6);
  });
});

describe("chat replies after /scout", () => {
  test('"which one gained the most?": the bad reading is left out, said plainly, and the next pool is ranked', () => {
    const props = log([row({}), QBTC, BBB]);
    expect(largestScoutMove(props, "up")).toMatchObject({ metric: "price", pct: 310 });
    expect(largestScoutMove(props, "any")).toMatchObject({ metric: "price", pct: 310 });
    expect(largestScoutMove(props, "up", "price")?.row.pool).toBe('pool name "BBB / SOL"');
    const reply = scoutMoveReply(props, "up");
    expect(reply).toStartWith('Largest gain among the 3 pools the scout is following: "BBB / SOL" (mint BBBB…BBBB), price +310.0% since first sight 2h 5m ago ($0.00100 → $0.00410); its liquidity +12.0%.');
    expect(reply).toContain('Left out of price rankings: "QBTC / SOL" (mint QBTC…QBTC). Its first-sight price looks like a bad reading, not a gain');
    expect(reply).toContain("a price change above +100,000%, or above +10,000% while liquidity rose less than +100%");
    expect(reply).toContain("so no price change is quoted or ranked for it.");
    expect(reply).toContain("App-computed — not a CoinGecko field.");
    expect(reply).toContain("Data by CoinGecko API");
    expect(reply).toContain("not investment advice");
    for (const text of [reply, scoutMoveReply(props, "any"), scoutMoveReply(props, "up", "price"), scoutMoveReply(props, "any", "price")]) {
      expect(text).not.toContain("193249951");
      expect(text).not.toContain("193,249,951");
      expect(text).not.toContain("0.000000674");
      expect(text).toContain("QBTC / SOL");
    }
    // "inspect it" after the ranking names the same row the reply ranked.
    expect(scoutPickedRow(props, { kind: "move", direction: "up", metric: null })?.pool).toBe('pool name "BBB / SOL"');
  });

  test("the same holds for a row stored after the rule (no figure in the props at all)", () => {
    const props = log([row({}), { ...QBTC, priceChangePct: null }, BBB]);
    const reply = scoutMoveReply(props, "up");
    expect(reply).toContain('"BBB / SOL" (mint BBBB…BBBB), price +310.0%');
    expect(reply).toContain('Left out of price rankings: "QBTC / SOL" (mint QBTC…QBTC).');
  });

  test("only the bad reading has a price change: nothing to rank, and the reply says why", () => {
    const only = scoutMoveReply(log([QBTC]), "up", "price");
    expect(only).toStartWith("The scout has no measured price gain to rank yet");
    expect(only).toContain('Left out of price rankings: "QBTC / SOL" (mint QBTC…QBTC).');
    expect(only).not.toContain("193249951");
  });

  test("a liquidity ranking of that pool quotes no price for it, and a liquidity ask adds no price note", () => {
    const reply = scoutMoveReply(log([QBTC]), "up", "liquidity");
    expect(reply).toContain('"QBTC / SOL" (mint QBTC…QBTC), liquidity +0.9% since first sight 6h 21m ago ($50.0K → $50.5K); its first-sight price looks like a bad reading, so no price change is quoted.');
    expect(reply).not.toContain("Left out of price rankings");
    expect(reply).not.toContain("193249951");
  });

  test("several bad readings are named up to two, then counted; none means no note", () => {
    const more = (name: string) => ({ ...QBTC, pool: `pool name "${name} / SOL"`, mint: `mint ${name}…${name}` });
    expect(scoutBadPriceNote([row({}), BBB])).toBe("");
    const note = scoutBadPriceNote([QBTC, more("QETH"), more("QSOL")]);
    expect(note).toContain('Left out of price rankings: "QBTC / SOL" (mint QBTC…QBTC) and "QETH / SOL" (mint QETH…QETH) and 1 more.');
    expect(note).toContain("Their first-sight prices look like a bad reading");
    expect(note).toContain("ranked for them.");
  });

  test("an ordinary large gain is still ranked and quoted", () => {
    const big = row({ pool: 'pool name "RUN / SOL"', mint: "mint RUNN…RUNN", priceChangePct: 9_500, priceNowUsd: 0.096, liquidityChangePct: 4 });
    const reply = scoutMoveReply(log([row({}), big]), "up");
    expect(reply).toContain('"RUN / SOL" (mint RUNN…RUNN), price +9500.0%');
    expect(reply).not.toContain("Left out of price rankings");
  });
});

describe("the scout card's outcome rows", () => {
  const render = (rows: ScoutOutcomeRow[]) => renderToStaticMarkup(createElement(ScoutLogCard, log(rows)));

  test("the bad reading shows the shared wording and no percent figure; other rows are unchanged", () => {
    const html = render([row({}), QBTC, { ...QBTC, poolAddress: POOL_C, priceChangePct: null }]);
    expect(html.match(/data-testid="scout-outcome-bad-price"/g)).toHaveLength(2);
    expect(html).toContain(SCOUT_BAD_FIRST_PRICE_TEXT);
    expect(html).toContain("price now");
    expect(html).toContain("$1.30");
    expect(html).not.toContain("193249951");
    expect(html).not.toContain("0.000000674");
    // The ordinary row keeps then, now and its change.
    expect(html).toContain("$0.00100");
    expect(html).toContain("$0.00120");
    expect(html).toContain("+20.0%");
    // The liquidity change of the bad-reading row is still shown.
    expect(html).toContain("+0.9%");
  });

  test("a card with no bad reading has no such note", () => {
    const html = render([row({}), BBB]);
    expect(html).not.toContain("scout-outcome-bad-price");
    expect(html).not.toContain(SCOUT_BAD_FIRST_PRICE_TEXT);
    expect(html).toContain("+310.0%");
  });
});
