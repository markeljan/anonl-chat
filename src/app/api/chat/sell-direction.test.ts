/**
 * Run 85, through the real route: "sell X for N Y" pays X and counts N in the coin received. It is
 * converted (and said) or refused, never quoted backwards; an unlisted word is never a coin; "dump"
 * with an amount and two listed coins is a sell order; a dollar amount straight after an ask in
 * another currency is that ask in dollars. No model call anywhere.
 */
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { isStepCount, readUIMessageStream, ToolLoopAgent, type UIMessage, type UIMessageChunk } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";

mock.module("server-only", () => ({}));

let modelCalls = 0;
const MODEL_TEXT = "A short plain answer from the model.";
const modelChunks = [
  { type: "stream-start", warnings: [] },
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: MODEL_TEXT },
  { type: "text-end", id: "t1" },
  {
    type: "finish",
    finishReason: { unified: "stop", raw: "stop" },
    usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
  },
];

// A copy taken before mocking: Bun patches the imported namespace in place.
const agentModule = await import("@/lib/ai/agent");
const realAgent = { ...agentModule };
const { createAnOnLTools } = await import("@/lib/ai/tools");
mock.module("@/lib/ai/agent", () => ({
  ...realAgent,
  hasGatewayCredentials: () => true,
  createAnOnLAgent: (context: Parameters<typeof createAnOnLTools>[0]) => {
    const model = new MockLanguageModelV4({
      doStream: async () => {
        modelCalls++;
        return { stream: simulateReadableStream({ chunks: modelChunks, initialDelayInMs: null, chunkDelayInMs: null }) };
      },
    } as never);
    return new ToolLoopAgent({ model, tools: createAnOnLTools(context), stopWhen: isStepCount(5) });
  },
}));

const { POST } = await import("./route");
// Off Vercel every caller shares one rate-limit bucket, so each test starts from a clean one.
const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");

const savedFetch = globalThis.fetch;
const savedKey = process.env.COINGECKO_API_KEY;
let upstreamCalls = 0;
afterAll(() => {
  // mock.module is process-wide in Bun: hand the real agent back to later test files.
  mock.module("@/lib/ai/agent", () => realAgent);
  resetRateLimitsForTests();
});
beforeEach(() => {
  resetRateLimitsForTests();
  getCoinGeckoCache().invalidate();
  delete process.env.COINGECKO_API_KEY;
  upstreamCalls = 0;
  globalThis.fetch = (async () => {
    upstreamCalls++;
    throw new Error("offline test");
  }) as unknown as typeof fetch;
});
afterEach(() => {
  resetRateLimitsForTests();
  globalThis.fetch = savedFetch;
  if (savedKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = savedKey;
  modelCalls = 0;
});

type Turn = { role: "user" | "assistant"; parts: Array<Record<string, unknown>> };
const user = (text: string): Turn => ({ role: "user", parts: [{ type: "text", text }] });

async function chat(text: string, options: { history?: Turn[]; room?: string; activeWallet?: string } = {}): Promise<UIMessage> {
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [...(options.history ?? []), user(text)], room: options.room, activeWallet: options.activeWallet }),
  }));
  expect(res.status).toBe(200);
  const chunks = (await res.text())
    .split("\n")
    .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice(6)) as UIMessageChunk);
  expect(chunks.at(-1)?.type).toBe("finish");
  const stream = new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  let last: UIMessage | undefined;
  for await (const message of readUIMessageStream({ stream, message: { id: "m", role: "assistant", parts: [] } })) last = message;
  if (!last) throw new Error("empty chat stream");
  return last;
}
const source = (m: UIMessage) => (m.parts.find((p) => p.type === "data-chat-source") as { data?: string } | undefined)?.data;
const text = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
/** Card types in the reply: json-render spec patches and the server's own card parts. */
const cardTypes = (m: UIMessage) => JSON.stringify(m.parts).match(/"(?:[A-Z][A-Za-z]+Card)"/g) ?? [];

/** A turn and the route's reply to it, as the page sends them back. */
async function turn(history: Turn[], ask: string): Promise<{ reply: UIMessage; history: Turn[] }> {
  const reply = await chat(ask, { history });
  return { reply, history: [...history, user(ask), { role: "assistant", parts: reply.parts as Turn["parts"] }] };
}

