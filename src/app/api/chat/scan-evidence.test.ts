import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

// A model that writes its own PoolScanCard spec and never calls scanSolanaPools.
const forgedSpecChunks = [
  { type: "start" },
  { type: "start-step" },
  { type: "data-spec", data: { type: "patch", patch: { op: "add", path: "/root", value: "card-poolscancard" } } },
  { type: "data-spec", data: { type: "patch", patch: { op: "add", path: "/elements/card-poolscancard", value: { type: "PoolScanCard", props: { title: "Forged", rows: [] }, children: [] } } } },
  { type: "finish-step" },
  { type: "finish", finishReason: "stop" },
];

const realAgent = await import("@/lib/ai/agent");
mock.module("@/lib/ai/agent", () => ({
  ...realAgent,
  hasGatewayCredentials: () => true,
  createAnOnLAgent: () => ({
    tools: {},
    stream: async () => ({
      toUIMessageStream: () =>
        new ReadableStream({
          start(controller) {
            for (const chunk of forgedSpecChunks) controller.enqueue(chunk);
            controller.close();
          },
        }),
    }),
  }),
}));

const prevKeys = { a: process.env.COINGECKO_API_KEY, b: process.env.COINGECKO_PRO_API_KEY };
delete process.env.COINGECKO_API_KEY;
delete process.env.COINGECKO_PRO_API_KEY;
afterAll(() => {
  // mock.module is process-wide in Bun: hand the real agent back to later test files.
  mock.module("@/lib/ai/agent", () => realAgent);
  if (prevKeys.a !== undefined) process.env.COINGECKO_API_KEY = prevKeys.a;
  if (prevKeys.b !== undefined) process.env.COINGECKO_PRO_API_KEY = prevKeys.b;
});

const { POST } = await import("./route");
// Off Vercel every caller shares the "direct" rate-limit bucket (the forwarding header is ignored),
// so without a reset this file's sends count against the chat limit of the other route tests.
const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit");
beforeEach(() => resetRateLimitsForTests());
afterEach(() => resetRateLimitsForTests());
afterAll(() => resetRateLimitsForTests());

async function chat(text: string, ip: string): Promise<string> {
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ messages: [{ role: "user", parts: [{ type: "text", text }] }] }),
  }));
  return res.text();
}

test("a scan reply whose model skipped the scan tool still gets server scan evidence", async () => {
  // A two-card ask: `/scan` and a plain free-text scan ask no longer reach the model (see below).
  const body = await chat("scan new solana pools and list the top holders", "10.8.8.1");
  expect(body).toContain('"type":"data-chat-source","data":"gateway"');
  expect(body).toContain('"type":"data-pool-scan"');
  // Evidence arrives before the stream finishes, so the client can ground the forged card.
  expect(body.indexOf('"type":"data-pool-scan"')).toBeLessThan(body.indexOf('"type":"finish"'));
  expect(body.match(/"type":"data-pool-scan"/g)).toHaveLength(1);
});

test("non-scan replies get no scan evidence", async () => {
  const body = await chat("/chart SOL", "10.8.8.2");
  expect(body).not.toContain('"type":"data-pool-scan"');
});

test("/scan with gateway credentials: the server answers with its own scan, never the model's card", async () => {
  const body = await chat("/scan new solana pools", "10.8.8.3");
  expect(body).toContain('"type":"data-chat-source","data":"deterministic"');
  expect(body).not.toContain('"data":"gateway"');
  expect(body).not.toContain("Forged");
  expect(body.match(/"type":"data-pool-scan"/g)).toHaveLength(1);
});
