/**
 * Run 83: the swap desk never quotes an amount other than the one typed. The text normaliser, the
 * refusals, the notes put before a quote, and the slash-argument notes, in both directions.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import { detectChatIntent } from "@/lib/ai/intent";
import { resolveChatFollowUp } from "@/lib/ai/follow-up";
import { parseChartTimeframe } from "@/lib/ai/free-text-rules";
import { normalizeSwapText, SWAP_NUMBER_WORDS } from "@/lib/ai/number-text";
import { BLINK_SWAP_SLIPPAGE_BPS, PREVIEW_QUOTE_SLIPPAGE_BPS } from "@/lib/ai/view-asks";
import * as desk from "@/lib/ai/desk-asks";

const source = (path: string): string => readFileSync(join(process.cwd(), path), "utf8");
const followUp = (text: string) => resolveChatFollowUp(text, detectChatIntent(text), []);
const amount = (text: string) => {
  const parsed = detectChatIntent(text);
  return [parsed.kind, parsed.inputSymbol, parsed.outputSymbol, parsed.suggestedAmount];
};

describe("normalizeSwapText", () => {
  test.each([
    ["swap .5 sol to usdc", "swap 0.5 sol to usdc"],
    ["/swap .5 SOL USDC", "/swap 0.5 SOL USDC"],
    ["swap 1. sol to usdc", "swap 1 sol to usdc"],
    ["swap ten sol to usdc", "swap 10 sol to usdc"],
    ["swap one sol to usdc", "swap 1 sol to usdc"],
    ["swap a sol to usdc", "swap 1 sol to usdc"],
    ["swap sol 2 usdc", "swap sol to usdc"],
    ["cambia 0,5 sol a usdc", "swap 0,5 sol to usdc"],
    ["cambiar 2 sol por bonk", "swap 2 sol to bonk"],
    ["tausche 1 sol in usdc", "swap 1 sol to usdc"],
    ["échanger 0.5 sol contre usdc", "swap 0.5 sol to usdc"],
    ["trocar 1 sol por usdc", "swap 1 sol to usdc"],
    ["scambia 1 sol con usdc", "swap 1 sol to usdc"],
    // Run 84: "buy a bonk" names no amount, so it is "buy bonk" (was left as typed).
    ["buy a bonk", "buy bonk"],
  ])("%s → %s", (typed, read) => expect(normalizeSwapText(typed)).toBe(read));

  test.each([
    "swap 0.5 sol to usdc",
    "swap 0.5 sol to usdc.",
    "swap half a sol to usdc",
    "swap 0.5 sol 2 usdc",
    "swap one more time",
    "swap twenty sol to usdc",
    "cambio de precio de sol",
    "tausche ideen aus",
    "cambia 2 perros por gatos",
    "sol is up .5 today",
    "is it risky to trade a sol pool?",
    "why do people sell a sol after a pump?",
    "how do i buy one nvda share",
    "sell signal on a sol chart?",
    "is a sol worth more than a bonk to buy?",
    "should i sell one bonk or hold?",
    "where can i buy a jup hat",
    "what does it cost to trade 1. sol?",
    "one sol is how much?",
    "what is a sol?",
    "version 1. sol is fast",
  ])("left as typed: %s", (typed) => expect(normalizeSwapText(typed)).toBe(typed));

  test("only one to ten are read as number words", () => {
    expect(Object.values(SWAP_NUMBER_WORDS).every((value) => Number.isInteger(value) && value >= 1 && value <= 10)).toBe(true);
    expect(desk.badSwapAmountReply("word", "twenty", null)).toContain("it reads one to ten");
  });
});

describe("the router quotes the amount typed", () => {
  test.each([
    ["swap .5 sol to usdc", "SOL", "USDC", 0.5],
    ["/swap .5 SOL USDC", "SOL", "USDC", 0.5],
    ["swap ½ sol to usdc", "SOL", "USDC", 0.5],
    ["swap half a sol to usdc", "SOL", "USDC", 0.5],
    ["swap ten sol to usdc", "SOL", "USDC", 10],
    ["swap one sol to usdc", "SOL", "USDC", 1],
    ["swap a sol to usdc", "SOL", "USDC", 1],
    ["swap 1. sol to usdc", "SOL", "USDC", 1],
    ["swap 50 sol to usdc", "SOL", "USDC", 50],
    ["swap 1,000 usdc to sol", "USDC", "SOL", 1000],
    ["buy $BONK with 2 sol", "SOL", "BONK", 2],
    ["swap 0.5 sol to usdc.", "SOL", "USDC", 0.5],
    ["swap 1 SOL→USDC", "SOL", "USDC", 1],
    ["swap 0.5sol to usdc", "SOL", "USDC", 0.5],
    ["/swap 0.01 SOL USDC", "SOL", "USDC", 0.01],
    ["cambiar 2 sol por bonk", "SOL", "BONK", 2],
    ["tausche 1 sol in usdc", "SOL", "USDC", 1],
    ["échanger 0.5 sol contre usdc", "SOL", "USDC", 0.5],
    ["trocar 1 sol por usdc", "SOL", "USDC", 1],
    ["scambia 1 sol con usdc", "SOL", "USDC", 1],
  ])("%s", (ask, inputSymbol, outputSymbol, value) => {
    expect(amount(ask)).toEqual(["swap", inputSymbol, outputSymbol, value]);
    expect(desk.parseBadSwapAmount(ask)).toBeNull();
    expect(followUp(ask)).toBeNull();
  });

  // PR #185 review: a question that merely contains buy, sell or trade is never rewritten into an order.
  test.each([
    ["is it risky to trade a sol pool?", "scan"],
    ["why do people sell a sol after a pump?", "chart"],
    ["how do i buy one nvda share", "rwa"],
    ["sell signal on a sol chart?", "unknown"],
    ["is a sol worth more than a bonk to buy?", "chart"],
    ["should i sell one bonk or hold?", "chart"],
    ["where can i buy a jup hat", "chart"],
    ["quote me a price for sol", "chart"],
  ])("question look-alike: %s stays %s, as on main", (ask, kind) => {
    expect(detectChatIntent(ask).kind).toBe(kind as never);
    expect(followUp(ask)?.type === "swap_amount_refused" || followUp(ask)?.type === "swap_notes").toBe(false);
  });

  test("'quote me a price for sol' is the SOL price ask; an order with 'quote' is still an order", () => {
    const price = detectChatIntent("price of sol");
    const quoted = detectChatIntent("quote me a price for sol");
    expect([quoted.kind, quoted.symbol, quoted.coinId]).toEqual([price.kind, price.symbol, price.coinId]);
    expect(amount("quote 1 sol to usdc")).toEqual(["swap", "SOL", "USDC", 1]);
  });

  test("'.5' before a coin is 0.5 in a question too, on purpose: it reads as '0.5' does", () => {
    expect(normalizeSwapText("what does it cost to trade .5 sol?")).toBe("what does it cost to trade 0.5 sol?");
    expect(amount("what does it cost to trade .5 sol?")).toEqual(amount("what does it cost to trade 0.5 sol?"));
    expect(amount("what does it cost to trade .5 sol?")[3]).toBe(0.5);
  });

  test.each([
    ["swap 0.5 sol to usdc 24/7", 0.5],
    ["swap 1 sol to usdc on 12/10", 1],
  ])("a fraction that is not the amount is not refused: %s", (ask, value) => {
    expect(desk.parseBadSwapAmount(ask)).toBeNull();
    expect(amount(ask)).toEqual(["swap", "SOL", "USDC", value]);
  });

  test("look-alikes keep their route", () => {
    expect(detectChatIntent("cambio de precio de sol").kind).toBe("chart");
    expect(detectChatIntent("tausche ideen aus").kind).not.toBe("swap");
    expect(followUp("swap $50 of sol to bonk")).toEqual({ type: "usd_swap", inputSymbol: "SOL", outputSymbol: "BONK", usd: 50 });
  });
});

describe("amounts refused", () => {
  test.each([
    ["swap 1/2 sol to usdc", "fraction", "1/2"],
    ["swap 3 / 4 sol to usdc", "fraction", "3/4"],
    ["/swap 1/2", "fraction", "1/2"],
    ["swap twenty sol to usdc", "word", "twenty"],
    ["swap a hundred usdc to sol", "word", "a hundred"],
    ["sell a couple of sol", "word", "a couple"],
    ["swap 1_000 usdc to sol", "underscore", "1_000"],
    ["swap 0.000000001 sol to usdc", "below_min", "0.000000001"],
    ["/swap 0.001 SOL USDC", "below_min", "0.001"],
    ["swap 0.009 sol to usdc", "below_min", "0.009"],
    ["swap 05 sol to usdc", "leading_zero", "05"],
    ["swap 0.5 sol 2 usdc", "two_amounts", "0.5 SOL and 2 USDC"],
    ["swap 1 sol to 100 usdc", "two_amounts", "1 SOL and 100 USDC"],
    ["swap 1 000 usdc to sol", "spaced", "1 000"],
    ["swap 1 sol and 2 usdc to bonk", "two_coins", "1 SOL and 2 USDC"],
    ["cambia 0,5 sol a usdc", "comma", "0,5"],
    ["swap max sol to usdc", "balance", "max"],
    ["swap 0 sol to usdc", "zero", "0"],
    ["buy 1.5k bonk", "shorthand", "1.5k"],
  ] as const)("%s: %s", (ask, reason, raw) => {
    expect(desk.parseBadSwapAmount(ask)).toEqual({ reason, raw });
    expect(followUp(ask)).toMatchObject({ type: "swap_amount_refused", reason, raw });
  });

  test.each(["swap 0.5 sol to usdc", "swap 0.01 sol to usdc", "swap 0.05 sol to usdc", "swap 10 usdc for sol with 2% slippage", "swap 0.5 sol to usdc at 1% slippage max", "swap 0.5 sol to usdc v2", "swap sol/usdc", "swap 100 usdc to sol", "swap sol 2 usdc", "swap half a sol to usdc"])(
    "not refused: %s",
    (ask) => expect(desk.parseBadSwapAmount(ask)).toBeNull(),
  );

  test.each(["underscore", "spaced", "fraction", "leading_zero", "word", "two_amounts", "two_coins", "below_min"] as const)("the %s reply builds no quote and prints a working example", (reason) => {
    const reply = desk.badSwapAmountReply(reason, "x", { inputSymbol: "SOL", outputSymbol: "BONK" });
    expect(reply).toStartWith("I built no quote: ");
    expect(reply).toEndWith("for example /swap 0.5 SOL to BONK.");
    expect(amount("/swap 0.5 SOL to BONK")).toEqual(["swap", "SOL", "BONK", 0.5]);
  });

  test("each reply names what was typed and guesses nothing", () => {
    expect(desk.badSwapAmountReply("spaced", "1 000", null)).toContain('"1 000" is a number split by a space, and I won\'t guess whether it is one amount (1000) or two.');
    expect(desk.badSwapAmountReply("underscore", "1_000", null)).toContain("Write the number plain (1000)");
    expect(desk.badSwapAmountReply("leading_zero", "05", null)).toContain("I can't tell 5 from 0.5");
    expect(desk.badSwapAmountReply("two_amounts", "0.5 SOL and 2 USDC", null)).toContain("The desk reads one amount, counted in the coin you pay with");
    expect(desk.badSwapAmountReply("two_coins", "1 SOL and 2 USDC", null)).toContain("A quote takes one coin to pay with and one to receive");
    expect(desk.badSwapAmountReply("below_min", "0.001", null)).toContain(`0.001 is below the desk's minimum of ${desk.SWAP_DESK_MIN_AMOUNT}`);
  });

  test("drift: the stated minimum is the router's own floor and the agent's", () => {
    expect(source("src/lib/ai/intent.ts")).toContain(`Math.max(${desk.SWAP_DESK_MIN_AMOUNT}, `);
    expect(source("src/lib/ai/agent.ts")).toContain(`const SWAP_MIN_AMOUNT = ${desk.SWAP_DESK_MIN_AMOUNT};`);
  });
});

describe("notes before a quote", () => {
  test.each([
    ["swap sol to usdc", ["default_amount"]],
    ["/swap SOL USDC", ["default_amount"]],
    ["swap sol 2 usdc", ["default_amount"]],
    ["swap 10 usdc for sol with 2% slippage", ["slippage"]],
    ["swap 0.5 sol to usdc at 1% slippage max", ["slippage"]],
    ["swap sol to usdc with low slippage", ["default_amount", "slippage"]],
    // Run 84: one named coin is enough for the default-amount sentence (was: no note).
    ["buy bonk", ["default_amount"]],
    ["buy a bonk", ["default_amount"]],
  ] as const)("%s → %j", (ask, notes) => {
    expect(desk.swapQuoteNotes(ask)).toEqual([...notes]);
    expect(followUp(ask)).toEqual({ type: "swap_notes", notes: [...notes] });
  });

  test.each(["swap 0.5 sol to usdc", "swap half a sol to usdc", "swap ½ sol to usdc", "/swap", "swap it for usdc", "what is the slippage on a swap from sol to usdc?", "why is there no route?"])("no note: %s", (ask) =>
    expect(desk.swapQuoteNotes(ask)).toEqual([]),
  );

  test("the lines state the default and the two slippage settings the code uses", () => {
    expect(desk.swapQuoteNoteLine("default_amount", 0.5, "SOL")).toBe("You gave no amount, so this quote uses the desk's default of 0.5 SOL. Name an amount to change it, for example /swap 2 SOL to USDC.");
    expect(amount("/swap 2 SOL to USDC")).toEqual(["swap", "SOL", "USDC", 2]);
    expect(amount("/swap 2 USDC to SOL")).toEqual(["swap", "USDC", "SOL", 2]);
    const line = desk.swapQuoteNoteLine("slippage", 1, "SOL");
    expect(line).toContain(`requested from Jupiter with ${PREVIEW_QUOTE_SLIPPAGE_BPS / 100}% slippage and the transaction a Blink builds with ${BLINK_SWAP_SLIPPAGE_BPS / 100}%`);
    // Drift: the two settings are the ones the quote and the Blink requests really send.
    expect(source("src/lib/ai/data-sources.ts")).toContain(`slippageBps: "${PREVIEW_QUOTE_SLIPPAGE_BPS}"`);
    expect(source("src/lib/solana/jupiter.ts")).toContain(`slippageBps: "${BLINK_SWAP_SLIPPAGE_BPS}"`);
  });
});

describe("slash arguments the desk does not use", () => {
  test("an untracked RWA ticker", () => {
    for (const ask of ["/rwa XYZ", "rwa XYZ", "/rwa aapl"]) expect(followUp(ask)).toMatchObject({ type: "slash_note", note: { kind: "rwa_untracked" } });
    for (const ask of ["/rwa", "/rwa CRCL", "/rwa nvda", "/rwa gold", "/rwa circle", "/rwa stocks", "rwa", "/rwa SPY"]) expect(followUp(ask)).toBeNull();
    const line = desk.slashNoteLine({ kind: "rwa_untracked", raw: "XYZ" });
    expect(line).toBe(`XYZ is not one of the tracked RWA assets (${RWA_TRACKED_ASSETS.map((asset) => asset.ticker).join(", ")}), so this is ${RWA_TRACKED_ASSETS[0].ticker}, the default.`);
    expect(detectChatIntent("/rwa XYZ").rwaAssetId).toBe(RWA_TRACKED_ASSETS[0].id);
  });

  test.each([
    ["/chart sol 0d", "24h", "0d"],
    ["/chart sol -7d", "7d", "-7d"],
    ["sol chart since january", "90d", "since january"],
    ["sol since 2024", "90d", "since 2024"],
    ["/chart sol 1000d", "90d", "1000d"],
  ])("%s is an unsupported window", (ask, timeframe, requested) => {
    expect(parseChartTimeframe(ask)).toEqual({ timeframe, explicit: true, unsupportedRequested: requested } as never);
    expect(detectChatIntent(ask).unsupportedTimeframe).toBe(requested);
  });

  test.each([
    ["/chart sol 7d", "7d"],
    ["/chart sol 30d", "30d"],
    ["sol 90d", "90d"],
    ["sol 24h", "24h"],
    ["/chart sol 10d", "7d"],
  ])("look-alike: %s keeps its window", (ask, timeframe) => {
    expect(parseChartTimeframe(ask).timeframe).toBe(timeframe as never);
    expect(["0d", "-7d"]).not.toContain(parseChartTimeframe(ask).unsupportedRequested ?? "");
  });
  test.each(["/chart sol", "sol price since the fed", "sol chart may be up"])("look-alike: %s names no window", (ask) => expect(parseChartTimeframe(ask).explicit).toBe(false));

  test("a second coin after /chart", () => {
    expect(followUp("/chart sol btc")).toEqual({ type: "slash_note", note: { kind: "chart_one_coin", shown: "SOL", other: "BTC", chartable: true } });
    expect(desk.slashNoteLine({ kind: "chart_one_coin", shown: "SOL", other: "BTC", chartable: true })).toBe("/chart takes one coin, so this is SOL alone: BTC was not charted. Send /chart BTC for it.");
    expect(desk.slashNoteLine({ kind: "chart_one_coin", shown: "SOL", other: "XYZQ", chartable: false })).not.toContain("Send /chart");
    for (const ask of ["/chart", "/chart sol", "/chart sol 7d", "/chart SOL 24h", "/chart bonk 30d"]) expect(followUp(ask)).toBeNull();
  });

  test("a count after /scan, anything after /recap", () => {
    for (const ask of ["/scan 0", "/scan 9999", "/scan trending 3"]) expect(followUp(ask)).toMatchObject({ type: "discovery_scan", notes: ["fixed_count"] });
    for (const ask of ["/scan", "/scan pools", "/scan trending", "/scan new"]) expect(followUp(ask)).toBeNull();
    expect(followUp("/recap notawallet")).toEqual({ type: "slash_note", note: { kind: "recap_arg" } });
    expect(followUp("/recap")).toBeNull();
    expect(desk.slashNoteLine({ kind: "recap_arg" })).toStartWith("/recap takes no argument here");
  });
});