/** The server answered alone: no model call, no unknown reply. */
function serverText(m: UIMessage): string {
  expect(modelCalls).toBe(0);
  // Keyless: nothing is fetched from CoinGecko, so every figure is a saved sample's.
  expect(upstreamCalls).toBe(0);
  expect(source(m)).toBe("deterministic");
  const said = text(m);
  expect(said).not.toContain("Sorry, I didn't understand that");
  expect(said).not.toContain(MODEL_TEXT);
  return said;
}


/** The server answered alone (no model call, no unknown reply); upstream calls are checked by the caller. */
function answered(m: UIMessage): string {
  expect(modelCalls).toBe(0);
  expect(source(m)).toBe("deterministic");
  const said = text(m);
  expect(said).not.toContain("Sorry, I didn't understand that");
  expect(said).not.toContain(MODEL_TEXT);
  return said;
}



const { __resetVaultForTests } = await import("@/lib/bin/vault");
const desk = await import("@/lib/ai/desk-asks");
beforeEach(() => __resetVaultForTests());
afterEach(() => __resetVaultForTests());

/** A fresh chat for the next ask, with the per-client limits cleared. */
async function fresh(ask: string, options: Parameters<typeof chat>[1] = {}): Promise<UIMessage> {
  resetRateLimitsForTests();
  modelCalls = 0;
  return chat(ask, options);
}
/** The swap card's own props in a reply. */
function swapCard(m: UIMessage): { inputSymbol: string; outputSymbol: string; suggestedAmount: number } {
  const raw = JSON.stringify(m.parts);
  const input = /"inputSymbol":"([A-Z0-9]+)"/.exec(raw)?.[1] ?? "";
  const output = /"outputSymbol":"([A-Z0-9]+)"/.exec(raw)?.[1] ?? "";
  const amount = Number(/"suggestedAmount":([0-9.]+)/.exec(raw)?.[1]);
  return { inputSymbol: input, outputSymbol: output, suggestedAmount: amount };
}



/** The saved sample's price of a coin, read from the server's own chart reply. */
async function samplePrice(symbol: string): Promise<number> {
  if (symbol === "USDC") return 1;
  const chart = await fresh(`/chart ${symbol} 24h`);
  const price = Number(/"currentPriceUsd":([0-9.e-]+)/.exec(JSON.stringify(chart.parts))?.[1]);
  expect(price).toBeGreaterThan(0);
  resetRateLimitsForTests();
  modelCalls = 0;
  return price;
}

const { buildUnsupportedSwapReply } = await import("@/lib/ai/free-text-rules");

