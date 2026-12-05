import { afterAll, afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { NextRequest } from "next/server";

mock.module("server-only", () => ({}));

/**
 * Upstream failures must never reach the caller. Each library is wrapped so it only fails while
 * `failing` is set; otherwise it delegates to the real implementation, so other test files that
 * share this process see unchanged behaviour.
 */
const UPSTREAM_SECRET =
  "GET https://pro-api.coingecko.com/api/v3/x?x_cg_pro_api_key=CG-LEAKYKEY 502; postgres://anon:pw@ep-leak.neon.tech/db";
const LEAK_MARKERS = ["LEAKYKEY", "postgres://", "neon.tech", "pro-api.coingecko.com", "ep-leak"];
let failing = false;
const boom = () => {
  throw new Error(UPSTREAM_SECRET);
};

async function wrap(specifier: string, names: string[], fail: (real: (...a: unknown[]) => unknown) => (...a: unknown[]) => unknown) {
  const real = (await import(specifier)) as Record<string, unknown>;
  const originals = Object.fromEntries(names.map((name) => [name, real[name] as (...a: unknown[]) => unknown]));
  mock.module(specifier, () => ({
    ...real,
    ...Object.fromEntries(names.map((name) => [name, (...args: unknown[]) =>
      failing ? fail(originals[name])(...args) : originals[name](...args)])),
  }));
}

await wrap("@/lib/alpha/news-feed", ["loadUnifiedAlphaFeed"], () => boom);
await wrap("@/lib/launchpad/store", ["listLaunches", "createLaunch"], () => boom);
await wrap("@/lib/coingecko/rwa", ["getRwaAnalyticsDetail"], () => boom);
await wrap("@/lib/coingecko/client", ["fetchCoinGeckoAlphaFeeds"], () => boom);
await wrap("@/lib/coingecko/client", ["cgFetchJson"], () => async () => ({
  data: null, status: 502, error: UPSTREAM_SECRET, dataFreshness: "saved_sample", cacheHit: false, rateLimited: false,
}));

const { POST: mcp } = await import("@/app/api/mcp/route");
const { GET: launchpadGet, POST: launchpadPost } = await import("@/app/api/launchpad/route");
const { GET: rwa } = await import("@/app/api/rwa/[assetId]/route");
const { GET: feeds } = await import("@/app/api/feeds/unified/route");
const { GET: cgLive } = await import("@/app/api/cg-live/[...path]/route");
const { RPC_RATE_LIMITED } = await import("@/lib/agents/mcp");
const { effectiveLimit, hitRateLimit, resetRateLimitsForTests, RATE_LIMITS } = await import("@/lib/http/rate-limit");

const origin = "http://localhost:3000";
const rpc = (body: unknown) => new Request(origin + "/api/mcp", {
  method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" },
});
const callTool = (id: number, name: string, args: Record<string, unknown> = {}) =>
  rpc({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });

let logged: string[] = [];
let errorSpy: ReturnType<typeof spyOn>;
beforeEach(() => {
  resetRateLimitsForTests();
  failing = false;
  logged = [];
  errorSpy = spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  });
});
afterEach(() => {
  failing = false;
  errorSpy.mockRestore();
});
afterAll(resetRateLimitsForTests);

function expectNoLeak(text: string) {
  for (const marker of LEAK_MARKERS) expect(text).not.toContain(marker);
}

/** The body carries an error id that matches the single log line, and neither leaks upstream text. */
async function expectSafeFailure(response: Response, status: number) {
  expect(response.status).toBe(status);
  const text = await response.text();
  expectNoLeak(text);
  const { errorId } = JSON.parse(text) as { errorId: string };
  expect(errorId).toMatch(/^[0-9a-f]{8}$/);
  expect(logged).toHaveLength(1);
  expect(logged[0]).toContain(`id=${errorId}`);
  expectNoLeak(logged[0]);
}

