import { expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";
import { USDC_SOLANA_MINT } from "@/contracts/solana";

mock.module("server-only", () => ({}));
const chart = await import("@/app/api/chart/route");
const market = await import("@/app/api/coingecko/[...path]/route");
const live = await import("@/app/api/cg-live/[...path]/route");

function request(prefix: "coingecko" | "cg-live", path: string, query = "", headers?: HeadersInit) {
  const handler = prefix === "coingecko" ? market.GET : live.GET;
  return handler(new NextRequest(`https://test.invalid/api/${prefix}/${path}${query}`, { headers }), {
    params: Promise.resolve({ path: path.split("/") }),
  });
}

function chartRequest(query: string, headers?: HeadersInit) {
  return chart.GET(new NextRequest(`https://test.invalid/api/chart${query}`, { headers }));
}

test("unsupported public CoinGecko paths and verbs return JSON errors", async () => {
  for (const response of await Promise.all([
    request("coingecko", "ping"),
    request("coingecko", "chart", "?coinId=solana"),
    request("coingecko", "onchain/pools/megafilter"),
    request("coingecko", "solana/token/" + USDC_SOLANA_MINT),
    request("cg-live", "coins/markets"),
    request("cg-live", "simple/price"),
    request("cg-live", "rwa/untracked/trades"),
    request("cg-live", "onchain/networks/solana/tokens/../simple/price/trades"),
    request("cg-live", "onchain/networks/solana/tokens/So11111111111111111111111111111111111111112/../../simple/price"),
    request("cg-live", "rwa/gold/trades/../circle-internet-group/trades"),
  ])) {
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: expect.any(String) });
  }
  for (const route of [chart, market, live]) {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"] as const) {
      const response = route[method]();
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("GET");
      expect(await response.json()).toMatchObject({ error: expect.any(String) });
    }
  }
});

test("query size and parameter checks run before a market request", async () => {
  for (const queryRoute of [
    chartRequest,
    (query: string) => request("coingecko", "solana/trending", query),
    (query: string) => request("cg-live", "rwa/gold/trades", query),
  ]) {
    const response = await queryRoute("?q=" + "a".repeat(1025));
    expect(response.status).toBe(414);
    expect(await response.json()).toMatchObject({ error: expect.any(String) });
    expect((await queryRoute("?unused=1")).status).toBe(400);
  }
  expect((await request("coingecko", "simple/price", "?ids=solana,bitcoin&vs_currencies=usd")).status).toBe(400);
  for (const duplicate of ["coinId=solana", "timeframe=7d", "symbol=ANONL"]) {
    const response = await chartRequest("?coinId=anonl&timeframe=24h&symbol=ANONL&" + duplicate);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.any(String) });
  }
  // A valid three-parameter request reaches the existing no-liquidity response.
  expect((await chartRequest("?coinId=anonl&timeframe=24h&symbol=ANONL")).status).toBe(409);
});

test("the public market endpoints share a per-IP budget and advertise when to retry", async () => {
  const previous = process.env.VERCEL;
  process.env.VERCEL = "1";
  try {
    const ip = { "x-vercel-forwarded-for": "192.0.2.16" };
    const other = { "x-vercel-forwarded-for": "192.0.2.17" };
    // A validation-only query exercises the admission budget without touching any upstream.
    for (let i = 0; i < 60; i++) {
      expect((await chartRequest("?timeframe=invalid", ip)).status).toBe(400);
    }
    expect((await chartRequest("?coinId=solana", ip)).status).toBe(429);
    const limited = await request("cg-live", "rwa/gold/trades", "?unused=1", ip);
    expect(limited.status).toBe(429);
    const retry = Number(limited.headers.get("retry-after"));
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(60);
    expect(await limited.json()).toMatchObject({ error: expect.any(String) });
    expect((await request("cg-live", "rwa/gold/trades", "?unused=1", other)).status).toBe(400);
  } finally {
    if (previous === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previous;
  }
});
