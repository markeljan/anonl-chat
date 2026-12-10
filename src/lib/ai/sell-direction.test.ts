/**
 * Run 85: "sell X for N Y" pays X and counts N in the coin received; an unlisted word is never a
 * coin; "dump" with an amount and two listed coins is a sell order; a dollar amount straight after
 * an ask in another currency is that ask in dollars.
 */
import { describe, expect, test } from "bun:test";
import * as desk from "./desk-asks";
import { resolveChatFollowUp, type FollowUpHistoryMessage } from "./follow-up";
import { detectChatIntent } from "./intent";
import { normalizeSwapText } from "./number-text";

const user = (text: string): FollowUpHistoryMessage => ({ role: "user", parts: [{ type: "text", text }] });
const said = (text: string): FollowUpHistoryMessage => ({ role: "assistant", parts: [{ type: "text", text }] });
const route = (ask: string, history: FollowUpHistoryMessage[] = []) => {
  const intent = detectChatIntent(ask);
  return { intent, followUp: resolveChatFollowUp(ask, intent, [...history, user(ask)]) };
};

describe("parseSellOrder", () => {
  test.each([
    ["sell sol for 100 usdc", 100, "USDC", "SOL"],
    ["sell my sol for 20 usdc", 20, "USDC", "SOL"],
    ["sell some sol for 20 usdc", 20, "USDC", "SOL"],
    ["sell usdc for 1 sol", 1, "SOL", "USDC"],
    ["sell jup for 50 usdc", 50, "USDC", "JUP"],
    ["sell sol to get 100 usdc", 100, "USDC", "SOL"],
    ["sell sol to receive 100 usdc", 100, "USDC", "SOL"],
    ["sell sol in exchange for 50 usdc", 50, "USDC", "SOL"],
    ["sell sol and get 50 usdc", 50, "USDC", "SOL"],
    ["sell sol and receive 50 usdc", 50, "USDC", "SOL"],
    ["sell sol into 100 usdc", 100, "USDC", "SOL"],
    ["sell sol for exactly 100 usdc", 100, "USDC", "SOL"],
    ["sell sol for about 100 usdc", 100, "USDC", "SOL"],
    ["sell sol for 1,000 usdc", 1000, "USDC", "SOL"],
    ["sell sol for 0.5 usdc", 0.5, "USDC", "SOL"],
    ["Sell SOL for 100 USDC.", 100, "USDC", "SOL"],
    ["i want to sell sol for 100 usdc", 100, "USDC", "SOL"],
    ["sell sol for 100 usdc or wait?", 100, "USDC", "SOL"],
    ["sell tsla for 100 usdc", 100, "USDC", "TSLA"],
    ["dump sol for 100 usdc", 100, "USDC", "SOL"],
  ] as const)("%s: %d %s received, %s paid", (ask, amount, receiveSymbol, paySymbol) => {
    expect(desk.parseSellOrder(ask)).toEqual({ kind: "receive", order: { amount, receiveSymbol, paySymbol } });
  });

  test("the same coin twice, a bare amount and 'at N Y' are refused with the reason", () => {
    expect(desk.parseSellOrder("sell sol for 100 sol")).toEqual({ kind: "refused", reason: "same_coin", amount: 100, paySymbol: "SOL", receiveSymbol: "SOL" });
    for (const ask of ["sell sol for 100", "sell sol for 100.", "sell sol for 100 please", "sell sol for 100 or wait"]) {
      expect(desk.parseSellOrder(ask)).toEqual({ kind: "refused", reason: "bare_amount", amount: 100, paySymbol: "SOL", receiveSymbol: null });
    }
    expect(desk.parseSellOrder("sell sol at 100 usdc")).toEqual({ kind: "refused", reason: "price_or_amount", amount: 100, paySymbol: "SOL", receiveSymbol: "USDC" });
  });

  test("an amount on the coin sold, no amount, two numbers, an unlisted coin or another verb is not this order", () => {
    for (const ask of [
      "sell 2 sol",
      "sell 2 sol for usdc",
      "sell 100 usdc for sol",
      "sell sol for usdc",
      "sell 1 sol for 100 usdc",
      "sell sol for 100 usdc and 2 jup",
      "sell sol for 100 pepe",
      "sell pepe for 100 usdc",
      "sell sol for 0 usdc",
      "sell sol for 1k usdc",
      "sell sol for $100",
      "sell sol for 100 usdc and jup",
      "sell it for 100 usdc",
      "sell half my sol",
      "sell everything",
      "sell",
      "i sold my sol for 100 usdc",
      "selling sol for 100 usdc is dumb",
      "buy sol for 100 usdc",
      "x".repeat(121),
    ]) {
      expect(desk.parseSellOrder(ask)).toBeNull();
    }
  });

  test("the refusals say no quote was built and print commands the router reads as written", () => {
    const same = desk.sellRefusalReply("same_coin", 100, "SOL", "SOL");
    expect(same).toBe("I built no quote: SOL is on both sides of that order, and I won't pick another coin for you. Name the coin to receive, for example /swap 100 SOL to USDC.");
    const bare = desk.sellRefusalReply("bare_amount", 100, "SOL", null);
    expect(bare).toBe('I built no quote: I can\'t tell which coin the 100 counts, and I won\'t quote the default amount in its place. To sell 100 SOL, send /swap 100 SOL to USDC; to receive about 100 USDC, send "sell SOL for 100 USDC".');
    const at = desk.sellRefusalReply("price_or_amount", 100, "SOL", "USDC");
    expect(at).toBe('I built no quote: "at 100 USDC" could be a price or the amount to receive, and I can\'t tell which you mean. To receive about 100 USDC, send "sell SOL for 100 USDC"; to sell an amount of SOL, send for example /swap 0.5 SOL to USDC.');
    expect(desk.sellRefusalReply("same_coin", 5, "USDC", "USDC")).toEndWith("for example /swap 5 USDC to SOL.");
    // Every command printed above, through the router.
    expect(route("/swap 100 SOL to USDC")).toMatchObject({ intent: { kind: "swap", inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 100 }, followUp: null });
    expect(route("/swap 0.5 SOL to USDC")).toMatchObject({ intent: { kind: "swap", inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 0.5 }, followUp: null });
    expect(route("/swap 5 USDC to SOL")).toMatchObject({ intent: { kind: "swap", inputSymbol: "USDC", outputSymbol: "SOL", suggestedAmount: 5 }, followUp: null });
    expect(route("sell SOL for 100 USDC").followUp).toEqual({ type: "receive_swap", amount: 100, receiveSymbol: "USDC", paySymbol: "SOL" });
    expect(route("swap $20 of SOL to USDC").followUp).toEqual({ type: "usd_swap", inputSymbol: "SOL", outputSymbol: "USDC", usd: 20 });
    expect(route("swap $20 of USDC to SOL").followUp).toEqual({ type: "usd_swap", inputSymbol: "USDC", outputSymbol: "SOL", usd: 20 });
  });
});

