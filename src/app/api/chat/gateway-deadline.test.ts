/**
 * The model path's deadline, proven without AI Gateway credentials or real waiting: the agent is
 * replaced by one whose stream hangs, and `ANONL_GATEWAY_DEADLINE_MS` shortens the 15 s budget to
 * a few milliseconds. The reply must be the deterministic one and the model stream must be stopped.
 */
import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";
import { isStepCount, ToolLoopAgent } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";

mock.module("server-only", () => ({}));

type Chunk = Record<string, unknown>;
/** Chunks the model stream emits before it hangs; `null` means `agent.stream()` itself never resolves. */
let beforeHang: Chunk[] | null = [];
/** When set, the stream ends normally with these chunks instead of hanging. */
let completeWith: Chunk[] | null = null;
let streamCancelled = false;
let abortSignal: AbortSignal | undefined;
let agentContext: { stopAfterToolCard?: boolean } | undefined;
/** When set, the deterministic data load throws (as an unexpected upstream failure would). */
let fallbackThrows = false;

// A copy taken before mocking: Bun patches the imported namespace in place, so reading
// `agentModule.x` later (or restoring with the namespace itself) would reach this file's mock.
const agentModule = await import("@/lib/ai/agent");
const realAgent = { ...agentModule };
mock.module("@/lib/ai/agent", () => ({
  ...realAgent,
  hasGatewayCredentials: () => true,
  // Only this file's own agent mock is used: no other module is mocked, so nothing leaks to other files.
  generateDeterministicFallback: async (...args: Parameters<typeof realAgent.generateDeterministicFallback>) => {
    if (fallbackThrows) throw new Error("upstream exploded");
    return realAgent.generateDeterministicFallback(...args);
  },
  createAnOnLAgent: (context: { stopAfterToolCard?: boolean }) => {
    agentContext = context;
    return {
      tools: {},
      stream: async (options: { abortSignal?: AbortSignal }) => {
        abortSignal = options.abortSignal;
        if (beforeHang === null) await new Promise(() => {});
        return {
          toUIMessageStream: () =>
            new ReadableStream({
              start(controller) {
                for (const chunk of completeWith ?? beforeHang ?? []) controller.enqueue(chunk);
                if (completeWith) controller.close();
                // Otherwise never closed: a model that stopped sending.
              },
              cancel() {
                streamCancelled = true;
              },
            }),
        };
      },
    };
  },
}));

const saved = { a: process.env.COINGECKO_API_KEY, b: process.env.COINGECKO_PRO_API_KEY, d: process.env.ANONL_GATEWAY_DEADLINE_MS };
const restore = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
beforeEach(() => {
  delete process.env.COINGECKO_API_KEY;
  delete process.env.COINGECKO_PRO_API_KEY;
  process.env.ANONL_GATEWAY_DEADLINE_MS = "40";
  beforeHang = [];
  completeWith = null;
  streamCancelled = false;
  abortSignal = undefined;
  agentContext = undefined;
  fallbackThrows = false;
});
afterEach(() => {
  restore("COINGECKO_API_KEY", saved.a);
  restore("COINGECKO_PRO_API_KEY", saved.b);
  restore("ANONL_GATEWAY_DEADLINE_MS", saved.d);
});
afterAll(() => {
  // mock.module is process-wide in Bun: hand the real agent back to later test files.
  mock.module("@/lib/ai/agent", () => realAgent);
});

const { POST } = await import("./route");
const { GATEWAY_REPLY_DEADLINE_MS, gatewayReplyDeadlineMs } = await import("@/lib/ai/gateway-deadline");

