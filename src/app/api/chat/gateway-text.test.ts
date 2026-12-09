/**
 * Gateway-path free text, proven without AI Gateway credentials: the real chat route runs a real
 * `ToolLoopAgent` whose model is the AI SDK's mock language model. The model writes invented
 * prices, percentages and "live" claims in prose outside the spec fence and in CardStack headings.
 * The stream is read back with `readUIMessageStream` and rendered with the real `MessagePartRenderer`.
 */
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { isStepCount, readUIMessageStream, ToolLoopAgent, type UIMessage, type UIMessageChunk } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";

mock.module("server-only", () => ({}));

type ModelChunk = Record<string, unknown>;
let modelText = "";
let gatewayOn = true;
let modelCalls = 0;

const finish: ModelChunk = {
  type: "finish",
  finishReason: { unified: "stop", raw: "stop" },
  usage: {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  },
};
/** The model's text arrives in small deltas, so a figure can be split across chunks. */
const textChunks = (text: string): ModelChunk[] => [
  { type: "stream-start", warnings: [] },
  { type: "text-start", id: "t1" },
  ...(text.match(/[\s\S]{1,5}/g) ?? []).map((delta) => ({ type: "text-delta", id: "t1", delta })),
  { type: "text-end", id: "t1" },
  finish,
];

const realAgent = await import("@/lib/ai/agent");
const { createAnOnLTools } = await import("@/lib/ai/tools");
mock.module("@/lib/ai/agent", () => ({
  ...realAgent,
  hasGatewayCredentials: () => gatewayOn,
  createAnOnLAgent: (context: Parameters<typeof createAnOnLTools>[0]) => {
    const model = new MockLanguageModelV4({
      doStream: async () => {
        modelCalls++;
        return { stream: simulateReadableStream({ chunks: textChunks(modelText), initialDelayInMs: null, chunkDelayInMs: null }) };
      },
    } as never);
    return new ToolLoopAgent({ model, tools: createAnOnLTools(context), stopWhen: isStepCount(5) });
  },
}));

const { POST } = await import("./route");
// Off Vercel every caller shares the "direct" rate-limit bucket (the forwarding header is ignored),
// so without a reset this file's sends count against the chat limit of the other route tests.
const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit");
beforeEach(() => resetRateLimitsForTests());
afterEach(() => resetRateLimitsForTests());
afterAll(() => resetRateLimitsForTests());
const { MessagePartRenderer } = await import("@/components/cards/CardRenderer");
const { GATEWAY_PROSE_NOTE } = await import("@/lib/ai/ground-gateway-text");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");

