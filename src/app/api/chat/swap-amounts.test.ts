/**
 * Run 83, through the real route: a swap ask whose amount the desk cannot read exactly builds no
 * quote and says why; amounts it can read are quoted as typed; a slash argument the desk does not
 * use is said so in one sentence. No model call anywhere.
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
const { detectChatIntent } = await import("@/lib/ai/intent");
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

const viewAsks = await import("@/lib/ai/view-asks");
const SOL_USDC = { inputSymbol: "SOL", outputSymbol: "USDC" };

describe("amounts read exactly", () => {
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
    ["swap 0.5 SOL to USDC", "SOL", "USDC", 0.5],
    ["swap 1,000 usdc to sol", "USDC", "SOL", 1000],
    ["buy $BONK with 2 sol", "SOL", "BONK", 2],
    ["swap 0.5 sol to usdc.", "SOL", "USDC", 0.5],
    ["swap 1 SOL→USDC", "SOL", "USDC", 1],
    ["swap 0.5sol to usdc", "SOL", "USDC", 0.5],
    ["swap 0.5 sol to usdc v2", "SOL", "USDC", 0.5],
    ["/swap 0.01 SOL USDC", "SOL", "USDC", 0.01],
    ["cambiar 2 sol por bonk", "SOL", "BONK", 2],
    ["tausche 1 sol in usdc", "SOL", "USDC", 1],
    ["échanger 0.5 sol contre usdc", "SOL", "USDC", 0.5],
    ["trocar 1 sol por usdc", "SOL", "USDC", 1],
    ["scambia 1 sol con usdc", "SOL", "USDC", 1],
  ] as const)("%s", async (ask, inputSymbol, outputSymbol, suggestedAmount) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    expect(swapCard(reply)).toEqual({ inputSymbol, outputSymbol, suggestedAmount });
    expect(cardTypes(reply)).not.toContain('"ChartCard"');
    expect(answered(reply)).not.toContain("I built no quote");
    expect(text(reply)).not.toContain("the desk's default");
  });

  test("the amount's own words are the quote: no silent 0.5, 2 or 5", async () => {
    const same = async (a: string, b: string) => expect(text(await fresh(a))).toBe(text(await fresh(b)));
    await same("swap .5 sol to usdc", "swap 0.5 sol to usdc");
    await same("swap ten sol to usdc", "swap 10 sol to usdc");
    await same("swap 1. sol to usdc", "swap 1 sol to usdc");
    await same("tausche 1 sol in usdc", "swap 1 sol to usdc");
  });

  test("'make it 25' after a quote still changes the amount", async () => {
    const first = await turn([], "swap 5 sol to usdc");
    const reply = await fresh("make it 25", { history: first.history });
    expect(swapCard(reply)).toEqual({ inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 25 });
  });
});

describe("amounts the desk cannot read exactly: no quote, with the reason", () => {
  test.each([
    ["swap 1/2 sol to usdc", "fraction", "1/2", SOL_USDC, '"1/2" is a fraction'],
    ["swap twenty sol to usdc", "word", "twenty", SOL_USDC, '"twenty" is a number in words'],
    ["swap a hundred usdc to sol", "word", "a hundred", { inputSymbol: "USDC", outputSymbol: "SOL" }, '"a hundred" is a number in words'],
    ["swap 1_000 usdc to sol", "underscore", "1_000", { inputSymbol: "USDC", outputSymbol: "SOL" }, '"1_000" has an underscore'],
    ["swap 0.000000001 sol to usdc", "below_min", "0.000000001", SOL_USDC, "0.000000001 is below the desk's minimum of 0.01"],
    ["/swap 0.001 SOL USDC", "below_min", "0.001", SOL_USDC, "0.001 is below the desk's minimum of 0.01"],
    ["swap 0.009 sol to usdc", "below_min", "0.009", SOL_USDC, "0.009 is below the desk's minimum of 0.01"],
    ["swap 05 sol to usdc", "leading_zero", "05", SOL_USDC, '"05" starts with a zero'],
    ["swap 0.5 sol 2 usdc", "two_amounts", "0.5 SOL and 2 USDC", SOL_USDC, "the message gives two amounts (0.5 SOL and 2 USDC)"],
    ["swap 1 000 usdc to sol", "spaced", "1 000", { inputSymbol: "USDC", outputSymbol: "SOL" }, '"1 000" is a number split by a space'],
    ["swap 1 sol and 2 usdc to bonk", "two_coins", "1 SOL and 2 USDC", SOL_USDC, "the message pays with two coins (1 SOL and 2 USDC)"],
    ["cambia 0,5 sol a usdc", "comma", "0,5", SOL_USDC, '"0,5" has a comma the desk does not read'],
  ] as const)("%s", async (ask, reason, raw, pair, says) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(upstreamCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    expect(cardTypes(reply)).toEqual([]);
    const said = serverText(reply);
    expect(said).toBe(desk.badSwapAmountReply(reason, raw, pair));
    expect(said).toStartWith("I built no quote: ");
    expect(said).toContain(says);
    expect(said).not.toContain("the amount is zero");
    expect(said).not.toContain("I can only quote swaps for supported symbols");
    const example = /\/swap 0\.5 [A-Z]+ to [A-Z]+/.exec(said)?.[0] ?? "";
    const parsed = detectChatIntent(example);
    expect([parsed.kind, parsed.inputSymbol, parsed.outputSymbol, parsed.suggestedAmount]).toEqual(["swap", pair.inputSymbol, pair.outputSymbol, 0.5]);
  });

  test("'swap sol 2 usdc' reads '2' as 'to' when no amount comes before it", async () => {
    const reply = await chat("swap sol 2 usdc");
    expect(swapCard(reply)).toEqual({ inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 0.5 });
    expect(text(reply)).toStartWith(desk.swapQuoteNoteLine("default_amount", 0.5, "SOL"));
  });
});

describe("a default amount and a slippage setting are said", () => {
  test("'swap sol to usdc' keeps the default and says it used it", async () => {
    const reply = await chat("swap sol to usdc");
    const plain = await fresh("swap 0.5 sol to usdc");
    expect(swapCard(reply)).toEqual({ inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount: 0.5 });
    expect(text(reply)).toBe(`${desk.swapQuoteNoteLine("default_amount", 0.5, "SOL")} ${text(plain)}`);
    expect(text(reply)).toStartWith("You gave no amount, so this quote uses the desk's default of 0.5 SOL.");
    const example = /\/swap 2 [A-Z]+ to [A-Z]+/.exec(text(reply))?.[0] ?? "";
    expect([detectChatIntent(example).kind, detectChatIntent(example).suggestedAmount]).toEqual(["swap", 2]);
    expect(text(plain)).not.toContain("the desk's default");
  });

  test.each([
    ["swap 0.5 sol to usdc at 1% slippage max", "swap 0.5 sol to usdc", "SOL", "USDC", 0.5],
    ["swap 10 usdc for sol with 2% slippage", "swap 10 usdc for sol", "USDC", "SOL", 10],
  ] as const)("%s: the quote, after one true sentence about slippage", async (ask, bare, inputSymbol, outputSymbol, suggestedAmount) => {
    const reply = await chat(ask);
    const plain = await fresh(bare);
    expect(modelCalls).toBe(0);
    expect(swapCard(reply)).toEqual({ inputSymbol, outputSymbol, suggestedAmount });
    const line = desk.swapQuoteNoteLine("slippage", suggestedAmount, inputSymbol);
    expect(text(reply)).toBe(`${line} ${text(plain)}`);
    expect(line).toStartWith("Slippage can't be set from the chat, so the figure in your message is not applied:");
    expect(line).toContain(`with ${viewAsks.PREVIEW_QUOTE_SLIPPAGE_BPS / 100}% slippage and the transaction a Blink builds with ${viewAsks.BLINK_SWAP_SLIPPAGE_BPS / 100}%`);
    expect(text(reply)).not.toContain("share of a wallet balance");
    expect(text(plain)).not.toContain("Slippage");
  });

  test("look-alike: a wallet share is still refused", async () => {
    const reply = await chat("swap max sol to usdc");
    expect(cardTypes(reply)).toEqual([]);
    expect(text(reply)).toBe(desk.badSwapAmountReply("balance", "max", SOL_USDC));
    const all = await fresh("sell all my bonk");
    expect(text(all)).toContain("is a share of a wallet balance");
  });
});

describe("PR #185 review: questions that contain an order word are not orders", () => {
  test.each([
    ["is it risky to trade a sol pool?", '"PoolScanCard"'],
    ["why do people sell a sol after a pump?", '"ChartCard"'],
    ["is a sol worth more than a bonk to buy?", '"ChartCard"'],
    ["should i sell one bonk or hold?", '"ChartCard"'],
    ["where can i buy a jup hat", '"ChartCard"'],
    ["quote me a price for sol", '"ChartCard"'],
  ])("%s builds no swap quote", async (ask, card) => {
    const reply = await chat(ask);
    expect(cardTypes(reply)).not.toContain('"BlinkSwapCard"');
    expect(cardTypes(reply)).toContain(card);
  });

  test.each(["sell signal on a sol chart?", "how do i buy one nvda share"])("%s builds no swap quote", async (ask) => {
    const reply = await chat(ask);
    expect(cardTypes(reply)).not.toContain('"BlinkSwapCard"');
    expect(text(reply)).not.toContain("1 SOL");
    expect(text(reply)).not.toContain("1 NVDA");
  });

  test.each([
    ["swap 0.5 sol to usdc 24/7", 0.5],
    ["swap 1 sol to usdc on 12/10", 1],
  ])("%s is quoted: the fraction is not the amount", async (ask, suggestedAmount) => {
    const reply = await chat(ask);
    expect(swapCard(reply)).toEqual({ inputSymbol: "SOL", outputSymbol: "USDC", suggestedAmount });
    expect(text(reply)).not.toContain("I built no quote");
  });
});

describe("other languages: look-alikes keep their route", () => {
  test("'cambio de precio de sol' is a chart; 'tausche ideen aus' is no swap", async () => {
    const chart = await chat("cambio de precio de sol");
    expect(cardTypes(chart)).toContain('"ChartCard"');
    expect(cardTypes(chart)).not.toContain('"BlinkSwapCard"');
    expect(detectChatIntent("tausche ideen aus").kind).not.toBe("swap");
  });
});

describe("slash arguments the desk does not use", () => {
  test.each(["/rwa XYZ", "rwa XYZ"])("%s: the default card after a sentence naming the six tracked assets", async (ask) => {
    const reply = await chat(ask);
    const usual = await fresh("/rwa");
    expect(modelCalls).toBe(0);
    expect(cardTypes(reply)).toContain('"RwaBreakdownCard"');
    expect(text(reply)).toBe(`XYZ is not one of the tracked RWA assets (CRCL, NVDA, TSLA, SPY, QQQ, XAU), so this is CRCL, the default. ${text(usual)}`);
  });

  test.each([
    ["/chart sol 0d", "0d"],
    ["/chart sol -7d", "-7d"],
    ["sol chart since january", "since january"],
  ])("%s: the chart with the supported-windows note", async (ask, window) => {
    const reply = await chat(ask);
    expect(cardTypes(reply)).toContain('"ChartCard"');
    expect(text(reply)).toContain("Charts support 24h, 7d, 30d, 90d");
    expect(text(reply)).toContain(`nearest to ${window}`);
    // The note is the one "/chart sol 1000d" already carries.
    expect(text(await fresh("/chart sol 1000d"))).toContain("Charts support 24h, 7d, 30d, 90d");
  });

  test("'/chart sol btc' says /chart takes one coin and how to get the other", async () => {
    const reply = await chat("/chart sol btc");
    const usual = await fresh("/chart sol");
    expect(cardTypes(reply)).toContain('"ChartCard"');
    expect(text(reply)).toBe(`/chart takes one coin, so this is SOL alone: BTC was not charted. Send /chart BTC for it. ${text(usual)}`);
    const other = detectChatIntent("/chart BTC");
    expect([other.kind, other.symbol]).toEqual(["chart", "BTC"]);
  });

  test.each(["/scan 0", "/scan 9999"])("%s: the usual list after the fixed-count sentence", async (ask) => {
    const reply = await chat(ask);
    const usual = await fresh("/scan");
    expect(cardTypes(reply)).toContain('"PoolScanCard"');
    expect(text(reply)).toBe(`${desk.scanNoteLine("fixed_count")} ${text(usual)}`);
  });

  test.each(["/recap notawallet", "/recap EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm"])("%s: the sample after a sentence that /recap takes no argument", async (ask) => {
    const reply = await chat(ask);
    const usual = await fresh("/recap");
    expect(cardTypes(reply)).toEqual(cardTypes(usual));
    expect(text(reply)).toBe(`${desk.slashNoteLine({ kind: "recap_arg" })} ${text(usual)}`);
    expect(text(reply)).toStartWith("/recap takes no argument here");
    expect(JSON.stringify(reply.parts)).not.toContain("notawallet");
  });

  test.each(["/rwa", "/rwa CRCL", "/rwa nvda", "/chart", "/chart sol 7d", "/scan", "/scan trending", "/recap"])("%s carries no note", async (ask) => {
    const said = text(await chat(ask));
    for (const note of ["is not one of the tracked RWA assets", "/chart takes one coin", "Charts support", desk.scanNoteLine("fixed_count"), "/recap takes no argument"]) expect(said).not.toContain(note);
  });
});