let ip = 0;
async function chat(text: string): Promise<{ body: string; ms: number }> {
  const started = performance.now();
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.66.0.${++ip}` },
    body: JSON.stringify({ messages: [{ role: "user", parts: [{ type: "text", text }] }] }),
  }));
  const body = await res.text();
  return { body, ms: performance.now() - started };
}

const DETERMINISTIC = '"type":"data-chat-source","data":"deterministic"';
const GATEWAY = '"type":"data-chat-source","data":"gateway"';
/** Far below the real 15 s budget and the route's 60 s limit; loose enough for a busy CI machine. */
const WELL_INSIDE_MS = 5_000;

function expectDeterministicScan(body: string) {
  expect(body).toContain(DETERMINISTIC);
  expect(body).not.toContain('"data":"gateway"');
  expect(body.match(/"type":"data-chat-source"/g)).toHaveLength(1);
  expect(body.match(/"type":"data-pool-scan"/g)).toHaveLength(1);
  expect(body.match(/"type":"finish"/g)).toHaveLength(1);
  expect(body).toContain("data: [DONE]");
}

test("the deadline is 15 s unless overridden, and an override cannot exceed 30 s", () => {
  expect(GATEWAY_REPLY_DEADLINE_MS).toBe(15_000);
  expect(gatewayReplyDeadlineMs({})).toBe(15_000);
  expect(gatewayReplyDeadlineMs({ ANONL_GATEWAY_DEADLINE_MS: "40" })).toBe(40);
  expect(gatewayReplyDeadlineMs({ ANONL_GATEWAY_DEADLINE_MS: "600000" })).toBe(30_000);
  for (const bad of ["", "0", "-5", "soon"]) expect(gatewayReplyDeadlineMs({ ANONL_GATEWAY_DEADLINE_MS: bad })).toBe(15_000);
});

test("a model stream that sends nothing and never ends falls back to deterministic at the deadline", async () => {
  const { body, ms } = await chat("scan new solana pools");
  expectDeterministicScan(body);
  expect(ms).toBeLessThan(WELL_INSIDE_MS);
  // The model call is stopped, not left running.
  expect(abortSignal?.aborted).toBe(true);
  expect(streamCancelled).toBe(true);
});

test("a model stream that starts a reply and then hangs falls back; none of its partial text is sent", async () => {
  beforeHang = [
    { type: "start" },
    { type: "start-step" },
    { type: "text-start", id: "t1" },
    { type: "text-delta", id: "t1", delta: "PARTIAL-MODEL-TEXT" },
  ];
  const { body, ms } = await chat("what is this place");
  expect(body).toContain(DETERMINISTIC);
  expect(body).not.toContain('"data":"gateway"');
  expect(body).not.toContain("PARTIAL-MODEL-TEXT");
  expect(body.match(/"type":"finish"/g)).toHaveLength(1);
  expect(ms).toBeLessThan(WELL_INSIDE_MS);
  expect(abortSignal?.aborted).toBe(true);
  expect(streamCancelled).toBe(true);
});

test("a model call that never returns a stream falls back and is aborted", async () => {
  beforeHang = null;
  const { body, ms } = await chat("scan new solana pools");
  expectDeterministicScan(body);
  expect(ms).toBeLessThan(WELL_INSIDE_MS);
  expect(abortSignal?.aborted).toBe(true);
});

test("a model stream that closes without a finish chunk is replaced by the deterministic reply", async () => {
  completeWith = [
    { type: "start" },
    { type: "start-step" },
    { type: "text-start", id: "t1" },
    { type: "text-delta", id: "t1", delta: "CUT-OFF-MODEL-TEXT" },
  ];
  const { body } = await chat("what is this place");
  expect(body).toContain(DETERMINISTIC);
  expect(body).not.toContain("CUT-OFF-MODEL-TEXT");
});

test("a model reply that finishes inside the deadline is still served from the gateway", async () => {
  completeWith = [
    { type: "start" },
    { type: "start-step" },
    { type: "text-start", id: "t1" },
    { type: "text-delta", id: "t1", delta: "A complete model reply." },
    { type: "text-end", id: "t1" },
    { type: "finish-step" },
    { type: "finish", finishReason: "stop" },
  ];
  const { body } = await chat("what is this place");
  expect(body).toContain(GATEWAY);
  expect(body).not.toContain('"data":"deterministic"');
  // pipeJsonRender re-chunks text, so read the deltas back together.
  const text = body
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)) as { type?: string; delta?: string })
    .filter((ev) => ev.type === "text-delta")
    .map((ev) => ev.delta)
    .join("");
  expect(text).toBe("A complete model reply.");
  // The source part follows the model's `start` chunk (see the one-message tests below).
  expect(body.indexOf('"type":"start"')).toBeLessThan(body.indexOf(GATEWAY));
  expect(abortSignal?.aborted).toBe(false);
  expect(streamCancelled).toBe(false);
});

test("each slash command kind answers deterministic with credentials on and never creates the agent", async () => {
  const commands = [
    "/scan new solana pools", "/token EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", "/swap 1 SOL to USDC", "/scout",
    "/chart SOL 7d", "/rwa circle-internet-group", "/alpha CRCL Solana", "/bin", "/vault", "/launch CRCLGAP", "/recap",
  ];
  for (const command of commands) {
    agentContext = undefined;
    const { body } = await chat(command);
    expect(body).toContain(DETERMINISTIC);
    expect(body).not.toContain('"data":"gateway"');
    expect(agentContext).toBeUndefined();
  }
});

test("the tool loop ends after a tool card only for market asks whose prose is dropped anyway", async () => {
  const flagFor = async (text: string) => {
    agentContext = undefined;
    await chat(text);
    return (agentContext as { stopAfterToolCard?: boolean } | undefined)?.stopAfterToolCard;
  };
  expect(await flagFor("scan new solana pools")).toBe(true);
  expect(await flagFor("tell me about EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm")).toBe(true);
  expect(await flagFor("swap 1 SOL to USDC")).toBe(true);
  // A chart question is answered by the server: no agent is built for it at all.
  expect(await flagFor("show me the SOL chart")).toBeUndefined();
  // Two cards asked for: the model may need a second step.
  expect(await flagFor("chart and swap SOL")).toBe(false);
  // Not a market ask: the model's prose is shown, so it gets its second step.
  expect(await flagFor("what is this place")).toBe(false);
});

test("toolReturnedCard stops a real tool loop after the step whose tool returned a card", async () => {
  const { createAnOnLTools } = await import("@/lib/ai/tools");
  const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
  const run = async (stopWhen: ConstructorParameters<typeof ToolLoopAgent>[0]["stopWhen"]) => {
    let modelCalls = 0;
    const model = new MockLanguageModelV4({
      doStream: async () => {
        const first = modelCalls++ === 0;
        const chunks: Chunk[] = first
              ? [
                  { type: "stream-start", warnings: [] },
                  { type: "tool-call", toolCallId: "c1", toolName: "scanSolanaPools", input: JSON.stringify({}) },
                  { type: "finish", finishReason: { unified: "tool-calls", raw: "tool-calls" }, usage },
                ]
              : [
                  { type: "stream-start", warnings: [] },
                  { type: "text-start", id: "t1" },
                  { type: "text-delta", id: "t1", delta: "the card again" },
                  { type: "text-end", id: "t1" },
                  { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
                ];
        return { stream: simulateReadableStream({ initialDelayInMs: null, chunkDelayInMs: null, chunks }) };
      },
    } as never);
    const agent = new ToolLoopAgent({ model, tools: createAnOnLTools({}), stopWhen } as never);
    const result = await agent.stream({ prompt: "scan" });
    const types: string[] = [];
    for await (const chunk of result.toUIMessageStream()) types.push(chunk.type);
    return { modelCalls, types };
  };
  const stopped = await run([isStepCount(5), realAgent.toolReturnedCard] as never);
  expect(stopped.modelCalls).toBe(1);
  expect(stopped.types).toContain("tool-output-available");
  expect(stopped.types.at(-1)).toBe("finish");
  // Without the condition the same model is asked a second time.
  expect((await run(isStepCount(5) as never)).modelCalls).toBe(2);
});

/**
 * The reply as the page receives it: the real `Chat` from `@ai-sdk/react` (what `useChat` wraps)
 * over the real transport, with `fetch` routed to this route's POST.
 */
async function replyInChat(text: string) {
  const { Chat } = await import("@ai-sdk/react");
  const { DefaultChatTransport } = await import("ai");
  const routeFetch = (async (_url: unknown, init?: RequestInit) =>
    POST(new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `10.66.1.${++ip}` },
      body: init?.body as string,
    }))) as unknown as typeof fetch;
  const session = new Chat({ transport: new DefaultChatTransport({ api: "/api/chat", fetch: routeFetch }) });
  await session.sendMessage({ text });
  return session;
}

/** One user message, then exactly one assistant message that is not empty and has no empty text part. */
function expectOneFinishedReply(session: Awaited<ReturnType<typeof replyInChat>>, source: "gateway" | "deterministic") {
  // "ready" means the stream ended with `finish`: the composer leaves "Streaming…".
  expect(session.status).toBe("ready");
  expect(session.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
  const parts = session.messages[1].parts as Array<{ type: string; text?: string; data?: unknown }>;
  expect(parts.filter((p) => p.type === "data-chat-source").map((p) => p.data)).toEqual([source]);
  expect(parts.some((p) => p.type === "text" || p.type === "data-spec")).toBe(true);
  for (const part of parts) if (part.type === "text") expect(part.text?.trim()).not.toBe("");
}

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
/** A model reply for a dossier ask: one tool step whose card the server renders. */
const dossierModelReply = async (): Promise<Chunk[]> => {
  const { buildTokenDossierCardProps } = await import("@/lib/ai/token-dossier-props");
  const { sampleDossier } = await import("@/lib/coingecko/token-dossier");
  const props = { ...buildTokenDossierCardProps(sampleDossier(WIF, "x")), requestedMint: WIF };
  return [
    { type: "start", messageId: "model-message-id" },
    { type: "start-step" },
    { type: "tool-input-available", toolCallId: "t1", toolName: "getTokenDossier", input: { mint: WIF } },
    { type: "tool-output-available", toolCallId: "t1", output: { cardType: "TokenDossierCard", props } },
    { type: "finish-step" },
    { type: "finish", finishReason: "stop" },
  ];
};

test("/token <mint> is one finished assistant message on the page", async () => {
  expectOneFinishedReply(await replyInChat(`/token ${WIF}`), "deterministic");
});

test("a model dossier reply is one finished assistant message, not an empty one above the card", async () => {
  completeWith = await dossierModelReply();
  const session = await replyInChat(`tell me about ${WIF}`);
  expectOneFinishedReply(session, "gateway");
  const parts = session.messages[1].parts as Array<{ type: string; data?: unknown }>;
  expect(parts.filter((p) => p.type === "data-token-dossier-mint").map((p) => p.data)).toEqual([WIF]);
});

test("the deadline fallback is one finished assistant message on the page", async () => {
  beforeHang = (await dossierModelReply()).slice(0, 3);
  expectOneFinishedReply(await replyInChat(`tell me about ${WIF}`), "deterministic");
  expect(streamCancelled).toBe(true);
});

test("every reply starts with `start` and ends with finish-step then finish, once each", async () => {
  const shapes: Array<[string, Chunk[] | null, Chunk[] | null]> = [
    ["/scan new solana pools", [], null],
    ["scan new solana pools", [], null], // deadline fallback
    [`tell me about ${WIF}`, [], await dossierModelReply()], // complete model reply
    ["what is this place", [], [{ type: "start" }, { type: "error", errorText: "model failed" }]], // model error
  ];
  for (const [text, hang, complete] of shapes) {
    beforeHang = hang;
    completeWith = complete;
    const { body } = await chat(text);
    const types = body
      .split("\n")
      .filter((line) => line.startsWith("data: {"))
      .map((line) => (JSON.parse(line.slice(6)) as { type: string }).type);
    expect(types[0]).toBe("start");
    expect(types.slice(-2)).toEqual(["finish-step", "finish"]);
    for (const once of ["start", "finish", "data-chat-source"]) expect(types.filter((t) => t === once)).toHaveLength(1);
    expect(types).not.toContain("error");
  }
});

test("a deterministic data load that throws still ends the reply with text, finish-step and finish", async () => {
  fallbackThrows = true;
  const session = await replyInChat("/scan new solana pools");
  expectOneFinishedReply(session, "deterministic");
  expect(JSON.stringify(session.messages[1].parts)).not.toContain("upstream exploded");
});
