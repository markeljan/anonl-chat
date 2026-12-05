import { expect, mock, spyOn, test } from "bun:test";
import { checkChat, inspectSwapStream } from "./chat";
import type { DeployChecks } from "./checks";

const card = { cardId: "test-no-liquidity", inputSymbol: "SOL", outputSymbol: "ANONL", estimatedOutUi: "No liquidity pool yet" };
const parts = [
  { type: "data-blink-quote", data: card },
  { type: "data-spec", data: { type: "patch", patch: { op: "add", path: "/root", value: "swap" } } },
  { type: "data-spec", data: { type: "patch", patch: { op: "add", path: "/elements/swap",
    value: { type: "BlinkSwapCard", props: card, children: [] } } } },
];

function stream(events: unknown[], end = true) {
  const messages = events.map(event => "data: " + JSON.stringify(event));
  if (end) messages.push("data: [DONE]");
  return messages.join("\r\n\r\n");
}

test("deploy check recognizes a grounded swap and reports only an identified response source", () => {
  expect(inspectSwapStream(stream([...parts, { type: "finish" }]))).toContain("source=unreported");
  for (const source of ["gateway", "deterministic"]) {
    expect(inspectSwapStream(stream([{ type: "data-chat-source", data: source }, ...parts, { type: "finish" }])))
      .toContain("source=" + source);
  }
});

test("a mention in prose, ungrounded spec, truncated stream or later error cannot pass", () => {
  expect(() => inspectSwapStream(stream([{ type: "text-delta", delta: "BlinkSwapCard" }, { type: "finish" }]))).toThrow();
  expect(() => inspectSwapStream(stream([...parts.slice(1), { type: "finish" }]))).toThrow();
  expect(() => inspectSwapStream(stream([...parts, { type: "finish" }], false))).toThrow();
  expect(() => inspectSwapStream(stream([...parts, { type: "error", errorText: "upstream detail" }, { type: "finish" }])))
    .toThrow("stream contains an error or abort");
});

test("a release without write-free swaps receives no chat POST", async () => {
  const request = mock<DeployChecks["request"]>(async () => new Response(null, { status: 204, headers: { Allow: "POST, OPTIONS" } }));
  const checks = { request, check: async (_label, run) => { await run(); } } satisfies Pick<DeployChecks, "request" | "check">;
  await expect(checkChat(checks)).rejects.toThrow("POST skipped");
  expect(request.mock.calls).toEqual([["/api/chat", { method: "OPTIONS" }]]);
});

test("the advertised no-liquidity swap streams the actual card without a Gateway or Blink write", async () => {
  mock.module("server-only", () => ({}));
  const agents = await import("@/lib/ai/agent");
  const { blinkStore } = await import("@/lib/solana/blinks");
  const { POST, OPTIONS } = await import("@/app/api/chat/route");
  // Treat the provider as configured. Invoking it or creating a record would fail the test.
  const keyConfigured = spyOn(agents, "hasGatewayCredentials").mockReturnValue(true);
  const gateway = spyOn(agents, "createAnOnLAgent").mockImplementation(() => { throw new Error("unexpected provider call"); });
  const register = spyOn(blinkStore, "register").mockImplementation(async () => { throw new Error("unexpected Blink write"); });
  try {
    let result: unknown;
    const checks = {
      request: async (path, init) => init?.method === "OPTIONS" ? OPTIONS() :
        POST(new Request(new URL(path, "http://localhost:3000"), init)),
      check: async (_label, run) => { result = await run(); },
    } satisfies Pick<DeployChecks, "request" | "check">;
    await checkChat(checks);
    expect(result).toBe("BlinkSwapCard, no liquidity, source=deterministic");
    expect(gateway).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
  } finally {
    keyConfigured.mockRestore();
    gateway.mockRestore();
    register.mockRestore();
  }
});
