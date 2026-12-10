/**
 * Run 84: the parsers behind receive-amount orders, mint addresses in a swap order, other
 * currencies, full-width text and "reverse it", in both directions.
 */
import { describe, expect, test } from "bun:test";
import { ANONL_MAINNET_MINT } from "@/lib/solana/anonl-token";
import { detectChatIntent, unknownChartSymbol } from "@/lib/ai/intent";
import { resolveChatFollowUp } from "@/lib/ai/follow-up";
import { foldFullWidth, listedSymbolForMint, normalizeSwapText } from "@/lib/ai/number-text";
import { SWAP_ASSETS } from "@/lib/ai/swap-assets";
import * as desk from "@/lib/ai/desk-asks";

const user = (text: string) => ({ role: "user" as const, parts: [{ type: "text", text }] });
const SWAP_TURN = [user("/swap 0.5 SOL USDC"), { role: "assistant" as const, parts: [{ type: "data-card-evidence", data: { cardType: "BlinkSwapCard", props: { inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 0.5 } } }] }];
const followUp = (text: string, history: unknown[] = []) => resolveChatFollowUp(text, detectChatIntent(text), [...history, user(text)] as never);
const swap = (text: string) => {
  const parsed = detectChatIntent(text);
  return [parsed.kind, parsed.inputSymbol, parsed.outputSymbol, parsed.suggestedAmount];
};
const BONK = SWAP_ASSETS.BONK.mint;
const OTHER = "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs";

