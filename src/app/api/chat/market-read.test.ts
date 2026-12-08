/**
 * The market read on the chat route, proven without gateway credentials: the real route runs a real
 * `ToolLoopAgent` whose model is the AI SDK's mock language model, CoinGecko is a counted stub.
 *
 * 1. A chart question's words are the read, on the deterministic path and on the model path.
 * 2. The model is handed the read's facts; its own sentences are shown only when every figure in
 *    them is the shown chart's, and are otherwise replaced by the deterministic read.
 * 3. The deadline fallback and a model that picks another card both end in the deterministic read.
 * 4. CoinGecko calls per reply: one chart load, plus one cached /news call for a "why" question.
 */
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { isStepCount, readUIMessageStream, ToolLoopAgent, type UIMessage, type UIMessageChunk } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";

mock.module("server-only", () => ({}));

type ModelChunk = Record<string, unknown>;
let steps: Array<() => ModelChunk[]> = [];
let gatewayOn = true;
let modelCalls = 0;
let hang = false;
let agentContext: { marketBrief?: string; stopAfterToolCard?: boolean } | undefined;

const finish = (reason: "stop" | "tool-calls"): ModelChunk => ({
  type: "finish",
  finishReason: { unified: reason, raw: reason },
  usage: {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  },
});
const textChunks = (text: string): ModelChunk[] =>
  text ? [{ type: "text-start", id: "t1" }, { type: "text-delta", id: "t1", delta: text }, { type: "text-end", id: "t1" }] : [];
const textStep = (text: string) => (): ModelChunk[] => [{ type: "stream-start", warnings: [] }, ...textChunks(text), finish("stop")];
/** One model step: optional prose, then a tool call. */
const toolStep = (prose: string, toolName: string, input: Record<string, unknown>) => (): ModelChunk[] => [
  { type: "stream-start", warnings: [] },
  ...textChunks(prose),
  { type: "tool-call", toolCallId: "call-1", toolName, input: JSON.stringify(input) },
  finish("tool-calls"),
];
const chartStep = (prose: string, symbolOrCoinId = "SOL", timeframe = "24h") => toolStep(prose, "getChartData", { symbolOrCoinId, timeframe });

const mockModel = () =>
  new MockLanguageModelV4({
    doStream: async () => {
      if (hang) return new Promise<never>(() => {});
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
  createAnOnLAgent: (context: Parameters<typeof createAnOnLTools>[0] & { marketBrief?: string; stopAfterToolCard?: boolean }) => {
    agentContext = context;
    return new ToolLoopAgent({ model: mockModel(), tools: createAnOnLTools(context), stopWhen: isStepCount(5) });
  },
}));

const { POST } = await import("./route");
const { MessagePartRenderer } = await import("@/components/cards/CardRenderer");
const { FIGURE_PLACEHOLDER, GATEWAY_PROSE_NOTE, LIVE_PLACEHOLDER } = await import("@/lib/ai/ground-gateway-text");
const { GROUNDED_TEXT_PART_TYPE, SERVER_TEXT_PART_TYPE } = await import("@/lib/ai/gateway-reply-text");
const { APP_COMPUTED_DISCLAIMER, chartMarketRead } = await import("@/lib/ai/chart-read");
const { GATEWAY_MAX_OUTPUT_TOKENS } = await import("@/lib/ai/chat-limits");
const { RATE_LIMITS, resetRateLimitsForTests } = await import("@/lib/http/rate-limit");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");

const saved = {
  key: process.env.COINGECKO_API_KEY,
  proKey: process.env.COINGECKO_PRO_API_KEY,
  deadline: process.env.ANONL_GATEWAY_DEADLINE_MS,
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
  // Keyless and offline unless a test turns the CoinGecko stub on.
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
  restore("ANONL_GATEWAY_DEADLINE_MS", saved.deadline);
  steps = [];
  gatewayOn = true;
  modelCalls = 0;
  hang = false;
  agentContext = undefined;
});

const HOUR = 3_600_000;
/** 24 hourly points: flat at 140, then up to 147 in the last three hours (+5.00%). */
const PRICES = [...Array<number>(21).fill(140), 142, 144.5, 147];
let cgCalls: { chart: number; news: number; other: number };
let news: unknown[] = [];

/** A live CoinGecko stub that counts upstream calls by endpoint: no network, no real key. */
function liveCoinGecko() {
  getCoinGeckoCache().invalidate();
  process.env.COINGECKO_API_KEY = "test-key-not-real";
  cgCalls = { chart: 0, news: 0, other: 0 };
  const end = Date.now();
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("/market_chart")) {
      cgCalls.chart += 1;
      return json({ prices: PRICES.map((price, i) => [end - (PRICES.length - 1 - i) * HOUR, price]) });
    }
    if (/\/news(\?|$)/.test(url)) {
      cgCalls.news += 1;
      return json(news);
    }
    cgCalls.other += 1;
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
}

