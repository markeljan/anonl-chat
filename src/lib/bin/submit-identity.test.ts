import { afterEach, beforeEach, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const { POST: submit } = await import("@/app/api/bin/submit/route");
const { registerAgent, resetAgentRegistryForTests } = await import("@/lib/agents/registry");
const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit");

const suppliedWallet = "So11111111111111111111111111111111111111112";
const databaseUrl = process.env.DATABASE_URL;

beforeEach(() => {
  delete process.env.DATABASE_URL;
  resetRateLimitsForTests();
});
afterEach(() => {
  if (databaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = databaseUrl;
  resetRateLimitsForTests();
  resetAgentRegistryForTests();
});

async function submitDrop(sessionKey?: string) {
  const response = await submit(new Request("http://localhost/api/bin/submit", {
    method: "POST",
    headers: sessionKey ? { authorization: `Bearer ${sessionKey}` } : {},
    body: JSON.stringify({
      title: "Memo test", payload: "commitment fixture",
      authorAnonId: "supplied-id", authorHandle: "anon#BODY", authorWallet: suppliedWallet,
    }),
  }));
  expect(response.status).toBe(201);
  return (await response.json()).item;
}

test("guest submissions have no designated fee payer", async () => {
  const drop = await submitDrop();
  expect(drop).toMatchObject({ authorAnonId: "anon-guest", authorHandle: "anon#GUEST" });
  expect(drop.authorWallet).toBeUndefined();
});

test("an authenticated submission designates the registered wallet", async () => {
  const walletAddress = "11111111111111111111111111111111";
  const { agent, sessionApiKey } = registerAgent({ framework: "custom", walletAddress });
  const drop = await submitDrop(sessionApiKey);
  expect(drop).toMatchObject({ authorAnonId: agent.anonId, authorHandle: agent.handle, authorWallet: walletAddress });
});

test("an authenticated agent with a placeholder wallet leaves the fee payer open", async () => {
  const { agent, sessionApiKey } = registerAgent({ framework: "custom" });
  const drop = await submitDrop(sessionApiKey);
  expect(drop.authorAnonId).toBe(agent.anonId);
  expect(drop.authorWallet).toBeUndefined();
});
