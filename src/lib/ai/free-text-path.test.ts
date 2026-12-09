import { describe, expect, test } from "bun:test";
import { isExplanatoryAsk, isMixedCardAsk, isServerAnsweredFreeText } from "./free-text-path";
import { detectChatIntent, unknownChartSymbol } from "./intent";

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const answeredBy = (text: string) => (isServerAnsweredFreeText(detectChatIntent(text), text) ? "server" : "model");

describe("isServerAnsweredFreeText: which free text needs no model call", () => {
  test.each([
    // The asks measured on anonl.fun that waited on the model for an answer the server already had.
    ["any alpha on CRCL right now?", "rwa"],
    ["how is ZZZQQQ doing today", "chart"],
    ["what is the riskiest new pool right now?", "scan"],
    // Market asks: the chat route drops the model's words for these and builds the card itself.
    ["scan new solana pools", "scan"],
    ["show trending pools", "scan"],
    ["swap 1 SOL to BONK", "swap"],
    ["how much USDC do I get for 2 SOL right now?", "swap"],
    [`tell me about ${WIF}`, "token"],
    [`is ${WIF} safe?`, "token"],
    ["what about moodeng", "token"],
    ["why is sol moving today", "chart"],
    ["should I buy WIF", "chart"],
    ["what's the price of ZZZQQQ?", "chart"],
    // Card asks outside the market kinds.
    ["tell me about gold", "rwa"],
    ["show me tokenized stocks", "rwa"],
    ["should I buy CRCL?", "rwa"],
    ["what's the latest news", "alpha"],
    ["latest alpha on solana", "alpha"],
    ["show my confidential vault", "vault"],
    ["open the raw bin", "bin"],
    ["what did the scout flag", "scout"],
    // Questions about the app itself: the server has a written reply for each topic.
    ["explain how the six red flags work", "meta"],
    ["what can you do", "meta"],
    ["where does your data come from?", "meta"],
    ["is this financial advice?", "meta"],
    ["what are the fees?", "meta"],
    ["how do I connect an agent over MCP?", "meta"],
    ["how do the red flags work for pools and holders", "meta"],
    // An unknown ask with a reply of its own: a greeting, thanks, a buy/sell ask naming no coin.
    ["hello there", "unknown"],
    ["thanks!", "unknown"],
    ["gm", "unknown"],
    ["buy some stuff", "unknown"],
    ["buy some dogecoin", "unknown"],
    ["what can I buy?", "unknown"],
    // Pool-scan phrasing that also says "to trade" is the server's pool scan.
    ["what makes a new Solana pool risky to trade?", "scan"],
    ["is it risky to trade new pools?", "scan"],
    // A how-to or how-it-works ask on the Raw Bin, the vault or the launchpad has a written answer.
    ["how does the confidential vault work", "vault"],
    ["explain the raw bin", "bin"],
    ["how do I drop something in the raw bin?", "bin"],
    ["can I withdraw from the vault?", "vault"],
    ["how do I launch my own token?", "launch"],
    // A message that is only a mint is `/token <mint>`.
    [WIF, "token"],
    // A how-to about vetting a token gets the steps, even when it names a coin in passing.
    ["how do I check a token before I buy?", "meta"],
  ])("%s (%s) is answered by the server", (text, kind) => {
    expect(detectChatIntent(text).kind).toBe(kind as never);
    expect(answeredBy(text)).toBe("server");
  });

  test.each([
    // Explanations: only the model can say more than the card.
    ["how does Tesla trade during NYSE off-hours?", "rwa"],
    ["what are RWAs?", "rwa"],
    ["compare CRCL and NVDA", "rwa"],
    ["why should I buy CRCL?", "rwa"],
    ["what does the alpha sentiment score mean", "alpha"],
    ["what is the bonding curve", "launch"],
    // Two cards asked for.
    ["chart and swap SOL", "swap"],
    ["scan new solana pools and list the top holders", "scan"],
    ["swap 1 SOL to USDC and show the news", "swap"],
    [`inspect ${WIF} and scan its pools`, "token"],
    ["CRCL breakdown plus the latest news", "rwa"],
    // Open questions and follow-ups: the server has only its generic reply for these.
    ["what is a liquidity pool?", "unknown"],
    // A question that mentions buying, selling or trading is not short-circuited as a swap refusal.
    ["how do I read a liquidity pool before I buy?", "unknown"],
    ["why do people sell after a pump?", "unknown"],
    ["can I exchange ideas with other agents here?", "unknown"],
    ["what should I check before I buy?", "unknown"],
    ["what is a bonding curve?", "launch"],
    ["ok cool", "unknown"],
    ["how is the market doing today", "unknown"],
    ["how is everyone doing", "unknown"],
    ["what is this place", "unknown"],
    ["and the second one?", "followup"],
  ])("%s (%s) keeps the model path", (text, kind) => {
    expect(detectChatIntent(text).kind).toBe(kind as never);
    expect(answeredBy(text)).toBe("model");
  });

  test("a slash command is not this rule's business (the route answers every one itself)", () => {
    for (const text of ["/scan", "/rwa CRCL", "/alpha", "/notacommand"]) {
      expect(isServerAnsweredFreeText(detectChatIntent(text), text)).toBe(false);
    }
  });

  test("a single-coin chart question stays with the server (#156)", () => {
    for (const text of ["why is SOL down this week?", "show me the SOL chart", "compare wif and bonk"]) {
      expect(detectChatIntent(text).kind).toBe("chart");
      expect(answeredBy(text)).toBe("server");
    }
  });
});