describe("A/B. sell X for N Y: X is paid, N counts the coin received", () => {
  test.each([
    ["sell sol for 100 usdc", 100, "USDC", "SOL"],
    ["sell my sol for 20 usdc", 20, "USDC", "SOL"],
    ["sell usdc for 1 sol", 1, "SOL", "USDC"],
    ["sell jup for 50 usdc", 50, "USDC", "JUP"],
    ["sell bonk for 1 sol", 1, "SOL", "BONK"],
    ["sell sol to get 100 usdc", 100, "USDC", "SOL"],
    ["sell sol to receive 100 usdc", 100, "USDC", "SOL"],
    ["sell sol in exchange for 50 usdc", 50, "USDC", "SOL"],
    ["sell sol and get 50 usdc", 50, "USDC", "SOL"],
    ["sell some sol for 100 usdc", 100, "USDC", "SOL"],
    ["sell sol for 100 usdc please", 100, "USDC", "SOL"],
    ["sell sol for 1,000 usdc", 1000, "USDC", "SOL"],
    ["sell wif for 10 usdc", 10, "USDC", "WIF"],
    ["sell sol for 100 usdc or wait?", 100, "USDC", "SOL"],
    ["can i sell sol for 100 usdc here?", 100, "USDC", "SOL"],
    ["dump sol for 100 usdc", 100, "USDC", "SOL"],
    ["i want 100 usdc for my sol", 100, "USDC", "SOL"],
  ] as const)("%s pays the coin sold and says how the amount was converted", async (ask, amount, receiveSymbol, paySymbol) => {
    const receiveUsd = await samplePrice(receiveSymbol);
    const payUsd = await samplePrice(paySymbol);
    const payAmount = desk.usdToTokenAmount(amount * receiveUsd, payUsd);
    const reply = await fresh(ask);
    const said = answered(reply);
    // Direction: pay the coin after "sell", receive the coin the amount counts. Never reversed.
    expect(swapCard(reply)).toEqual({ inputSymbol: paySymbol, outputSymbol: receiveSymbol, suggestedAmount: payAmount });
    expect(cardTypes(reply)).not.toContain('"ChartCard"');
    expect(said).toStartWith(desk.receiveSwapLead({ amount, receiveSymbol, paySymbol }, payAmount, receiveUsd, payUsd, true));
    expect(said).toContain(`This quote pays ${payAmount} ${paySymbol} for ${receiveSymbol}`);
    expect(said).toContain("App-computed — not a CoinGecko field.");
    expect(said).toContain("Data by CoinGecko API (https://www.coingecko.com).");
    expect(said).not.toContain("I can only quote swaps for supported symbols");
  });

  test("a tracked RWA ticker sold for an amount of USDC is converted or refused, never reversed", async () => {
    const reply = await fresh("sell nvda for 50 usdc");
    const said = answered(reply);
    if (JSON.stringify(reply.parts).includes('"BlinkSwapCard"')) expect(swapCard(reply)).toMatchObject({ inputSymbol: "NVDA", outputSymbol: "USDC" });
    else expect(said).toStartWith("I built no quote: the desk quotes by the amount you pay, and ");
  });

  test("the other direction and the orders around it keep their quote", async () => {
    for (const [ask, card] of [
      ["sell 2 sol", { inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 2 }],
      ["sell 2 sol for usdc", { inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 2 }],
      ["sell 100 usdc for sol", { inputSymbol: "USDC", outputSymbol: "SOL", suggestedAmount: 100 }],
      ["how much sol for 100 usdc", { inputSymbol: "USDC", outputSymbol: "SOL", suggestedAmount: 100 }],
    ] as const) {
      const reply = await fresh(ask);
      answered(reply);
      expect(swapCard(reply)).toEqual(card);
      expect(text(reply)).not.toContain("The desk quotes by the amount you pay");
    }
    const two = await fresh("sell 1 sol for 100 usdc");
    expect(answered(two)).toStartWith("I built no quote");
    expect(cardTypes(two)).toEqual([]);
    const half = await fresh("sell half my sol");
    expect(answered(half)).toStartWith("I built no quote");
    expect(cardTypes(half)).toEqual([]);
  });

  test("statements about a past or someone else's sale draw no swap card", async () => {
    for (const ask of ["i sold my sol for 100 usdc", "he sold sol for 100 usdc yesterday", "selling sol for 100 usdc is dumb", "should i sell my sol for usdc?"]) {
      const reply = await fresh(ask);
      expect(modelCalls).toBe(0);
      expect(cardTypes(reply)).not.toContain('"BlinkSwapCard"');
    }
  });
});

describe("C. dump as a sell verb", () => {
  test("dump 2 sol into usdc is 2 SOL to USDC", async () => {
    for (const ask of ["dump 2 sol into usdc", "dump 2 sol for usdc please"]) {
      const reply = await fresh(ask);
      answered(reply);
      expect(swapCard(reply)).toEqual({ inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 2 });
      expect(cardTypes(reply)).not.toContain('"ChartCard"');
    }
  });

  test("dump without an amount and two listed coins, or as a question, is no order", async () => {
    for (const ask of ["dump sol", "when to dump sol?", "did the dev dump?", "pump and dump 2 sol into usdc?", "dump sol for usdc", "who dumped wif"]) {
      const reply = await fresh(ask);
      expect(cardTypes(reply)).not.toContain('"BlinkSwapCard"');
    }
  });
});

describe("D. a dollar amount straight after an ask in another currency", () => {
  test("£10 of sol, then ok $20 then: $20 as an amount of SOL, at once", async () => {
    resetRateLimitsForTests();
    __resetVaultForTests();
    const first = await turn([], "£10 of sol");
    expect(text(first.reply)).toContain("Prices here are shown in US dollars only");
    const second = await turn(first.history, "ok $20 then");
    const said = answered(second.reply);
    const sol = await samplePrice("SOL");
    expect(said).toBe(desk.usdOfCoinReply(20, "SOL", sol, true));
    expect(said).toStartWith(`$20 of SOL is about ${desk.usdToTokenAmount(20, sol)} SOL at the saved sample price of `);
    expect(said).toContain("App-computed — not a CoinGecko field.");
    expect(said).toContain("Data by CoinGecko API (https://www.coingecko.com).");
    expect(cardTypes(second.reply)).toContain('"ChartCard"');
    expect(cardTypes(second.reply)).not.toContain('"BlinkSwapCard"');
  });

  test("a refused swap in euros, then ok $20 then: the same pair for $20", async () => {
    resetRateLimitsForTests();
    __resetVaultForTests();
    const first = await turn([], "swap €20 of sol to bonk");
    expect(cardTypes(first.reply)).toEqual([]);
    const second = await turn(first.history, "ok $20 then");
    answered(second.reply);
    const sol = await samplePrice("SOL");
    expect(swapCard(second.reply)).toEqual({ inputSymbol: "SOL", outputSymbol: "BONK", suggestedAmount: desk.usdToTokenAmount(20, sol) });
    expect(text(second.reply)).toStartWith("I read $20 as dollars, not as SOL");
  });

  test("with no currency ask above it, ok $20 then is not answered as a conversion", async () => {
    const alone = await fresh("ok $20 then");
    expect(text(alone)).not.toContain("$20 of SOL is about");
    expect(cardTypes(alone)).toEqual([]);
    resetRateLimitsForTests();
    const first = await turn([], "chart sol");
    const second = await turn(first.history, "ok $20 then");
    expect(text(second.reply)).not.toContain("$20 of SOL is about");
    expect(cardTypes(second.reply)).not.toContain('"BlinkSwapCard"');
  });
});

