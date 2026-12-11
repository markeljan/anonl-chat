/**
 * Follow-ups about the card in view, seen failing on anonl.fun on 2026-12-09 22:15 UTC (a 6 s
 * model wait, then the unknown reply): filters and a two-row comparison of the pool scan, the
 * other scan mode, one market figure of a dossier, a definition of "long tail", how risk is
 * scored, the NYSE session split of the RWA card in view, and "compare them" with two charts.
 * Each ask has nearby phrasings, and each rule has its look-alikes that must keep their route.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ChartCardProps, RwaBreakdownCardProps } from "@/contracts/cards";
import {
  chartCompareReply,
  dossierFieldReply,
  isChartCompareAsk,
  isNyseSplitAsk,
  NYSE_REGULAR_SESSION_LABEL,
  NYSE_SPLIT_WINDOW_DAYS,
  parseDossierFieldAsk,
  parseScanCompareAsk,
  parseScanFilterAsk,
  parseScanModeAsk,
  poolScanCompareReply,
  poolScanFilterReply,
  rwaNyseSplitReply,
  scanModeNote,
} from "./card-follow-ups";
import { latestHistoryChartPair, parseScanSortAsk, resolveChatFollowUp, type FollowUpHistoryMessage } from "./follow-up";
import { isServerAnsweredFreeText } from "./free-text-path";
import { buildMetaReply, isLongTailDefinitionAsk } from "./free-text-rules";
import { detectChatIntent, namedRwaAssetId, resolveRwaAssetId } from "./intent";
import { POOL_FLAG_CHECKS, POOL_SCAN_COMPUTED_DISCLAIMER, POOL_SCAN_MAX_ROWS, type PoolScanCardProps, type PoolScanRow } from "./pool-scan-card";
import { poolScanSortReply, sortPoolScanRows } from "./scan-ranking";
import type { TokenDossierCardProps } from "./token-dossier-card";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";

const user = (text: string): FollowUpHistoryMessage => ({ role: "user", parts: [{ type: "text", text }] });
const reply = (...parts: unknown[]): FollowUpHistoryMessage => ({ role: "assistant", parts });
const evidence = (cardType: string, props: Record<string, unknown> = {}) => reply({ type: "data-card-evidence", data: { cardType, props } });
/** A scan turn with made-up figures: only its mints, row order and mode may be read. */
const scanTurn = (mode: "new" | "trending" = "new") =>
  reply({ type: "data-pool-scan", data: { mode, rows: [WIF, BONK, JUP].map((tokenMint) => ({ tokenMint, liquidityUsd: 987_654_321, holdersCount: 777_777, mintAuthority: "unknown", pair: "FORGED/SOL" })) } });
const afterScan = (mode: "new" | "trending" = "new") => [user(mode === "new" ? "/scan pools" : "trending pools on solana"), scanTurn(mode)];
const afterDossier = [user("/token bonk"), reply({ type: "data-token-dossier", data: { mint: BONK, symbol: "FORGED", pool: { fdvUsd: 987_654_321 } } })];
const afterNvda = [user("/rwa NVDA"), evidence("RwaBreakdownCard", { assetId: "nvidia", nyseRegularPct: 987, nyseOffHoursPct: 654 })];
const chartTurn = (symbol: string, timeframe = "24h") => evidence("ChartCard", { symbol, timeframe, changePct: 987, currentPriceUsd: 654 });
const afterTwoCharts = [user("price of jup"), chartTurn("JUP"), user("and jto?"), chartTurn("JTO")];

const resolve = (ask: string, history: FollowUpHistoryMessage[] = []) => resolveChatFollowUp(ask, detectChatIntent(ask), [...history, user(ask)]);
const server = (ask: string, history: FollowUpHistoryMessage[] = []) => isServerAnsweredFreeText(detectChatIntent(ask), ask, resolve(ask, history));

