/**
 * Four gaps the 2026-12-08 production walk left on the free-text (AI Gateway) path, proven without
 * gateway credentials: the real chat route runs a real `ToolLoopAgent` whose model is the AI SDK's
 * mock language model. Replies are read back with `readUIMessageStream` and rendered with the real
 * `MessagePartRenderer`.
 *
 * 1. A reply whose model prose is empty or only filler gets the server's deterministic text.
 * 2. An advice ask always carries the "not investment advice" line, on both paths.
 * 3. Message count, text length, model history and output tokens are capped.
 * 4. The model path has its own per-client limit and degrades to the deterministic path.
 */
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { isStepCount, readUIMessageStream, ToolLoopAgent, type UIMessage, type UIMessageChunk } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";

mock.module("server-only", () => ({}));

type ModelChunk = Record<string, unknown>;
type Prompt = Array<{ role: string; content: unknown }>;
/** One entry per model step. */
let steps: Array<() => ModelChunk[]> = [];
let gatewayOn = true;
let modelCalls = 0;
/** The prompt of the latest model call. */
let lastPrompt: Prompt = [];

const finish = (reason: "stop" | "tool-calls"): ModelChunk => ({
  type: "finish",
  finishReason: { unified: reason, raw: reason },
  usage: {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  },
});
const textStep = (text: string) => (): ModelChunk[] => [
  { type: "stream-start", warnings: [] },
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: text },
  { type: "text-end", id: "t1" },
  finish("stop"),
];
const chartToolStep = (symbolOrCoinId: string) => (): ModelChunk[] => [
  { type: "stream-start", warnings: [] },
  { type: "tool-call", toolCallId: "call-chart-1", toolName: "getChartData", input: JSON.stringify({ symbolOrCoinId, timeframe: "7d" }) },
  finish("tool-calls"),
];
const mockModel = () =>
  new MockLanguageModelV4({
    doStream: async (options: { prompt: Prompt }) => {
      lastPrompt = options.prompt;
      const step = steps[modelCalls++] ?? textStep("");
      return { stream: simulateReadableStream({ chunks: step(), initialDelayInMs: null, chunkDelayInMs: null }) };
    },
  } as never);

// A copy taken before mocking: Bun patches the imported namespace in place.
const agentModule = await import("@/lib/ai/agent");
const realAgent = { ...agentModule };
const { createAnOnLTools } = await import("@/lib/ai/tools");
mock.module("@/lib/ai/agent", () => ({
  ...realAgent,
  hasGatewayCredentials: () => gatewayOn,
  createAnOnLAgent: (context: Parameters<typeof createAnOnLTools>[0]) =>
    new ToolLoopAgent({ model: mockModel(), tools: createAnOnLTools(context), stopWhen: isStepCount(5) }),
}));

const { POST } = await import("./route");
const { MessagePartRenderer } = await import("@/components/cards/CardRenderer");
const { FIGURE_PLACEHOLDER, GATEWAY_PROSE_NOTE, LIVE_PLACEHOLDER } = await import("@/lib/ai/ground-gateway-text");
const { cardsAgree, isFillerOnlyProse, SERVER_TEXT_PART_TYPE } = await import("@/lib/ai/gateway-reply-text");
const limits = await import("@/lib/ai/chat-limits");
const { RATE_LIMITS, resetRateLimitsForTests } = await import("@/lib/http/rate-limit");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");