const LIVE_FACTS =
  "Solana (SOL) is at $147.00, up 5.00% over the initial 24h chart window (CoinGecko market history). " +
  "The window's low is $140.00 and its high $147.00; the price is 100% of the way up that range. " +
  "More than half of that move came in the window's last 2 hours.";
const DISCLAIMER = `Change, range and timing: ${APP_COMPUTED_DISCLAIMER}`;

type Msg = { role: "user" | "assistant"; parts: Array<{ type: "text"; text: string }> };
const userMsg = (text: string): Msg => ({ role: "user", parts: [{ type: "text", text }] });

async function chat(text: string): Promise<UIMessage> {
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [userMsg(text)] }),
  }));
  expect(res.status).toBe(200);
  const chunks = (await res.text())
    .split("\n")
    .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice(6)) as UIMessageChunk);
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

const source = (m: UIMessage) => (m.parts.find((p) => p.type === "data-chat-source") as { data?: string } | undefined)?.data;
const render = (m: UIMessage) => renderToStaticMarkup(createElement(MessagePartRenderer, { parts: m.parts }));
const rawText = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
const has = (m: UIMessage, type: string) => m.parts.some((p) => p.type === type);
const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
/** The ChartCard props the reply carries as server evidence. */
const chartProps = (m: UIMessage) => {
  for (const part of m.parts) {
    const data = (part as { data?: { cardType?: string; props?: unknown } }).data;
    if (part.type === "data-card-evidence" && data?.cardType === "ChartCard") return data.props as Parameters<typeof chartMarketRead>[0];
    const output = (part as { output?: { cardType?: string; props?: unknown } }).output;
    if (output?.cardType === "ChartCard") return output.props as Parameters<typeof chartMarketRead>[0];
  }
  throw new Error("no ChartCard in reply");
};

async function deterministic(ask: string): Promise<UIMessage> {
  gatewayOn = false;
  const message = await chat(ask);
  gatewayOn = true;
  expect(source(message)).toBe("deterministic");
  return message;
}

describe("1. the deterministic path writes the read", () => {
  test("a live chart question: price, change, range and an observation, all from the card", async () => {
    liveCoinGecko();
    const message = await deterministic("how is sol doing today");
    expect(rawText(message)).toBe(`${LIVE_FACTS} ${DISCLAIMER}`);
    // The words are the read of the very card the reply shows.
    expect(rawText(message)).toBe(chartMarketRead(chartProps(message)).text);
    const html = render(message);
    expect(html).toContain(escapeHtml(rawText(message)));
    expect(html).toContain("Data by CoinGecko API");
    expect(html).toContain(APP_COMPUTED_DISCLAIMER);
  });

  test("keyless: the read says saved sample, not live, with no today language", async () => {
    const message = await deterministic("why is sol moving today");
    const text = rawText(message);
    expect(text.startsWith("The initial chart for Solana (SOL) uses a saved sample, not live data: its recorded 24h window ends at $")).toBe(true);
    expect(text).toContain("Why the price moved is not in this data: the app shows recorded prices, not causes.");
    expect(text).not.toMatch(/\b(today|is at|right now|currently)\b/i);
    expect(text).not.toContain("headlines");
    expect(text).toBe(chartMarketRead(chartProps(message), { why: true }).text);
  });

  test("an advice ask keeps its line, once, after the read", async () => {
    liveCoinGecko();
    const text = rawText(await deterministic("should I buy SOL"));
    expect(text.endsWith(`${DISCLAIMER} Data only — not investment advice.`)).toBe(true);
    expect(text.match(/not investment advice/gi)).toHaveLength(1);
  });

  test("/chart SOL stays deterministic with credentials on, never reaches the model, and gets the same read", async () => {
    liveCoinGecko();
    const message = await chat("/chart SOL 24h");
    expect(source(message)).toBe("deterministic");
    expect(modelCalls).toBe(0);
    expect(agentContext).toBeUndefined();
    expect(rawText(message)).toBe(`${LIVE_FACTS} ${DISCLAIMER}`);
    expect(cgCalls).toEqual({ chart: 1, news: 0, other: 0 });
  });
});

