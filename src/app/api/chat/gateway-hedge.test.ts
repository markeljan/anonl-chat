/**
 * The hedged model call through the route, without AI Gateway credentials or real waiting: the
 * agent is replaced by one whose two calls (primary, hedge) behave as each test says, and
 * `ANONL_GATEWAY_HEDGE_MS` shortens the 2 s hedge delay to a few milliseconds.
 */
import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";

mock.module("server-only", () => ({}));

type Chunk = Record<string, unknown>;
type Route = "primary" | "hedge";
interface Plan {
  /** Milliseconds before the first chunk; null: the call never sends anything. */
  firstChunkAfterMs: number | null;
  text: string;
  /** The call sends its first chunks and then nothing more. */
  hangAfterFirstChunk?: boolean;
  /** Run before the closing chunks, with the gate the route gave this call (a tool execution). */
  tool?: (mayRun: () => boolean) => void;
}
const PRIMARY_TEXT = "A freeze authority is the key that can freeze a token account, says the first call.";
const HEDGE_TEXT = "A freeze authority is the key that can freeze a token account, says the second call.";
let plans: Record<Route, Plan>;
let started: Route[] = [];
let aborted: Route[] = [];
let cancelled: Route[] = [];

const agentModule = await import("@/lib/ai/agent");
const realAgent = { ...agentModule };
mock.module("@/lib/ai/agent", () => ({
  ...realAgent,
  hasGatewayCredentials: () => true,
  createAnOnLAgent: (context: { route?: Route; mayRunTools?: () => boolean }) => {
    const route = context.route ?? "primary";
    return {
      tools: {},
      stream: async (options: { abortSignal?: AbortSignal }) => {
        started.push(route);
        options.abortSignal?.addEventListener("abort", () => aborted.push(route), { once: true });
        const plan = plans[route];
        return {
          toUIMessageStream: () =>
            new ReadableStream({
              async start(controller) {
                if (plan.firstChunkAfterMs === null) return; // Silent: never closed.
                await new Promise((resolve) => setTimeout(resolve, plan.firstChunkAfterMs as number));
                if (options.abortSignal?.aborted) return;
                const chunks: Chunk[] = [
                  { type: "start" },
                  { type: "start-step" },
                  { type: "text-start", id: "t1" },
                  { type: "text-delta", id: "t1", delta: plan.text },
                ];
                for (const chunk of chunks) controller.enqueue(chunk);
                if (plan.hangAfterFirstChunk) return; // Mid-reply and silent: never closed.
                await new Promise((resolve) => setTimeout(resolve, 5));
                plan.tool?.(context.mayRunTools ?? (() => true));
                for (const chunk of [{ type: "text-end", id: "t1" }, { type: "finish-step" }, { type: "finish", finishReason: "stop" }]) {
                  try {
                    controller.enqueue(chunk);
                  } catch {
                    return; // Cancelled by the route.
                  }
                }
                controller.close();
              },
              cancel() {
                cancelled.push(route);
              },
            }),
        };
      },
    };
  },
}));

const saved = { a: process.env.COINGECKO_API_KEY, b: process.env.COINGECKO_PRO_API_KEY, d: process.env.ANONL_GATEWAY_DEADLINE_MS, h: process.env.ANONL_GATEWAY_HEDGE_MS, t: process.env.ANONL_GATEWAY_TIMING };
const restore = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit");
beforeEach(() => {
  resetRateLimitsForTests();
  // No key: the chart tool answers from its saved series, with no network call.
  delete process.env.COINGECKO_API_KEY;
  delete process.env.COINGECKO_PRO_API_KEY;
  process.env.ANONL_GATEWAY_DEADLINE_MS = "400";
  process.env.ANONL_GATEWAY_HEDGE_MS = "20";
  plans = { primary: { firstChunkAfterMs: 0, text: PRIMARY_TEXT }, hedge: { firstChunkAfterMs: 0, text: HEDGE_TEXT } };
  started = [];
  aborted = [];
  cancelled = [];
});
afterEach(() => {
  resetRateLimitsForTests();
  restore("COINGECKO_API_KEY", saved.a);
  restore("COINGECKO_PRO_API_KEY", saved.b);
  restore("ANONL_GATEWAY_DEADLINE_MS", saved.d);
  restore("ANONL_GATEWAY_HEDGE_MS", saved.h);
  restore("ANONL_GATEWAY_TIMING", saved.t);
});
afterAll(() => {
  // mock.module is process-wide in Bun: hand the real agent back to later test files.
  mock.module("@/lib/ai/agent", () => realAgent);
});

const { POST } = await import("./route");

const PLAIN_QUESTION = "explain what a freeze authority is in one sentence";
const DETERMINISTIC = '"type":"data-chat-source","data":"deterministic"';
const GATEWAY = '"type":"data-chat-source","data":"gateway"';

async function chat(text: string): Promise<string> {
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", parts: [{ type: "text", text }] }] }),
  }));
  return res.text();
}

/** The reply's text: its text deltas joined. */
function textOf(body: string): string {
  return body
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)) as { type: string; delta?: string })
    .filter((chunk) => chunk.type === "text-delta")
    .map((chunk) => chunk.delta ?? "")
    .join("");
}