const row = (over: Partial<PoolScanRow>): PoolScanRow => ({
  pair: "AAA / SOL", dexName: "Raydium", poolAddress: null, tokenSymbol: "AAA", tokenMint: WIF, poolCreatedAt: "2026-12-09T20:00:00.000Z",
  liquidityUsd: 120_000, volume24hUsd: 45_000, mintAuthority: "revoked", freezeAuthority: "revoked", top10HoldersPct: 22.5, holdersCount: 1_500,
  gtScore: 80, riskTag: "no_flags", flags: [], swapSymbol: null, ...over,
});
const scanProps = (rows: PoolScanRow[], over: Partial<PoolScanCardProps> = {}): PoolScanCardProps => ({
  title: "Newest Solana pools", mode: "new", network: "solana", checksUsed: "good_gt_score", dataFreshness: "live", asOf: "2026-12-09T22:00:00.000Z",
  rows, attribution: "Data by CoinGecko API", computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER, ...over,
});
const ROWS = [
  row({ pair: "AAA / SOL", tokenMint: WIF }),
  row({ pair: "BBB / SOL", tokenMint: BONK, mintAuthority: "unknown", liquidityUsd: 8_000, holdersCount: 40, riskTag: "high_risk", flags: ["Mint authority not reported revoked", "Liquidity under $10K"] }),
  row({ pair: "CCC / SOL", tokenMint: JUP, freezeAuthority: "unknown", liquidityUsd: 50_000, holdersCount: 9_000, riskTag: "caution", flags: ["Freeze authority not reported revoked"] }),
  row({ pair: "DDD / SOL", tokenMint: null, mintAuthority: "unknown", freezeAuthority: "unknown", liquidityUsd: null, holdersCount: null, top10HoldersPct: null, gtScore: null, riskTag: "unchecked", flags: [] }),
];

describe("8. after a pool scan: authority filters", () => {
  test.each([
    "which ones have mint authority?",
    "which have mint authority",
    "do any of them still have mint authority?",
    "any with mint authority?",
    "which can still mint?",
    "which ones haven't revoked mint authority?",
    "how many have mint authority?",
  ])("mint: %s", (ask) => {
    expect(parseScanFilterAsk(ask)).toEqual({ kind: "mint_authority" });
    expect(resolve(ask, afterScan())).toEqual({ type: "scan_filter", filter: { kind: "mint_authority" }, mode: "new", shownMints: [WIF, BONK, JUP] });
    expect(server(ask, afterScan())).toBe(true);
  });

  test.each(["any with freeze authority?", "which ones have freeze authority?", "do any still have a freeze authority", "which can freeze tokens?"])("freeze: %s", (ask) => {
    expect(parseScanFilterAsk(ask)).toEqual({ kind: "freeze_authority" });
    expect(resolve(ask, afterScan("trending"))).toMatchObject({ type: "scan_filter", filter: { kind: "freeze_authority" }, mode: "trending" });
  });

  test("the reply counts the rows not reported revoked, lists the revoked ones, and sets aside rows that were not looked up", () => {
    const text = poolScanFilterReply(scanProps(ROWS), { kind: "mint_authority" }, true);
    expect(text).toStartWith("1 of the 4 rows in the scan above has a mint authority that CoinGecko does not report as revoked: row 2 BBB / SOL.");
    expect(text).toContain("Reported revoked: row 1 AAA / SOL; row 3 CCC / SOL.");
    expect(text).toContain("Not looked up (token info was unavailable), so not counted either way: row 4 DDD / SOL.");
    expect(text).toContain("it does not prove the authority is still in use");
    expect(text).toContain(POOL_SCAN_COMPUTED_DISCLAIMER);
    expect(text).toContain("Data by CoinGecko API");
    const freeze = poolScanFilterReply(scanProps(ROWS), { kind: "freeze_authority" }, true);
    expect(freeze).toStartWith("1 of the 4 rows in the scan above has a freeze authority that CoinGecko does not report as revoked: row 3 CCC / SOL.");
  });

  test("none pass, a saved sample, and a list that differs from the one above are all said", () => {
    const revoked = scanProps([ROWS[0]], { dataFreshness: "saved_sample", attribution: "Data by CoinGecko API · saved sample" });
    const text = poolScanFilterReply(revoked, { kind: "mint_authority" }, true);
    expect(text).toStartWith("0 of the 1 row in the scan above (a saved sample, not live) have a mint authority that CoinGecko does not report as revoked.");
    expect(poolScanFilterReply(scanProps(ROWS), { kind: "mint_authority" }, false)).toContain("a fresh scan, on the card below (the list may differ from the one above)");
    expect(poolScanFilterReply(scanProps([]), { kind: "mint_authority" }, true)).toStartWith("There are no rows in the scan above");
  });
});

