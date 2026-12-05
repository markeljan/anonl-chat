import { expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";
import { USDC_SOLANA_MINT } from "@/contracts/solana";

mock.module("server-only", () => ({}));
const market = await import("@/app/api/coingecko/[...path]/route");
const live = await import("@/app/api/cg-live/[...path]/route");

function request(prefix: "coingecko" | "cg-live", path: string, query = "", headers?: HeadersInit) {
  const handler = prefix === "coingecko" ? market.GET : live.GET;
  return handler(new NextRequest(`https://test.invalid/api/${prefix}/${path}${query}`, { headers }), {
    params: Promise.resolve({ path: path.split("/") }),
  });
}

test("unsupported public CoinGecko paths and verbs return JSON errors", async () => {
  for (const response of await Promise.all([
    request("coingecko", "ping"),
    request("coingecko", "onchain/pools/megafilter"),
    request("coingecko", "solana/token/" + USDC_SOLANA_MINT),
    request("cg-live", "coins/markets"),
    request("cg-live", "simple/price"),
    request("cg-live", "rwa/untracked/trades"),
  ])) {
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: expect.any(String) });
  }
  for (const route of [market, live]) {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"] as const) {
      const response = route[method]();
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("GET");
      expect(await response.json()).toMatchObject({ error: expect.any(String) });
    }
  }
});

test("query size and parameter checks run before a market request", async () => {
  for (const [prefix, path] of [["coingecko", "chart"], ["cg-live", "rwa/gold/trades"]] as const) {
    const response = await request(prefix, path, "?q=" + "a".repeat(1025));
    expect(response.status).toBe(414);
    expect(await response.json()).toMatchObject({ error: expect.any(String) });
    expect((await request(prefix, path, "?unused=1")).status).toBe(400);
  }
  expect((await request("coingecko", "simple/price", "?ids=solana,bitcoin&vs_currencies=usd")).status).toBe(400);
  expect((await request("coingecko", "chart", "?coinId=solana&coinId=bitcoin")).status).toBe(400);
});

test("the public market endpoints share a per-IP budget and advertise when to retry", async () => {
  const previous = process.env.VERCEL;
  process.env.VERCEL = "1";
  try {
    const ip = { "x-vercel-forwarded-for": "192.0.2.16" };
    const other = { "x-vercel-forwarded-for": "192.0.2.17" };
    // A validation-only query exercises the admission budget without touching any upstream.
    for (let i = 0; i < 60; i++) {
      expect((await request("coingecko", "chart", "?timeframe=invalid", ip)).status).toBe(400);
    }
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
