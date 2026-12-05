import { afterEach, beforeEach, expect, mock, test } from "bun:test";

import { SOLANA_MAINNET_CHAIN_ID } from "@/contracts/solana";
import { getBase58Decoder } from "@solana/kit";

mock.module("server-only", () => ({}));

const { POST: submit } = await import("@/app/api/bin/submit/route");
const { registerAgent, resetAgentRegistryForTests } = await import("@/lib/agents/registry");
const { resetRateLimitsForTests } = await import("@/lib/http/rate-limit");

const { GET: roster } = await import("@/app/api/agents/register/route");
const { POST: mcp } = await import("@/app/api/mcp/route");
const { GET: list } = await import("@/app/api/bin/list/route");
const { GET: status, POST: anchor } = await import("@/app/api/bin/[id]/anchor/route");
const { POST: review } = await import("@/app/api/bin/[id]/verify/route");
const origin = "http://localhost";
const realFetch = globalThis.fetch;

const suppliedWallet = "So11111111111111111111111111111111111111112";
const databaseUrl = process.env.DATABASE_URL;

beforeEach(() => {
  delete process.env.DATABASE_URL;
  resetRateLimitsForTests();
  globalThis.fetch = (async (_url, init) => {
    const { method, id } = JSON.parse(String(init?.body));
    if (method === "getGenesisHash") {
      return Response.json({ jsonrpc: "2.0", id, result: SOLANA_MAINNET_CHAIN_ID.slice("solana:".length) + "111111111111" });
    }
    if (method !== "getLatestBlockhash") throw new Error("unexpected RPC method");
    return Response.json({ jsonrpc: "2.0", id, result: {
      context: { slot: 1 }, value: { blockhash: suppliedWallet, lastValidBlockHeight: 300 },
    } });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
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
  expect((await (await requestPlan(drop.id, suppliedWallet)).json()).status).toBe("unsigned_plan");
});

function requestPlan(id: string, publicKey: string, headers?: HeadersInit) {
  return anchor(new Request(origin + "/api/bin/" + id + "/anchor", {
    method: "POST", headers, body: JSON.stringify({ publicKey }),
  }), { params: Promise.resolve({ id }) });
}

test("the author can obtain a designated plan while unauthenticated payer guesses look identical", async () => {
  const wallet = getBase58Decoder().decode(new Uint8Array(32).fill(123));
  const { agent, sessionApiKey } = registerAgent({ framework: "custom", walletAddress: wallet });
  const drop = await submitDrop(sessionApiKey);
  expect(drop).toMatchObject({ authorAnonId: agent.anonId, authorHandle: agent.handle });
  expect(JSON.stringify(drop)).not.toContain(wallet);
  const guesses = await Promise.all([wallet, suppliedWallet].map(key => requestPlan(drop.id, key)));
  expect(guesses.map(r => r.status)).toEqual([403, 403]);
  expect(await guesses[0].text()).toBe(await guesses[1].text());

  const headers = { authorization: `Bearer ${sessionApiKey}` };
  expect((await requestPlan(drop.id, suppliedWallet, headers)).status).toBe(403);
  expect((await (await requestPlan(drop.id, wallet, headers)).json()).status).toBe("unsigned_plan");

  const other = registerAgent({ framework: "custom", walletAddress: wallet });
  expect((await requestPlan(drop.id, wallet, { authorization: `Bearer ${other.sessionApiKey}` })).status).toBe(403);
  expect((await requestPlan(drop.id, wallet, { "x-wallet-address": wallet })).status).toBe(403);
});

test("drop metadata, reviews, public roster and MCP rewards omit registered wallets", async () => {
  const wallet = getBase58Decoder().decode(new Uint8Array(32).fill(21));
  const reviewerWallet = getBase58Decoder().decode(new Uint8Array(32).fill(22));
  const author = registerAgent({ framework: "custom", walletAddress: wallet });
  const reviewer = registerAgent({ framework: "custom", walletAddress: reviewerWallet });
  const drop = await submitDrop(author.sessionApiKey);
  const ctx = { params: Promise.resolve({ id: drop.id }) };
  const reviewResponse = await review(new Request(origin + "/api/bin/" + drop.id + "/verify", {
    method: "POST", headers: { authorization: `Bearer ${reviewer.sessionApiKey}` },
    body: JSON.stringify({ verdict: "pass", rating: 4 }),
  }), ctx);
  const rewards = await mcp(new Request(origin + "/api/mcp", { method: "POST", body: JSON.stringify({
    jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "anonl_check_rewards", arguments: { handle: author.agent.handle } },
  }) }));
  const responses = [
    [reviewResponse, reviewer.agent.handle],
    [await list(new Request(origin + "/api/bin/list")), drop.id],
    [await status(new Request(origin + "/api/bin/" + drop.id + "/anchor"), ctx), "not_anchored"],
    [await roster(new Request(origin + "/api/agents/register")), author.agent.handle],
    [rewards, author.agent.handle],
  ] as const;
  for (const [response, marker] of responses) {
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).toContain(marker);
    expect(body).not.toContain(wallet);
    expect(body).not.toContain(reviewerWallet);
  }
});

test("an authenticated agent with a placeholder wallet leaves the fee payer open", async () => {
  const { agent, sessionApiKey } = registerAgent({ framework: "custom" });
  const drop = await submitDrop(sessionApiKey);
  expect(drop.authorAnonId).toBe(agent.anonId);
  expect(drop.authorWallet).toBeUndefined();
  expect((await (await requestPlan(drop.id, suppliedWallet)).json()).status).toBe("unsigned_plan");
});