/** Console lines written while `run` is awaited. */
async function logged(run: () => Promise<unknown>): Promise<string[]> {
  const lines: string[] = [];
  const original = { warn: console.warn, info: console.info };
  console.warn = (...args: unknown[]) => void lines.push(args.join(" "));
  console.info = (...args: unknown[]) => void lines.push(args.join(" "));
  try {
    await run();
  } finally {
    console.warn = original.warn;
    console.info = original.info;
  }
  return lines;
}

test("a model that answers before the hedge delay is called once", async () => {
  const body = await chat(PLAIN_QUESTION);
  expect(body).toContain(GATEWAY);
  expect(textOf(body)).toContain(PRIMARY_TEXT);
  expect(started).toEqual(["primary"]);
});

test("a silent first call gets a second one on the other route; its reply is the answer and the first is aborted", async () => {
  plans.primary.firstChunkAfterMs = null;
  process.env.ANONL_GATEWAY_TIMING = "1";
  let body = "";
  const lines = await logged(async () => {
    body = await chat(PLAIN_QUESTION);
  });
  expect(body).toContain(GATEWAY);
  expect(textOf(body)).toContain(HEDGE_TEXT);
  expect(textOf(body)).not.toContain(PRIMARY_TEXT);
  expect(started).toEqual(["primary", "hedge"]);
  expect(aborted).toContain("primary");
  expect(cancelled).toContain("primary");
  expect(aborted).not.toContain("hedge");
  // The log line says a second call was started and which call the timings are of; nothing else is added.
  const line = lines.find((entry) => entry.startsWith("[ai.gateway] reply answered"));
  expect(line).toMatch(/^\[ai\.gateway\] reply answered elapsed_ms=\d+ first_chunk_ms=\d+ first_text_ms=\d+ finish_ms=\d+ tool_calls=0 hedged=1 served=hedge$/);
  expect(line).not.toContain("freeze");
});

test("a slow first call that still sends its chunk first is the answer; the second call is aborted and none of its text is sent", async () => {
  plans.primary.firstChunkAfterMs = 60;
  plans.hedge.firstChunkAfterMs = null;
  const body = await chat(PLAIN_QUESTION);
  expect(body).toContain(GATEWAY);
  expect(textOf(body)).toContain(PRIMARY_TEXT);
  expect(textOf(body)).not.toContain(HEDGE_TEXT);
  expect(started).toEqual(["primary", "hedge"]);
  expect(aborted).toEqual(["hedge"]);
});

test("a tool runs in the committed call only, never in both", async () => {
  const ran: Route[] = [];
  const refused: Route[] = [];
  const tool = (route: Route) => (mayRun: () => boolean) => void (mayRun() ? ran : refused).push(route);
  // Both calls send their first chunk within a few milliseconds of each other.
  plans.primary = { firstChunkAfterMs: 45, text: PRIMARY_TEXT, tool: tool("primary") };
  plans.hedge = { firstChunkAfterMs: 20, text: HEDGE_TEXT, tool: tool("hedge") };
  const body = await chat(PLAIN_QUESTION);
  expect(body).toContain(GATEWAY);
  expect(ran).toHaveLength(1);
  expect(textOf(body)).toContain(ran[0] === "primary" ? PRIMARY_TEXT : HEDGE_TEXT);
  expect(textOf(body)).not.toContain(ran[0] === "primary" ? HEDGE_TEXT : PRIMARY_TEXT);
});

test("both calls silent: the deterministic reply at the unchanged deadline, both calls aborted, and the drop line says a second call ran", async () => {
  plans.primary.firstChunkAfterMs = null;
  plans.hedge.firstChunkAfterMs = null;
  process.env.ANONL_GATEWAY_DEADLINE_MS = "80";
  let body = "";
  const lines = await logged(async () => {
    body = await chat(PLAIN_QUESTION);
  });
  expect(body).toContain(DETERMINISTIC);
  expect(textOf(body)).toContain("That took too long to answer");
  expect(started).toEqual(["primary", "hedge"]);
  expect([...aborted].sort()).toEqual(["hedge", "primary"]);
  const line = lines.find((entry) => entry.startsWith("[ai.gateway] reply dropped"));
  expect(line).toMatch(/^\[ai\.gateway\] reply dropped stage=deadline elapsed_ms=\d+ first_chunk_ms=none first_text_ms=none finish_ms=none tool_calls=0 hedged=1 served=none$/);
});

test("at the deadline the drop line names the call that had claimed the turn and carries that call's timings", async () => {
  plans.primary.firstChunkAfterMs = null;
  plans.hedge = { firstChunkAfterMs: 10, text: HEDGE_TEXT, hangAfterFirstChunk: true };
  process.env.ANONL_GATEWAY_DEADLINE_MS = "120";
  let body = "";
  const lines = await logged(async () => {
    body = await chat(PLAIN_QUESTION);
  });
  expect(body).toContain(DETERMINISTIC);
  // None of the unfinished reply is sent.
  expect(textOf(body)).not.toContain("freeze a token account");
  const line = lines.find((entry) => entry.startsWith("[ai.gateway] reply dropped"));
  expect(line).toMatch(/^\[ai\.gateway\] reply dropped stage=deadline elapsed_ms=\d+ first_chunk_ms=\d+ first_text_ms=\d+ finish_ms=none tool_calls=0 hedged=1 served=hedge$/);
  expect([...aborted].sort()).toEqual(["hedge", "primary"]);
});

