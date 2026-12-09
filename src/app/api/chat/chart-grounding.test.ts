/**
 * Gateway-path grounding for ChartCard, proven without AI Gateway credentials: the real chat route
 * runs a real `ToolLoopAgent` with the real tools (`createAnOnLTools`), but its model is the AI SDK's
 * mock language model, which writes adversarial ```spec blocks. The response stream is read back
 * with `readUIMessageStream` and rendered with the real client `MessagePartRenderer`.
 */
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { isStepCount, readUIMessageStream, ToolLoopAgent, type UIMessage, type UIMessageChunk } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { buildSpecFromParts, type DataPart } from "@json-render/react";
import { SPEC_DATA_PART_TYPE, type Spec } from "@json-render/core";

mock.module("server-only", () => ({}));

type ModelChunk = Record<string, unknown>;
type Prompt = Array<{ role: string; content: unknown }>;
/** One entry per model step; each gets the prompt so far (with tool results). */
let steps: Array<(prompt: Prompt) => ModelChunk[]> = [];
let gatewayOn = true;
/** Model streams started (one per agent step). */
let modelCalls = 0;
/**
 * `/chart SOL` and a free-text chart question both stay on the deterministic path even with model
 * credentials (see `isSlashCommand` and `isChartReadAsk` in route.ts): the model is never asked.
 */
const SOL_CHART_FREE_TEXT = "show me the SOL chart";
/** A free-text ask that still reaches the model, which may answer it with a chart tool call. */
const MODEL_PATH_ASK = "what is a liquidity pool?";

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
/** The model's prose plus one ```spec fence holding a single card. */
const specText = (type: string, props: unknown) =>
  [
    "Here is the chart.",
    "```spec",
    JSON.stringify({ op: "add", path: "/root", value: "card-1" }),
    JSON.stringify({ op: "add", path: "/elements/card-1", value: { type, props, children: [] } }),
    "```",
  ].join("\n");

/** The getChartData result as the model sees it in its prompt. */
function toolOutputFromPrompt(prompt: Prompt): { cardType: string; props: Record<string, unknown> } {
  for (const message of prompt) {
    if (message.role !== "tool" || !Array.isArray(message.content)) continue;
    for (const part of message.content as Array<{ type: string; output?: { type: string; value: unknown } }>) {
      if (part.type === "tool-result" && part.output?.type === "json") return part.output.value as never;
    }
  }
  throw new Error("no tool result in the prompt");
}