describe("an amount that counts the coin received", () => {
  test.each([
    ["buy 5 usdc with sol", 5, "USDC", "SOL"],
    ["buy 0.1 sol with usdc", 0.1, "SOL", "USDC"],
    ["buy 10 jup using usdc", 10, "JUP", "USDC"],
    ["buy 2 nvda with usdc", 2, "NVDA", "USDC"],
    ["swap usdc to 1 sol", 1, "SOL", "USDC"],
    ["/swap usdc to 1 sol", 1, "SOL", "USDC"],
    ["buy two sol with usdc", 2, "SOL", "USDC"],
    ["buy 2 bonk with sol", 2, "BONK", "SOL"],
    ["buy 1,000,000 bonk with sol", 1000000, "BONK", "SOL"],
    ["i want to buy 2 wif with sol", 2, "WIF", "SOL"],
    ["swap sol for 1000000 bonk", 1000000, "BONK", "SOL"],
    ["purchase 3 jup with sol", 3, "JUP", "SOL"],
    ["get me 5 wif using usdc", 5, "WIF", "USDC"],
    ["buy me 3 jup with sol", 3, "JUP", "SOL"],
    ["i need exactly 1 sol, paying usdc", 1, "SOL", "USDC"],
    ["buy 5 $usdc with $sol", 5, "USDC", "SOL"],
  ])("%s", (ask, amount, receiveSymbol, paySymbol) => {
    expect(desk.parseReceiveAmountOrder(ask)).toEqual({ amount, receiveSymbol, paySymbol });
    expect(followUp(ask)).toEqual({ type: "receive_swap", amount, receiveSymbol, paySymbol });
  });

  test.each([
    ["buy bonk with 2 sol", "SOL", "BONK", 2],
    ["buy 2 sol worth of bonk", "SOL", "BONK", 2],
    ["buy 100 usdc of bonk", "USDC", "BONK", 100],
    ["sell 2 sol for usdc", "SOL", "USDC", 2],
    ["buy $BONK with 2 sol", "SOL", "BONK", 2],
    ["swap 1 sol to usdc", "SOL", "USDC", 1],
    ["trade 2 sol for jup", "SOL", "JUP", 2],
    ["swap 50 sol to usdc", "SOL", "USDC", 50],
  ])("kept as an amount paid: %s", (ask, inputSymbol, outputSymbol, amount) => {
    expect(desk.parseReceiveAmountOrder(ask)).toBeNull();
    expect(swap(ask)).toEqual(["swap", inputSymbol, outputSymbol, amount]);
    expect(followUp(ask)).toBeNull();
  });

  test.each([
    ["where can i purchase sol?", "chart"],
    ["should i buy bonk with my sol?", "chart"],
    ["how do i get usdc?", "chart"],
    ["should i purchase 3 jup with sol?", "chart"],
    ["can i get 5 sol with usdc?", "chart"],
    ["get me a chart of sol", "chart"],
    ["purchase history for sol", "chart"],
    ["i need 1 sol", "chart"],
    ["what can i buy with 1 sol?", "swap"],
  ])("question look-alike: %s is no receive order and stays %s", (ask, kind) => {
    expect(desk.parseReceiveAmountOrder(ask)).toBeNull();
    expect(detectChatIntent(ask).kind).toBe(kind as never);
    expect(followUp(ask)?.type === "receive_swap").toBe(false);
  });

  test("an unlisted coin, the same coin twice, or two amounts is no receive order", () => {
    for (const ask of ["buy 5 doge with sol", "buy 5 sol with sol", "buy 2 bonk with 1 sol", "buy 5 anonl with sol"]) expect(desk.parseReceiveAmountOrder(ask)).toBeNull();
  });

  test("the lead states the direction, both prices and both lines; the refusals print a working command", () => {
    const order = { amount: 5, receiveSymbol: "USDC", paySymbol: "SOL" };
    const lead = desk.receiveSwapLead(order, 0.025, 1, 200, false);
    expect(lead).toBe("The desk quotes by the amount you pay, so I converted: 5 USDC is about 0.025 SOL at CoinGecko's price for SOL ($200), counting USDC as $1 (the desk's assumption, not a fetched price). This quote pays 0.025 SOL for USDC; the amount you receive is the card's, and it may not be exactly 5. App-computed — not a CoinGecko field. Data by CoinGecko API (https://www.coingecko.com).");
    expect(desk.receiveSwapLead(order, 0.025, 1, 200, true)).toContain("at the saved sample price for SOL ($200), counting USDC as $1 (the desk's assumption, not a fetched price).");
    expect(desk.receiveSwapLead(order, 0.025, 1, 200, true)).toContain("That price is a saved sample, so the amount may be off.");
    // Both legs fetched: the sentence of run 84, unchanged.
    const fetched = { amount: 3, receiveSymbol: "JUP", paySymbol: "SOL" };
    expect(desk.receiveSwapLead(fetched, 0.03, 2, 200, false)).toContain("at CoinGecko's prices (JUP $2, SOL $200).");
    expect(desk.receiveSwapLead(fetched, 0.03, 2, 200, true)).toContain("at saved sample prices (JUP $2, SOL $200).");
    expect(desk.receiveSwapLead(fetched, 0.03, 2, 200, true)).toContain("Those prices are a saved sample, so the amount may be off.");
    for (const reason of ["no_price", "too_small"] as const) {
      const reply = desk.receiveSwapRefusalReply(order, reason);
      expect(reply).toStartWith("I built no quote: the desk quotes by the amount you pay, and ");
      expect(reply).toEndWith("Say how much SOL to pay, for example /swap 0.5 SOL to USDC.");
    }
    expect(swap("/swap 0.5 SOL to USDC")).toEqual(["swap", "SOL", "USDC", 0.5]);
  });
});