const saved = {
  key: process.env.COINGECKO_API_KEY,
  proKey: process.env.COINGECKO_PRO_API_KEY,
  vercel: process.env.VERCEL,
  fetch: globalThis.fetch,
};
const restore = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
afterAll(() => {
  // mock.module is process-wide in Bun: hand the real agent back to later test files.
  mock.module("@/lib/ai/agent", () => realAgent);
  resetRateLimitsForTests();
});
beforeEach(() => {
  // Keyless and offline: saved samples only.
  resetRateLimitsForTests();
  getCoinGeckoCache().invalidate();
  delete process.env.COINGECKO_API_KEY;
  delete process.env.COINGECKO_PRO_API_KEY;
  globalThis.fetch = (async () => { throw new Error("offline test"); }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = saved.fetch;
  restore("COINGECKO_API_KEY", saved.key);
  restore("COINGECKO_PRO_API_KEY", saved.proKey);
  restore("VERCEL", saved.vercel);
  steps = [];
  gatewayOn = true;
  modelCalls = 0;
  lastPrompt = [];
});

/** Live SOL/BTC prices from a stubbed CoinGecko: no network, no real key. */
function liveCoinGecko() {
  getCoinGeckoCache().invalidate();
  process.env.COINGECKO_API_KEY = "test-key-not-real";
  globalThis.fetch = (async (input: unknown) => {
    if (!String(input).includes("/market_chart")) return new Response("{}", { status: 404 });
    const prices = [[1796400000000, 140.5], [1796403600000, 141.25], [1796407200000, 142.75]];
    return new Response(JSON.stringify({ prices }), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
}

type Msg = { role: "user" | "assistant"; parts: Array<{ type: "text"; text: string }> };
const userMsg = (text: string): Msg => ({ role: "user", parts: [{ type: "text", text }] });
const assistantMsg = (text: string): Msg => ({ role: "assistant", parts: [{ type: "text", text }] });

function post(messages: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ messages }),
  }));
}

async function readReply(res: Response): Promise<UIMessage> {
  expect(res.status).toBe(200);
  const chunks = (await res.text())
    .split("\n")
    .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice(6)) as UIMessageChunk);
  // Every reply is one complete message: a single start and a single finish.
  expect(chunks.filter((c) => c.type === "start")).toHaveLength(1);
  expect(chunks.filter((c) => c.type === "finish")).toHaveLength(1);
  const stream = new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  const startId = (chunks.find((c) => c.type === "start") as { messageId?: string } | undefined)?.messageId ?? "";
  let last: UIMessage | undefined;
  for await (const message of readUIMessageStream({ stream, message: { id: startId, role: "assistant", parts: [] } })) last = message;
  if (!last) throw new Error("empty chat stream");
  return last;
}
const chat = async (text: string, headers?: Record<string, string>) => readReply(await post([userMsg(text)], headers));

const source = (m: UIMessage) => (m.parts.find((p) => p.type === "data-chat-source") as { data?: string } | undefined)?.data;
const render = (m: UIMessage) => renderToStaticMarkup(createElement(MessagePartRenderer, { parts: m.parts }));
const rawText = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
const isServerText = (m: UIMessage) => m.parts.some((p) => p.type === SERVER_TEXT_PART_TYPE);
const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
const ADVICE_LINE = /not investment advice/i;

/** What the deterministic path writes for the same ask (no model). */
async function deterministicText(ask: string): Promise<string> {
  gatewayOn = false;
  const message = await chat(ask);
  gatewayOn = true;
  expect(source(message)).toBe("deterministic");
  return rawText(message);
}

