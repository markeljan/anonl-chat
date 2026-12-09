/**
 * What a model reply looks like on the page, and which free text never reaches the model. The real
 * chat route runs a real `ToolLoopAgent` on the AI SDK's mock language model (as gateway-text.test.ts
 * does); the stream is read back and rendered with the real `MessagePartRenderer`.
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
/** Small deltas, so a `**` or a `$…$` pair can be split across chunks. */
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
const { buildFollowupReply } = await import("@/lib/ai/free-text-rules");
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
type HistoryTurn = { role: "user" | "assistant"; parts: Array<{ type: "text"; text: string }> };
async function chat(text: string, history: HistoryTurn[] = []): Promise<UIMessage> {
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.79.0.${++ip}` },
    body: JSON.stringify({ messages: [...history, { role: "user", parts: [{ type: "text", text }] }] }),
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
const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
/** The prose paragraph the page shows, as text. */
const shownProse = (html: string) =>
  (/<p class="whitespace-pre-wrap[^"]*">([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "")
    .replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";

describe("a model reply reads as plain prose on the page", () => {
  test("the bonding-curve reply seen on anonl.fun: no asterisks, hashes, backticks or LaTeX dollars", async () => {
    modelText = [
      "A **bonding curve** is a deterministic smart-contract pricing formula ($P = f(S)$) that sets a token's price from its circulating supply.",
      "",
      "### How it works",
      "* **Buy:** new tokens are minted and the price moves up the curve.",
      "* **Sell:** tokens are burned and the price moves back down.",
      "",
      "Run `/launch` for a `$ANONL`-paired preview.",
    ].join("\n");
    const message = await chat("what is a bonding curve?");
    expect(modelCalls).toBe(1);
    expect(source(message)).toBe("gateway");
    // The stream still holds what the model wrote; the page shows it without the markup.
    expect(rawText(message)).toBe(modelText);
    const html = render(message);
    expect(shownProse(html)).toBe(
      [
        "A bonding curve is a deterministic smart-contract pricing formula (P = f(S)) that sets a token's price from its circulating supply.",
        "",
        "How it works",
        "- Buy: new tokens are minted and the price moves up the curve.",
        "- Sell: tokens are burned and the price moves back down.",
        "",
        "Run /launch for a $ANONL-paired preview.",
      ].join("\n"),
    );
    // Markup alone is not a removed figure: no "[figure removed]" and no note.
    expect(html).not.toContain("[figure removed]");
    expect(html).not.toContain(GATEWAY_PROSE_NOTE);
  });

  test("the grounding guard still removes every figure and live claim inside the markup", async () => {
    modelText = "**CRCL** is trading live at **$142.50**, up `12.4%` today. Mint `" + WIF + "` pairs with $WIF and $ANONL.";
    const message = await chat("how does CRCL trade off-hours?");
    expect(source(message)).toBe("gateway");
    const html = render(message);
    for (const claim of ["$142.50", "142.50", "12.4%", "trading live", "**", "`"]) expect(html).not.toContain(claim);
    expect(shownProse(html)).toBe(
      `CRCL is trading [unverified] at [figure removed], up [figure removed] today. Mint ${WIF} pairs with $WIF and $ANONL.`,
    );
    expect(html).toContain(GATEWAY_PROSE_NOTE);
  });

  test("plain model prose renders as written", async () => {
    modelText = "A liquidity pool holds two tokens that traders swap against.\n- More depth, less slippage.\n- Try /scan pools.";
    const html = render(await chat("what is a liquidity pool?"));
    expect(html).toContain(escapeHtml(modelText));
  });
});

describe("server-written replies are shown byte for byte", () => {
  test.each([
    ["explain how the six red flags work", "(is_honeypot)"],
    ["what are the fees?", "$ANONL"],
    ["/token", "base58"],
    ["/help", "/token <mint>"],
    ["/chart SOL 7d", ""],
    ["/rwa CRCL", ""],
  ])("%s: the page shows the server's text exactly, with gateway credentials on or off", async (ask, mustContain) => {
    const texts: string[] = [];
    for (const on of [true, false]) {
      gatewayOn = on;
      const message = await chat(ask);
      expect(source(message)).toBe("deterministic");
      const text = rawText(message);
      expect(text.length).toBeGreaterThan(0);
      expect(text).toContain(mustContain);
      expect(render(message)).toContain(escapeHtml(text));
      texts.push(text);
    }
    expect(modelCalls).toBe(0);
    expect(texts[0]).toBe(texts[1]);
  });

  test("markup-like characters in a server reply are left alone", async () => {
    gatewayOn = false;
    const message = await chat("explain how the six red flags work");
    const text = rawText(message);
    // Underscored CoinGecko field names and "$" amounts: exactly what the sanitizer must never see.
    expect(text).toContain("checks=good_gt_score");
    expect(text).toMatch(/\$\d/);
    expect(shownProse(render(message))).toBe(text);
  });
});

const EARLIER_TURNS: HistoryTurn[] = [
  { role: "user", parts: [{ type: "text", text: "what is a liquidity pool?" }] },
  { role: "assistant", parts: [{ type: "text", text: "A pool of two tokens that traders swap against." }] },
];

describe("free text with a specific server reply never waits for the model", () => {
  test.each([
    "explain how the six red flags work",
    "what can you do",
    "where does your data come from?",
    "is this financial advice?",
    "what are the fees?",
    "how do I connect an agent over MCP?",
    "hello there",
    "thanks!",
    "buy some stuff",
    "and the second one?",
    "how do I connect my wallet",
    "how do agents join the board?",
  ])("%s: the deterministic reply, no model call, the same text as without credentials", async (ask) => {
    modelText = "The model should never be asked this.";
    const keyed = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(source(keyed)).toBe("deterministic");
    expect(rawText(keyed)).not.toBe(realAgent.UNKNOWN_INTENT_REPLY);
    gatewayOn = false;
    expect(rawText(await chat(ask))).toBe(rawText(keyed));
  });

  test.each([
    ["what is a liquidity pool?", realAgent.UNKNOWN_INTENT_REPLY, []],
    ["how is everyone doing", realAgent.UNKNOWN_INTENT_REPLY, []],
    ["ok cool", realAgent.UNKNOWN_INTENT_REPLY, []],
    // A follow-up after earlier replies. As a first message, or about a scan row with no scan in
    // the chat, it is answered at once instead (follow-ups.test.ts).
    ["inspect that", buildFollowupReply(), EARLIER_TURNS],
  ] as Array<[string, string, HistoryTurn[]]>)("%s: only the generic reply exists, so the model is asked", async (ask, generic, history) => {
    modelText = "A short plain answer from the model.";
    const message = await chat(ask, history);
    expect(modelCalls).toBe(1);
    expect(source(message)).toBe("gateway");
    expect(rawText(message)).toBe(modelText);
    gatewayOn = false;
    expect(rawText(await chat(ask, history))).toBe(generic);
  });
});

describe("the system prompt asks for plain text", () => {
  test("no Markdown, no LaTeX, short sentences or a dash list", () => {
    const instructions = realAgent.buildAnOnLInstructions({});
    expect(instructions).toContain(realAgent.PLAIN_TEXT_RULE);
    for (const phrase of ["plain text only", "No Markdown", "no LaTeX", "2 to 4 short sentences", "'- '"]) {
      expect(realAgent.PLAIN_TEXT_RULE).toContain(phrase);
    }
  });
});