describe("a mint address in a swap order", () => {
  test("a listed coin's mint is that coin; $ANONL's mint is ANONL", () => {
    for (const [symbol, asset] of Object.entries(SWAP_ASSETS)) expect(listedSymbolForMint(asset.mint)).toBe(symbol);
    expect(listedSymbolForMint(ANONL_MAINNET_MINT)).toBe("ANONL");
    expect(listedSymbolForMint(OTHER)).toBeNull();
    expect(swap(`swap 1 sol to ${BONK}`)).toEqual(["swap", "SOL", "BONK", 1]);
    expect(swap(`/swap 1 SOL ${BONK}`)).toEqual(["swap", "SOL", "BONK", 1]);
    expect(swap(`swap 1 sol to ${ANONL_MAINNET_MINT}`)).toEqual(["swap", "SOL", "ANONL", 1]);
    expect(swap(`swap 2 ${BONK} to sol`)).toEqual(["swap", "BONK", "SOL", 2]);
    expect(followUp(`swap 1 sol to ${BONK}`)).toBeNull();
  });

  test("any other address: the SOL-in preview, or the path said; never a quote for another coin", () => {
    expect(followUp(`swap 1 sol to ${OTHER}`)).toEqual({ type: "token_ask", aspect: "quote", mint: OTHER, amountSol: 1 });
    expect(followUp(`/swap 2.5 SOL ${OTHER}`)).toEqual({ type: "token_ask", aspect: "quote", mint: OTHER, amountSol: 2.5 });
    expect(followUp(`buy ${OTHER} with 0.5 sol`)).toEqual({ type: "token_ask", aspect: "quote", mint: OTHER, amountSol: 0.5 });
    for (const ask of [`swap 1 ${OTHER} to sol`, `swap 5 usdc to ${OTHER}`, `/swap 5 USDC ${OTHER}`, `swap sol to ${OTHER}`]) expect(followUp(ask)).toEqual({ type: "swap_mint_unlisted", mint: OTHER });
    const reply = desk.unlistedMintSwapReply(OTHER);
    expect(reply).toContain(`(${Object.keys(SWAP_ASSETS).join(", ")} and the tracked RWA tickers)`);
    expect(reply).toContain(`send /token ${OTHER} and then "swap 1 sol for it"`);
  });

  test("look-alikes: a mint outside an order is not rewritten; /token keeps the mint", () => {
    expect(normalizeSwapText(`/token ${BONK}`)).toBe(`/token ${BONK}`);
    expect(normalizeSwapText(`what is ${BONK}?`)).toBe(`what is ${BONK}?`);
    expect(detectChatIntent(`/token ${BONK}`).tokenMint).toBe(BONK);
    expect(followUp(`/token ${OTHER}`)).toBeNull();
  });
});

describe("currencies other than dollars", () => {
  test.each([
    ["swap €20 of sol to bonk", "€20"],
    ["swap 20€ of sol to bonk", "20€"],
    ["swap £10 of sol to usdc", "£10"],
    ["swap ¥1000 of sol to usdc", "¥1000"],
    ["swap ₹500 of sol to usdc", "₹500"],
    ["swap 5 eur of sol to usdc", "5 eur"],
    ["swap 20 euros of sol to bonk", "20 euros"],
    ["swap 1 euro of sol to bonk", "1 euro"],
    ["swap 15 gbp of sol to usdc", "15 gbp"],
    ["swap 10 pounds of sol to usdc", "10 pounds"],
    ["swap 100 yen of sol to usdc", "100 yen"],
    ["swap 900 jpy of sol to usdc", "900 jpy"],
  ])("%s is refused naming %s", (ask, raw) => {
    expect(desk.parseBadSwapAmount(ask)).toEqual({ reason: "currency", raw });
    expect(followUp(ask)).toMatchObject({ type: "swap_amount_refused", reason: "currency", raw });
  });

  test.each(["swap 50 bucks of sol to usdc", "swap 20 dollars of sol to usdc", "swap 20 usd of sol to usdc", "swap $50 of sol to bonk"])("kept: %s converts", (ask) => {
    expect(followUp(ask)?.type).toBe("usd_swap");
  });

  test.each(["swap 20 sol to usdc", "swap 5 jup to usdc", "swap 1 wif to sol", "swap 0.5 sol to usdc"])("a plain token amount is no currency: %s", (ask) => expect(desk.parseBadSwapAmount(ask)).toBeNull());

  test("the reply shows a dollar form the desk converts and a token form it quotes", () => {
    const reply = desk.badSwapAmountReply("currency", "€20", { inputSymbol: "SOL", outputSymbol: "BONK" });
    expect(reply).toContain("for example swap $20 of SOL to BONK, or as a number of the coin you pay with, for example /swap 0.5 SOL to BONK.");
    expect(followUp("swap $20 of SOL to BONK")).toEqual({ type: "usd_swap", inputSymbol: "SOL", outputSymbol: "BONK", usd: 20 });
    expect(swap("/swap 0.5 SOL to BONK")).toEqual(["swap", "SOL", "BONK", 0.5]);
  });
});

