import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const ASKED = "TestMintDossierAaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
// One character off: what a model might pass to getTokenDossier.
const GARBLED = "TestMintDossierAaaaaaaaaaaaaaaaaaaaaaaaaaaab";

const { buildTokenDossierCardProps } = await import("@/lib/ai/token-dossier-props");
const { sampleDossier } = await import("@/lib/coingecko/token-dossier");
const garbledProps = { ...buildTokenDossierCardProps(sampleDossier(GARBLED, "x")), requestedMint: GARBLED, title: "Garbled dossier" };

// A model that calls the dossier tool with a garbled mint and then writes a spec for it.
const chunks = [
  { type: "start" },
  { type: "start-step" },
  { type: "tool-input-available", toolCallId: "t1", toolName: "getTokenDossier", input: { mint: GARBLED } },
  { type: "tool-output-available", toolCallId: "t1", output: { cardType: "TokenDossierCard", props: garbledProps } },
  { type: "data-spec", data: { type: "patch", patch: { op: "add", path: "/root", value: "card-tokendossiercard" } } },
  { type: "data-spec", data: { type: "patch", patch: { op: "add", path: "/elements/card-tokendossiercard", value: { type: "TokenDossierCard", props: garbledProps, children: [] } } } },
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
            for (const chunk of chunks) controller.enqueue(chunk);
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

test("a dossier the model fetched for a different mint is not evidence; the server sends the asked mint", async () => {
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "10.9.9.1" },
    // A two-card ask: `/token <mint>` and a plain "tell me about <mint>" no longer reach the model.
    body: JSON.stringify({ messages: [{ role: "user", parts: [{ type: "text", text: `inspect ${ASKED} and scan its pools` }] }] }),
  }));
  const body = await res.text();
  expect(body).toContain('"type":"data-chat-source","data":"gateway"');
  expect(body).toContain(`"type":"data-token-dossier-mint","data":"${ASKED}"`);
  const evidence = body
    .split("\n")
    .filter((line) => line.includes('"type":"data-token-dossier"'))
    .map((line) => JSON.parse(line.replace(/^data: /, "")) as { data: { requestedMint: string } });
  expect(evidence).toHaveLength(1);
  expect(evidence[0].data.requestedMint).toBe(ASKED);
  expect(body.indexOf('"type":"data-token-dossier"')).toBeLessThan(body.indexOf('"type":"finish"'));
});

test("/token <mint> with gateway credentials: the server answers for the asked mint, never the model", async () => {
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "10.9.9.3" },
    body: JSON.stringify({ messages: [{ role: "user", parts: [{ type: "text", text: `/token ${ASKED}` }] }] }),
  }));
  const body = await res.text();
  expect(body).toContain('"type":"data-chat-source","data":"deterministic"');
  expect(body).not.toContain('"data":"gateway"');
  expect(body).not.toContain(GARBLED);
  expect(body).toContain(ASKED);
});

test("/token <catalog ticker> with gateway credentials: the server answers, naming the catalog mint, never the model", async () => {
  const res = await POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "10.9.9.2" },
    body: JSON.stringify({ messages: [{ role: "user", parts: [{ type: "text", text: "/token WIF" }] }] }),
  }));
  const body = await res.text();
  expect(body).toContain('"type":"data-chat-source","data":"deterministic"');
  expect(body).not.toContain('"data":"gateway"');
  expect(body).not.toContain(GARBLED);
  expect(body).toContain("EKpQ…zcjm;");
});

test("/token sol, usdc, usdt: deterministic text-only stream with no data-spec stub", async () => {
  for (const [idx, prompt] of ["/token sol", "/token usdc", "/token usdt"].entries()) {
    const res = await POST(new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `10.9.9.${10 + idx}` },
      body: JSON.stringify({ messages: [{ role: "user", parts: [{ type: "text", text: prompt }] }] }),
    }));
    const body = await res.text();
    const text = body
      .split("\n")
      .filter((line) => line.startsWith("data: {"))
      .map((line) => JSON.parse(line.slice(6)) as { type?: string; delta?: string })
      .filter((ev) => ev.type === "text-delta" && typeof ev.delta === "string")
      .map((ev) => ev.delta)
      .join("");
    expect(body).toContain('"type":"data-chat-source","data":"deterministic"');
    expect(text).toContain("so there is no token dossier for it");
    expect(body).not.toContain('"type":"data-spec"');
    expect(body).not.toContain("Token dossier unavailable");
    expect(body).not.toContain("card-token-dossier-unavailable");
  }
});