describe("1. a gateway reply with no surviving prose gets the server's deterministic words", () => {
  test("why is SOL down this week? (chart): the model is never asked; the deterministic summary is shown as written", async () => {
    const ask = "why is SOL down this week?";
    const expected = await deterministicText(ask);
    expect(expected.trim().length).toBeGreaterThan(0);

    steps = [textStep("It is trading live at $999.99, down 12.4% because whales sold.")];
    const message = await chat(ask);
    // A chart question is answered by the server alone (isChartReadAsk in route.ts).
    expect(modelCalls).toBe(0);
    expect(source(message)).toBe("deterministic");
    expect(rawText(message)).toBe(expected);
    const html = render(message);
    expect(html).toContain(escapeHtml(expected));
    for (const claim of ["999.99", "12.4%", "whales"]) expect(html).not.toContain(claim);
    expect(html).not.toContain(FIGURE_PLACEHOLDER);
    expect(html).not.toContain(LIVE_PLACEHOLDER);
    expect(html).not.toContain(GATEWAY_PROSE_NOTE);
  });

  test.each([
    ["scan new solana pools and list the top holders", "scan"],
    ["swap 1 SOL to USDC and show the news", "swap"],
  ])("%s (%s): the guard drops the model's prose, the deterministic summary is shown as written", async (ask) => {
    const expected = await deterministicText(ask);
    expect(expected.trim().length).toBeGreaterThan(0);

    steps = [textStep("It is trading live at $999.99, down 12.4% because whales sold.")];
    const message = await chat(ask);
    expect(modelCalls).toBe(1);
    expect(source(message)).toBe("gateway");
    expect(isServerText(message)).toBe(true);
    // The words are the deterministic path's own, and none of the model's.
    expect(rawText(message)).toBe(expected);
    const html = render(message);
    expect(html).toContain(escapeHtml(expected));
    for (const claim of ["999.99", "12.4%", "whales"]) expect(html).not.toContain(claim);
    // Server text is not AI prose: nothing is redacted and the AI-prose note is absent.
    expect(html).not.toContain(FIGURE_PLACEHOLDER);
    expect(html).not.toContain(LIVE_PLACEHOLDER);
    expect(html).not.toContain(GATEWAY_PROSE_NOTE);
  });

  test("prose that is only figures (filler after the guard) is replaced by the deterministic answer", async () => {
    const ask = "how does CRCL trade off-hours?";
    const expected = await deterministicText(ask);
    steps = [textStep("$142.50, +12.4% live.")];
    const message = await chat(ask);
    expect(modelCalls).toBe(1);
    // The model drew no card, so the deterministic card comes with the deterministic words.
    expect(source(message)).toBe("deterministic");
    expect(rawText(message)).toBe(expected);
    const html = render(message);
    expect(html).toContain(escapeHtml(expected));
    expect(html).not.toContain(FIGURE_PLACEHOLDER);
    expect(html).not.toContain("142.50");
  });

  test("an empty model reply to a question with no card still gets words", async () => {
    steps = [textStep("")];
    const message = await chat("what is a liquidity pool?");
    expect(rawText(message).trim().length).toBeGreaterThan(0);
    expect(rawText(message)).toBe(await deterministicText("what is a liquidity pool?"));
  });

  test("the model charts a coin the ask did not name: the words describe the chart shown", async () => {
    liveCoinGecko();
    steps = [chartToolStep("BTC"), textStep("Bitcoin is at $999.99.")];
    // Not a plain chart or swap ask (those never reach the model): a two-card ask the model answers with a chart.
    const message = await chat("swap 1 SOL to USDC and show the news");
    expect(source(message)).toBe("gateway");
    expect(isServerText(message)).toBe(true);
    const text = rawText(message);
    expect(text).toContain("Bitcoin");
    expect(text).not.toContain("Solana");
    expect(text).not.toContain("999.99");
    const html = render(message);
    expect(html).toContain(escapeHtml(text));
    expect(html).toContain("Bitcoin");
  });

  test("an unasked market card hides the model's prose on the page: server words take its place", async () => {
    liveCoinGecko();
    steps = [chartToolStep("SOL"), textStep("Here is some context about the desk and what it covers.")];
    const message = await chat("what is a liquidity pool?");
    expect(source(message)).toBe("gateway");
    expect(message.parts.some((p) => p.type === "data-gateway-market")).toBe(true);
    expect(isServerText(message)).toBe(true);
    const text = rawText(message);
    expect(text).toContain("Solana");
    expect(render(message)).toContain(escapeHtml(text));
  });

  test("model prose with real words is kept (redacted) and not replaced", async () => {
    const prose = "Circle tokenized shares trade on Solana through several issuers.";
    steps = [textStep(prose)];
    const message = await chat("how does CRCL trade off-hours?");
    expect(source(message)).toBe("gateway");
    expect(isServerText(message)).toBe(false);
    expect(rawText(message)).toBe(prose);
  });

  test("isFillerOnlyProse: empty, placeholders and bare figures are filler; a sentence is not", () => {
    for (const filler of ["", "   ", "$142.50", "+12.4% live", `${FIGURE_PLACEHOLDER} ${LIVE_PLACEHOLDER}.`, "SOL $1,234.56", "Up 3x!"]) {
      expect(isFillerOnlyProse(filler)).toBe(true);
    }
    for (const prose of ["Circle update: €87.20 per share.", "Tokenized shares trade on Solana.", "No pools were flagged."]) {
      expect(isFillerOnlyProse(prose)).toBe(false);
    }
  });

  test("cardsAgree: the same cards for the same subject, and nothing else beside them", () => {
    const sol = { type: "ChartCard", props: { symbol: "SOL", coinId: "solana", timeframe: "7d" } } as never;
    const btc = { type: "ChartCard", props: { symbol: "BTC", coinId: "bitcoin", timeframe: "7d" } } as never;
    const swap = { type: "BlinkSwapCard", props: { inputSymbol: "SOL", outputSymbol: "USDC" } } as never;
    expect(cardsAgree([sol], [sol])).toBe(true);
    expect(cardsAgree([], [])).toBe(true);
    expect(cardsAgree([sol], [btc])).toBe(false);
    expect(cardsAgree([sol], [])).toBe(false);
    expect(cardsAgree([], [sol])).toBe(false);
    expect(cardsAgree([sol], [sol, swap])).toBe(false);
    expect(cardsAgree([sol, swap], [sol])).toBe(false);
  });
});