describe("MCP generic errors", () => {
  test("an upstream failure returns a fixed message and an error id, and logs nothing sensitive", async () => {
    failing = true;
    const response = await mcp(callTool(7, "anonl_read_board"));
    expect(response.status).toBe(200);
    const text = await response.text();
    expectNoLeak(text);
    const body = JSON.parse(text);
    expect(body).toMatchObject({ jsonrpc: "2.0", id: 7, error: { code: -32603, message: "Internal error" } });
    expect(body.error.data.errorId).toMatch(/^[0-9a-f]{8}$/);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain(`id=${body.error.data.errorId}`);
    expect(logged[0]).toContain("kind=Error");
    expectNoLeak(logged[0]);
  });

  test("validation messages are kept, scoped to the caller's own input fields", async () => {
    const response = await mcp(callTool(8, "anonl_register", { framework: "custom", modelTag: 42 }));
    const body = await response.json();
    expect(body.error).toMatchObject({ code: -32602, message: "Invalid params" });
    expect(body.error.data.issues).toEqual([{ path: "modelTag", message: expect.any(String) }]);
    expect(logged).toHaveLength(0);
  });
});

describe("MCP rate limits", () => {
  const fill = (rule: { name: string; limit: number; windowMs: number }) => {
    for (let i = 0; i < effectiveLimit(rule, "direct"); i++) expect(hitRateLimit(rule, "direct")).toBeUndefined();
  };

  test("every tools/call is limited per client with a JSON-RPC error and a retry hint", async () => {
    fill(RATE_LIMITS.mcpToolCall);
    const response = await mcp(callTool(9, "anonl_check_rewards"));
    expect(response.status).toBe(429);
    const retryAfter = Number(response.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThan(0);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(await response.json()).toEqual({
      jsonrpc: "2.0",
      id: 9,
      error: { code: RPC_RATE_LIMITED, message: "Rate limit exceeded", data: { retryAfterSeconds: retryAfter } },
    });
    // Discovery stays available while tool calls are throttled.
    expect((await mcp(rpc({ jsonrpc: "2.0", id: 10, method: "tools/list" }))).status).toBe(200);
    expect((await mcp(rpc({ jsonrpc: "2.0", id: 11, method: "initialize", params: {} }))).status).toBe(200);
  });

  test("initialize and tools/list get a generous separate bucket that tool calls do not drain", async () => {
    expect(RATE_LIMITS.mcpRequest.limit).toBeGreaterThanOrEqual(RATE_LIMITS.mcpToolCall.limit * 5);
    fill(RATE_LIMITS.mcpRequest);
    const listed = await mcp(rpc({ jsonrpc: "2.0", id: "a", method: "tools/list" }));
    expect(listed.status).toBe(429);
    expect((await listed.json()).error).toMatchObject({ code: RPC_RATE_LIMITED, data: { retryAfterSeconds: expect.any(Number) } });
    expect((await mcp(callTool(12, "anonl_check_rewards"))).status).toBe(200);
  });
});

describe("public routes do not echo upstream error text", () => {
  test("launchpad GET", async () => {
    failing = true;
    await expectSafeFailure(await launchpadGet(new NextRequest(origin + "/api/launchpad")), 500);
  });

  test("launchpad POST", async () => {
    failing = true;
    const response = await launchpadPost(new NextRequest(origin + "/api/launchpad", {
      method: "POST",
      body: JSON.stringify({
        name: "Circle Spread Alpha", symbol: "$crclspd", description: "Paired to CRCL RWA.", quoteAsset: "CRCL",
        sourceAlphaMessageId: "msg-rwa-crcl-001", transferFeeBps: 250, confidentialEnabled: true, initialBuyQuoteUi: 5,
      }),
    }));
    await expectSafeFailure(response, 500);
  });

  test("rwa asset detail", async () => {
    failing = true;
    const response = await rwa(new NextRequest(origin + "/api/rwa/nvidia"), { params: Promise.resolve({ assetId: "nvidia" }) });
    await expectSafeFailure(response, 500);
  });

  test("unified feed", async () => {
    failing = true;
    await expectSafeFailure(await feeds(new NextRequest(origin + "/api/feeds/unified")), 500);
  });

  test("cg-live proxy", async () => {
    failing = true;
    const mint = "So11111111111111111111111111111111111111112";
    const path = ["onchain", "networks", "solana", "tokens", mint, "trades"];
    const response = await cgLive(new NextRequest(origin + "/api/cg-live/" + path.join("/")), {
      params: Promise.resolve({ path }),
    });
    expect(response.status).toBe(502);
    const text = await response.text();
    expectNoLeak(text);
    expect(JSON.parse(text)).toMatchObject({ ok: false, error: "No live or fallback payload found" });
  });
});