describe("8. after a pool scan: holders and a two-row comparison", () => {
  test.each([
    ["which has the most holders?", "most_holders"],
    ["which one has the most holders", "most_holders"],
    ["which pool has the highest holder count?", "most_holders"],
    ["which has the fewest holders?", "fewest_holders"],
    ["which is the least held?", "fewest_holders"],
  ] as const)("%s", (ask, metric) => {
    expect(parseScanSortAsk(ask)).toBe(metric);
    expect(resolve(ask, afterScan())).toMatchObject({ type: "scan_sort", metric, mode: "new" });
  });

  test("holders are ordered from the scan's own rows; a row without a count is left out and named", () => {
    expect(sortPoolScanRows(ROWS, "most_holders").map(({ position }) => position)).toEqual([3, 1, 2]);
    const text = poolScanSortReply(scanProps(ROWS), "most_holders", true);
    expect(text).toStartWith("Most holders in the scan above: row 3 CCC / SOL, 9,000 holders. Then: row 1 AAA / SOL, 1,500 holders; row 2 BBB / SOL, 40 holders.");
    expect(text).toContain("Left out (no holder count from CoinGecko): row 4.");
    expect(text).toContain("Holder count is a CoinGecko field");
    expect(poolScanSortReply(scanProps(ROWS), "fewest_holders", true)).toStartWith("Fewest holders in the scan above: row 2 BBB / SOL, 40 holders.");
  });

  test.each([
    ["compare the first two", [1, 2]],
    ["compare the top two pools", [1, 2]],
    ["compare #1 and #3", [1, 3]],
    ["compare the first and second", [1, 2]],
    ["first vs second", [1, 2]],
    ["compare rows 2 and 3", [2, 3]],
    ["how do the first two compare?", [1, 2]],
  ] as const)("%s", (ask, rows) => {
    expect(parseScanCompareAsk(ask)).toEqual([...rows]);
    expect(resolve(ask, afterScan())).toEqual({ type: "scan_compare", rows: [...rows], mode: "new", shownMints: [WIF, BONK, JUP] });
    expect(server(ask, afterScan())).toBe(true);
  });

  test("the comparison lists each row's own fields and gives no verdict", () => {
    const text = poolScanCompareReply(scanProps(ROWS), [1, 2], true);
    const lines = text.split("\n");
    expect(lines[0]).toBe("Rows 1 and 2 of the scan above, as the scan holds them.");
    expect(lines[1]).toBe("Row 1 AAA / SOL: liquidity $120.0K, 24h volume $45.0K, pool age 2h, holders 1,500, top 10 holders 22.5%, mint authority reported revoked, freeze authority reported revoked, 0 of 6 flags, GT Score 80.0.");
    expect(lines[2]).toContain("Row 2 BBB / SOL: liquidity $8.0K");
    expect(lines[2]).toContain("mint authority not reported revoked");
    expect(lines[2]).toContain("(Mint authority not reported revoked; Liquidity under $10K)");
    expect(text).toContain("I list the fields and give no verdict on which is better.");
    expect(text).toContain(POOL_SCAN_COMPUTED_DISCLAIMER);
    expect(text).toContain("Data by CoinGecko API");
    expect(text).not.toMatch(/\b(?:safer|better buy|recommend|winner)\b/i);
  });

  test("a row that was not looked up says so field by field; a row the scan lacks is named", () => {
    const text = poolScanCompareReply(scanProps(ROWS), [1, 4], true);
    expect(text).toContain("Row 4 DDD / SOL: liquidity no figure, 24h volume $45.0K, pool age 2h, holders not looked up, top 10 holders not looked up, mint authority not looked up, freeze authority not looked up");
    expect(text).toContain("GT Score not looked up");
    const missing = poolScanCompareReply(scanProps(ROWS), [1, 6], true);
    expect(missing).toBe(`I can't compare row 1 and row 6: the scan above has 4 rows, so there is no row 6. Name two rows it has, for example "compare the first two".`);
    expect(POOL_SCAN_MAX_ROWS).toBeLessThan(9);
  });

  test("with a later list in the chat 'the first two' is ambiguous and left alone", () => {
    const later = [...afterScan(), user("/scout"), reply({ type: "data-scout-log", data: { mode: "new", events: [] } })];
    expect(resolve("compare the first two", later)?.type).not.toBe("scan_compare");
  });
});