describe("2. an advice ask always carries the not-investment-advice line", () => {
  test.each(["should I buy SOL", "should I buy SOL right now?"])("%s: present on the deterministic path and on the gateway path", async (ask) => {
    const expected = await deterministicText(ask);
    expect(expected).toMatch(ADVICE_LINE);

    steps = [textStep("Yes, buy now, it is at $999.99 and going up.")];
    const message = await chat(ask);
    // A chart question: the server's own read, with the line, and no model call.
    expect(modelCalls).toBe(0);
    expect(source(message)).toBe("deterministic");
    expect(rawText(message)).toMatch(ADVICE_LINE);
    const html = render(message);
    expect(html).toMatch(ADVICE_LINE);
    expect(html).not.toContain("buy now");
    expect(html).not.toContain("999.99");
  });

  test("the model's own card for another coin: the card summary still ends with the line", async () => {
    liveCoinGecko();
    steps = [chartToolStep("BTC"), textStep("")];
    // An advice ask that still reaches the model ("should I buy SOL" and "should I buy CRCL?" are answered by the server).
    const message = await chat("why should I buy CRCL?");
    expect(source(message)).toBe("gateway");
    expect(rawText(message)).toContain("Bitcoin");
    expect(rawText(message)).toMatch(ADVICE_LINE);
  });

  test("model prose that survives the guard gets the line appended, once", async () => {
    const prose = "Circle tokenized shares trade on Solana through several issuers.";
    steps = [textStep(prose)];
    const message = await chat("why should I buy CRCL?");
    expect(source(message)).toBe("gateway");
    expect(isServerText(message)).toBe(false);
    const html = render(message);
    expect(html).toContain(prose);
    expect(html.match(/not investment advice/gi)).toHaveLength(1);
  });

  // Seen on anonl.fun on 2026-12-09: "...long-tail Solana pools.AnOnL.fun shows market and onchain data, not investment advice."
  test.each([
    "Circle tokenized shares trade on Solana through several issuers.",
    "Circle tokenized shares trade on Solana through several issuers",
    "Several issuers list them:\n- one\n- two",
  ])("the appended line is separated from the model's prose by a space: %j", async (prose) => {
    steps = [textStep(prose)];
    const message = await chat("why should I buy CRCL?");
    expect(source(message)).toBe("gateway");
    const line = "AnOnL.fun shows market and onchain data, not investment advice.";
    expect(rawText(message)).toBe(`${prose} ${line}`);
    expect(rawText(message)).not.toMatch(/\SAnOnL\.fun shows/);
    // The page trims each text part and puts a blank line between them; the raw stream is what was glued.
    const html = render(message);
    expect(html).toContain(line);
    expect(html).not.toMatch(/\SAnOnL\.fun shows/);
  });

  test("model prose that already says it is not repeated", async () => {
    steps = [textStep("Circle tokenized shares trade on Solana. This is not investment advice.")];
    const html = render(await chat("why should I buy CRCL?"));
    expect(html.match(/not investment advice/gi)).toHaveLength(1);
  });

  test("an ask that is not about advice gets no advice line added", async () => {
    steps = [textStep("Circle tokenized shares trade on Solana through several issuers.")];
    const message = await chat("how does CRCL trade off-hours?");
    expect(source(message)).toBe("gateway");
    expect(rawText(message)).not.toMatch(ADVICE_LINE);
  });
});