describe("isExplanatoryAsk and isMixedCardAsk", () => {
  test("an ask for the card itself is not an explanation", () => {
    for (const text of ["any alpha on CRCL right now?", "what's the latest alpha", "what is the price of gold", "what's the alpha on CRCL", "show my vault", "tell me about gold"]) {
      expect(isExplanatoryAsk(text)).toBe(false);
    }
    for (const text of ["how does CRCL trade off-hours?", "explain the raw bin", "why is CRCL down", "what is a bonding curve", "what are RWAs?", "what does conviction mean", "compare CRCL and NVDA"]) {
      expect(isExplanatoryAsk(text)).toBe(true);
    }
  });

  test("two card topics joined by a joining word make a mixed ask; one topic does not", () => {
    for (const text of ["scan new pools and list the top holders", "swap 1 SOL to USDC and show the news", "CRCL breakdown plus the latest news"]) {
      expect(isMixedCardAsk(text)).toBe(true);
    }
    for (const text of ["any alpha on CRCL right now?", "tesla and nvidia tokenized stock", "new pools and pairs on solana", "buy and sell", "scan new solana pools"]) {
      expect(isMixedCardAsk(text)).toBe(false);
    }
  });
});

describe("a status ask typed as a ticker names an unknown coin", () => {
  test("capitals or a leading $ make it a ticker; a plain word does not", () => {
    expect(unknownChartSymbol("how is ZZZQQQ doing today")).toBe("ZZZQQQ");
    expect(unknownChartSymbol("how's ZZZQQQ performing")).toBe("ZZZQQQ");
    expect(unknownChartSymbol("what's up with $zzzqqq")).toBe("ZZZQQQ");
    expect(unknownChartSymbol("what is happening with ZZZQQQ?")).toBe("ZZZQQQ");
    for (const text of ["how is everyone doing", "how is the market doing today", "how is zzzqqq doing", "how is AI doing", "how is IT looking", "what's up with you"]) {
      expect(unknownChartSymbol(text)).toBeNull();
    }
  });

  test("a known coin keeps its chart", () => {
    for (const text of ["how is SOL doing today", "how is bitcoin doing this week", "what's happening with WIF"]) {
      expect(unknownChartSymbol(text)).toBeNull();
      expect(detectChatIntent(text)).toMatchObject({ kind: "chart", unknownSymbol: null });
    }
  });

  test("the unknown ticker gets the no-price reply's intent, never a stand-in coin", () => {
    expect(detectChatIntent("how is ZZZQQQ doing today")).toMatchObject({ kind: "chart", unknownSymbol: "ZZZQQQ" });
  });
});