describe("the router", () => {
  test.each([
    ["sell sol for 100 usdc", 100, "USDC", "SOL"],
    ["sell jup for 50 usdc", 50, "USDC", "JUP"],
    ["sell bonk for 1 sol", 1, "SOL", "BONK"],
    ["sell sol to get 100 usdc", 100, "USDC", "SOL"],
    ["sell wif for 10 usdc", 10, "USDC", "WIF"],
    ["sell nvda for 50 usdc", 50, "USDC", "NVDA"],
    ["can i sell sol for 100 usdc here?", 100, "USDC", "SOL"],
    ["dump sol for 100 usdc", 100, "USDC", "SOL"],
    ["i want 100 usdc for my sol", 100, "USDC", "SOL"],
    ["i need 100 usdc for my sol", 100, "USDC", "SOL"],
    ["give me 100 usdc for my sol", 100, "USDC", "SOL"],
    ["get 100 usdc for my sol", 100, "USDC", "SOL"],
  ] as const)("%s is a receive order: %d %s for %s", (ask, amount, receiveSymbol, paySymbol) => {
    expect(route(ask).followUp).toEqual({ type: "receive_swap", amount, receiveSymbol, paySymbol });
  });

  test("an unlisted word in a swap order is named, never quoted or replaced", () => {
    for (const [ask, word] of [
      ["sell sol for 100 pepe", "PEPE"],
      ["sell signal for sol?", "SIGNAL"],
      ["sell pepe for sol", "PEPE"],
      ["sell 2 pepe for sol", "PEPE"],
      ["swap sol for 100 pepe", "PEPE"],
      ["sell sol for cash", "CASH"],
      ["swap sol to eth", "ETH"],
    ] as const) {
      expect(route(ask).followUp).toEqual({ type: "swap_unlisted", word });
    }
    expect(desk.unlistedCoinSwapLead("PEPE")).toBe("I built no quote: PEPE is not a coin the swap desk lists, and I won't quote a different coin in its place.");
    // An explicit slash command keeps its preview-only card: the guard is for free text.
    for (const ask of ["/swap 1 SOL to UNLISTED", "/swap 2 BTC to SOL", "/swap sol for 100 pepe", "/swap 1 SOL ETH"]) {
      expect(route(ask).intent.kind).toBe("swap");
      expect(route(ask).followUp?.type).not.toBe("swap_unlisted");
    }
    expect(route("/swap 1 SOL to UNLISTED")).toMatchObject({ intent: { inputSymbol: "SOL", outputSymbol: "UNLISTED", suggestedAmount: 1 }, followUp: null });
    // An amount the desk does not read keeps its own refusal ("E9" is not named as a coin).
    expect(route("/swap 1e9 SOL USDC").followUp).toMatchObject({ type: "swap_amount_refused", reason: "notation" });
    // $ANONL is known to the desk (its own no-liquidity reply), and listed pairs are untouched.
    for (const ask of ["swap 1 sol to anonl", "sell anonl for sol", "swap 0.5 sol to usdc", "buy bonk with 2 sol", "/swap 1 NVDA to USDC"]) {
      expect(route(ask).followUp?.type).not.toBe("swap_unlisted");
    }
  });

  test("the orders and questions around a sell order keep their route", () => {
    expect(route("sell 2 sol")).toMatchObject({ intent: { kind: "swap", inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 2 }, followUp: null });
    expect(route("sell 2 sol for usdc")).toMatchObject({ intent: { kind: "swap", inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 2 }, followUp: null });
    expect(route("sell 100 usdc for sol")).toMatchObject({ intent: { kind: "swap", inputSymbol: "USDC", outputSymbol: "SOL", suggestedAmount: 100 }, followUp: null });
    expect(route("how much sol for 100 usdc")).toMatchObject({ intent: { kind: "swap", inputSymbol: "USDC", outputSymbol: "SOL", suggestedAmount: 100 }, followUp: null });
    expect(route("how much is 100 usdc in sol")).toMatchObject({ intent: { kind: "swap", inputSymbol: "USDC", outputSymbol: "SOL", suggestedAmount: 100 }, followUp: null });
    expect(route("sell 1 sol for 100 usdc").followUp).toMatchObject({ type: "swap_amount_refused", reason: "two_amounts" });
    expect(route("sell half my sol").followUp).toMatchObject({ type: "swap_amount_refused", reason: "balance" });
    expect(route("sell everything").followUp).toMatchObject({ type: "swap_amount_refused", reason: "balance" });
    expect(route("sell sol for usdc").followUp).toEqual({ type: "swap_notes", notes: ["default_amount"] });
    expect(route("sell sol for $100").followUp).toEqual({ type: "usd_swap", inputSymbol: "SOL", outputSymbol: "USDC", usd: 100 });
    expect(route("sell sol for 100 dollars").followUp).toEqual({ type: "usd_swap", inputSymbol: "SOL", outputSymbol: "USDC", usd: 100 });
    expect(route("trade sol for 100 usdc").followUp).toEqual({ type: "receive_swap", amount: 100, receiveSymbol: "USDC", paySymbol: "SOL" });
    expect(route("buy 5 usdc with sol").followUp).toEqual({ type: "receive_swap", amount: 5, receiveSymbol: "USDC", paySymbol: "SOL" });
    for (const ask of ["should i sell my sol for usdc?", "i sold my sol for 100 usdc", "he sold sol for 100 usdc yesterday", "selling sol for 100 usdc is dumb", "who is selling jup?", "when to dump sol?", "who dumped wif"]) {
      expect(route(ask)).toMatchObject({ intent: { kind: "chart" }, followUp: null });
    }
    for (const ask of ["did the dev dump?", "pump and dump?", "what is the sell tax", "dump it"]) {
      expect(route(ask).intent.kind).toBe("unknown");
      expect(route(ask).followUp?.type).not.toBe("receive_swap");
    }
  });
});