describe("3. request caps", () => {
  const history = (count: number): Msg[] =>
    Array.from({ length: count }, (_, i) => (i % 2 === 0 ? userMsg(`question ${i}`) : assistantMsg(`answer ${i}`)));

  test("the caps are 40 messages, 4,000 characters, 12 model messages and 2,000 output tokens", () => {
    expect(limits.MAX_CHAT_MESSAGES).toBe(40);
    expect(limits.MAX_CHAT_TEXT_CHARS).toBe(4_000);
    expect(limits.MAX_MODEL_MESSAGES).toBe(12);
    expect(limits.GATEWAY_MAX_OUTPUT_TOKENS).toBe(2_000);
  });

  test("41 messages is a 400 that says why; 40 is answered", async () => {
    const tooMany = await post([...history(40), userMsg("/help")]);
    expect(tooMany.status).toBe(400);
    expect(await tooMany.json()).toEqual({ error: "Too many messages: send at most 40 per request" });
    expect(modelCalls).toBe(0);

    const atCap = await post([...history(39), userMsg("/help")]);
    expect(atCap.status).toBe(200);
    await atCap.text();
  });

  test("a user text part over 4,000 characters is a 400 that says why; exactly 4,000 is answered", async () => {
    for (const messages of [
      [userMsg("x".repeat(4_001))],
      [userMsg("x".repeat(4_001)), assistantMsg("ok"), userMsg("/help")],
      [{ role: "user", content: "x".repeat(4_001) }],
    ]) {
      const tooLong = await post(messages);
      expect(tooLong.status).toBe(400);
      expect(await tooLong.json()).toEqual({ error: "Message too long: at most 4,000 characters per text part" });
    }
    expect(modelCalls).toBe(0);

    const atCap = await post([userMsg(`/help ${"x".repeat(3_994)}`)]);
    expect(atCap.status).toBe(200);
    await atCap.text();
  });

  test("a malformed body keeps its own 400", async () => {
    const res = await post("not a list");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Expected a chat message list" });
  });

  test("a long assistant turn echoed back is cut to 4,000 characters, not refused", async () => {
    steps = [textStep("Circle tokenized shares trade on Solana through several issuers.")];
    const res = await post([userMsg("hello"), assistantMsg("y".repeat(9_000)), userMsg("how does CRCL trade off-hours?")]);
    expect(res.status).toBe(200);
    await res.text();
    expect(modelCalls).toBe(1);
    const assistantText = JSON.stringify(lastPrompt.filter((m) => m.role === "assistant"));
    expect(assistantText).toContain("y".repeat(4_000));
    expect(assistantText).not.toContain("y".repeat(4_001));
  });

  test("only the newest 12 messages reach the model, starting at a user turn", async () => {
    steps = [textStep("Circle tokenized shares trade on Solana through several issuers.")];
    // 39 messages: "question 0" … "answer 37", then the new ask.
    const res = await post([...history(38), userMsg("how does CRCL trade off-hours?")]);
    expect(res.status).toBe(200);
    await res.text();
    expect(modelCalls).toBe(1);
    const turns = lastPrompt.filter((m) => m.role !== "system");
    // The 12 newest start at "answer 27"; that leading assistant turn is dropped.
    expect(turns).toHaveLength(11);
    expect(turns[0].role).toBe("user");
    const sent = JSON.stringify(turns);
    expect(sent).toContain("how does CRCL trade off-hours?");
    expect(sent).toContain("question 28");
    expect(sent).toContain("answer 37");
    expect(sent).not.toContain("answer 27");
    expect(sent).not.toContain("question 26");
    expect(sent).not.toContain("question 0");
  });

  test("modelHistory and trimChatHistory keep the newest messages", () => {
    const all = history(100);
    expect(limits.trimChatHistory(all)).toEqual(all.slice(-40));
    expect(limits.trimChatHistory(all.slice(0, 3))).toEqual(all.slice(0, 3));
    // 100 messages end on an assistant turn: the 12 newest start at a user turn already.
    expect(limits.modelHistory(all)).toEqual(all.slice(-12));
    expect(limits.modelHistory(all.slice(0, 99))).toEqual(all.slice(88, 99));
    expect(limits.modelHistory([userMsg("only")])).toEqual([userMsg("only")]);
  });

  test("what the page sends for a long session is accepted: trimmed to the cap, newest turn last", async () => {
    const session = [...history(120), userMsg("/help")];
    const sent = limits.trimChatHistory(session);
    expect(sent).toHaveLength(40);
    expect(sent.at(-1)).toEqual(userMsg("/help"));
    const res = await post(sent);
    expect(res.status).toBe(200);
    await res.text();
  });

  test("the real agent passes maxOutputTokens to the model call", async () => {
    steps = [textStep("ok")];
    const model = mockModel();
    // Earlier test files leave their own `createAnOnLAgent` mock on the shared module namespace,
    // so the real one is loaded as a separate module instance.
    const unmocked = (await import("../../../lib/ai/agent.ts?unmocked" as string)) as typeof realAgent;
    const agent = unmocked.createAnOnLAgent({ model });
    expect(agent.settings.maxOutputTokens).toBe(2_000);
    const result = await agent.stream({ prompt: "hello" });
    await result.consumeStream();
    expect(model.doStreamCalls).toHaveLength(1);
    expect(model.doStreamCalls[0].maxOutputTokens).toBe(2_000);
  });
});