const savedFetch = globalThis.fetch;
const savedKey = process.env.COINGECKO_API_KEY;
afterAll(() => mock.module("@/lib/ai/agent", () => realAgent));
beforeEach(() => {
  getCoinGeckoCache().invalidate();
  delete process.env.COINGECKO_API_KEY;
  globalThis.fetch = (async () => { throw new Error("offline test"); }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = savedFetch;
  if (savedKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = savedKey;
  modelText = "";
  gatewayOn = true;
  modelCalls = 0;
});

let ip = 0;
async function chat(text: string): Promise<UIMessage> {
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.78.0.${++ip}` },
    body: JSON.stringify({ messages: [{ role: "user", parts: [{ type: "text", text }] }] }),
  }));
  expect(res.status).toBe(200);
  const chunks = (await res.text())
    .split("\n")
    .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice(6)) as UIMessageChunk);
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

/** Free-text asks that reach the model and are not market intents, so their prose is shown. */
const NON_MARKET_ASKS: Array<[string, string]> = [
  ["what does the alpha sentiment score mean", "alpha"],
  ["how does circle trade off-hours", "rwa"],
  ["what is a liquidity pool?", "unknown"],
];

describe("gateway prose outside the spec fence carries no invented figure or live claim", () => {
  test.each(NON_MARKET_ASKS)("%s (%s): invented price, percent, multiple and live claim are removed", async (ask) => {
    modelText = "CRCL is trading live at $142.50, up 12.4% today. Real-time flow says it will 10x.";
    const message = await chat(ask);
    expect(modelCalls).toBeGreaterThan(0);
    expect(source(message)).toBe("gateway");
    // The model did write them (the stream is unchanged)…
    expect(rawText(message)).toContain("$142.50");
    // …but none reaches the screen.
    const html = render(message);
    for (const claim of ["$142.50", "142.50", "12.4%", "10x", "trading live", "Real-time"]) expect(html).not.toContain(claim);
    expect(html).toContain("[figure removed]");
    expect(html).toContain("[unverified]");
    expect(html).toContain(GATEWAY_PROSE_NOTE);
  });

  test("a figure split across stream chunks is still removed", async () => {
    modelText = "SOL 1,234,567.89 USDC";
    const html = render(await chat("how does CRCL trade off-hours?"));
    expect(html).not.toContain("1,234,567.89");
    expect(html).not.toContain("567");
  });

  test.each([
    ["€87.20 per share", "87.20"],
    ["a 250 bps move", "250 bps"],
    ["market cap $3.1B", "3.1B"],
    ["holders got 999 USDC", "999 USDC"],
  ])("%p is neutralised", async (prose, figure) => {
    modelText = `Circle update: ${prose}.`;
    const html = render(await chat("how does CRCL trade off-hours?"));
    expect(html).not.toContain(figure);
    expect(html).toContain("[figure removed]");
  });

  test("prose with no figure renders unchanged and without the note", async () => {
    modelText = "Circle tokenized shares trade on Solana. Try /rwa circle-internet-group or /chart SOL 7d.";
    const html = render(await chat("how does CRCL trade off-hours?"));
    expect(html).toContain(modelText);
    expect(html).not.toContain(GATEWAY_PROSE_NOTE);
  });

  test("market asks (chart, swap) still drop model prose entirely", async () => {
    modelText = "SOL is $999.99 live.";
    // A chart or swap ask never reaches the model (isServerAnsweredFreeText); a two-card ask does.
    for (const [ask, from] of [["show me the SOL chart", "deterministic"], ["swap 1 SOL to USDC", "deterministic"], ["swap 1 SOL to USDC and show the news", "gateway"]]) {
      const message = await chat(ask);
      expect(source(message)).toBe(from);
      expect(rawText(message)).not.toContain("$999.99");
      expect(render(message)).not.toContain("999.99");
    }
  });

  test("the deterministic path keeps its own server prose exactly as written", async () => {
    gatewayOn = false;
    const message = await chat("/chart SOL 7d");
    expect(source(message)).toBe("deterministic");
    const html = render(message);
    expect(html).not.toContain("[figure removed]");
    expect(html).not.toContain(GATEWAY_PROSE_NOTE);
    // Whatever figures the server wrote are on screen as written.
    const text = rawText(message);
    expect(text.length).toBeGreaterThan(0);
    expect(html).toContain(text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;"));
  });
});

describe("gateway CardStack headings carry no invented figure", () => {
  const stackSpec = (title: string, subtitle: string, label?: string) =>
    [
      "Here you go.",
      "```spec",
      JSON.stringify({ op: "add", path: "/root", value: "s" }),
      JSON.stringify({ op: "add", path: "/elements/s", value: {
        type: "CardStack",
        props: { title, subtitle, gap: "md", ...(label ? { inspectAction: { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", label } } : {}) },
        children: ["x"],
      } }),
      JSON.stringify({ op: "add", path: "/elements/x", value: { type: "SpotPrice $999.99", props: { usd: 999.99 }, children: [] } }),
      "```",
    ].join("\n");

  test("a heading with an invented price and a live claim is dropped; an unknown element prints nothing", async () => {
    modelText = stackSpec("CRCL $142.50 · +12%", "Live NYSE feed", "Inspect USDC at $1.00");
    const message = await chat("how does CRCL trade off-hours?");
    expect(source(message)).toBe("gateway");
    const html = render(message);
    for (const claim of ["$142.50", "+12%", "Live NYSE feed", "$1.00", "999.99", "SpotPrice"]) expect(html).not.toContain(claim);
  });

  test("a heading with no figure is kept", async () => {
    modelText = stackSpec("Circle desk notes", "Tokenized shares on Solana");
    const html = render(await chat("how does CRCL trade off-hours?"));
    expect(html).toContain("Circle desk notes");
    expect(html).toContain("Tokenized shares on Solana");
  });
});