describe("2. the model path lands a grounded read, or the deterministic one", () => {
  const ASK = "how is sol doing today";

  test("the model is handed the read's facts as the only figures it may write; spend limits are unchanged", async () => {
    liveCoinGecko();
    steps = [chartStep("")];
    await chat(ASK);
    expect(agentContext?.marketBrief).toContain(LIVE_FACTS);
    expect(agentContext?.marketBrief).toContain("use no other number");
    // Still one model step for a chart ask, and the same output cap.
    expect(agentContext?.stopAfterToolCard).toBe(true);
    expect(GATEWAY_MAX_OUTPUT_TOKENS).toBe(2_000);
    expect(RATE_LIMITS.chatGateway.limit).toBe(6);
    // The real agent puts the brief in its instructions.
    expect(realAgent.buildAnOnLInstructions({ marketBrief: agentContext?.marketBrief })).toContain(LIVE_FACTS);
    expect(realAgent.buildAnOnLInstructions({})).not.toContain("Server facts for this reply");
  });

  test("model sentences that use only the card's figures are shown as written, then the server's app-computed line", async () => {
    liveCoinGecko();
    const prose = "SOL is at $147.00, up 5.00% on the 24h window. Most of that climb came in the last 2 hours, and it sits at the top of a $140.00 to $147.00 range.";
    steps = [chartStep(prose)];
    const message = await chat(ASK);
    expect(source(message)).toBe("gateway");
    expect(has(message, GROUNDED_TEXT_PART_TYPE)).toBe(true);
    expect(has(message, SERVER_TEXT_PART_TYPE)).toBe(false);
    expect(rawText(message)).toBe(`${prose} ${DISCLAIMER}`);
    const html = render(message);
    expect(html).toContain(escapeHtml(rawText(message)));
    expect(html).not.toContain(FIGURE_PLACEHOLDER);
    expect(html).not.toContain(GATEWAY_PROSE_NOTE);
    // One chart load: the tool reuses the load the brief was written from.
    expect(cgCalls).toEqual({ chart: 1, news: 0, other: 0 });
  });

  test.each([
    ["an invented figure", "SOL is trading at $999.99, up 12.4% on the window."],
    ["a cause", "SOL is up 5.00% because whales bought."],
    ["a live claim", "SOL is live at $147.00."],
    ["no prose at all", ""],
  ])("%s: none of it is shown; the deterministic read takes its place", async (_name, prose) => {
    liveCoinGecko();
    steps = [chartStep(prose)];
    const message = await chat(ASK);
    expect(source(message)).toBe("gateway");
    expect(has(message, SERVER_TEXT_PART_TYPE)).toBe(true);
    expect(has(message, GROUNDED_TEXT_PART_TYPE)).toBe(false);
    expect(rawText(message)).toBe(`${LIVE_FACTS} ${DISCLAIMER}`);
    const html = render(message);
    for (const claim of ["999.99", "12.4%", "whales", "live at"]) expect(html).not.toContain(claim);
    expect(html).not.toContain(FIGURE_PLACEHOLDER);
    expect(html).not.toContain(LIVE_PLACEHOLDER);
  });

  test("a good sentence beside a bad one: only the good one is shown", async () => {
    liveCoinGecko();
    steps = [chartStep("SOL is at $147.00, up 5.00% on the 24h window. It will hit $200 next week.")];
    const message = await chat(ASK);
    expect(rawText(message)).toBe(`SOL is at $147.00, up 5.00% on the 24h window. ${DISCLAIMER}`);
    expect(render(message)).not.toContain("$200");
  });

  test("the model charts another coin: sentences written from SOL's facts are not shown beside it", async () => {
    liveCoinGecko();
    steps = [chartStep("SOL is at $147.00, up 5.00% on the 24h window.", "BTC")];
    const message = await chat(ASK);
    expect(source(message)).toBe("gateway");
    expect(has(message, GROUNDED_TEXT_PART_TYPE)).toBe(false);
    expect(rawText(message)).toContain("Bitcoin (BTC) is at $147.00");
    expect(rawText(message)).not.toContain("Solana");
    expect(rawText(message)).toBe(chartMarketRead(chartProps(message)).text);
  });

  test("an advice ask: grounded model sentences still end with the advice line; advice in them is dropped", async () => {
    liveCoinGecko();
    steps = [chartStep("SOL is at $147.00, up 5.00% on the 24h window. That makes it a good time to buy.")];
    const message = await chat("should I buy SOL today");
    expect(has(message, GROUNDED_TEXT_PART_TYPE)).toBe(true);
    expect(rawText(message)).toBe(`SOL is at $147.00, up 5.00% on the 24h window. ${DISCLAIMER} Data only — not investment advice.`);
    expect(render(message)).not.toContain("good time to buy");
  });

  test("keyless (saved sample): the model gets no brief and its sentences are never shown", async () => {
    const sample = rawText(await deterministic(ASK));
    steps = [chartStep("SOL is at $60.79 on the 24h window.")];
    const message = await chat(ASK);
    expect(agentContext?.marketBrief).toBeUndefined();
    expect(source(message)).toBe("gateway");
    expect(has(message, SERVER_TEXT_PART_TYPE)).toBe(true);
    expect(rawText(message)).toBe(sample);
    expect(rawText(message)).toContain("uses a saved sample, not live data");
  });

  test("a non-chart ask gets no brief", async () => {
    liveCoinGecko();
    steps = [textStep("Circle tokenized shares trade on Solana through several issuers.")];
    await chat("any alpha on CRCL?");
    expect(agentContext?.marketBrief).toBeUndefined();
    expect(cgCalls.chart).toBe(0);
  });
});