describe("dump as a sell verb", () => {
  test("only an order with an amount and two listed coins is rewritten", () => {
    expect(normalizeSwapText("dump 2 sol into usdc")).toBe("sell 2 sol into usdc");
    expect(normalizeSwapText("dump 2 sol for usdc please")).toBe("sell 2 sol for usdc please");
    expect(normalizeSwapText("dump sol for 100 usdc")).toBe("sell sol for 100 usdc");
    expect(normalizeSwapText("please dump my 2 sol to usdc")).toBe("please sell my 2 sol to usdc");
    for (const ask of ["dump sol", "dump 2 sol", "dump my sol", "dump sol for usdc", "dump 2 sol into pepe", "dump 2 pepe into usdc", "when to dump sol?", "pump and dump 2 sol into usdc?", "did the dev dump 2 sol into usdc", "dump 2 sol into usdc?", "dump it"]) {
      expect(normalizeSwapText(ask)).toBe(ask);
    }
    expect(route("dump 2 sol into usdc")).toMatchObject({ intent: { kind: "swap", inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 2 }, followUp: null });
    expect(route("dump sol")).toMatchObject({ intent: { kind: "chart" }, followUp: null });
  });
});

describe("a dollar amount after an ask in another currency", () => {
  test("the coins come from the ask above, the dollars from this message", () => {
    expect(desk.usdRetryAfterCurrencyAsk("£10 of sol", 20)).toEqual({ symbol: "SOL" });
    expect(desk.usdRetryAfterCurrencyAsk("how much is 10 euros of bonk", 20)).toEqual({ symbol: "BONK" });
    expect(desk.usdRetryAfterCurrencyAsk("swap €20 of sol to bonk", 20)).toEqual({ pair: { inputSymbol: "SOL", outputSymbol: "BONK" } });
    expect(desk.usdRetryAfterCurrencyAsk("buy 10 gbp of jup", 20)).toEqual({ pair: { inputSymbol: "SOL", outputSymbol: "JUP" } });
    for (const before of ["$10 of sol", "chart sol", "£10", "£10 of sol or bonk or jup", "10 sol to usdc"]) expect(desk.usdRetryAfterCurrencyAsk(before, 20)).toBeNull();
  });

  test("only straight after the currency ask", () => {
    const pounds = [user("£10 of sol"), said("SOL chart. Prices here are shown in US dollars only; no other currency is converted.")];
    expect(route("ok $20 then", pounds).followUp).toEqual({ type: "usd_of_coin", symbol: "SOL", usd: 20 });
    expect(route("make it $100", pounds).followUp).toEqual({ type: "usd_of_coin", symbol: "SOL", usd: 100 });
    const euros = [user("swap €20 of sol to bonk"), said("I built no quote.")];
    expect(route("ok $20 then", euros).followUp).toEqual({ type: "usd_swap", inputSymbol: "SOL", outputSymbol: "BONK", usd: 20 });
    expect(route("ok $20 then").followUp).toBeNull();
    expect(route("ok $20 then", [user("chart sol"), said("SOL chart.")]).followUp).toBeNull();
    // A turn in between: the currency ask is no longer the turn above.
    expect(route("ok $20 then", [...pounds, user("thanks"), said("You're welcome.")]).followUp).toBeNull();
  });

  test("the reply divides the dollars by the price and carries both lines", () => {
    expect(desk.usdOfCoinReply(20, "SOL", 200, false)).toBe(
      '$20 of SOL is about 0.1 SOL at CoinGecko\'s price of $200 per SOL. That amount is the dollars divided by the price, worked out here. App-computed — not a CoinGecko field. For a swap quote in dollars, send for example "swap $20 of SOL to USDC". Data by CoinGecko API (https://www.coingecko.com).',
    );
    expect(desk.usdOfCoinReply(20, "SOL", 200, true)).toContain("at the saved sample price of $200 per SOL. That price is a saved sample, so the amount may be off.");
    expect(desk.usdOfCoinReply(20, "USDC", 1, false)).toContain('"swap $20 of USDC to SOL"');
  });
});

