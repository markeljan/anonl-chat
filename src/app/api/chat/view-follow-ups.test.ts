/**
 * Run 76 follow-ups through the real chat route, with model credentials on: questions about the
 * swap quote, token dossier, chart or scan in view, two payment questions and four app questions
 * are answered by the server alone (no model call), and the phrases that only look like them are
 * not. Keyless and offline, so every card is the saved sample; the history sent back is the
 * route's own earlier reply. On anonl.fun on 2026-12-10 01:10 UTC these waited about 6 s for the
 * model and ended in the unknown reply, built an unrelated Blink, or drew a USDC chart.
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
const { buildPaymentsFocusReply, x402SetupFromEnv } = await import("@/lib/ai/free-text-rules");
const { buildWalletNeededReply } = await import("@/lib/ai/app-asks");
const { POOL_SCAN_MAX_ROWS } = await import("@/lib/ai/pool-scan-card");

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

const part = <T,>(m: UIMessage, type: string) => (m.parts.find((p) => p.type === type) as { data?: T } | undefined)?.data;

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
const evidence = (m: UIMessage) => part<{ cardType: string; props: Record<string, unknown> }>(m, "data-card-evidence");

describe("1. after /swap 1 SOL USDC: words about the quote in view, never a new quote", () => {
  test.each([
    ["what is the slippage?", ["The SOL → USDC quote card above holds no slippage figure", "0.5% (50 bps)", "1% (100 bps)"]],
    ["why is there no route?", ["The SOL → USDC quote above is labelled a saved-sample estimate, not a quote", "I have not built a new quote for this question", "Quote data is from Jupiter, not CoinGecko."]],
    ["who gets the fee?", ["For the SOL → USDC quote above: the fee is part of the trade itself", "1% to the protocol treasury", "0.5% to the creator of the Blink card"]],
    ["can i change the fee?", ["No: the swap fee on the SOL → USDC quote above is not something a visitor, a card or the chat can set.", "at most 5%", "PATCH /api/rewards"]],
  ] as const)("%s", async (ask, says) => {
    const swap = await turn([], "/swap 1 SOL USDC");
    expect(cardTypes(swap.reply)).toContain('"BlinkSwapCard"');
    const callsAfterQuote = upstreamCalls;
    const reply = await chat(ask, { history: swap.history });
    const said = answered(reply);
    for (const phrase of says) expect(said).toContain(phrase);
    // No Jupiter call and no card: the question is about the quote already shown.
    expect(upstreamCalls).toBe(callsAfterQuote);
    expect(cardTypes(reply)).toEqual([]);
    expect(said).not.toContain("three payment rails");
  });

  test('"why is there no route?" with no quote above builds nothing either', async () => {
    const reply = await chat("why is there no route?");
    expect(serverText(reply)).toContain("There is no swap quote just above in this chat");
    expect(cardTypes(reply)).toEqual([]);
  });

  test("an order is still an order: /swap and a new amount build a quote card", async () => {
    const swap = await turn([], "/swap 1 SOL USDC");
    const more = await chat("make it 2 sol", { history: swap.history });
    expect(cardTypes(more)).toContain('"BlinkSwapCard"');
    expect(modelCalls).toBe(0);
  });
});

describe("2. after /token wif: what the dossier does not hold", () => {
  test.each([
    ["is the dev wallet selling?", ["holds no deployer or dev wallet", "I can't say whether the dev is selling", "mint authority", "CoinGecko API", "not investment advice"]],
    ["is liquidity locked?", ["holds no liquidity-lock or LP-burn status", "I can't say whether the liquidity is locked", "freeze authority", "CoinGecko API"]],
  ] as const)("%s", async (ask, says) => {
    const token = await turn([], "/token wif");
    expect(cardTypes(token.reply)).toContain('"TokenDossierCard"');
    const reply = await chat(ask, { history: token.history });
    const said = serverText(reply);
    expect(said).toStartWith("Using the token in the dossier above");
    for (const phrase of says) expect(said).toContain(phrase);
    // The dossier is already in view: words only.
    expect(cardTypes(reply)).toEqual([]);
  });

  test("with no dossier in view the same words are not answered about some other token", async () => {
    const reply = await chat("is liquidity locked?");
    expect(source(reply)).not.toBe("deterministic");
    expect(text(reply)).not.toContain("holds no liquidity-lock");
  });
});

describe("3. payments with no card in view", () => {
  test("what does a call cost? -> the x402 prices the server holds", async () => {
    const pay = await turn([], "how do i pay with base?");
    const reply = await chat("what does a call cost?", { history: pay.history });
    expect(serverText(reply)).toBe(buildPaymentsFocusReply("x402_cost", x402SetupFromEnv(process.env)));
    expect(text(reply)).toContain("/api/x402/board");
  });

  test("do i need usdc? -> the payment rails, not a USDC chart", async () => {
    const pay = await turn([], "how do i pay with base?");
    for (const history of [pay.history, []]) {
      const reply = await chat("do i need usdc?", { history });
      const said = serverText(reply);
      expect(said).toStartWith("No, USDC is one way to pay, not a requirement.");
      for (const rail of ["SOL or USDC transfer", "x402", "$ANONL daily credits"]) expect(said).toContain(rail);
      expect(cardTypes(reply)).toEqual([]);
    }
  });

  test("what if i have no wallet? -> what works signed out, and email sign-in", async () => {
    const pay = await turn([], "how do i pay with base?");
    const reply = await chat("what if i have no wallet?", { history: pay.history });
    const said = serverText(reply);
    expect(said).toBe(buildWalletNeededReply());
    expect(said).toContain("pool scans, token dossiers, charts");
    expect(said).toContain("sign in with email and get an embedded Solana wallet");
  });

  test("a coin named in a chart ask still charts", async () => {
    for (const ask of ["/chart USDC 7d", "do i need usdc to chart usdc?", "usdc price"]) {
      const reply = await chat(ask);
      expect(cardTypes(reply)).toContain('"ChartCard"');
      expect(evidence(reply)?.props.symbol).toBe("USDC");
      expect(text(reply)).not.toContain("one way to pay");
      resetRateLimitsForTests();
    }
    expect(modelCalls).toBe(0);
  });
});

describe("4. after /chart SOL 7d: zoom, and why it moved", () => {
  test.each([
    ["zoom out", "30d", "Zoomed out on SOL: from 7d to 30d"],
    ["longer", "30d", "Zoomed out on SOL: from 7d to 30d"],
    ["wider", "30d", "Zoomed out on SOL: from 7d to 30d"],
    ["zoom in", "24h", "Zoomed in on SOL: from 7d to 24h"],
  ] as const)("%s", async (ask, window, note) => {
    const chart = await turn([], "/chart SOL 7d");
    expect(evidence(chart.reply)?.props.timeframe).toBe("7d");
    const reply = await chat(ask, { history: chart.history });
    const said = answered(reply);
    expect(said).toStartWith(note);
    expect(evidence(reply)).toMatchObject({ cardType: "ChartCard", props: { symbol: "SOL", timeframe: window } });
  });

  test("at the widest window nothing is drawn again", async () => {
    const chart = await turn([], "/chart SOL 90d");
    const reply = await chat("zoom out", { history: chart.history });
    expect(answered(reply)).toStartWith("The SOL chart above is already at 90d, the widest window there is");
    expect(cardTypes(reply)).toEqual([]);
  });

  test.each(["why did it drop?", "why is it up?"])("%s -> the same reply as a why-question that names the coin", async (ask) => {
    const chart = await turn([], "/chart SOL 7d");
    const reply = await chat(ask, { history: chart.history });
    const said = answered(reply);
    expect(evidence(reply)).toMatchObject({ cardType: "ChartCard", props: { symbol: "SOL", timeframe: "7d" } });
    resetRateLimitsForTests();
    getCoinGeckoCache().invalidate();
    const named = await chat("why is sol moving over 7d");
    expect(evidence(named)).toMatchObject({ cardType: "ChartCard", props: { symbol: "SOL", timeframe: "7d" } });
    expect(said).toBe(text(named));
    expect(modelCalls).toBe(0);
  });

  test("with no chart in view, the same words draw nothing", async () => {
    for (const ask of ["longer", "why did it drop?"]) {
      const reply = await chat(ask);
      expect(cardTypes(reply)).toEqual([]);
      expect(source(reply)).not.toBe("deterministic");
      resetRateLimitsForTests();
    }
    const zoom = await chat("zoom out");
    expect(text(zoom)).toContain("There is no chart earlier in this chat");
    expect(cardTypes(zoom)).toEqual([]);
  });
});

describe("5. after /scan: again, and more", () => {
  test.each(["refresh", "again", "rescan"])("%s -> the scan, run again", async (ask) => {
    const scan = await turn([], "/scan");
    expect(cardTypes(scan.reply)).toContain('"PoolScanCard"');
    const reply = await chat(ask, { history: scan.history });
    const said = serverText(reply);
    expect(said).toStartWith("The scan above already lists the newest Solana pools; here it is again.");
    expect(cardTypes(reply)).toContain('"PoolScanCard"');
  });

  test("show me more -> how many rows a scan holds and how to see others; no new rows", async () => {
    const scan = await turn([], "/scan");
    const reply = await chat("show me more", { history: scan.history });
    const said = serverText(reply);
    expect(said).toStartWith(`There is no second page: a scan holds at most ${POOL_SCAN_MAX_ROWS} rows`);
    expect(said).toContain("I won't make up further rows");
    expect(said).toContain("/scan trending");
    expect(cardTypes(reply)).toEqual([]);
  });

  test.each(["refresh", "again", "show me more"])('"%s" with no scan in view is not a scan', async (ask) => {
    const first = await chat(ask);
    expect(cardTypes(first)).toEqual([]);
    expect(source(first)).not.toBe("deterministic");
    resetRateLimitsForTests();
    modelCalls = 0;
    const chart = await turn([], "/chart SOL 7d");
    const after = await chat(ask, { history: chart.history });
    expect(cardTypes(after)).not.toContain('"PoolScanCard"');
    expect(text(after)).not.toContain("here it is again");
  });
});

describe("6. wallet bar, a room named outright, and what answers here", () => {
  test.each([
    ["how do i disconnect?", "No wallet is connected in this chat right now, so there is nothing to disconnect."],
    ["i connected my wallet, now what?", "I don't see a connected wallet in this chat yet"],
    ["what is solana-trenches for?", "#solana-trenches is for: "],
    ["are you an ai?", "Yes, I'm software, not a person: the AnOnL.fun chat assistant."],
  ] as const)("%s", async (ask, opens) => {
    const reply = await chat(ask);
    expect(serverText(reply)).toStartWith(opens);
    expect(cardTypes(reply)).toEqual([]);
  });

  test("with a wallet connected the disconnect and now-what replies name it by its short form only", async () => {
    const wallet = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
    const out = serverText(await chat("how do i disconnect?", { activeWallet: wallet }));
    expect(out).toStartWith("Press Disconnect in the wallet bar");
    expect(out).toContain("EKpQ…zcjm");
    expect(out).not.toContain(wallet);
    resetRateLimitsForTests();
    expect(serverText(await chat("i connected my wallet, now what?", { activeWallet: wallet }))).toStartWith("Your wallet EKpQ…zcjm is connected.");
  });
});
