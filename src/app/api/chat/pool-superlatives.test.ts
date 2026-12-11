/**
 * Superlatives asked of the pool list, through the real chat route with model credentials on.
 * Seen on anonl.fun on 2026-12-11: "which pool is newest right now" reached the model, hit its 6 s
 * deadline and was answered "That took too long to answer just now". Each is now answered by the
 * server with the scan card and the row asked for, and no model call. Keyless, so the scan is the
 * saved sample and says so.
 */
import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { isStepCount, readUIMessageStream, ToolLoopAgent, type UIMessage, type UIMessageChunk } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";

mock.module("server-only", () => ({}));

let modelCalls = 0;
const modelChunks = [
  { type: "stream-start", warnings: [] },
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: "A short plain answer from the model." },
  { type: "text-end", id: "t1" },
  {
    type: "finish",
    finishReason: { unified: "stop", raw: "stop" },
    usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
  },
];

const realAgent = await import("@/lib/ai/agent");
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
const { buildMetaReply } = await import("@/lib/ai/free-text-rules");
const { poolScanSuperlativeReply, sortPoolScanRows } = await import("@/lib/ai/scan-ranking");
const { PoolScanCardPropsSchema, POOL_SCAN_COMPUTED_DISCLAIMER } = await import("@/lib/ai/pool-scan-card");

const savedFetch = globalThis.fetch;
const savedKey = process.env.COINGECKO_API_KEY;
afterAll(() => {
  mock.module("@/lib/ai/agent", () => realAgent);
  resetRateLimitsForTests();
});
beforeEach(() => {
  resetRateLimitsForTests();
  getCoinGeckoCache().invalidate();
  delete process.env.COINGECKO_API_KEY;
  globalThis.fetch = (async () => {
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
async function chat(text: string, history: Turn[] = []): Promise<UIMessage> {
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.86.0.${++ip}` },
    body: JSON.stringify({ messages: [...history, user(text)] }),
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
const scanCard = (m: UIMessage) => PoolScanCardPropsSchema.parse((m.parts.find((p) => p.type === "data-pool-scan") as { data?: unknown } | undefined)?.data);
const SAMPLE = "the saved sample scan on the card (a recorded scan, not live pools)";

describe("a superlative about the pool list is answered with the scan, at once", () => {
  test.each([
    ["which pool is newest right now", "newest", "Newest pool"],
    ["which pool is newest", "newest", "Newest pool"],
    ["what are the freshest pools", "newest", "Newest pool"],
    ["what's the youngest pool", "newest", "Newest pool"],
    ["what pools are new today", "newest", "Newest pool"],
    ["which token launched most recently", "newest", "Newest pool"],
    ["what is the newest pool", "newest", "Newest pool"],
    ["which pool has the most liquidity", "most_liquid", "Most liquidity"],
    ["which pool is the biggest", "most_liquid", "Most liquidity"],
    ["what is the most traded pool", "most_volume", "Highest 24h volume"],
  ] as const)("'%s': the scan card, and the rows by %s in words", async (ask, metric, lead) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    const card = scanCard(reply);
    expect(card.mode).toBe("new");
    expect(card.attribution).toContain("CoinGecko API");
    expect(card.computedDisclaimer).toBe(POOL_SCAN_COMPUTED_DISCLAIMER);
    // The words are built from the card's own rows: the first row named is the one the field puts first.
    const first = sortPoolScanRows(card.rows, metric)[0];
    expect(text(reply)).toStartWith(`${lead} in ${SAMPLE}: row ${first.position} ${first.row.pair}, `);
    expect(text(reply)).toBe(poolScanSuperlativeReply(card, metric));
    expect(text(reply)).toContain("is a CoinGecko field; the ordering is app-side sorting, not a rating.");
    expect(text(reply)).toContain("not investment advice");
    expect(text(reply)).not.toContain("took too long");
  });

  test("'what just launched' keeps its line on what the list is, then names the newest row", async () => {
    const reply = await chat("what just launched");
    expect(modelCalls).toBe(0);
    const card = scanCard(reply);
    expect(text(reply)).toBe(`These are the newest pools CoinGecko lists on Solana (the same list as /scan pools). The list is every new pool, not only memecoins. ${poolScanSuperlativeReply(card, "newest")}`);
  });

  test("a plain list ask and the slash command keep the scan's own line", async () => {
    for (const ask of ["any new pools", "/scan"]) {
      const reply = await chat(ask);
      expect(scanCard(reply).rows.length).toBeGreaterThan(0);
      expect(text(reply)).toStartWith("Live CoinGecko pool data is unavailable, so this is a saved sample of a recorded scan");
    }
  });

  test("after a scan, 'which pool is newest' orders the scan above and shows no second card", async () => {
    const first = await chat("/scan");
    const reply = await chat("which pool is newest", [user("/scan"), { role: "assistant", parts: first.parts as Turn["parts"] }]);
    expect(modelCalls).toBe(0);
    expect(text(reply)).toStartWith("Newest pool in the scan above (a saved sample, not live): row ");
    expect(reply.parts.some((p) => p.type === "data-pool-scan")).toBe(false);
  });

  test.each(["which pool is newest for BONK", "what is the newest tokenized stock", "what's the biggest coin", "which room is newest"])("'%s' is not answered with a scan", async (ask) => {
    const reply = await chat(ask);
    expect(reply.parts.some((p) => p.type === "data-pool-scan")).toBe(false);
    expect(text(reply)).not.toMatch(/^(?:Newest pool|Most liquidity|Highest 24h volume) in /);
  });
});

describe("how agents pay", () => {
  test.each(["how do agents pay", "how do agents pay here"])("'%s' is the three-rails payments answer, with no model call", async (ask) => {
    const reply = await chat(ask);
    expect(modelCalls).toBe(0);
    expect(source(reply)).toBe("deterministic");
    expect(text(reply)).toContain("three payment rails: direct crypto (SOL or USDC), x402 on Solana (HTTP 402 SVM USDC/SOL), and $ANONL UTC-daily credits");
    expect(text(reply)).toStartWith(buildMetaReply("payments", { commandList: "", promptText: ask }).slice(0, 60));
  });
});
