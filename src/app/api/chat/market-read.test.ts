/**
 * The market read on the chat route, proven without gateway credentials: the real route runs a real
 * `ToolLoopAgent` whose model is the AI SDK's mock language model, CoinGecko is a counted stub.
 *
 * 1. A chart question's words are the read, with or without model credentials.
 * 2. A free-text chart question never reaches the model: the read and the card are sent at once,
 *    and it uses none of the model-path budget. Other free text keeps the model path.
 * 3. A "why" reply is short paragraphs: facts, the why sentence, headlines on their own lines.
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

describe("2. a free-text chart question is answered by the server at once, never by the model", () => {
  const ASK = "how is sol doing today";

  test("credentials on and a model that never answers: the read and the card arrive without waiting for it", async () => {
    liveCoinGecko();
    // Before this change the reply was held for the model, up to the 15 s deadline.
    hang = true;
    expect(process.env.ANONL_GATEWAY_DEADLINE_MS).toBeUndefined();
    const started = performance.now();
    const message = await chat(ASK);
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(source(message)).toBe("deterministic");
    expect(modelCalls).toBe(0);
    // No agent is built: no model call, no brief, no model spend.
    expect(agentContext).toBeUndefined();
    expect(rawText(message)).toBe(`${LIVE_FACTS} ${DISCLAIMER}`);
    expect(rawText(message)).toBe(chartMarketRead(chartProps(message)).text);
    const html = render(message);
    expect(html).toContain(escapeHtml(rawText(message)));
    expect(html).toContain("Data by CoinGecko API");
    expect(html).toContain(APP_COMPUTED_DISCLAIMER);
    expect(cgCalls).toEqual({ chart: 1, news: 0, other: 0 });
  });

  test("the text is on the wire before the card, in one response, and is never replaced", async () => {
    liveCoinGecko();
    const res = await POST(new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [userMsg(ASK)] }),
    }));
    const chunks = (await res.text())
      .split("\n")
      .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
      .map((line) => JSON.parse(line.slice(6)) as UIMessageChunk);
    const types = chunks.map((c) => c.type as string);
    // One text part, written once: nothing shown is later swapped for other words.
    expect(types.filter((t) => t === "text-start")).toHaveLength(1);
    expect(types.indexOf("text-start")).toBeLessThan(types.indexOf("data-card-evidence"));
    expect(types).not.toContain(SERVER_TEXT_PART_TYPE);
    expect(types).not.toContain(GROUNDED_TEXT_PART_TYPE);
  });

  test("spend limits are unchanged, and chart questions use none of the model-path budget", async () => {
    liveCoinGecko();
    expect(GATEWAY_MAX_OUTPUT_TOKENS).toBe(2_000);
    expect(RATE_LIMITS.chatGateway.limit).toBe(6);
    for (let i = 0; i < RATE_LIMITS.chatGateway.limit + 2; i++) {
      expect(source(await chat(ASK))).toBe("deterministic");
    }
    expect(modelCalls).toBe(0);
    // The budget is intact: an open question still reaches the model.
    steps = [textStep("Circle tokenized shares trade on Solana through several issuers.")];
    const message = await chat("how does CRCL trade off-hours?");
    expect(source(message)).toBe("gateway");
    expect(modelCalls).toBe(1);
  });

  test.each([
    ["an invented figure", "SOL is trading at $999.99, up 12.4% on the window."],
    ["a cause", "SOL is up 5.00% because whales bought."],
    ["a live claim", "SOL is live at $147.00."],
    ["a forecast", "SOL is at $147.00, up 5.00% on the 24h window. It will hit $200 next week."],
  ])("a model that would write %s is never asked; the deterministic read is the reply", async (_name, prose) => {
    liveCoinGecko();
    steps = [chartStep(prose)];
    const message = await chat(ASK);
    expect(modelCalls).toBe(0);
    expect(source(message)).toBe("deterministic");
    expect(has(message, GROUNDED_TEXT_PART_TYPE)).toBe(false);
    expect(rawText(message)).toBe(`${LIVE_FACTS} ${DISCLAIMER}`);
    const html = render(message);
    for (const claim of ["999.99", "12.4%", "whales", "live at", "$200"]) expect(html).not.toContain(claim);
    expect(html).not.toContain(FIGURE_PLACEHOLDER);
    expect(html).not.toContain(LIVE_PLACEHOLDER);
    expect(html).not.toContain(GATEWAY_PROSE_NOTE);
  });

  test("a model that would chart another coin is never asked: the words and the card are the asked coin's", async () => {
    liveCoinGecko();
    steps = [chartStep("SOL is at $147.00, up 5.00% on the 24h window.", "BTC")];
    const message = await chat(ASK);
    expect(modelCalls).toBe(0);
    expect(rawText(message)).toContain("Solana (SOL) is at $147.00");
    expect(rawText(message)).not.toContain("Bitcoin");
    expect(rawText(message)).toBe(chartMarketRead(chartProps(message)).text);
  });

  test("an advice ask: the read, then the advice line once; nothing a model would add", async () => {
    liveCoinGecko();
    steps = [chartStep("SOL is at $147.00, up 5.00% on the 24h window. That makes it a good time to buy.")];
    const message = await chat("should I buy SOL today");
    expect(modelCalls).toBe(0);
    expect(rawText(message)).toBe(`${LIVE_FACTS} ${DISCLAIMER} Data only — not investment advice.`);
    expect(render(message)).not.toContain("good time to buy");
  });

  test("keyless (saved sample), credentials on: the same sample read, and no model call", async () => {
    const sample = rawText(await deterministic(ASK));
    steps = [chartStep("SOL is at $60.79 on the 24h window.")];
    const message = await chat(ASK);
    expect(modelCalls).toBe(0);
    expect(source(message)).toBe("deterministic");
    expect(rawText(message)).toBe(sample);
    expect(rawText(message)).toContain("uses a saved sample, not live data");
  });

  test("an open question keeps the model path, and gets no brief", async () => {
    liveCoinGecko();
    steps = [textStep("Circle tokenized shares trade on Solana through several issuers.")];
    const message = await chat("how does CRCL trade off-hours?");
    expect(source(message)).toBe("gateway");
    expect(modelCalls).toBe(1);
    expect(agentContext).toBeDefined();
    expect(agentContext?.marketBrief).toBeUndefined();
    expect(cgCalls.chart).toBe(0);
  });

  test("a chart-and-swap ask keeps the model path", async () => {
    liveCoinGecko();
    agentContext = undefined;
    steps = [textStep("ok")];
    modelCalls = 0;
    await chat("chart and swap SOL");
    expect(agentContext).toBeDefined();
  });

  test("an unknown ticker is answered at once: no model call, no figure, no stand-in coin", async () => {
    liveCoinGecko();
    for (const ask of ["how is ZZZQQQ doing today", "what's the price of ZZZQQQ?", "what's up with $ZZZQQQ"]) {
      agentContext = undefined;
      steps = [chartStep("ZZZQQQ is at $1.23.", "BTC")];
      modelCalls = 0;
      const message = await chat(ask);
      expect(agentContext).toBeUndefined();
      expect(modelCalls).toBe(0);
      expect(source(message)).toBe("deterministic");
      expect(rawText(message)).toBe("ZZZQQQ is not a coin this app can chart, so no price is shown. For a Solana token, send /token with its mint address.");
      expect(has(message, "data-card-evidence")).toBe(false);
      expect(cgCalls.chart).toBe(0);
    }
  });
});

describe("3. a \"why\" question with credentials on: the whole deterministic answer, in short paragraphs", () => {
  test("a hung model changes nothing: deterministic source, the read as text", async () => {
    liveCoinGecko();
    process.env.ANONL_GATEWAY_DEADLINE_MS = "40";
    hang = true;
    const message = await chat("how is sol doing today");
    expect(source(message)).toBe("deterministic");
    expect(rawText(message)).toBe(`${LIVE_FACTS} ${DISCLAIMER}`);
    expect(cgCalls.chart).toBe(1);
  });

  test("walk 3, \"why is sol moving today\": facts, the why sentence, headlines on their own lines, the disclaimer", async () => {
    liveCoinGecko();
    news = [
      { title: "Solana ETF decision delayed", source_name: "CoinDesk", posted_at: new Date(Date.now() - 3 * HOUR).toISOString(), related_coin_ids: ["solana"], type: "news", url: "https://example.com/a" },
      { title: "Validators ship 2 client updates", source_name: "The Block", posted_at: new Date(Date.now() - 26 * HOUR).toISOString(), related_coin_ids: ["solana"] },
    ];
    // A model that would answer with the news tool (production, 2026-12-08) is never asked.
    steps = [toolStep("", "getAlphaNews", { topic: "why is sol moving", symbol: "SOL" })];
    const message = await chat("why is sol moving today");
    news = [];
    expect(modelCalls).toBe(0);
    expect(source(message)).toBe("deterministic");
    const text = rawText(message);
    expect(text).toBe(
      [
        LIVE_FACTS,
        "Why it moved is not in this data: the app shows prices, not causes.",
        "Recent CoinGecko headlines for this coin (context, not the cause):\n" +
          "“Solana ETF decision delayed” · CoinDesk · 3h ago\n" +
          "“Validators ship 2 client updates” · The Block · 26h ago",
        DISCLAIMER,
      ].join("\n\n"),
    );
    expect(text.replace(/“[^”]*”/g, "")).not.toMatch(/\b(because|due to|driven by|caused by|amid|after|following)\b/i);
    expect(text.endsWith(DISCLAIMER)).toBe(true);

    // At most four sentences of prose; the rest is headline lines and the app-computed line.
    const [facts, why, headlines, disclaimer] = text.split("\n\n");
    expect(`${facts} ${why}`.split(/(?<=[.!?])\s+(?=\p{Lu})/u).length).toBeLessThanOrEqual(4);
    expect(headlines.split("\n")).toHaveLength(3);
    expect(disclaimer).toBe(DISCLAIMER);

    // Every number in the prose is one of the read's figures, each computed from the card's props.
    const read = chartMarketRead(chartProps(message), { why: true });
    const allowed = new Set([...read.figures.map((f) => f.text.replace(/[$,%]/g, "")), String(Number.parseInt(chartProps(message).timeframe, 10))]);
    const numbers = `${facts} ${why} ${disclaimer}`.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
    expect(numbers.length).toBeGreaterThan(4);
    for (const n of numbers) expect(allowed.has(n.replace(/,/g, ""))).toBe(true);

    // The page keeps the line breaks and carries the attribution and the disclaimer.
    const html = render(message);
    expect(html).toContain("whitespace-pre-wrap");
    expect(html).toContain(escapeHtml(text));
    expect(html).toContain("Data by CoinGecko API");
    expect(html).toContain(APP_COMPUTED_DISCLAIMER);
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
    expect(first).toContain("\n“Solana ETF decision delayed” · CoinDesk · just now\n");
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