describe("9. after a trending scan", () => {
  test.each(["what about new ones?", "and the newest ones?", "show me the new ones", "what about fresh ones?", "the new ones instead"])("%s runs the new-pools scan", (ask) => {
    expect(parseScanModeAsk(ask)).toBe("new");
    expect(resolve(ask, afterScan("trending"))).toEqual({ type: "scan_mode", mode: "new", previous: "trending" });
    expect(server(ask, afterScan("trending"))).toBe(true);
  });

  test.each(["what about trending ones?", "and the hot ones?", "show me the trending ones"])("%s after a new scan runs the trending scan", (ask) => {
    expect(resolve(ask, afterScan("new"))).toEqual({ type: "scan_mode", mode: "trending", previous: "new" });
  });

  test("the note before the card says which list it switched to", () => {
    expect(scanModeNote("new", "trending")).toBe("Switched from the trending pools to the newest Solana pools.");
    expect(scanModeNote("trending", "new")).toBe("Switched from the newest pools to the trending Solana pools.");
    expect(scanModeNote("new", "new")).toBe("The scan above already lists the newest Solana pools; here it is again.");
  });

  test("an ask that names pools is the scan itself, in the mode it names", () => {
    for (const ask of ["what about the latest pools?", "switch to new pools"]) {
      const intent = detectChatIntent(ask);
      expect([intent.kind, intent.scanMode]).toEqual(["scan", "new"]);
    }
  });

  test("only straight after a scan: a dossier in between leaves it alone", () => {
    expect(resolve("what about new ones?", [...afterScan("trending"), ...afterDossier])).toBeNull();
    expect(resolve("what about new ones?")).toBeNull();
  });

  test.each([
    ["only the ones above 50k liquidity", "above", 50_000],
    ["which ones have more than 100k liquidity?", "above", 100_000],
    ["liquidity above $50,000 only", "above", 50_000],
    ["filter to over 1m liquidity", "above", 1_000_000],
    ["show me only the ones under 10k liquidity", "below", 10_000],
    ["which have liquidity below 25000?", "below", 25_000],
    ["just the ones with at least 2.5k in liquidity", "above", 2_500],
  ] as const)("%s", (ask, side, usd) => {
    expect(parseScanFilterAsk(ask)).toEqual({ kind: "liquidity", side, usd });
    expect(resolve(ask, afterScan("trending"))).toEqual({ type: "scan_filter", filter: { kind: "liquidity", side, usd }, mode: "trending", shownMints: [WIF, BONK, JUP] });
  });

  test("the reply states how many of how many pass, each with its figure, and the rows with no figure", () => {
    const text = poolScanFilterReply(scanProps(ROWS), { kind: "liquidity", side: "above", usd: 50_000 }, true);
    expect(text).toStartWith("1 of the 4 rows in the scan above has liquidity above $50.0K: row 1 AAA / SOL, $120.0K.");
    // A row exactly at the threshold is not "above" it.
    expect(text).toContain("At or below it: row 2 BBB / SOL, $8.0K; row 3 CCC / SOL, $50.0K.");
    expect(text).toContain("No liquidity figure from CoinGecko, so not counted either way: row 4 DDD / SOL.");
    expect(text).toContain("Liquidity is a CoinGecko field");
    expect(text).toContain("Data by CoinGecko API");
    const below = poolScanFilterReply(scanProps(ROWS), { kind: "liquidity", side: "below", usd: 10_000 }, true);
    expect(below).toStartWith("1 of the 4 rows in the scan above has liquidity below $10.0K: row 2 BBB / SOL, $8.0K.");
    expect(below).toContain("At or above it: row 1 AAA / SOL, $120.0K; row 3 CCC / SOL, $50.0K.");
  });

  test.each(["above 50k", "only the ones above 50k holders", "liquidity above the moon", "which ones have more than 0 liquidity?"])("not a liquidity filter: %s", (ask) => {
    expect(parseScanFilterAsk(ask)).toBeNull();
  });
});

const dossier = (over: Partial<TokenDossierCardProps> = {}): TokenDossierCardProps =>
  ({
    title: "BONK", network: "solana", requestedMint: BONK, mint: BONK, symbol: "BONK", name: "Bonk", dataFreshness: "live", asOf: "2026-12-09T22:00:00.000Z",
    pool: { address: null, name: "BONK / SOL", dexName: "Raydium", createdAt: null, priceUsd: 0.00001234, liquidityUsd: 2_500_000, volume24hUsd: 910_000, fdvUsd: 1_100_000_000, priceChange24hPct: -3.456 },
    attribution: "Data by CoinGecko API", computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER, ...over,
  }) as TokenDossierCardProps;