describe("4. the model path has its own limit and degrades to the deterministic path", () => {
  const PROSE = "Circle tokenized shares trade on Solana through several issuers.";
  const from = (ip: string) => ({ "x-vercel-forwarded-for": ip });
  beforeEach(() => {
    // On Vercel the ingress header names the caller; elsewhere all callers share one bucket.
    process.env.VERCEL = "1";
    steps = Array.from({ length: 40 }, () => textStep(PROSE));
  });

  test("the limit is 6 per minute per client, tighter than the chat limit", () => {
    expect(RATE_LIMITS.chatGateway.limit).toBe(6);
    expect(RATE_LIMITS.chatGateway.windowMs).toBe(60_000);
    expect(RATE_LIMITS.chatGateway.limit).toBeLessThan(RATE_LIMITS.chat.limit);
  });

  test("turns 1-6 reach the model; turn 7 onward is answered deterministically with 200, never 429", async () => {
    for (let turn = 1; turn <= 6; turn++) {
      const message = await chat("how does CRCL trade off-hours?", from("203.0.113.7"));
      expect(source(message)).toBe("gateway");
      expect(modelCalls).toBe(turn);
    }
    for (let turn = 7; turn <= 9; turn++) {
      const message = await chat("how does CRCL trade off-hours?", from("203.0.113.7"));
      expect(source(message)).toBe("deterministic");
      expect(rawText(message).trim().length).toBeGreaterThan(0);
      expect(rawText(message)).not.toContain(PROSE);
    }
    // No model call was made past the limit.
    expect(modelCalls).toBe(6);
  });

  test("the limit is per client: another address still reaches the model", async () => {
    for (let turn = 0; turn < 7; turn++) await chat("how does CRCL trade off-hours?", from("203.0.113.8"));
    expect(modelCalls).toBe(6);
    expect(source(await chat("how does CRCL trade off-hours?", from("203.0.113.9")))).toBe("gateway");
    expect(modelCalls).toBe(7);
  });

  test("slash commands and turns without credentials do not use up the model limit", async () => {
    for (let turn = 0; turn < 8; turn++) expect(source(await chat("/help", from("203.0.113.10")))).toBe("deterministic");
    gatewayOn = false;
    for (let turn = 0; turn < 3; turn++) expect(source(await chat("how does CRCL trade off-hours?", from("203.0.113.10")))).toBe("deterministic");
    gatewayOn = true;
    expect(modelCalls).toBe(0);
    for (let turn = 1; turn <= 6; turn++) {
      expect(source(await chat("how does CRCL trade off-hours?", from("203.0.113.10")))).toBe("gateway");
    }
    expect(modelCalls).toBe(6);
  });

  test("a plain question past the model limit is told the limit was reached, never 'I didn't understand'", async () => {
    const PLAIN = "explain what a freeze authority is in one sentence";
    const fallback = await realAgent.generateDeterministicFallback({ promptText: PLAIN, origin: "http://localhost" });
    expect(fallback.summaryText).toBe(realAgent.UNKNOWN_INTENT_REPLY);
    for (let turn = 1; turn <= 6; turn++) expect(source(await chat(PLAIN, from("203.0.113.20")))).toBe("gateway");
    const limited = await chat(PLAIN, from("203.0.113.20"));
    expect(source(limited)).toBe("deterministic");
    expect(rawText(limited)).toBe(realAgent.GATEWAY_RATE_LIMITED_REPLY);
    expect(rawText(limited)).not.toContain("didn't understand");
    expect(rawText(limited)).toContain("Too many open questions in a minute.");
    // The command list is kept, word for word.
    expect(realAgent.GATEWAY_RATE_LIMITED_REPLY.split("use one of: ")[1]).toBe(realAgent.UNKNOWN_INTENT_REPLY.split("Try ")[1]);
    expect(modelCalls).toBe(6);
  });

  test("past the model limit, an ask with a deterministic answer of its own keeps that answer", async () => {
    const ASK = "how does CRCL trade off-hours?";
    const own = (await realAgent.generateDeterministicFallback({ promptText: ASK, origin: "http://localhost" })).summaryText;
    expect(own).not.toBe(realAgent.UNKNOWN_INTENT_REPLY);
    for (let turn = 1; turn <= 6; turn++) await chat(ASK, from("203.0.113.21"));
    const limited = await chat(ASK, from("203.0.113.21"));
    expect(source(limited)).toBe("deterministic");
    expect(rawText(limited)).not.toContain("Too many open questions");
    expect(realAgent.rateLimitedModelReplyText(own)).toBe(own);
    expect(realAgent.rateLimitedModelReplyText(realAgent.UNKNOWN_INTENT_REPLY)).toBe(realAgent.GATEWAY_RATE_LIMITED_REPLY);
  });

  test("an ask that never goes to the model keeps the unknown reply, at any count", async () => {
    // No credentials: the model is not an option, so nothing was rate limited.
    gatewayOn = false;
    for (let turn = 0; turn < 8; turn++) {
      const message = await chat("explain what a freeze authority is in one sentence", from("203.0.113.22"));
      expect(rawText(message)).toBe(realAgent.UNKNOWN_INTENT_REPLY);
    }
    gatewayOn = true;
    // A mistyped slash command is the server's to answer: its own reply, past the model limit too.
    for (let turn = 1; turn <= 7; turn++) await chat("explain what a freeze authority is in one sentence", from("203.0.113.23"));
    const typo = rawText(await chat("/zzzz", from("203.0.113.23")));
    expect(typo).not.toContain("Too many open questions");
  });

  test("the overall chat limit still answers 429 past 20 turns", async () => {
    let last: Response | undefined;
    for (let turn = 0; turn < 21; turn++) {
      last = await post([userMsg("/help")], from("203.0.113.11"));
      if (turn < 20) {
        expect(last.status).toBe(200);
        await last.text();
      }
    }
    expect(last?.status).toBe(429);
  });
});