test("with no second call the log line is unchanged", async () => {
  process.env.ANONL_GATEWAY_TIMING = "1";
  const lines = await logged(() => chat(PLAIN_QUESTION));
  const line = lines.find((entry) => entry.startsWith("[ai.gateway] reply answered"));
  expect(line).toMatch(/tool_calls=0$/);
});

test("ANONL_GATEWAY_HEDGE_MS=0 turns hedging off: a silent call is waited for alone until the deadline", async () => {
  process.env.ANONL_GATEWAY_HEDGE_MS = "0";
  process.env.ANONL_GATEWAY_DEADLINE_MS = "80";
  plans.primary.firstChunkAfterMs = null;
  const body = await chat(PLAIN_QUESTION);
  expect(body).toContain(DETERMINISTIC);
  expect(started).toEqual(["primary"]);
});

test("the real agent sends the hedge to Vertex first, the first call to Google first, both without a provider pin", async () => {
  const { GATEWAY_ROUTING, GATEWAY_HEDGE_ROUTING } = await import("@/lib/ai/chat-limits");
  expect(GATEWAY_ROUTING).toEqual({ order: ["google", "vertex"], sessionAffinity: false });
  expect(GATEWAY_HEDGE_ROUTING).toEqual({ order: ["vertex", "google"], sessionAffinity: false });
  const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
  const unmocked = (await import("../../../lib/ai/agent.ts?unmocked-hedge" as string)) as typeof realAgent;
  const seen: unknown[] = [];
  for (const route of ["primary", "hedge", undefined] as const) {
    const model = new MockLanguageModelV4({
      doStream: async (options: { providerOptions?: unknown; reasoning?: unknown }) => {
        seen.push({ route, providerOptions: options.providerOptions, reasoning: options.reasoning });
        const chunks: Chunk[] = [
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: "t1" },
          { type: "text-delta", id: "t1", delta: "A short answer." },
          { type: "text-end", id: "t1" },
          { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
        ];
        return { stream: simulateReadableStream({ initialDelayInMs: null, chunkDelayInMs: null, chunks }) };
      },
    } as never);
    const agent = unmocked.createAnOnLAgent({ model, route });
    const result = await agent.stream({ prompt: PLAIN_QUESTION });
    for await (const chunk of result.toUIMessageStream()) void chunk;
  }
  expect(seen).toEqual([
    { route: "primary", providerOptions: { gateway: { order: ["google", "vertex"], sessionAffinity: false } }, reasoning: "none" },
    { route: "hedge", providerOptions: { gateway: { order: ["vertex", "google"], sessionAffinity: false } }, reasoning: "none" },
    { route: undefined, providerOptions: { gateway: { order: ["google", "vertex"], sessionAffinity: false } }, reasoning: "none" },
  ]);
  expect(unmocked.ANONL_GATEWAY_MODEL).toBe("google/gemini-4-hydrogen");
});

test("the real agent's tools do not execute for a call that is not committed, and do for one that is", async () => {
  const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
  const unmocked = (await import("../../../lib/ai/agent.ts?unmocked-hedge" as string)) as typeof realAgent;
  const run = async (mayRun: boolean) => {
    let step = 0;
    let asked = 0;
    const model = new MockLanguageModelV4({
      doStream: async () => {
        step += 1;
        const chunks: Chunk[] =
          step === 1
            ? [
                { type: "stream-start", warnings: [] },
                { type: "tool-call", toolCallId: "c1", toolName: "getChartData", input: JSON.stringify({ symbolOrCoinId: "SOL", timeframe: "7d" }) },
                { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_calls" }, usage },
              ]
            : [
                { type: "stream-start", warnings: [] },
                { type: "text-start", id: "t1" },
                { type: "text-delta", id: "t1", delta: "Done." },
                { type: "text-end", id: "t1" },
                { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
              ];
        return { stream: simulateReadableStream({ initialDelayInMs: null, chunkDelayInMs: null, chunks }) };
      },
    } as never);
    const agent = unmocked.createAnOnLAgent({
      model,
      mayRunTools: () => {
        asked += 1;
        return mayRun;
      },
    });
    const result = await agent.stream({ prompt: PLAIN_QUESTION });
    const types: string[] = [];
    for await (const chunk of result.toUIMessageStream()) types.push((chunk as { type: string }).type);
    return { types, asked };
  };
  const refused = await run(false);
  expect(refused.asked).toBe(1);
  expect(refused.types).toContain("tool-output-error");
  expect(refused.types).not.toContain("tool-output-available");
  const allowed = await run(true);
  expect(allowed.asked).toBe(1);
  expect(allowed.types).toContain("tool-output-available");
  expect(allowed.types).not.toContain("tool-output-error");
});