describe("10. after a token dossier: one market figure", () => {
  test.each([
    ["what is the market cap?", "market_cap"],
    ["market cap?", "market_cap"],
    ["mcap?", "market_cap"],
    ["what's its market cap", "market_cap"],
    ["fdv?", "fdv"],
    ["what is the fdv?", "fdv"],
    ["what's the fully diluted valuation", "fdv"],
    ["liquidity?", "liquidity"],
    ["how much liquidity does it have?", "liquidity"],
    ["how liquid is it?", "liquidity"],
    ["24h volume?", "volume"],
    ["volume?", "volume"],
    ["what's the daily volume", "volume"],
    ["price?", "price"],
    ["price now?", "price"],
    ["how much is it?", "price"],
  ] as const)("%s", (ask, field) => {
    expect(parseDossierFieldAsk(ask)).toBe(field);
    expect(resolve(ask, afterDossier)).toEqual({ type: "dossier_field", field, mint: BONK });
    expect(server(ask, afterDossier)).toBe(true);
  });

  test("'what's the price?' keeps the chart it had: only a bare 'price?' reads the dossier's figure", () => {
    for (const ask of ["what's the price?", "what is the price", "the price", "price of it"]) {
      expect(parseDossierFieldAsk(ask)).toBe("price");
      expect(resolve(ask, afterDossier)).toEqual({ type: "chart_timeframe", coinId: "bonk", symbol: "BONK" });
    }
    // "its price?" is a chart ask to the router itself, so it never reaches these rules.
    expect(resolve("its price?", afterDossier)).toBeNull();
  });

  test("with no dossier in view the same words keep their usual route", () => {
    for (const ask of ["what is the market cap?", "fdv?", "liquidity?", "24h volume?", "price?"]) {
      expect(resolve(ask)).toBeNull();
      expect(resolve(ask, afterScan())).toBeNull();
    }
  });

  test("asks the dossier already answered keep their answers", () => {
    expect(resolve("is it a honeypot?", afterDossier)).toMatchObject({ type: "token_ask", aspect: "safety" });
    expect(resolve("who are the top holders?", afterDossier)).toMatchObject({ type: "token_ask", aspect: "holders" });
    expect(resolve("how old is it?", afterDossier)).toMatchObject({ type: "token_ask", aspect: "age" });
    expect(resolve("what about 24h?", afterDossier)).toMatchObject({ type: "chart_timeframe" });
    expect(resolve("chart it", afterDossier)).toMatchObject({ type: "chart_timeframe" });
  });

  test("each figure comes from the dossier's top pool, with the CoinGecko attribution", () => {
    const props = dossier();
    expect(dossierFieldReply(props, "fdv")).toStartWith("FDV (fully diluted valuation) of BONK (mint DezX…B263): $1.10B, from its top pool. The dossier holds no separate market cap.");
    expect(dossierFieldReply(props, "liquidity")).toStartWith("Liquidity of BONK (mint DezX…B263)'s top pool: $2.50M.");
    expect(dossierFieldReply(props, "volume")).toStartWith("24h volume of BONK (mint DezX…B263)'s top pool: $910.0K.");
    expect(dossierFieldReply(props, "price")).toStartWith("Price of BONK (mint DezX…B263): $0.00001234 (−3.46% over 24h), from its top pool.");
    for (const field of ["market_cap", "fdv", "liquidity", "volume", "price"] as const) {
      expect(dossierFieldReply(props, field)).toContain("Data by CoinGecko API");
      expect(dossierFieldReply(props, field)).toContain("not investment advice");
    }
  });

  test("market cap: the dossier holds none, and the FDV is never passed off as one", () => {
    const text = dossierFieldReply(dossier(), "market_cap");
    expect(text).toStartWith("The dossier for BONK (mint DezX…B263) does not hold a market cap");
    expect(text).toContain("FDV (fully diluted valuation), $1.10B; that is a different figure and I won't present it as the market cap.");
    const noFdv = dossierFieldReply(dossier({ pool: { ...dossier().pool!, fdvUsd: null } }), "market_cap");
    expect(noFdv).not.toMatch(/\$\d/);
    // The schema has no market-cap field: if one is added, this reply should start using it.
    expect(read("src/lib/ai/token-dossier-card.ts")).not.toMatch(/marketCap/i);
  });

  test("a missing figure, a missing pool and a saved sample are said plainly", () => {
    const pool = dossier().pool!;
    expect(dossierFieldReply(dossier({ pool: { ...pool, priceUsd: null } }), "price")).toStartWith("The dossier for BONK (mint DezX…B263) does not hold a price this time");
    expect(dossierFieldReply(dossier({ pool: { ...pool, liquidityUsd: null } }), "liquidity")).toContain("does not hold a liquidity figure this time");
    expect(dossierFieldReply(dossier({ pool: { ...pool, priceChange24hPct: null } }), "price")).toStartWith("Price of BONK (mint DezX…B263): $0.00001234, from its top pool.");
    const noPool = dossierFieldReply(dossier({ pool: null }), "volume");
    expect(noPool).toContain("has no top pool this time, so it holds no price, liquidity, volume or FDV");
    expect(noPool).not.toMatch(/\$\d/);
    expect(dossierFieldReply(dossier({ dataFreshness: "saved_sample" }), "price")).toStartWith("Saved sample, not live data. Price of BONK");
  });
});