describe("E. the stable leg is the desk's assumption, not a CoinGecko price", () => {
  test("a USDC leg is named as counted at $1; two fetched legs keep both prices", async () => {
    const usdcLeg = text(await fresh("buy 5 usdc with sol"));
    expect(usdcLeg).toContain("at the saved sample price for SOL (");
    expect(usdcLeg).toContain("counting USDC as $1 (the desk's assumption, not a fetched price)");
    expect(usdcLeg).not.toContain("USDC $1");
    const bothFetched = text(await fresh("buy 3 jup with sol"));
    expect(bothFetched).toContain("at saved sample prices (JUP $");
    expect(bothFetched).not.toContain("the desk's assumption");
  });
});

describe("H. no card for a coin, direction or amount that was not stated", () => {
  test.each([
    ["sell sol for 100 pepe", "PEPE"],
    ["sell signal for sol?", "SIGNAL"],
    ["swap sol for 100 pepe", "PEPE"],
    ["swap sol to eth", "ETH"],
    ["sell 2 pepe for sol", "PEPE"],
    ["sell sol for cash", "CASH"],
  ] as const)("%s: %s is not a listed coin, so nothing is quoted", async (ask, word) => {
    const reply = await fresh(ask);
    expect(serverText(reply)).toBe(`${desk.unlistedCoinSwapLead(word)} ${buildUnsupportedSwapReply()}`);
    expect(cardTypes(reply)).toEqual([]);
  });

  test.each([
    ["sell sol for 100 sol", "same_coin", "SOL"],
    ["sell sol for 100", "bare_amount", null],
    ["sell sol for 100 please", "bare_amount", null],
    ["sell sol at 100 usdc", "price_or_amount", "USDC"],
  ] as const)("%s builds no quote (%s)", async (ask, reason, receiveSymbol) => {
    const reply = await fresh(ask);
    const said = serverText(reply);
    expect(said).toBe(desk.sellRefusalReply(reason, 100, "SOL", receiveSymbol));
    expect(said).toStartWith("I built no quote: ");
    expect(cardTypes(reply)).toEqual([]);
  });

  test("an explicit /swap with an unlisted word keeps its preview-only card, as on main", async () => {
    for (const [ask, card] of [
      ["/swap 1 SOL to UNLISTED", { inputSymbol: "SOL", outputSymbol: "UNLISTED", suggestedAmount: 1 }],
      ["/swap 2 BTC to SOL", { inputSymbol: "BTC", outputSymbol: "SOL", suggestedAmount: 2 }],
    ] as const) {
      const reply = await fresh(ask);
      expect(modelCalls).toBe(0);
      expect(source(reply)).toBe("deterministic");
      expect(swapCard(reply)).toEqual(card);
      expect(text(reply)).not.toContain("is not a coin the swap desk lists");
    }
  });

  test("the listed orders next to them keep their replies", async () => {
    const note = await fresh("sell sol for usdc");
    answered(note);
    expect(swapCard(note)).toMatchObject({ inputSymbol: "SOL", outputSymbol: "USDC" });
    const dollars = await fresh("sell sol for $100");
    expect(answered(dollars)).toStartWith("I read $100 as dollars, not as SOL");
    expect(swapCard(dollars)).toMatchObject({ inputSymbol: "SOL", outputSymbol: "USDC" });
    const anonl = await fresh("swap 1 sol to anonl");
    expect(text(anonl)).not.toContain("is not a coin the swap desk lists");
  });
});