describe("the stable leg of a converted quote", () => {
  test("USDC or USDT at $1 is the desk's assumption; fetched legs are CoinGecko's", () => {
    expect(desk.isAssumedDollarCoin("USDC")).toBe(true);
    expect(desk.isAssumedDollarCoin("USDT")).toBe(true);
    expect(desk.isAssumedDollarCoin("SOL")).toBe(false);
    const sell = desk.receiveSwapLead({ amount: 100, receiveSymbol: "USDC", paySymbol: "SOL" }, 0.5, 1, 200, false);
    expect(sell).toStartWith("The desk quotes by the amount you pay, so I converted: 100 USDC is about 0.5 SOL at CoinGecko's price for SOL ($200), counting USDC as $1 (the desk's assumption, not a fetched price). This quote pays 0.5 SOL for USDC;");
    expect(sell).not.toContain("USDC $1");
    const buy = desk.receiveSwapLead({ amount: 1, receiveSymbol: "SOL", paySymbol: "USDC" }, 200, 200, 1, true);
    expect(buy).toContain("1 SOL is about 200 USDC at the saved sample price for SOL ($200), counting USDC as $1 (the desk's assumption, not a fetched price).");
    expect(buy).toContain("That price is a saved sample, so the amount may be off.");
    expect(buy).toEndWith("App-computed — not a CoinGecko field. Data by CoinGecko API (https://www.coingecko.com).");
  });
});