describe("3. when the model path fails, the reply is the deterministic read", () => {
  test("the deadline fires: deterministic source, the read as text", async () => {
    liveCoinGecko();
    process.env.ANONL_GATEWAY_DEADLINE_MS = "40";
    hang = true;
    const message = await chat("how is sol doing today");
    expect(source(message)).toBe("deterministic");
    expect(rawText(message)).toBe(`${LIVE_FACTS} ${DISCLAIMER}`);
    expect(cgCalls.chart).toBe(1);
  });

  test("walk 3, \"why is sol moving today\": the model answers with the news tool, so the whole deterministic answer is sent", async () => {
    liveCoinGecko();
    news = [
      { title: "Solana ETF decision delayed", source_name: "CoinDesk", posted_at: new Date().toISOString(), related_coin_ids: ["solana"], type: "news", url: "https://example.com/a" },
    ];
    steps = [toolStep("", "getAlphaNews", { topic: "why is sol moving", symbol: "SOL" })];
    const message = await chat("why is sol moving today");
    news = [];
    // Before this change the same path ended in the one-line chart sentence (production, 2026-12-08).
    expect(modelCalls).toBeGreaterThan(0);
    expect(source(message)).toBe("deterministic");
    const text = rawText(message);
    expect(text.startsWith(LIVE_FACTS)).toBe(true);
    expect(text).toContain("Why it moved is not in this data: the app shows prices, not causes.");
    expect(text).toContain("Recent CoinGecko news headlines tagged to this coin, listed as context and not as the cause: “Solana ETF decision delayed” (CoinDesk).");
    expect(text.replace(/“[^”]*”/g, "")).not.toMatch(/\b(because|due to|driven by|caused by|amid|after|following)\b/i);
    expect(text.endsWith(DISCLAIMER)).toBe(true);
  });
});

describe("4. CoinGecko calls per reply", () => {
  test("a chart question makes one chart call and no news call, on either path", async () => {
    liveCoinGecko();
    await deterministic("how is sol doing today");
    expect(cgCalls).toEqual({ chart: 1, news: 0, other: 0 });
    liveCoinGecko();
    steps = [chartStep("")];
    await chat("how is sol doing today");
    expect(cgCalls).toEqual({ chart: 1, news: 0, other: 0 });
  });

  test("a why question adds one /news call for that coin, cached for the next asker", async () => {
    liveCoinGecko();
    news = [
      { title: "Solana ETF decision delayed", source_name: "CoinDesk", posted_at: new Date().toISOString(), related_coin_ids: ["solana"] },
      { title: "An old story", source_name: "Decrypt", posted_at: new Date(Date.now() - 30 * 24 * HOUR).toISOString(), related_coin_ids: ["solana"] },
      { title: "About another coin", source_name: "The Block", posted_at: new Date().toISOString(), related_coin_ids: ["bitcoin"] },
    ];
    const first = rawText(await deterministic("why is sol moving today"));
    expect(cgCalls).toEqual({ chart: 1, news: 1, other: 0 });
    expect(first).toContain("“Solana ETF decision delayed” (CoinDesk)");
    // Old articles and articles about other coins are not named.
    expect(first).not.toContain("An old story");
    expect(first).not.toContain("About another coin");
    const again = rawText(await deterministic("why is sol moving today"));
    news = [];
    expect(again).toBe(first);
    expect(cgCalls).toEqual({ chart: 1, news: 1, other: 0 });
  });

  test("no matching headline, or a failed news call: the why sentence alone, no headline claim", async () => {
    liveCoinGecko();
    news = [];
    const text = rawText(await deterministic("why is sol moving today"));
    expect(text).toContain("Why it moved is not in this data: the app shows prices, not causes.");
    expect(text).not.toContain("headlines");
  });
});
