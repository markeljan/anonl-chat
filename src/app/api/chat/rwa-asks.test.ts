/**
 * Run 95, through the real route: an RWA question that names a tracked asset is answered in words
 * before its card, and what an RWA is, the conviction score, the NYSE calendar, the app's cost, the
 * scout and the Buy/Watch/Avoid tags are answered by the server with no model call. The look-alikes
 * keep their earlier route.
 */
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { isStepCount, readUIMessageStream, ToolLoopAgent, type UIMessage, type UIMessageChunk } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import type { RwaBreakdownCardProps } from "@/contracts/cards";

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
const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");
const { buildFirstAskReply, buildRwaFirstReply, buildAppCostReply } = await import("@/lib/ai/rwa-asks");
const { buildLabelAskReply } = await import("@/lib/ai/glossary-asks");
const { rwaBreakdownSummary } = await import("@/lib/ai/rwa-card");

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

let ip = 0;
async function chat(text: string, history: Turn[] = [], room = "lobby"): Promise<UIMessage> {
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.95.0.${++ip}` },
    body: JSON.stringify({ messages: [...history, user(text)], room }),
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
const evidence = (m: UIMessage) =>
  m.parts.flatMap((p) => (p.type === "data-card-evidence" ? [(p as { data: { cardType: string; props: RwaBreakdownCardProps } }).data] : []));

describe("an RWA question that names a tracked asset: the answer, then that asset's card", () => {
  test.each([
    ["is CRCL the real stock", "real", "circle-internet-group", "No: "],
    ["is tokenized tesla backed 1:1", "backed", "tesla", "I can't say either way: the app holds no backing or reserve data for "],
    ["who issues tokenized nvidia", "issuers", "nvidia", "Saved sample, not live data. "],
    ["is gold on solana", "on_solana", "gold", "Yes: "],
    ["what is the nyse session split", "nyse_split", "circle-internet-group", "Saved sample, not live data. The NYSE session split on the CRCL card"],
  ] as const)("'%s': the %s reply from the card's own snapshot, no model call", async (ask, kind, assetId, start) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    const cards = evidence(reply);
    expect(cards.map((card) => card.cardType)).toEqual(["RwaBreakdownCard"]);
    const props = cards[0].props;
    expect(props.assetId).toBe(assetId);
    // Every figure in the words is the card's own: the reply is rebuilt from the props the server sent.
    expect(text(reply)).toBe(buildRwaFirstReply(kind, props));
    expect(text(reply)).toStartWith(start);
    expect(text(reply)).not.toBe(rwaBreakdownSummary(props));
    expect(text(reply)).not.toContain("Loaded tokenized RWA telemetry");
    expect(text(reply)).toContain("CoinGecko API");
  });

  test("'who issues tokenized nvidia' names the issuers and how many are on Solana", async () => {
    const reply = await chat("who issues tokenized nvidia");
    const props = evidence(reply)[0].props;
    const said = text(reply);
    expect(props.topIssuers.length).toBeGreaterThan(0);
    for (const issuer of props.topIssuers) expect(said).toContain(`${issuer.issuer} (${issuer.symbol})`);
    expect(said).toContain(`${props.solanaIssuerCount} with a Solana mint`);
  });

  test("'is gold on solana' gives the snapshot's Solana issuer count", async () => {
    const reply = await chat("is gold on solana");
    const props = evidence(reply)[0].props;
    expect(text(reply)).toContain(`${props.solanaIssuerCount} of the ${props.issuerCount} issuer tokens CoinGecko lists for ${props.name} (${props.symbol})`);
    expect(text(reply).startsWith("Yes:")).toBe(props.solanaIssuerCount > 0);
  });

  test("'/rwa NVDA' and a bare 'tesla' keep the card's usual line", async () => {
    for (const ask of ["/rwa NVDA", "tesla"]) {
      const reply = await chat(ask);
      expect(text(reply)).toBe(rwaBreakdownSummary(evidence(reply)[0].props));
    }
    expect(modelCalls).toBe(0);
  });
});

describe("questions answered in words alone", () => {
  test.each([
    ["what is an rwa", "rwa_what"],
    ["what are tokenized stocks", "rwa_what"],
    ["what rwa tokens are on solana", "rwa_on_solana"],
    ["what is the scout", "scout_what"],
    ["what does avoid mean", "tag_meaning"],
    ["what does watch mean", "tag_meaning"],
    ["how much does it cost", "app_cost"],
  ] as const)("'%s': the %s reply, no card, no model call, nothing fetched", async (ask, topic) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(upstreamCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    expect(text(reply)).toBe(buildFirstAskReply(topic, 0));
    expect(evidence(reply)).toEqual([]);
    expect(text(reply)).not.toContain("Sorry, I didn't understand");
  });

  test("'how much does it cost' names the Verified Board price and never opens with 'Yes'", async () => {
    const said = text(await chat("how much does it cost"));
    expect(said).toBe(buildAppCostReply());
    expect(said).toContain("the Verified Board ($0.01 for 24 hours)");
    expect(said).not.toStartWith("Yes");
  });

  test("'is the stock market open' is answered from the app's NYSE calendar at the time of the ask", async () => {
    const before = Date.now();
    const reply = await chat("is the stock market open");
    const after = Date.now();
    expect(modelCalls).toBe(0);
    expect(upstreamCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    expect(evidence(reply)).toEqual([]);
    // The minute can turn between the two clock reads.
    expect([buildFirstAskReply("market_open", before), buildFirstAskReply("market_open", after)]).toContain(text(reply));
    expect(text(reply)).toMatch(/^(?:Yes|No): by the app's NYSE calendar the regular session is (?:open|closed) now \(\d{2}:\d{2} ET on /);
    expect(text(reply)).toContain("App-computed — not a CoinGecko field.");
  });

  test.each([
    ["what is conviction score", "conviction"],
    ["what is the conviction score", "conviction"],
    ["how is conviction calculated", "conviction"],
    ["what does conviction mean", "conviction"],
    ["what is sentiment score", "sentiment"],
  ] as const)("'%s': the %s definition, no news card, no model call", async (ask, term) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    expect(text(reply)).toBe(buildLabelAskReply(term));
    expect(evidence(reply)).toEqual([]);
    expect(text(reply)).toContain("App-computed — not a CoinGecko field.");
    expect(text(reply)).not.toContain("Surfaced the latest alpha signal");
    expect(text(reply)).not.toContain("since publication");
  });
});

describe("look-alikes keep their route", () => {
  test("'is CRCL a good buy' and 'what is the price of gold' are not definitions", async () => {
    for (const ask of ["is CRCL a good buy", "what is the price of gold"]) {
      const said = text(await chat(ask));
      expect(said).not.toStartWith("No: ");
      expect(said).not.toStartWith("RWA stands for");
    }
  });

  test("'conviction' alone is still the alpha card", async () => {
    const reply = await chat("conviction");
    expect(evidence(reply).map((card) => card.cardType)).toEqual(["NewsTweetCard"]);
    expect(text(reply)).not.toBe(buildLabelAskReply("conviction"));
  });

  test("'who is the scout' and 'what does buy mean' still reach the model", async () => {
    expect(text(await chat("who is the scout"))).toBe(MODEL_TEXT);
    expect(text(await chat("what does buy mean"))).toBe(MODEL_TEXT);
    expect(modelCalls).toBe(2);
  });
});