describe("11. definitions", () => {
  test.each(["what is a long tail token?", "what are long-tail tokens?", "what does long tail mean?", "define long tail", "what do you mean by longtail?", "long tail?"])(
    "%s gets the definition, not a scan",
    (ask) => {
      expect(isLongTailDefinitionAsk(ask)).toBe(true);
      const intent = detectChatIntent(ask);
      expect([intent.kind, intent.metaTopic]).toEqual(["meta", "long_tail"]);
      expect(isServerAnsweredFreeText(intent, ask)).toBe(true);
    },
  );

  test("the definition is short, offers /scan pools and takes its figures from the code", () => {
    const text = buildMetaReply("long_tail", "");
    expect(text).toStartWith('"Long tail" means the many small, mostly new tokens');
    expect(text).toContain(`/scan pools lists up to ${POOL_SCAN_MAX_ROWS} of the newest Solana pools`);
    expect(text).toContain(`the ${POOL_FLAG_CHECKS} red-flag checks`);
    expect(text).toContain("app-computed — not a CoinGecko field");
    expect(text).toContain("CoinGecko API (https://www.coingecko.com)");
    expect(text).toEndWith("Send /scan pools to see the current list.");
    expect(text.length).toBeLessThan(900);
  });

  test.each(["show me long tail tokens", "long tail pools", "scan the long tail", "long-tail tokens on solana", "find me some long tail gems"])("%s still runs the scan", (ask) => {
    expect(detectChatIntent(ask).kind).toBe("scan");
  });

  // A why question about the product is not an order for a scan: it goes to the model, not to a pool-scan card.
  test.each([
    "why would a judge care about long tail tokens?",
    "Why would anyone care about long-tail tokens",
    "so why does the long tail matter?",
    "but why long tail",
  ])("%s is a question about the product, not a scan", (ask) => {
    const intent = detectChatIntent(ask);
    expect(intent.kind).not.toBe("scan");
    expect(isServerAnsweredFreeText(intent, ask)).toBe(false);
  });

  test.each([
    "why are there no new pools in the long tail scan?",
    "why not show me trending pools in the long tail",
    "what are the long tail tokens right now",
    "which long tail tokens are hot",
  ])("%s names a scan beside the question and still runs it", (ask) => {
    expect(detectChatIntent(ask).kind).toBe("scan");
  });

  test.each(["how do you score risk?", "how is risk calculated?", "how does the scanner rate risk?", "what is the risk score?", "how do you decide the risk?", "what does good_gt_score mean?"])(
    "%s gets the six-flag explanation",
    (ask) => {
      const intent = detectChatIntent(ask);
      expect([intent.kind, intent.metaTopic]).toEqual(["meta", "risk_flags"]);
      expect(isServerAnsweredFreeText(intent, ask)).toBe(true);
      expect(buildMetaReply("risk_flags", "")).toContain(`checks ${POOL_FLAG_CHECKS} red flags (${POOL_SCAN_COMPUTED_DISCLAIMER})`);
    },
  );

  test.each(["how risky is WIF?", "is it risky?", "which pools are risky?", "what's the risk of buying sol"])("%s is not that question", (ask) => {
    expect(detectChatIntent(ask).metaTopic).not.toBe("risk_flags");
  });
});

const rwa = (over: Partial<RwaBreakdownCardProps> = {}): RwaBreakdownCardProps => ({
  assetId: "nvidia", name: "Nvidia", symbol: "NVDA", priceUsd: 132.75, change24hPct: 1.2, totalMarketCapUsd: 1_000_000, issuerCount: 13, solanaIssuerCount: 4,
  topIssuers: [], nyseRegularPct: -18.4274, nyseOffHoursPct: 12.5, attribution: "RWA & Solana data by CoinGecko API", ...over,
});

