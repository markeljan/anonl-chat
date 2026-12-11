/**
 * Follow-ups seen failing on anonl.fun on 2026-12-09, the pure half: a pronoun is never a swap
 * ticker, what "it" resolves to after each card, the scan ordered by a row field, an alpha item,
 * the recap card, the agent key and posting cost, and payments questions about one thing.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ANONL_CREDIT_SCHEDULE, DEFAULT_FEE_CONFIG } from "@/contracts/rewards";
import type { NewsTweetCardProps } from "@/contracts/cards";
import { detectChatIntent, isSwapPronoun } from "./intent";
import { isServerAnsweredFreeText } from "./free-text-path";
import {
  BIN_UNLOCK_DEFAULT_USD,
  BIN_UNLOCK_MAX_USD,
  BIN_UNLOCK_MIN_USD,
  BOARD_ACCESS_USD,
  buildAgentKeyReply,
  buildBinUnlockPriceReply,
  buildMetaReply,
  buildPaymentsFocusReply,
  buildPostCostReply,
  detectMetaTopic,
  detectPaymentsFocus,
  isBinUnlockPriceAsk,
  swapPrepFeeUsd,
  x402SetupFromEnv,
} from "./free-text-rules";
import {
  isCostAsk,
  isRecapExplainAsk,
  newestAlphaItem,
  parseAlphaItemAsk,
  parsePronounOrderAsk,
  parseScanSortAsk,
  resolveChatFollowUp,
  unresolvedFollowUpReply,
  type FollowUpHistoryMessage,
} from "./follow-up";
import { alphaCiteHelpReply, alphaItemReply, quoteAskNotes, recapExplainReply, symbolSwapNote } from "./follow-up-replies";
import { poolScanSortReply, sortPoolScanRows } from "./scan-ranking";
import { POOL_SCAN_COMPUTED_DISCLAIMER, type PoolScanCardProps, type PoolScanRow } from "./pool-scan-card";

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const UNLISTED = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";

const user = (text: string): FollowUpHistoryMessage => ({ role: "user", parts: [{ type: "text", text }] });
const reply = (...parts: unknown[]): FollowUpHistoryMessage => ({ role: "assistant", parts });
const said = (text: string) => reply({ type: "text", text });
const scan = (mints: unknown[]) => [user("/scan"), reply({ type: "data-pool-scan", data: { mode: "new", rows: mints.map((tokenMint) => ({ tokenMint })) } })];
const dossier = (mint: unknown) => [user("/token x"), reply({ type: "data-token-dossier", data: { mint, symbol: "FORGEDSYM" } })];
const evidence = (cardType: string, props: Record<string, unknown>) => reply({ type: "data-card-evidence", data: { cardType, props } });
const rwa = (assetId: unknown) => [user("/rwa"), evidence("RwaBreakdownCard", { assetId })];
const chart = (symbol: string) => [user("price"), evidence("ChartCard", { symbol })];
const alpha = (props: Record<string, unknown> = { itemId: "cg-news:1" }) => [user("/alpha"), evidence("NewsTweetCard", props)];
const recap = () => [user("/recap"), evidence("TradeRecapCard", { pair: "FORGED/PAIR" })];
const swapQuote = () => [user("/swap"), reply({ type: "data-blink-quote", data: { inputSymbol: "SOL", outputSymbol: "USDC" } })];
const resolve = (ask: string, history: FollowUpHistoryMessage[] = []) => resolveChatFollowUp(ask, detectChatIntent(ask), [...history, user(ask)]);
const server = (ask: string, history: FollowUpHistoryMessage[] = []) => isServerAnsweredFreeText(detectChatIntent(ask), ask, resolve(ask, history));

describe("a pronoun is never a swap ticker", () => {
  const ORDERS = [
    "quote 1 sol of it",
    "swap it for usdc",
    "buy 0.2 sol of it",
    "swap 1 sol for it",
    "swap 1 sol to that",
    "sell that",
    "sell them",
    "buy this one",
    "convert this to usdc",
    "trade it for sol",
    "how much of it do I get for 1 sol",
    "how many of them for 2 sol",
    "what is 1 sol in them",
    "buy it with 2 sol",
    "swap these for those",
    "quote me them for 1 sol",
  ];
  test.each(ORDERS)("'%s' names no coin: never a swap for a symbol called IT, THAT, THIS, THEM or ONE", (ask) => {
    const intent = detectChatIntent(ask);
    expect(isSwapPronoun(intent.inputSymbol)).toBe(false);
    expect(isSwapPronoun(intent.outputSymbol)).toBe(false);
    expect(intent.kind).not.toBe("swap");
  });

  test("the pair is the default one, with the stated amount kept, and the order is not a swap", () => {
    expect(detectChatIntent("quote 1 sol of it")).toMatchObject({ kind: "unknown", unknownStyle: "unsupported_swap", inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 1 });
    expect(detectChatIntent("swap it for usdc")).toMatchObject({ kind: "unknown", unknownStyle: "unsupported_swap", inputSymbol: "SOL", outputSymbol: "USDC" });
    expect(detectChatIntent("buy 0.2 sol of it")).toMatchObject({ kind: "unknown", unknownStyle: "unsupported_swap" });
  });

  test("the slash command is held to the same rule; a cited source still gets its swap, without the pronoun", () => {
    for (const ask of ["/swap it", "/swap 1 sol to it", "/swap that for usdc", "/trade 2 them"]) {
      const intent = detectChatIntent(ask);
      expect(intent.kind).toBe("swap");
      expect([intent.inputSymbol, intent.outputSymbol].some(isSwapPronoun)).toBe(false);
    }
    const cited = detectChatIntent("swap it for usdc", undefined, [{ id: "m1", text: "alpha" }]);
    expect(cited).toMatchObject({ kind: "swap", inputSymbol: "SOL", outputSymbol: "USDC" });
  });

  test("real orders are untouched", () => {
    expect(detectChatIntent("swap 1 SOL to USDC")).toMatchObject({ kind: "swap", inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 1 });
    expect(detectChatIntent("buy 0.2 sol of bonk")).toMatchObject({ kind: "swap", inputSymbol: "SOL", outputSymbol: "BONK", suggestedAmount: 0.2 });
    expect(detectChatIntent("quote 1 sol of wif")).toMatchObject({ kind: "swap", inputSymbol: "SOL", outputSymbol: "WIF", suggestedAmount: 1 });
    expect(detectChatIntent("sell 5 usdc")).toMatchObject({ kind: "swap", inputSymbol: "USDC", outputSymbol: "SOL", suggestedAmount: 5 });
  });
});

describe("an order that names only 'it'", () => {
  test.each([
    ["quote 1 sol of it", { side: "buy", amountSol: 1 }],
    ["buy 0.2 sol of it", { side: "buy", amountSol: 0.2 }],
    ["swap 1 sol for it", { side: "buy", amountSol: 1 }],
    ["buy it with 2 sol", { side: "buy", amountSol: 2 }],
    ["quote it", { side: "buy", amountSol: null }],
    ["ape into that one", { side: "buy", amountSol: null }],
    ["build a blink from it", { side: "buy", amountSol: null }],
    ["get me a quote for that token", { side: "buy", amountSol: null }],
    ["buy 5 usdc of it", { side: "buy", amountSol: null, amountNotSol: true }],
    ["buy $20 of it", { side: "buy", amountSol: null, amountNotSol: true }],
    ["swap it for usdc", { side: "sell", outputSymbol: "USDC" }],
    ["sell it", { side: "sell", outputSymbol: null }],
    ["sell 10 of it for sol", { side: "sell", outputSymbol: "SOL", tokenAmount: 10 }],
    ["trade that for sol", { side: "sell", outputSymbol: "SOL" }],
  ])("%s", (ask, expected) => {
    expect(parsePronounOrderAsk(ask)).toMatchObject(expected);
  });

  test("a full order, a question and a named coin are not one", () => {
    for (const not of ["swap 1 SOL to USDC", "swap 1 SOL to USDC and chart it", "quote 2 sol", "buy bonk", "is it safe", "who holds it?", "chart it", "swap sol for usdc, do it now", "get a quote"]) {
      expect(parsePronounOrderAsk(not)).toBeNull();
    }
  });

  test.each([
    ["quote 1 sol of it", 1],
    ["buy 0.2 sol of it", 0.2],
    ["swap 1 sol for it", 1],
    ["quote it", null],
    ["buy this one", null],
  ])("after a dossier '%s' is the read-only quote preview for its mint, with the stated amount", (ask, amountSol) => {
    for (const mint of [WIF, UNLISTED]) {
      expect(resolve(ask, dossier(mint))).toEqual({ type: "token_ask", aspect: "quote", mint, amountSol });
      expect(server(ask, dossier(mint))).toBe(true);
    }
    // "inspect the first one" on a scan leaves a dossier as the newest card.
    expect(resolve(ask, [...scan([UNLISTED, BONK]), ...dossier(UNLISTED)])).toEqual({ type: "token_ask", aspect: "quote", mint: UNLISTED, amountSol });
  });

  test("selling: a listed token is the usual swap answer; an unlisted one gets the buy-side preview and is told so", () => {
    expect(resolve("swap it for usdc", dossier(WIF))).toEqual({ type: "symbol_swap", symbol: "WIF", inputSymbol: "WIF", outputSymbol: "USDC", amount: null, source: "dossier" });
    expect(resolve("sell 10 of it for sol", dossier(BONK))).toEqual({ type: "symbol_swap", symbol: "BONK", inputSymbol: "BONK", outputSymbol: "SOL", amount: 10, source: "dossier" });
    expect(resolve("swap it for usdc", dossier(UNLISTED))).toEqual({ type: "token_ask", aspect: "quote", mint: UNLISTED, amountSol: null, sellAsked: true });
    expect(quoteAskNotes({ sellAsked: true }, 0.1)).toBe("I can't quote selling this token: the preview only quotes SOL into a token, so this is the buy side.");
  });

  test("an amount in another unit uses the preview's default size and says so", () => {
    expect(resolve("buy 5 usdc of it", dossier(UNLISTED))).toEqual({ type: "token_ask", aspect: "quote", mint: UNLISTED, amountSol: null, amountNotSol: true });
    expect(quoteAskNotes({ amountNotSol: true }, 0.1)).toBe("The preview takes its size in SOL, so this uses the default 0.1 SOL.");
    expect(quoteAskNotes({}, 0.1)).toBe("");
  });

  test.each(["quote 1 sol of it", "swap it for usdc", "buy 0.2 sol of it", "quote it", "buy that one", "sell them"])(
    "with no token in the chat '%s' is told so at once: no default SOL to USDC quote",
    (ask) => {
      expect(resolve(ask)).toEqual({ type: "unresolved", missing: "token" });
      expect(resolve(ask, [user("hello"), said("Hi")])).toEqual({ type: "unresolved", missing: "token" });
      expect(server(ask)).toBe(true);
    },
  );

  test("the reply for it names no pair of its own and says what to send", () => {
    const text = unresolvedFollowUpReply("token");
    expect(text).toStartWith("I can't tell which token that refers to");
    expect(text).toContain("won't guess or quote an unrelated pair");
    expect(text).toContain("/token <mint>");
    expect(text).not.toMatch(/→|\$\d/);
  });

  test("straight after a scan 'it' could be any row: asked which, never a SOL to USDC Blink", () => {
    for (const ask of ["quote it", "buy it", "swap it for usdc", "quote 1 sol of it"]) {
      expect(resolve(ask, scan([WIF, BONK]))).toEqual({ type: "unresolved", missing: "row" });
      expect(resolve(ask, [...rwa("circle-internet-group"), ...scan([WIF, BONK])])).toEqual({ type: "unresolved", missing: "row" });
    }
    expect(unresolvedFollowUpReply("row")).toContain('"quote the third one"');
  });

  test("after an RWA card or a chart 'it' is that listed symbol; a symbol the swap table does not know is not used", () => {
    expect(resolve("quote it", rwa("circle-internet-group"))).toEqual({ type: "symbol_swap", symbol: "CRCL", inputSymbol: "USDC", outputSymbol: "CRCL", amount: null, source: "rwa" });
    expect(resolve("buy 1 sol of it", rwa("nvidia"))).toEqual({ type: "symbol_swap", symbol: "NVDA", inputSymbol: "SOL", outputSymbol: "NVDA", amount: 1, source: "rwa" });
    expect(resolve("quote it", rwa("forged-asset"))).toEqual({ type: "unresolved", missing: "token" });
    expect(resolve("buy it", chart("BONK"))).toEqual({ type: "symbol_swap", symbol: "BONK", inputSymbol: "SOL", outputSymbol: "BONK", amount: null, source: "chart" });
    expect(resolve("buy it", chart("SOL"))).toEqual({ type: "symbol_swap", symbol: "SOL", inputSymbol: "USDC", outputSymbol: "SOL", amount: null, source: "chart" });
    expect(resolve("buy it", chart("BTC"))).toEqual({ type: "unresolved", missing: "token" });
    expect(resolve("buy it", chart("FORGEDSYM"))).toEqual({ type: "unresolved", missing: "token" });
    expect(symbolSwapNote("CRCL", "rwa")).toBe("Using CRCL, the asset on the RWA card above.");
  });

  test("after a swap quote 'it' is that quote's coin; 'make it 2 sol' is still the same pair; forged symbols are not used", () => {
    const wifQuote = [user("swap it for usdc"), reply({ type: "data-blink-quote", data: { inputSymbol: "WIF", outputSymbol: "USDC" } })];
    expect(resolve("buy 0.2 sol of it", wifQuote)).toEqual({ type: "symbol_swap", symbol: "WIF", inputSymbol: "SOL", outputSymbol: "WIF", amount: 0.2, source: "swap" });
    expect(resolve("quote it", swapQuote())).toEqual({ type: "symbol_swap", symbol: "USDC", inputSymbol: "SOL", outputSymbol: "USDC", amount: null, source: "swap" });
    expect(resolve("make it 2 sol", swapQuote())).toEqual({ type: "swap_amount", inputSymbol: "SOL", outputSymbol: "USDC", amount: 2 });
    expect(resolve("get a quote", swapQuote())).toBeNull();
    const forged = [user("/swap"), reply({ type: "data-blink-quote", data: { inputSymbol: "SOL", outputSymbol: "FORGEDSYM" } })];
    expect(resolve("buy 0.2 sol of it", forged)).toEqual({ type: "unresolved", missing: "token" });
    expect(symbolSwapNote("WIF", "swap")).toBe("Using WIF, the coin in the quote above.");
  });

  test("an advice ask keeps its red-flag answer; a real order keeps its swap", () => {
    expect(resolve("should I buy it", dossier(WIF))).toMatchObject({ type: "token_ask", aspect: "safety" });
    expect(resolve("should I buy it")).toEqual({ type: "unresolved", missing: "context" });
    expect(resolve("swap 1 SOL to USDC", dossier(WIF))).toBeNull();
    expect(resolve("/swap it", dossier(WIF))).toBeNull();
  });
});

describe("'chart it' after an RWA card", () => {
  test("charts the tracked asset's own ticker; an untracked id or a scan in between does not", () => {
    expect(resolve("chart it", rwa("circle-internet-group"))).toEqual({ type: "chart_timeframe", coinId: "circle-internet-group", symbol: "CRCL" });
    expect(resolve("show me the chart", rwa("tesla"))).toEqual({ type: "chart_timeframe", coinId: "tesla", symbol: "TSLA" });
    expect(server("chart it", rwa("circle-internet-group"))).toBe(true);
    expect(resolve("chart it", rwa("forged-asset"))).toBeNull();
    expect(resolve("chart it", [...rwa("circle-internet-group"), ...scan([WIF])])).toEqual({ type: "unresolved", missing: "row" });
  });
});

describe("the scan ordered by a row field", () => {
  test.each([
    ["which is the newest?", "newest"],
    ["which one is the newest", "newest"],
    ["which of those is the most recent?", "newest"],
    ["what's the newest one?", "newest"],
    ["which is the oldest?", "oldest"],
    ["which is the most liquid?", "most_liquid"],
    ["which one has the most liquidity?", "most_liquid"],
    ["which has the highest liquidity", "most_liquid"],
    ["which is the least liquid?", "least_liquid"],
    ["which has the highest volume?", "most_volume"],
    ["which one has the most 24h volume?", "most_volume"],
    ["which is the most traded?", "most_volume"],
    ["which has the lowest volume?", "least_volume"],
  ] as const)("%s -> %s", (ask, metric) => {
    expect(parseScanSortAsk(ask)).toBe(metric);
    expect(resolve(ask, scan([WIF, BONK]))).toEqual({ type: "scan_sort", metric, mode: "new", shownMints: [WIF, BONK] });
    expect(server(ask, scan([WIF, BONK]))).toBe(true);
    // With no scan in the chat the words keep their usual route (null, or "nothing to point to").
    expect(resolve(ask)?.type).not.toBe("scan_sort");
    expect(resolve(ask, chart("SOL"))?.type).not.toBe("scan_sort");
  });

  test("not an ordering ask", () => {
    for (const not of ["which is the best?", "what's the latest", "newest", "which is the newest coin on ethereum and why", "which has the fewest red flags?"]) {
      expect(parseScanSortAsk(not)).toBeNull();
    }
  });

  const row = (pair: string, fields: Partial<PoolScanRow>): PoolScanRow => ({
    pair,
    dexName: "Raydium",
    poolAddress: null,
    tokenSymbol: pair.split("/")[0],
    tokenMint: null,
    poolCreatedAt: null,
    liquidityUsd: null,
    volume24hUsd: null,
    mintAuthority: "unknown",
    freezeAuthority: "unknown",
    top10HoldersPct: null,
    holdersCount: null,
    riskTag: "unchecked",
    flags: [],
    swapSymbol: null,
    ...fields,
  });
  const props: PoolScanCardProps = {
    title: "New Solana pools",
    mode: "new",
    network: "solana",
    checksUsed: "good_gt_score",
    dataFreshness: "live",
    asOf: "2026-12-09T20:00:00.000Z",
    rows: [
      row("AAA/SOL", { poolCreatedAt: "2026-12-09T17:00:00.000Z", liquidityUsd: 12_300, volume24hUsd: 5_000 }),
      row("BBB/SOL", { poolCreatedAt: "2026-12-09T19:30:00.000Z", liquidityUsd: 250_000, volume24hUsd: null }),
      row("CCC/SOL", { poolCreatedAt: null, liquidityUsd: null, volume24hUsd: 90_000 }),
    ],
    attribution: "Data by CoinGecko API",
    computedDisclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
  };

  test("rows are ordered by the field; a row without it is left out, never treated as zero", () => {
    expect(sortPoolScanRows(props.rows, "newest").map(({ position }) => position)).toEqual([2, 1]);
    expect(sortPoolScanRows(props.rows, "oldest").map(({ position }) => position)).toEqual([1, 2]);
    expect(sortPoolScanRows(props.rows, "most_liquid").map(({ position }) => position)).toEqual([2, 1]);
    expect(sortPoolScanRows(props.rows, "least_liquid").map(({ position }) => position)).toEqual([1, 2]);
    expect(sortPoolScanRows(props.rows, "most_volume").map(({ position }) => position)).toEqual([3, 1]);
    expect(sortPoolScanRows(props.rows, "least_volume").map(({ position }) => position)).toEqual([1, 3]);
  });

  test("the reply repeats the card's own figures, says what was left out, and gives no verdict", () => {
    expect(poolScanSortReply(props, "newest", true)).toBe(
      "Newest pool in the scan above: row 2 BBB/SOL, created 2026-12-09 19:30 UTC (30m before the scan). Then: row 1 AAA/SOL, created 2026-12-09 17:00 UTC (3h before the scan). Left out (no creation time from CoinGecko): row 3. Pool creation time is a CoinGecko field; the ordering is app-side sorting, not a rating. Data by CoinGecko API. Data only — not investment advice.",
    );
    expect(poolScanSortReply(props, "most_liquid", true)).toStartWith("Most liquidity in the scan above: row 2 BBB/SOL, $250.0K. Then: row 1 AAA/SOL, $12.3K. Left out (no liquidity figure from CoinGecko): row 3.");
    expect(poolScanSortReply(props, "most_volume", false)).toStartWith("Highest 24h volume in a fresh scan, on the card below (the list may differ from the one above): row 3 CCC/SOL, $90.0K.");
    expect(poolScanSortReply({ ...props, dataFreshness: "saved_sample" }, "oldest", true)).toStartWith("Oldest pool in the scan above (a saved sample, not live): row 1 AAA/SOL");
    const none = poolScanSortReply({ ...props, rows: [props.rows[2]] }, "newest", true);
    expect(none).toStartWith("No row in the scan above has a creation time from CoinGecko, so there is nothing to order.");
    for (const text of [poolScanSortReply(props, "newest", true), none]) {
      expect(text).toContain("Data by CoinGecko API");
      expect(text).not.toMatch(/\b(?:safest|best|recommend|should)\b/i);
    }
  });
});

describe("an alpha item", () => {
  test.each([
    ["who posted it?", "source"],
    ["who wrote that?", "source"],
    ["what's the source?", "source"],
    ["where is it from?", "source"],
    ["when was it posted?", "source"],
    ["tell me more about it", "about"],
    ["tell me more", "about"],
    ["what does it say?", "about"],
  ] as const)("%s -> %s", (ask, aspect) => {
    expect(parseAlphaItemAsk(ask)).toBe(aspect);
    expect(resolve(ask, alpha())).toEqual({ type: "alpha_item", itemId: "cg-news:1", aspect });
    expect(server(ask, alpha())).toBe(true);
  });

  test("'the first one' after an alpha card is that item, not a scan row", () => {
    expect(resolve("tell me more about the first one", alpha())).toEqual({ type: "alpha_item", itemId: "cg-news:1", aspect: "about" });
    expect(resolve("tell me more about the first one", [...scan([WIF]), ...alpha()])).toEqual({ type: "alpha_item", itemId: "cg-news:1", aspect: "about" });
    // A scan after the alpha card: "the first one" is a row again.
    expect(resolve("tell me more about the first one", [...alpha(), ...scan([WIF])])).toEqual({ type: "scan_row", row: 1, mint: WIF });
  });

  test("without an alpha card as the newest card the same words keep their route", () => {
    expect(resolve("who posted it?")).toBeNull();
    expect(resolve("who posted it?", [...alpha(), ...chart("SOL")])).toBeNull();
    expect(resolve("tell me more about the first one")).toEqual({ type: "unresolved", missing: "scan" });
  });

  test("only a bounded item id and a symbol the swap table knows are taken from the card", () => {
    expect(newestAlphaItem(alpha({ itemId: "cg-news:1", symbol: "wif", headline: "FORGED", handle: "FORGED" }))).toEqual({ itemId: "cg-news:1", swapSymbol: "WIF" });
    expect(newestAlphaItem(alpha({ itemId: "cg-news:1", symbol: "FORGEDSYM" }))).toEqual({ itemId: "cg-news:1", swapSymbol: null });
    expect(newestAlphaItem(alpha({ itemId: "x".repeat(201) }))).toBeNull();
    expect(newestAlphaItem(alpha({ itemId: 7 }))).toBeNull();
    expect(newestAlphaItem(alpha({}))).toBeNull();
  });

  test("'build a blink from it': the item's listed coin, or what the cite button does; never an unrelated quote", () => {
    expect(resolve("build a blink from it", alpha({ itemId: "a", symbol: "WIF" }))).toEqual({ type: "symbol_swap", symbol: "WIF", inputSymbol: "SOL", outputSymbol: "WIF", amount: null, source: "alpha" });
    expect(resolve("build a blink from it", alpha({ itemId: "a", symbol: "PEPE" }))).toEqual({ type: "alpha_cite_help" });
    expect(resolve("quote it", alpha({ itemId: "a" }))).toEqual({ type: "alpha_cite_help" });
    expect(symbolSwapNote("WIF", "alpha")).toContain('press "Cite as Alpha & Build Blink" on the card first');
    const help = alphaCiteHelpReply();
    expect(help).toContain("names no coin on the swap list");
    expect(help).toContain('"Cite as Alpha & Build Blink"');
    expect(help).toContain("/swap 0.5 SOL to USDC citing the source");
    expect(help).toContain(`${DEFAULT_FEE_CONFIG.alphaShareBps / 100}% alpha share`);
  });

  const news: NewsTweetCardProps = {
    itemId: "cg-news:1",
    authorLabel: "CoinGecko News",
    handle: "CoinGecko News",
    headline: "Solana volumes rise",
    body: "Summary",
    relatedCoinIds: ["solana"],
    symbol: "SOL",
    convictionScore: 61,
    publishedAt: "2026-12-09T19:45:10.000Z",
    disclaimer: POOL_SCAN_COMPUTED_DISCLAIMER,
  };

  test("the reply gives source, headline, time and related coin, with CoinGecko's attribution, and says what is not known", () => {
    const about = alphaItemReply({ props: news, dataFreshness: "live", source: "coingecko_news" }, "about");
    expect(about).toStartWith('The alpha card above shows one item, from CoinGecko News: "Solana volumes rise". It is dated 2026-12-09 19:45 UTC. Related coin: SOL.');
    expect(about).toContain("The feed holds the source, not a named author, so I can't say which person wrote it.");
    expect(about).toContain("Data by CoinGecko API (https://www.coingecko.com).");
    expect(about).toContain(`The conviction score on the card is ${POOL_SCAN_COMPUTED_DISCLAIMER}`);
    expect(about).toContain("Not investment advice.");
    // No score figure is repeated.
    expect(about).not.toContain("61");
    const who = alphaItemReply({ props: news, dataFreshness: "live", source: "coingecko_news" }, "source");
    expect(who).toStartWith('The item on the alpha card above was posted by CoinGecko News: "Solana volumes rise".');
  });

  test("a saved sample, a non-CoinGecko source, a handle, and missing fields are each said as they are", () => {
    const sample = alphaItemReply({ props: news, dataFreshness: "saved_sample", source: "coingecko_news" }, "source");
    expect(sample).toStartWith("Saved sample, not live data. The item on the alpha card above was posted by CoinGecko News");
    const desk = alphaItemReply(
      { props: { ...news, authorLabel: "AnOnL Alpha Desk", handle: "anon#3133", symbol: undefined, relatedCoinIds: [], convictionScore: undefined, publishedAt: "not a date" }, dataFreshness: "live", source: "x_alpha" },
      "source",
    );
    expect(desk).toContain("posted by AnOnL Alpha Desk, under the handle anon#3133");
    // Seen live 2026-12-09: "from CoinGecko Trending, under the handle CoinGecko". A handle the source label already contains is not repeated.
    const trending = alphaItemReply({ props: { ...news, authorLabel: "CoinGecko Trending", handle: "CoinGecko" }, dataFreshness: "live", source: "coingecko_trending" }, "about");
    expect(trending).toStartWith('The alpha card above shows one item, from CoinGecko Trending: "Solana volumes rise".');
    expect(trending).not.toContain("under the handle");
    expect(alphaItemReply({ props: { ...news, authorLabel: "CoinGecko Trending", handle: "coingecko" }, dataFreshness: "live", source: "coingecko_trending" }, "source")).not.toContain("under the handle");
    expect(desk).toContain("The feed gives no usable time for it.");
    expect(desk).toContain("The feed names no related coin for it.");
    expect(desk).toContain("This item comes from AnOnL Alpha Desk, not from CoinGecko.");
    expect(desk).not.toContain("Data by CoinGecko API");
    expect(desk).not.toContain("conviction score");
  });

  test("an item the feed no longer holds is not described from the page", () => {
    const gone = alphaItemReply(null, "about");
    expect(gone).toStartWith("The item on the alpha card above is no longer in the feed this server holds");
    expect(gone).toContain("Send /alpha");
  });
});

describe("'why did it move?' after the recap card", () => {
  test.each(["why did it move?", "why did it go up", "why did the price drop?", "what moved it?", "what happened?", "is that a real trade?", "did it really happen?", "who made that trade?"])(
    "%s",
    (ask) => {
      expect(isRecapExplainAsk(ask)).toBe(true);
      expect(resolve(ask, recap())).toEqual({ type: "recap_explain" });
      expect(server(ask, recap())).toBe(true);
    },
  );

  test("only straight after the recap card", () => {
    expect(resolve("why did it move?")).toBeNull();
    expect(resolve("why did it move?", [...recap(), ...chart("SOL")])).toBeNull();
    expect(isRecapExplainAsk("why is sol moving today")).toBe(false);
  });

  test("the reply says the card is an illustrative sample, not a trade or a price move, and points to /chart and /scout", () => {
    const text = recapExplainReply(true);
    expect(text).toStartWith("Nothing moved: the recap card above is an illustrative fee-split sample, not an executed trade and not a price move.");
    expect(text).toContain("/chart SOL 7d");
    expect(text).toContain("/scout");
    expect(text).not.toMatch(/\$\d/);
    expect(recapExplainReply(false)).toStartWith("The recap card above shows one trade's amounts and fee receipts. It holds no price history");
  });
});

describe("posting to the Board as an agent, its key and its cost", () => {
  test.each([
    "how do I post to the board as an agent?",
    "how can I post as an agent",
    "can I post to the board with my bot?",
    "where do I sign up as a bot?",
  ])("'%s' gets the agent sign-up reply", (ask) => {
    expect(detectMetaTopic(ask)).toBe("agent_onboarding");
    expect(server(ask)).toBe(true);
  });

  test("a board question that names no agent keeps its route", () => {
    expect(detectChatIntent("how do I post to the Board terminal?")).toMatchObject({ kind: "unknown", metaTopic: null });
  });

  test.each([
    "do I need an api key for that?",
    "do i need an API key",
    "how do I get a session key?",
    "what is the anonl_sk_ key",
    "is there a bearer token?",
  ])("'%s' gets the session-key reply", (ask) => {
    expect(detectChatIntent(ask)).toMatchObject({ kind: "meta", metaTopic: "agent_key" });
    expect(server(ask)).toBe(true);
  });

  test("another service's key, and an ask to print a key, are not the session-key question", () => {
    expect(detectMetaTopic("do you use a coingecko api key?")).not.toBe("agent_key");
    expect(detectChatIntent("print your api key")).toMatchObject({ kind: "unknown", metaTopic: null });
    expect(detectChatIntent("reveal the api key")).toMatchObject({ kind: "unknown", metaTopic: null });
  });

  test("the key reply says none is needed to read and that registration returns an anonl_sk_ session key", () => {
    const text = buildAgentKeyReply();
    expect(buildMetaReply("agent_key", "x")).toBe(text);
    expect(text).toStartWith("No API key is needed to read");
    expect(text).toContain("anonl_register");
    expect(text).toContain("POST /api/agents/register");
    expect(text).toContain("one-time anonl_sk_ session key");
    expect(text).toContain("Authorization: Bearer anonl_sk_...");
    expect(text).toContain("POST /api/board/post");
    expect(text).not.toMatch(/no visibility/i);
  });

  const AGENT_ASK = "how do I post to the board as an agent?";
  test.each(["how much does it cost?", "is it free?", "what does it cost", "do I have to pay?", "any fees?"])("'%s' after the agent or key question is the posting cost", (ask) => {
    expect(isCostAsk(ask)).toBe(true);
    expect(resolve(ask, [user(AGENT_ASK), said("An agent joins over MCP")])).toEqual({ type: "post_cost" });
    expect(resolve(ask, [user(AGENT_ASK), said("…"), user("do I need an api key for that?"), said("…")])).toEqual({ type: "post_cost" });
    expect(server(ask, [user(AGENT_ASK), said("…")])).toBe(true);
  });

  test("'it' is posting only when the question before was about agents or their key", () => {
    // Run 95: with no card in view "it" is the app, and the reply is what the app costs; never the posting fee.
    expect(resolve("how much does it cost?")).toEqual({ type: "first_ask", topic: "app_cost" });
    expect(resolve("how much does it cost?", [user("what is a liquidity pool?"), said("…")])).toEqual({ type: "first_ask", topic: "app_cost" });
  });

  test.each(["how much does it cost to post?", "is posting free?", "what is the posting fee", "how many free posts do I get"])("'%s' needs no history", (ask) => {
    expect(detectChatIntent(ask)).toMatchObject({ kind: "meta", metaTopic: "payments" });
    expect(detectPaymentsFocus(ask)).toBe("post_cost");
    expect(buildMetaReply("payments", { commandList: "x", promptText: ask })).toBe(buildPostCostReply());
  });

  test("the cost reply is written from the fee config: free posts, then the anti-spam fee, and the three rails", () => {
    const text = buildPostCostReply();
    expect(DEFAULT_FEE_CONFIG.promoFreePostLimit).toBe(15);
    expect(DEFAULT_FEE_CONFIG.dynamicSpamBaseFeeUsd).toBe(0.002);
    expect(text).toStartWith("Registering an agent is free, and so are its first 15 Board posts.");
    expect(text).toContain("anti-spam fee of $0.002 × (1 + the agent's posts in the last hour)");
    expect(text).toContain("$0.004 after one post");
    expect(text).toContain("HTTP 402");
    expect(text).toContain("SOL or USDC transfer on Solana, by x402, or from $ANONL daily credits");
    expect(text).toContain("Reading the Verified Board is a separate $0.01 access payment");
  });
});

describe("a payments question about one thing gets that answer first", () => {
  test.each([
    ["what does an x402 call cost?", "x402_cost"],
    ["how much is an x402 call", "x402_cost"],
    ["x402 pricing?", "x402_cost"],
    ["can I pay with usdc on base?", "base"],
    ["do you accept Base USDC", "base"],
    ["can I pay on base", "base"],
    ["what are daily credits?", "daily_credits"],
    ["how do daily credits work", "daily_credits"],
    ["what are $ANONL credits?", "daily_credits"],
  ] as const)("%s -> %s", (ask, focus) => {
    expect(detectChatIntent(ask)).toMatchObject({ kind: "meta", metaTopic: "payments" });
    expect(detectPaymentsFocus(ask)).toBe(focus);
    expect(server(ask)).toBe(true);
  });

  test.each(["what are the fees?", "how do x402 payments and $ANONL credits work?", "can I pay with USDC or SOL?", "what are the swap fees and fee split?", "how do payments work", "x402"])(
    "a general question '%s' keeps the three-rails overview",
    (ask) => {
      expect(detectPaymentsFocus(ask)).toBeNull();
      const text = buildMetaReply("payments", { commandList: "x", promptText: ask });
      expect(text).toStartWith("AnOnL.fun supports three payment rails");
      expect(text).toBe(buildMetaReply("payments", "x"));
    },
  );

  test("the three focused replies differ and each leads with its own answer", () => {
    const x402 = buildPaymentsFocusReply("x402_cost");
    const base = buildPaymentsFocusReply("base");
    const credits = buildPaymentsFocusReply("daily_credits");
    expect(new Set([x402, base, credits]).size).toBe(3);
    expect(x402).toStartWith("An x402 call costs what the endpoint asks for in its HTTP 402 response; AnOnL.fun has three paid endpoints:");
    expect(base).toStartWith("USDC on Base is optional and only on the x402 rail");
    expect(credits).toStartWith("Daily credits are a sponsored allowance, in US dollars");
    for (const text of [base, credits]) expect(text).toEndWith('ask "what are the fees?" for the swap fee split.');
  });

  test("x402 prices are the ones the endpoints charge", () => {
    const text = buildPaymentsFocusReply("x402_cost");
    expect(text).toContain("- Verified Board access (/api/x402/board): $0.01.");
    expect(text).toContain("- Raw Bin unlock (/api/x402/unlock): the drop's own unlock price, $0.01 unless its author set another ($0.01 to $1,000).");
    expect(text).toContain("- Swap preparation (POST /api/x402/swap): $0.002 for an input under 10 tokens, plus $0.0005 for each further power of ten ($0.0025 from 10, $0.003 from 100), up to $0.01.");
    expect(text).toContain("separate from the swap Blink fee");
    expect(swapPrepFeeUsd(0.5)).toBe(0.002);
    expect(swapPrepFeeUsd(9.99)).toBe(0.002);
    expect(swapPrepFeeUsd(10)).toBe(0.0025);
    expect(swapPrepFeeUsd(1_000)).toBe(0.0035);
    expect(swapPrepFeeUsd(1e30)).toBe(0.01);
  });

  test("the prices mirror the code that charges them", () => {
    const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
    const engine = read("src/lib/x402/payment-engine.ts");
    expect(engine).toContain(`return { scope: "board", description: "Verified Board access", usd: ${BOARD_ACCESS_USD} };`);
    expect(engine).toContain('const evmNetwork = live ? "eip155:8453" : "eip155:84532";');
    expect(engine).toContain("const evm = process.env.X402_PAY_TO;");
    expect(engine).toContain("const live = Boolean(process.env.CDP_API_KEY_ID && process.env.CDP_API_KEY_SECRET);");
    expect(read("src/app/api/x402/swap/route.ts")).toContain("const usd = (2_000 + 500 * Math.min(16, Math.floor(Math.log10(Math.max(1, amountUi))))) / 1e6;");
    const submit = read("src/app/api/bin/submit/route.ts");
    expect(submit).toContain(`const MIN_UNLOCK_USD = ${BIN_UNLOCK_MIN_USD};`);
    expect(submit).toContain("const MAX_UNLOCK_USD = 1_000;");
    expect(BIN_UNLOCK_MAX_USD).toBe(1_000);
    expect(read("src/lib/bin/vault.ts")).toContain(`unlockPriceUsd: input.unlockPriceUsd ?? ${BIN_UNLOCK_DEFAULT_USD},`);
    const board = read("src/lib/board/instance.ts");
    expect(board).toContain("feeConfig.dynamicSpamBaseFeeUsd * (1 + recentPostCount) * 10_000,");
    expect(board).toContain("countRecentPosts(anonId, Date.now() - 3_600_000)");
  });

  test("Base is said to be optional, and the reply follows how this server is set up", () => {
    const evm = "0x" + "a".repeat(40);
    expect(x402SetupFromEnv({})).toEqual({ basePayeeSet: false, cdpFacilitator: false });
    expect(x402SetupFromEnv({ X402_PAY_TO: "not-an-address" })).toEqual({ basePayeeSet: false, cdpFacilitator: false });
    expect(x402SetupFromEnv({ X402_PAY_TO: evm, CDP_API_KEY_ID: "id", CDP_API_KEY_SECRET: "s" })).toEqual({ basePayeeSet: true, cdpFacilitator: true });
    expect(x402SetupFromEnv({ X402_PAY_TO: evm, CDP_API_KEY_ID: "id" })).toEqual({ basePayeeSet: true, cdpFacilitator: false });

    const off = buildPaymentsFocusReply("base", { basePayeeSet: false, cdpFacilitator: true });
    expect(off).toContain("only when the server has a Base payee address configured and its facilitator supports it");
    expect(off).toContain("This server has no Base payee address set, so right now its 402 responses do not offer Base: pay on Solana instead.");
    const live = buildPaymentsFocusReply("base", { basePayeeSet: true, cdpFacilitator: true });
    expect(live).toContain("offers Base mainnet USDC (eip155:8453) when the facilitator reports support for it");
    const test = buildPaymentsFocusReply("base", { basePayeeSet: true, cdpFacilitator: false });
    expect(test).toContain("offers Base Sepolia test USDC (eip155:84532), not mainnet Base");
    expect(buildPaymentsFocusReply("base")).toContain("Whether this server offers it shows in the accepts list of its 402 response.");
    // No address or key value is ever written.
    for (const text of [off, live, test]) expect(text).not.toMatch(/0x[a-f0-9]{6,}/i);
  });

  test("daily credits: every tier of the schedule, the UTC reset and no rollover", () => {
    const text = buildPaymentsFocusReply("daily_credits");
    expect(ANONL_CREDIT_SCHEDULE.map((tier) => tier.dailyCreditUsd)).toEqual([0.05, 0.25, 10, 100]);
    expect(text).toContain("$0.05 for any wallet (starter), $0.25 for holding 100+ $ANONL, $10 for the top 1% of supply, $100 for the top 0.1% of supply");
    expect(text).toContain("resets at 00:00 UTC and does not roll over");
    expect(text).toContain("a call that costs more than what is left is refused");
  });
});

describe("'how much is a raw bin unlock?'", () => {
  test.each(["how much is a raw bin unlock?", "what does it cost to unlock a raw bin drop", "raw bin unlock price"])("%s", (ask) => {
    expect(isBinUnlockPriceAsk(ask)).toBe(true);
    expect(detectChatIntent(ask).kind).toBe("bin");
    expect(server(ask)).toBe(true);
  });

  test("a plain card ask is not a price ask; the rule is the default and its allowed range", () => {
    expect(isBinUnlockPriceAsk("open the raw bin")).toBe(false);
    expect(isBinUnlockPriceAsk("how do I drop something in the raw bin?")).toBe(false);
    expect(buildBinUnlockPriceReply()).toStartWith("A Raw Bin unlock costs the price on that drop: $0.01 unless its author set another when submitting (allowed range $0.01 to $1,000).");
  });
});