describe("full-width and other-script arguments", () => {
  test("full-width forms fold to ASCII; nothing else changes", () => {
    expect(foldFullWidth("ｓｗａｐ　５ ｓｏｌ")).toBe("swap 5 sol");
    expect(foldFullWidth("０.５")).toBe("0.5");
    for (const kept of ["swap ½ sol", "биткоин", "ビットコイン", "échanger 0.5 sol", "swap 1 SOL→USDC", "€20"]) expect(foldFullWidth(kept)).toBe(kept);
  });

  test.each([
    ["swap ５ sol to usdc", 5],
    ["/swap ０.５ SOL USDC", 0.5],
    ["ｓｗａｐ １ ｓｏｌ ｔｏ ｕｓｄｃ", 1],
  ])("%s reads %d, with no default-amount note", (ask, amount) => {
    expect(swap(ask)).toEqual(["swap", "SOL", "USDC", amount]);
    expect(followUp(ask)).toBeNull();
  });

  test("'/token Ｄez…' is the whole mint", () => {
    expect(detectChatIntent(`/token Ｄ${BONK.slice(1)}`).tokenMint).toBe(BONK);
    expect(detectChatIntent("/chart ｓｏｌ").symbol).toBe("SOL");
  });

  test("an argument in another script after /chart is an unknown coin, as typed", () => {
    expect(unknownChartSymbol("/chart биткоин")).toBe("биткоин");
    expect(unknownChartSymbol("/chart ビットコイン")).toBe("ビットコイン");
    expect(unknownChartSymbol("/chart notacoin")).toBe("NOTACOIN");
    for (const ask of ["/chart", "/chart sol", "/chart sol 7d", "/chart BONK 30d"]) expect(unknownChartSymbol(ask)).toBeNull();
    // Only letters and digits are taken, so nothing typed after /chart can carry markup into the reply.
    expect(unknownChartSymbol("/chart <b>биткоин</b>")).toBeNull();
  });
});

describe("'reverse it' after a quote", () => {
  test.each(["reverse it", "flip it", "the other way", "other direction", "the other way around", "reverse the pair", "now reverse it", "vice versa"])("%s", (ask) => {
    expect(desk.isReverseSwapAsk(ask)).toBe(true);
    expect(followUp(ask, SWAP_TURN)).toEqual({ type: "swap_reverse", inputSymbol: "USDC", outputSymbol: "SOL" });
    // With no quote above, nothing is reversed.
    expect(followUp(ask)).toBeNull();
  });

  test.each(["reverse split", "flip a coin", "which way is the market going?", "make it 25", "swap it for bonk", "the other one"])("look-alike: %s", (ask) => {
    expect(desk.isReverseSwapAsk(ask)).toBe(false);
    expect(followUp(ask, SWAP_TURN)?.type === "swap_reverse").toBe(false);
  });

  test("'make it 25' after a quote still changes the amount", () => {
    expect(followUp("make it 25", SWAP_TURN)).toEqual({ type: "swap_amount", inputSymbol: "SOL", outputSymbol: "USDC", amount: 25 });
  });

  test("the lead says the amount does not carry over and prints a working command", () => {
    expect(desk.reverseSwapLead("USDC", "SOL", 0.5)).toBe("Reversed: USDC to SOL. The earlier amount counted SOL, so it does not carry over; this quote uses the desk's default of 0.5 USDC. Name an amount to change it, for example /swap 2 USDC to SOL.");
    expect(swap("/swap 2 USDC to SOL")).toEqual(["swap", "USDC", "SOL", 2]);
    expect(swap("/swap USDC to SOL")).toEqual(["swap", "USDC", "SOL", 0.5]);
  });
});

describe("leftovers", () => {
  test("the default-amount example names the pair asked for", () => {
    expect(desk.swapQuoteNoteLine("default_amount", 0.5, "SOL", "BONK")).toContain("for example /swap 2 SOL to BONK.");
    expect(swap("/swap 2 SOL to BONK")).toEqual(["swap", "SOL", "BONK", 2]);
    expect(desk.swapQuoteNotes("/swap")).toEqual([]);
    expect(desk.swapQuoteNotes("sell bonk")).toEqual(["default_amount"]);
  });
});