describe("12. the NYSE session split stays on the RWA card in view", () => {
  test.each(["what is the nyse session split?", "explain the nyse split", "how is the session split computed?", "what does the off-hours return mean?"])("%s after /rwa NVDA", (ask) => {
    expect(isNyseSplitAsk(ask)).toBe(true);
    expect(resolve(ask, afterNvda)).toEqual({ type: "rwa_nyse_split", assetId: "nvidia" });
    expect(server(ask, afterNvda)).toBe(true);
  });

  test("the bare ask would otherwise fall back to CRCL: that default is why the card in view is read", () => {
    expect(namedRwaAssetId("what is the nyse session split?")).toBeNull();
    expect(resolveRwaAssetId("what is the nyse session split?")).toBe("circle-internet-group");
    expect(detectChatIntent("what is the nyse session split?").kind).toBe("rwa");
  });

  test("an ask that names another asset keeps that asset", () => {
    expect(namedRwaAssetId("what is the nyse session split for tesla?")).toBe("tesla");
    // Run 95: the definition, then the named asset's card, never the card in view's.
    expect(resolve("what is the nyse session split for tesla?", afterNvda)).toEqual({ type: "rwa_first", ask: "nyse_split", assetId: "tesla" });
    expect(detectChatIntent("what is the nyse session split for tesla?").rwaAssetId).toBe("tesla");
  });

  test("an asset id the server does not track is ignored; with no RWA card the ask keeps its route", () => {
    // Run 95: with no tracked RWA card in view the definition comes with the router's default asset, never the forged id.
    const byDefault = { type: "rwa_first", ask: "nyse_split", assetId: "circle-internet-group" } as const;
    expect(resolve("what is the nyse session split?", [user("x"), evidence("RwaBreakdownCard", { assetId: "forged-asset" })])).toEqual(byDefault);
    expect(resolve("what is the nyse session split?")).toEqual(byDefault);
  });

  test("the reply explains the split from that card's own two figures, with the app-computed line", () => {
    const text = rwaNyseSplitReply(rwa());
    expect(text).toStartWith("The NYSE session split on the NVDA card sorts the last 30 days of hourly price moves into two groups");
    expect(text).toContain("(09:30–16:00 ET on trading days)");
    expect(text).toContain("For Nvidia (NVDA): regular session −18.43%, off-hours +12.50%.");
    expect(text).toContain("App-computed — not a CoinGecko field.");
    expect(text).toContain("computed here from CoinGecko's hourly market chart");
    expect(text).toContain("RWA & Solana data by CoinGecko API");
    expect(text).not.toContain("CRCL");
  });

  test("no split on the card, and a saved sample, are said", () => {
    const none = rwaNyseSplitReply(rwa({ nyseRegularPct: null, nyseOffHoursPct: null }));
    expect(none).toContain("The NVDA card has no split this time");
    expect(none).not.toMatch(/[+−]\d/);
    expect(rwaNyseSplitReply(rwa({ attribution: "Data by CoinGecko API · saved sample" }))).toStartWith("Saved sample, not live data. ");
  });

  test("drift: the window, the session hours and the card's own labels", () => {
    expect(read("src/lib/coingecko/rwa.ts")).toContain(`splitNyseSessions(hourlySeries, ${NYSE_SPLIT_WINDOW_DAYS})`);
    const sessions = read("src/lib/coingecko/nyse-sessions.ts");
    expect(sessions).toContain("export const NYSE_OPEN_MINUTES_ET = 9 * 60 + 30;");
    expect(sessions).toContain("export const NYSE_CLOSE_MINUTES_ET = 16 * 60;");
    expect(sessions).toContain("NYSE_FULL_HOLIDAYS");
    const card = read("src/components/cards/RwaBreakdownCard.tsx");
    expect(card).toContain(`Regular (${NYSE_REGULAR_SESSION_LABEL})`);
    expect(card).toContain(`last ${NYSE_SPLIT_WINDOW_DAYS} days, cumulative`);
    expect(card).toContain("App-computed — not a CoinGecko field.");
  });
});

const chart = (over: Partial<ChartCardProps>): ChartCardProps => ({
  title: "JUP", symbol: "JUP", coinId: "jupiter-exchange-solana", timeframe: "24h", currentPriceUsd: 0.21, changePct: 5,
  points: [{ ts: 1, price: 0.2 }, { ts: 2, price: 0.25 }, { ts: 3, price: 0.21 }], attribution: "Data by CoinGecko API", ...over,
});