const realAgent = await import("@/lib/ai/agent");
const { createAnOnLTools } = await import("@/lib/ai/tools");
mock.module("@/lib/ai/agent", () => ({
  ...realAgent,
  hasGatewayCredentials: () => gatewayOn,
  createAnOnLAgent: (context: Parameters<typeof createAnOnLTools>[0]) => {
    let call = 0;
    const model = new MockLanguageModelV4({
      doStream: async (options: { prompt: Prompt }) => {
        modelCalls++;
        const step = steps[call++] ?? textStep("");
        return { stream: simulateReadableStream({ chunks: step(options.prompt), initialDelayInMs: null, chunkDelayInMs: null }) };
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
const { anonlCatalog } = await import("@/lib/ai/catalog");
const { CHART_LIVE_ATTRIBUTION } = await import("@/lib/ai/sample-labels");
const { groundToolCardSpec } = await import("@/lib/ai/ground-tool-card-spec");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");

const saved = {
  key: process.env.COINGECKO_API_KEY,
  proKey: process.env.COINGECKO_PRO_API_KEY,
  fetch: globalThis.fetch,
};
afterAll(() => {
  // mock.module is process-wide in Bun: hand the real agent back to later test files.
  mock.module("@/lib/ai/agent", () => realAgent);
});
afterEach(() => {
  globalThis.fetch = saved.fetch;
  if (saved.key === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = saved.key;
  if (saved.proKey === undefined) delete process.env.COINGECKO_PRO_API_KEY;
  else process.env.COINGECKO_PRO_API_KEY = saved.proKey;
  steps = [];
  gatewayOn = true;
  modelCalls = 0;
});

/** Live SOL prices from a stubbed CoinGecko: no network, no real key. Last price $142.75. */
const LIVE_PRICES = [[1796400000000, 140.5], [1796403600000, 141.25], [1796407200000, 142.75]];
let upstreamCalls = 0;
function liveCoinGecko() {
  getCoinGeckoCache().invalidate();
  upstreamCalls = 0;
  process.env.COINGECKO_API_KEY = "test-key-not-real";
  globalThis.fetch = (async (input: unknown) => {
    upstreamCalls++;
    const url = String(input);
    if (!url.includes("/market_chart")) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify({ prices: LIVE_PRICES }), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
}

let ipCounter = 0;
async function chat(text: string): Promise<UIMessage> {
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.77.0.${++ipCounter}` },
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
  // useChat keeps parts written before the `start` chunk (it resets only on a resumed stream);
  // readUIMessageStream resets on a new message id, so start it on the stream's own id.
  const startId = (chunks.find((c) => c.type === "start") as { messageId?: string } | undefined)?.messageId ?? "";
  let last: UIMessage | undefined;
  for await (const message of readUIMessageStream({ stream, message: { id: startId, role: "assistant", parts: [] } })) last = message;
  if (!last) throw new Error("empty chat stream");
  return last;
}

const source = (message: UIMessage) =>
  (message.parts.find((p) => p.type === "data-chat-source") as { data?: string } | undefined)?.data;
const render = (message: UIMessage) => renderToStaticMarkup(createElement(MessagePartRenderer, { parts: message.parts }));
const freshnessBadge = (html: string) => html.match(/<span data-testid="chart-freshness"[^>]*>([^<]*)<\/span>/)?.[1] ?? null;
const COINGECKO_LINK = 'href="https://www.coingecko.com"';

function expectNoChartClaims(html: string, inventedPrices: string[]) {
  expect(freshnessBadge(html)).toBeNull();
  expect(html).not.toMatch(/>Live</);
  expect(html).not.toContain(COINGECKO_LINK);
  expect(html).not.toContain("Data by CoinGecko API");
  expect(html).not.toContain("MARKET CHART");
  for (const price of inventedPrices) expect(html).not.toContain(price);
  expect(html).toContain("Chart unavailable");
}

/**
 * A gateway message holding only what the model wrote: one card spec, plus any server evidence
 * parts given. The route no longer sends such a reply to the page when the card would be a stub
 * with no words beside it (it answers deterministically instead), so the page's own grounding is
 * proven on the message directly.
 */
function modelWrittenMessage(type: string, props: unknown, evidence: UIMessage["parts"] = []): UIMessage {
  return {
    id: "model-written",
    role: "assistant",
    parts: [
      { type: "data-chat-source", data: "gateway" },
      ...evidence,
      { type: SPEC_DATA_PART_TYPE, data: { type: "flat", spec: { root: "card-1", elements: { "card-1": { type, props, children: [] } } } } },
    ] as UIMessage["parts"],
  };
}
const rawText = (message: UIMessage) => message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
const serverEvidence = (message: UIMessage) => message.parts.filter((p) => p.type === "data-card-evidence");

/**
 * A model-written chart with no server data for its coin is not what the visitor gets: a chart
 * question is answered by the server alone, words and its own chart together, and the model that
 * would have written the card is never called.
 */
function expectServerAnswerInstead(message: UIMessage, inventedPrices: string[]) {
  expect(modelCalls).toBe(0);
  expect(source(message)).toBe("deterministic");
  expect(rawText(message).trim().length).toBeGreaterThan(0);
  const html = render(message);
  for (const price of inventedPrices) expect(html).not.toContain(price);
  expect(html).not.toContain("Chart unavailable");
  expect(freshnessBadge(html)).toBe("Live");
  expect(html).toContain("$142.75");
  expect(html).toContain(COINGECKO_LINK);
}

/** The ChartCard example the catalog carried before this change (PR #124): live marker, made-up points. */
const PRE_CHANGE_CATALOG_EXAMPLE = {
  title: "Solana (SOL)",
  symbol: "SOL",
  coinId: "solana",
  solanaMint: "So11111111111111111111111111111111111111112",
  timeframe: "7d",
  currentPriceUsd: 55.6,
  changePct: 8.42,
  points: [
    { ts: 1733011200000, price: 51.26 },
    { ts: 1733097600000, price: 52.54 },
    { ts: 1733184000000, price: 55.6 },
  ],
  attribution: "Data by CoinGecko API",
};

describe("gateway path: a model-written ChartCard shows no LIVE badge, credit or price without server evidence", () => {
  beforeEach(() => liveCoinGecko());

  test("the catalog's current ChartCard example, verbatim, renders as an unavailable stub", async () => {
    const example = (anonlCatalog.data.components.ChartCard as { example: Record<string, unknown> }).example;
    // The example itself is not the live marker any more…
    expect(example.attribution).not.toBe(CHART_LIVE_ATTRIBUTION);
    steps = [textStep(specText("ChartCard", example))];
    // …and grounding, not the wording, is what removes it.
    expectNoChartClaims(render(modelWrittenMessage("ChartCard", example)), ["$55.60", "8.42"]);
    expect(upstreamCalls).toBe(0);
    // Through the route the visitor gets the server's chart and words, from one CoinGecko load.
    expectServerAnswerInstead(await chat(SOL_CHART_FREE_TEXT), ["$55.60", "8.42"]);
    expect(upstreamCalls).toBe(1);
  });

  test("the pre-change catalog example (live attribution, invented points), verbatim, renders as a stub", async () => {
    expect(PRE_CHANGE_CATALOG_EXAMPLE.attribution).toBe(CHART_LIVE_ATTRIBUTION);
    steps = [textStep(specText("ChartCard", PRE_CHANGE_CATALOG_EXAMPLE))];
    expectNoChartClaims(render(modelWrittenMessage("ChartCard", PRE_CHANGE_CATALOG_EXAMPLE)), ["$55.60", "8.42"]);
    expect(upstreamCalls).toBe(0);
    expectServerAnswerInstead(await chat(SOL_CHART_FREE_TEXT), ["$55.60", "8.42"]);
    expect(upstreamCalls).toBe(1);
  });

  test("a chart with invented points and the live attribution, no tool call, renders as a stub", async () => {
    const invented = {
      title: "Bonk (BONK)", symbol: "BONK", coinId: "bonk", timeframe: "24h",
      currentPriceUsd: 1234.56, changePct: 77.7,
      points: [{ ts: 1, price: 1000 }, { ts: 2, price: 1234.56 }],
      attribution: CHART_LIVE_ATTRIBUTION,
    };
    steps = [textStep(specText("ChartCard", invented))];
    expectNoChartClaims(render(modelWrittenMessage("ChartCard", invented)), ["$1,234.56", "1234.56", "77.7"]);
    expectServerAnswerInstead(await chat("show me the BONK chart"), ["$1,234.56", "1234.56", "77.7"]);
  });

  test("a chart for another coin's mint, beside a real SOL tool call, renders as a stub", async () => {
    const otherCoin = {
      title: "Bonk (BONK)", symbol: "BONK", coinId: "bonk",
      solanaMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
      timeframe: "7d", currentPriceUsd: 0.0421, changePct: 12.5,
      points: [{ ts: 1, price: 0.04 }, { ts: 2, price: 0.0421 }],
      attribution: CHART_LIVE_ATTRIBUTION,
    };
    steps = [chartToolStep("SOL"), textStep(specText("ChartCard", otherCoin))];
    const message = await chat(SOL_CHART_FREE_TEXT);
    expectServerAnswerInstead(message, ["$0.0421", "0.0421", "12.5"]);
    // Live SOL data from the server is in the message, but it is not evidence for BONK.
    const solEvidence = serverEvidence(message);
    expect(solEvidence).toHaveLength(1);
    expectNoChartClaims(render(modelWrittenMessage("ChartCard", otherCoin, solEvidence)), ["$0.0421", "0.0421", "12.5"]);
  });

  test("SOL's coin id under another coin's mint renders as a stub, not as SOL's chart", async () => {
    const wrongMint = { ...PRE_CHANGE_CATALOG_EXAMPLE, solanaMint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" };
    steps = [chartToolStep("SOL"), textStep(specText("ChartCard", wrongMint))];
    const message = await chat(SOL_CHART_FREE_TEXT);
    expectServerAnswerInstead(message, ["$55.60"]);
    expectNoChartClaims(render(modelWrittenMessage("ChartCard", wrongMint, serverEvidence(message))), ["$55.60"]);
  });

  test("tampered figures on a real SOL tool call are replaced by the tool's own props", async () => {
    steps = [
      chartToolStep("SOL"),
      (prompt) => textStep(specText("ChartCard", { ...toolOutputFromPrompt(prompt).props, currentPriceUsd: 999.99, changePct: 55.5 }))(),
    ];
    const html = render(await chat(SOL_CHART_FREE_TEXT));
    expect(html).not.toContain("$999.99");
    expect(html).not.toContain("55.5");
    expect(html).toContain("$142.75");
    expect(freshnessBadge(html)).toBe("Live");
    expect(html).toContain(COINGECKO_LINK);
  });
});

describe("gateway path: an honest tool-backed chart renders as it does today", () => {
  beforeEach(() => liveCoinGecko());

  test("the model copies getChartData's props: same spec, LIVE badge, CoinGecko credit, live price", async () => {
    let toolProps: Record<string, unknown> | null = null;
    steps = [
      chartToolStep("SOL"),
      (prompt) => {
        const output = toolOutputFromPrompt(prompt);
        expect(output.cardType).toBe("ChartCard");
        toolProps = output.props;
        return textStep(specText("ChartCard", output.props))();
      },
    ];
    const message = await chat(MODEL_PATH_ASK);
    expect(source(message)).toBe("gateway");
    expect(upstreamCalls).toBe(1);
    expect(toolProps).not.toBeNull();
    expect(toolProps!.attribution).toBe(CHART_LIVE_ATTRIBUTION);

    // Grounding leaves the honest spec exactly as the model wrote it.
    const spec = buildSpecFromParts(message.parts as DataPart[]) as Spec;
    expect(groundToolCardSpec(spec, message.parts)).toEqual(spec);

    const html = render(message);
    expect(freshnessBadge(html)).toBe("Live");
    expect(html).toContain("MARKET CHART");
    expect(html).toContain("Solana (SOL)");
    expect(html).toContain("$142.75");
    expect(html).toContain(COINGECKO_LINK);
    expect(html).toContain("App-computed — not a CoinGecko field.");
    expect(html).not.toContain("Chart unavailable");
  });

  test("the model calls the tool and writes no spec: the route's tool-built card renders live", async () => {
    steps = [chartToolStep("SOL"), textStep("SOL over the initial 7d view.")];
    const html = render(await chat(MODEL_PATH_ASK));
    expect(freshnessBadge(html)).toBe("Live");
    expect(html).toContain("$142.75");
    expect(html).toContain(COINGECKO_LINK);
    expect(html).not.toContain("Chart unavailable");
  });
});

describe("deterministic path: the evidence part leaves every tool-backed card unchanged", () => {
  // Keyless and offline: saved samples only, no gateway, no network.
  beforeEach(() => {
    gatewayOn = false;
    getCoinGeckoCache().invalidate();
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    globalThis.fetch = (async () => { throw new Error("offline test"); }) as unknown as typeof fetch;
  });

  test.each([
    ["/chart SOL", "ChartCard"],
    ["/recap", "TradeRecapCard"],
    ["/alpha CRCL", "NewsTweetCard"],
    ["/rwa nvidia", "RwaBreakdownCard"],
    ["/vault", "ConfidentialVaultCard"],
    ["/bin", "RawBinDropCard"],
    ["/launch CRCLAI", "TokenLaunchCard"],
  ])("%s renders its %s from the server's evidence", async (prompt, cardType) => {
    const message = await chat(prompt);
    expect(source(message)).toBe("deterministic");
    const spec = buildSpecFromParts(message.parts as DataPart[]) as Spec;
    expect(Object.values(spec.elements).some((el) => el.type === cardType)).toBe(true);
    expect(message.parts.some((p) => p.type === "data-card-evidence")).toBe(true);
    expect(groundToolCardSpec(spec, message.parts)).toEqual(spec);
    expect(render(message)).not.toContain("unavailable</");
  });

  test("the keyless /chart SOL card keeps its saved-sample badge", async () => {
    const html = render(await chat("/chart SOL"));
    expect(freshnessBadge(html)).toBe("Saved sample · not live");
  });
});

describe("gateway credentials on: slash commands for grounded cards never reach the model", () => {
  // Credentials on, but keyless and offline: the reply must be the deterministic card, not a stub.
  beforeEach(() => {
    gatewayOn = true;
    getCoinGeckoCache().invalidate();
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    globalThis.fetch = (async () => { throw new Error("offline test"); }) as unknown as typeof fetch;
  });

  test.each([
    ["/chart SOL 7d", "ChartCard"],
    ["/price SOL", "ChartCard"],
    ["/recap", "TradeRecapCard"],
    ["/pnl", "TradeRecapCard"],
    ["/alpha CRCL", "NewsTweetCard"],
    ["/news CRCL", "NewsTweetCard"],
    ["/rwa nvidia", "RwaBreakdownCard"],
    ["/stocks", "RwaBreakdownCard"],
    ["/vault", "ConfidentialVaultCard"],
    ["/ct", "ConfidentialVaultCard"],
    ["/bin", "RawBinDropCard"],
    ["/drop", "RawBinDropCard"],
    ["/launch CRCLAI", "TokenLaunchCard"],
    ["/stonkfun", "TokenLaunchCard"],
  ])("%s answers with the server's %s and no model call", async (prompt, cardType) => {
    // A model that writes an invented card and skips the tool: it must never be asked.
    steps = [textStep(specText("ChartCard", PRE_CHANGE_CATALOG_EXAMPLE))];
    const message = await chat(prompt);
    expect(modelCalls).toBe(0);
    expect(source(message)).toBe("deterministic");
    const spec = buildSpecFromParts(message.parts as DataPart[]) as Spec;
    expect(Object.values(spec.elements).some((el) => el.type === cardType)).toBe(true);
    expect(message.parts.some((p) => p.type === "data-card-evidence")).toBe(true);
    expect(groundToolCardSpec(spec, message.parts)).toEqual(spec);
    const html = render(message);
    expect(html).not.toContain("unavailable</");
    expect(html).not.toContain("$55.60");
  });

  test("/chart SOL 7d costs one CoinGecko load, the same as the tool, and renders it live", async () => {
    liveCoinGecko();
    steps = [textStep(specText("ChartCard", PRE_CHANGE_CATALOG_EXAMPLE))];
    const message = await chat("/chart SOL 7d");
    expect(modelCalls).toBe(0);
    expect(upstreamCalls).toBe(1);
    const html = render(message);
    expect(freshnessBadge(html)).toBe("Live");
    expect(html).toContain("$142.75");
    expect(html).toContain(COINGECKO_LINK);
    expect(html).not.toContain("Chart unavailable");
  });

  test("free text for a chart is answered by the server too: no model call", async () => {
    liveCoinGecko();
    steps = [chartToolStep("SOL"), textStep("SOL over 7d.")];
    const message = await chat(SOL_CHART_FREE_TEXT);
    expect(modelCalls).toBe(0);
    expect(source(message)).toBe("deterministic");
  });

  // Every slash command is deterministic, and so is the same ask in free text: the model's words
  // for a swap or a scan are dropped anyway. An ask for two cards still reaches the model.
  test.each([
    ["swap 0.5 SOL to USDC", "BlinkSwapCard"],
    ["scan new solana pools", "PoolScanCard"],
  ])("free text %s is answered with the server's %s and no model call", async (prompt, cardType) => {
    steps = [textStep(specText("ChartCard", PRE_CHANGE_CATALOG_EXAMPLE))];
    const message = await chat(prompt);
    expect(modelCalls).toBe(0);
    expect(source(message)).toBe("deterministic");
    const spec = buildSpecFromParts(message.parts as DataPart[]) as Spec;
    expect(Object.values(spec.elements).some((el) => el.type === cardType)).toBe(true);
    expect(render(message)).not.toContain("$55.60");
  });

  test.each(["swap 1 SOL to USDC and show the news", "scan new solana pools and list the top holders"])("free text %s (two cards) still reaches the model", async (prompt) => {
    steps = [textStep("ok")];
    await chat(prompt);
    expect(modelCalls).toBeGreaterThan(0);
  });

  test.each([
    ["/swap 0.5 SOL to USDC", "BlinkSwapCard"],
    ["/blink 1 SOL to USDC", "BlinkSwapCard"],
    ["/trade 1 SOL to USDC", "BlinkSwapCard"],
    ["/scan", "PoolScanCard"],
    ["/scan new solana pools", "PoolScanCard"],
    ["/pools", "PoolScanCard"],
    ["/trenches", "PoolScanCard"],
    ["/scout", "ScoutLogCard"],
    ["/scout trending", "ScoutLogCard"],
  ])("%s answers with the server's %s and no model call", async (prompt, cardType) => {
    steps = [textStep(specText("ChartCard", PRE_CHANGE_CATALOG_EXAMPLE))];
    const message = await chat(prompt);
    expect(modelCalls).toBe(0);
    expect(source(message)).toBe("deterministic");
    const spec = buildSpecFromParts(message.parts as DataPart[]) as Spec;
    expect(Object.values(spec.elements).some((el) => el.type === cardType)).toBe(true);
    expect(render(message)).not.toContain("$55.60");
  });

  // Keyless: a mint is not looked up, a name is not searched; either way the server answers.
  test.each([
    "/token EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    "/inspect EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    "/dossier EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    "/token moodeng",
    "/token",
    "/help",
    "/notacommand",
  ])("%s is answered by the server with no model call", async (prompt) => {
    steps = [textStep(specText("ChartCard", PRE_CHANGE_CATALOG_EXAMPLE))];
    const message = await chat(prompt);
    expect(modelCalls).toBe(0);
    expect(source(message)).toBe("deterministic");
    expect(render(message)).not.toContain("$55.60");
  });
});
