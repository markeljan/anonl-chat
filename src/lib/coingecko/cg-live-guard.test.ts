import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { NextRequest } from "next/server";

mock.module("server-only", () => ({}));

const { getCoinGeckoCache } = await import("./cache");
const { CG_LIVE_UPSTREAM_PER_MINUTE, resetCgLiveGuardsForTests } = await import("./cg-live-guard");
const live = await import("@/app/api/cg-live/[...path]/route");

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function mintFor(i: number): string {
  return `Mint${BASE58[Math.floor(i / BASE58.length) % BASE58.length]}${BASE58[i % BASE58.length]}`.padEnd(32, "1");
}

const sharedWindow = globalThis as typeof globalThis & { anonlPublicMarketWindow?: unknown };
function resetPerIpWindow() {
  delete sharedWindow.anonlPublicMarketWindow;
}

function get(path: string) {
  return live.GET(new NextRequest(`https://test.invalid/api/cg-live/${path}`), {
    params: Promise.resolve({ path: path.split("/") }),
  });
}
const tradesPath = (mint: string) => `onchain/networks/solana/tokens/${mint}/trades`;

let upstreamCalls: string[] = [];
const prevFetch = globalThis.fetch;
const prevKey = process.env.COINGECKO_API_KEY;
const prevProKey = process.env.COINGECKO_PRO_API_KEY;

function useKey(key: string | null) {
  delete process.env.COINGECKO_PRO_API_KEY;
  if (key === null) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = key;
}

beforeEach(() => {
  upstreamCalls = [];
  resetCgLiveGuardsForTests();
  getCoinGeckoCache().invalidate();
  resetPerIpWindow();
  globalThis.fetch = (async (input: string | URL | Request) => {
    upstreamCalls.push(String(input));
    return Response.json({ data: [{ id: "trade-1", type: "trade", attributes: {} }] });
  }) as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = prevFetch;
  if (prevKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = prevKey;
  if (prevProKey === undefined) delete process.env.COINGECKO_PRO_API_KEY;
  else process.env.COINGECKO_PRO_API_KEY = prevProKey;
  resetCgLiveGuardsForTests();
  resetPerIpWindow();
});

describe("/api/cg-live cache and upstream budget", () => {
  it("serves repeat and concurrent requests for one path from one upstream call", async () => {
    useKey("test-key-not-real");
    const path = tradesPath(mintFor(1));
    const first = await get(path);
    expect(first.status).toBe(200);
    expect(first.headers.get("x-cg-live-cache")).toBe("miss");
    expect(await first.json()).toMatchObject({ ok: true, dataFreshness: "live" });

    const viewers = await Promise.all(Array.from({ length: 8 }, () => get(path)));
    for (const res of viewers) {
      expect(res.status).toBe(200);
      expect(res.headers.get("x-cg-live-cache")).toBe("hit");
      expect(await res.json()).toMatchObject({ ok: true, dataFreshness: "live" });
    }
    expect(upstreamCalls).toHaveLength(1);

    // Concurrent first requests for a new path share the in-flight build.
    const burst = await Promise.all(Array.from({ length: 5 }, () => get(tradesPath(mintFor(2)))));
    for (const res of burst) expect(res.status).toBe(200);
    expect(upstreamCalls).toHaveLength(2);
  });

  it("answers 429 with Retry-After once the minute's upstream budget is spent, but still serves cached paths", async () => {
    useKey("test-key-not-real");
    for (let i = 0; i < CG_LIVE_UPSTREAM_PER_MINUTE; i++) {
      if (i % 50 === 0) resetPerIpWindow(); // stay under the separate per-IP limit
      expect((await get(tradesPath(mintFor(i)))).status).toBe(200);
    }
    expect(upstreamCalls).toHaveLength(CG_LIVE_UPSTREAM_PER_MINUTE);

    resetPerIpWindow();
    const refused = await get(tradesPath(mintFor(CG_LIVE_UPSTREAM_PER_MINUTE)));
    expect(refused.status).toBe(429);
    const retry = Number(refused.headers.get("retry-after"));
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(60);
    const body = await refused.json();
    expect(body).toMatchObject({ ok: false, error: expect.any(String), retryAfterSeconds: retry });
    expect(JSON.stringify(body)).not.toContain("test-key-not-real");
    expect(upstreamCalls).toHaveLength(CG_LIVE_UPSTREAM_PER_MINUTE);

    // A path already in the 5s cache costs nothing, so it is still answered.
    const cached = await get(tradesPath(mintFor(0)));
    expect(cached.status).toBe(200);
    expect(cached.headers.get("x-cg-live-cache")).toBe("hit");
  });

  it("keeps the per-IP limit in front of the cache", async () => {
    useKey("test-key-not-real");
    const path = tradesPath(mintFor(3));
    for (let i = 0; i < 60; i++) expect((await get(path)).status).toBe(200);
    const limited = await get(path);
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({ error: "Market data request limit reached" });
    expect(upstreamCalls).toHaveLength(1);
  });

  it("keyless: saved samples as before, no upstream call and no budget refusal", async () => {
    useKey(null);
    for (let i = 0; i <= CG_LIVE_UPSTREAM_PER_MINUTE; i++) {
      if (i % 50 === 0) resetPerIpWindow();
      const res = await get(tradesPath(mintFor(i)));
      expect(res.status).toBe(200);
      expect(res.headers.get("x-data-freshness")).toBe("saved_sample");
    }
    resetPerIpWindow();
    const tape = await get("rwa/gold/trades");
    expect(tape.status).toBe(200);
    expect(await tape.json()).toMatchObject({
      ok: true,
      assetId: "gold",
      solanaMint: null,
      trades: [],
      note: "Live trade tape needs a server CoinGecko key. This sample has no saved trades.",
      dataFreshness: "saved_sample",
    });
    expect(upstreamCalls).toHaveLength(0);
  });
});