describe("13. 'compare them' with two charts in view", () => {
  test.each(["compare them", "compare the two", "how do they compare?", "which did better?", "compare those two", "which one moved more?"])("%s", (ask) => {
    expect(isChartCompareAsk(ask)).toBe(true);
    expect(resolve(ask, afterTwoCharts)).toEqual({
      type: "chart_compare",
      coins: [{ coinId: "jupiter-exchange-solana", symbol: "JUP" }, { coinId: "jito-governance-token", symbol: "JTO" }],
      timeframe: "24h",
    });
    expect(server(ask, afterTwoCharts)).toBe(true);
  });

  test("it needs two different known coins, and a chart as the newest card", () => {
    expect(resolve("compare them", [user("price of jup"), chartTurn("JUP")])).toBeNull();
    expect(resolve("compare them", [user("a"), chartTurn("JUP"), user("b"), chartTurn("JUP", "7d")])).toBeNull();
    expect(resolve("compare them", [user("a"), chartTurn("JUP"), user("b"), chartTurn("FORGEDCOIN")])).toBeNull();
    expect(resolve("compare them", [...afterTwoCharts, ...afterDossier])).toBeNull();
    expect(resolve("compare them", afterScan())).toBeNull();
    expect(resolve("compare them")).toBeNull();
  });

  test("only the symbols and a supported window are read from the charts in the chat", () => {
    const pair = latestHistoryChartPair([user("a"), chartTurn("JUP", "7d"), user("b"), chartTurn("JTO", "5y")]);
    expect(pair).toEqual({ coins: [{ coinId: "jupiter-exchange-solana", symbol: "JUP" }, { coinId: "jito-governance-token", symbol: "JTO" }], timeframe: null });
    // A card of another kind between the two charts is skipped.
    expect(latestHistoryChartPair([user("a"), chartTurn("SOL"), ...afterDossier, user("b"), chartTurn("JTO", "30d")])?.coins.map((c) => c.symbol)).toEqual(["SOL", "JTO"]);
  });

  test("the reply gives each window's change and range, which changed more, the disclaimer and the attribution", () => {
    const jto = chart({ title: "JTO", symbol: "JTO", coinId: "jito-governance-token", currentPriceUsd: 1.9, changePct: -5.004, points: [{ ts: 1, price: 2 }, { ts: 2, price: 1.8 }, { ts: 3, price: 1.9 }] });
    const text = chartCompareReply(chart({}), jto);
    const lines = text.split("\n");
    expect(lines[0]).toBe("JUP and JTO over the 24-hour window of their charts.");
    expect(lines[1]).toBe("JUP: +5.00%, now $0.21, range $0.20 to $0.25 (high 25.00% above low).");
    expect(lines[2]).toBe("JTO: −5.00%, now $1.90, range $1.80 to $2.00 (high 11.11% above low).");
    expect(lines[3]).toStartWith("JUP had the higher change over the window, by 10.00 percentage points (+5.00% against −5.00%). JUP had the wider range (25.00% against 11.11%).");
    expect(text).toContain("App-computed — not a CoinGecko field.");
    expect(text).toContain("Prices: Data by CoinGecko API.");
    expect(text).toContain("not investment advice");
    expect(text).not.toMatch(/\b(?:buy|sell|should|recommend)\b/i);
  });

  test("equal changes, a chart with no points, and saved samples", () => {
    const same = chartCompareReply(chart({}), chart({ symbol: "JTO", points: [] }));
    expect(same).toContain("Both changed by the same amount (+5.00%).");
    expect(same).toContain("JTO: +5.00%, now $0.21, no range (no price points).");
    expect(same).not.toContain("wider range");
    const sample = chartCompareReply(chart({ attribution: "Saved sample, not live · Data by CoinGecko API" }), chart({ symbol: "JTO" }));
    expect(sample).toStartWith("Saved sample data, not live prices. JUP and JTO over the recorded 24-hour window of their charts.");
    expect(sample).toContain("JUP: +5.00%, ends at $0.21");
  });
});

describe("no existing route is taken", () => {
  test.each([
    ["which of those is the safest?", "scan_rank"],
    ["which is the newest?", "scan_sort"],
    ["which has the most liquidity?", "scan_sort"],
    ["the second one", "scan_row"],
    ["tell me more about the first one", "scan_row"],
    ["quote the second one", "scan_row_quote"],
  ])("after a scan, %s is still %s", (ask, type) => {
    expect(String(resolve(ask, afterScan())?.type)).toBe(type);
  });

  test.each(["which is safer?", "and over 30 days?", "what about 24h?"])("after two charts, %s keeps its route", (ask) => {
    expect(resolve(ask, afterTwoCharts)?.type).not.toBe("chart_compare");
  });

  test.each(["which issuer is biggest?", "which issuer has the most holders?", "show me the trades"])("after an RWA card, %s keeps its route", (ask) => {
    expect(resolve(ask, afterNvda)?.type).not.toBe("rwa_nyse_split");
    expect(resolve(ask, afterNvda)).not.toBeNull();
  });

  test.each([
    "price of sol", "what is the price of jup?", "sol price?", "bonk market cap", "what's the liquidity of wif", "volume of sol today",
    "new pools", "trending pools on solana", "compare sol and jup", "sol vs eth", "what's new?",
  ])("a message that names its own subject is not a follow-up of these kinds: %s", (ask) => {
    for (const history of [afterScan(), afterDossier, afterTwoCharts]) {
      const type = resolve(ask, history)?.type;
      expect(["scan_filter", "scan_compare", "scan_mode", "dossier_field", "chart_compare", "rwa_nyse_split"]).not.toContain(type ?? "none");
    }
  });

  test("a long message is never read as one of these asks", () => {
    const long = `${"so ".repeat(40)}which ones have mint authority?`;
    expect(parseScanFilterAsk(long)).toBeNull();
    expect(parseDossierFieldAsk(`${"so ".repeat(30)}price?`)).toBeNull();
    expect(isChartCompareAsk(`${"so ".repeat(30)}compare them`)).toBe(false);
  });
});
