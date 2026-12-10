import { expect, test } from "bun:test";
import { gatewayDropStage, gatewayReplyLogLine, gatewayTimingTap, type GatewayReplyFacts } from "./gateway-drop";

const facts = (over: Partial<GatewayReplyFacts>): GatewayReplyFacts => ({
  deadlineHit: false,
  threw: false,
  sawError: false,
  sawFinish: false,
  ...over,
});

test("each way a model reply is lost maps to its own stage", () => {
  expect(gatewayDropStage(facts({ deadlineHit: true }))).toBe("deadline");
  expect(gatewayDropStage(facts({ threw: true }))).toBe("thrown");
  expect(gatewayDropStage(facts({ sawError: true }))).toBe("stream_error");
  expect(gatewayDropStage(facts({}))).toBe("no_finish");
  expect(gatewayDropStage(facts({ sawFinish: true }))).toBe("unverified");
});

test("the deadline wins over what the abort causes afterwards, and a throw over an error chunk", () => {
  expect(gatewayDropStage(facts({ deadlineHit: true, threw: true, sawError: true }))).toBe("deadline");
  expect(gatewayDropStage(facts({ deadlineHit: true, sawFinish: true }))).toBe("deadline");
  expect(gatewayDropStage(facts({ threw: true, sawError: true }))).toBe("thrown");
  expect(gatewayDropStage(facts({ sawError: true, sawFinish: true }))).toBe("stream_error");
});

test("the timing tap records the first chunk, first text, finish and tool calls, and passes chunks through", async () => {
  let clock = 1_000;
  const { timing, transform } = gatewayTimingTap<{ type: string; delta?: string }>(1_000, () => clock);
  const chunks = [
    { at: 1_001, chunk: { type: "start" } },
    { at: 3_000, chunk: { type: "start-step" } },
    { at: 3_200, chunk: { type: "tool-input-available" } },
    { at: 3_500, chunk: { type: "text-delta", delta: "a private answer" } },
    { at: 3_600, chunk: { type: "text-delta", delta: " continues" } },
    { at: 4_000, chunk: { type: "finish" } },
  ];
  const writer = transform.writable.getWriter();
  const reader = transform.readable.getReader();
  const seen: unknown[] = [];
  for (const { at, chunk } of chunks) {
    clock = at;
    void writer.write(chunk);
    seen.push((await reader.read()).value);
  }
  expect(seen).toEqual(chunks.map(({ chunk }) => chunk));
  // `start` comes from the SDK, not the model: it is not the first chunk.
  expect(timing).toEqual({ firstChunkMs: 2_000, firstTextMs: 2_500, finishMs: 3_000, toolCalls: 1, sawError: false, sawFinish: true });
});

test("the tap notes an error chunk and no finish", async () => {
  const { timing, transform } = gatewayTimingTap<{ type: string }>(0, () => 5);
  const writer = transform.writable.getWriter();
  const reader = transform.readable.getReader();
  void writer.write({ type: "error" });
  await reader.read();
  expect(timing.sawError).toBe(true);
  expect(timing.sawFinish).toBe(false);
  expect(timing.finishMs).toBeNull();
});

test("the log line is fixed words and numbers only", () => {
  expect(
    gatewayReplyLogLine("deadline", 6001.4, { firstChunkMs: null, firstTextMs: null, finishMs: null, toolCalls: 0 }),
  ).toBe("[ai.gateway] reply dropped stage=deadline elapsed_ms=6001 first_chunk_ms=none first_text_ms=none finish_ms=none tool_calls=0");
  expect(
    gatewayReplyLogLine("answered", 2584, { firstChunkMs: 2028, firstTextMs: 2362, finishMs: 2584, toolCalls: 0 }),
  ).toBe("[ai.gateway] reply answered elapsed_ms=2584 first_chunk_ms=2028 first_text_ms=2362 finish_ms=2584 tool_calls=0");
  for (const stage of ["deadline", "stream_error", "unverified", "no_finish", "thrown"] as const) {
    expect(gatewayReplyLogLine(stage, 1, { firstChunkMs: 1, firstTextMs: 1, finishMs: 1, toolCalls: 2 })).toMatch(
      new RegExp(`^\\[ai\\.gateway\\] reply dropped stage=${stage} elapsed_ms=1 first_chunk_ms=1 first_text_ms=1 finish_ms=1 tool_calls=2$`),
    );
  }
});
