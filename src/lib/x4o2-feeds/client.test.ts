import { beforeEach, describe, expect, it, mock } from "bun:test";

import { DataSourceHealthSchema } from "@/contracts/board";
import { UnifiedAlphaFeedItemSchema } from "@/contracts/coingecko";
import { WRAPPED_SOL_MINT } from "@/contracts/solana";

mock.module("server-only", () => ({}));

import type { FetchLike } from "@/lib/coingecko/client";
const { getX4o2Cache } = await import("@/lib/coingecko/cache");
const { fetchX4o2Feeds } = await import("./client");

describe("x4o2-feeds client", () => {
  beforeEach(() => {
    getX4o2Cache().invalidate();
  });

  it("normalizes live HTTP 200 payloads from fomo, pump, and stonkfun with Bearer auth", async () => {
    const capturedAuthHeaders: Array<string | null> = [];

    const mockFetch: FetchLike = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const headers = new Headers(init?.headers);
      capturedAuthHeaders.push(headers.get("Authorization"));

      if (url.startsWith("https://fomo.x4o2.com/v1/feed")) {
        return new Response(
          JSON.stringify({
            data: {
              feed: [
                {
                  id: "f1",
                  tokenAddress: "MintFomo1111111111111111111111111111111111",
                  createdAt: "2026-12-04T19:58:00.000Z",
                  type: "swap",
                  likes: 30,
                  verified: true,
                  body: {
                    ticker: "ALPHA",
                    userHandle: "whale_anon",
                    marketCap: "5400000",
                    percentPnl: 34.5,
                  },
                },
              ],
            },
          }),
          { status: 200 },
        );
      }

      if (url.startsWith("https://fomo.x4o2.com/v1/tokens/trending")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                change24: "88.2",
                createdAt: 1796400000,
                holders: 3100,
                volume24: "920000",
                token: {
                  address: "MintFomoTrend22222222222222222222222222222",
                  name: "Fomo Runner",
                  symbol: "RUN",
                },
              },
            ],
          }),
          { status: 200 },
        );
      }

      if (url.startsWith("https://pump.x4o2.com/v1/coins/trending")) {
        return new Response(
          JSON.stringify({
            data: {
              serverTs: Date.parse("2026-12-04T19:59:00.000Z"),
              entries: [
                {
                  m: "MintPumpTrend33333333333333333333333333333",
                  n: "Pump Leader",
                  t: "PLEAD",
                  mc: 850000,
                  vUsd1h: 210000,
                  p: 94,
                  kol: 7,
                  nh: 1200,
                  lp: "pump",
                },
              ],
            },
          }),
          { status: 200 },
        );
      }

      if (url.startsWith("https://pump.x4o2.com/v1/coins/feed")) {
        return new Response(
          JSON.stringify({
            data: {
              coins: [
                {
                  coinMint: "MintPumpFeed444444444444444444444444444444",
                  coinName: "Agent Fuel",
                  symbol: "FUEL",
                  marketCap: 420000,
                  narrative: "Solana agent compute rotation",
                  position: {
                    userName: "trader1",
                    xUsername: "trader1_x",
                    pnlPercentage: 22.1,
                  },
                },
              ],
            },
          }),
          { status: 200 },
        );
      }

      if (url.startsWith("https://stonkfun.x4o2.com/v1/launches")) {
        return new Response(
          JSON.stringify({
            data: {
              items: [
                {
                  pool: "PoolStonk111111111111111111111111111111111",
                  curvePool: "PoolStonk111111111111111111111111111111111",
                  mint: "MintStonk555555555555555555555555555555555",
                  quoteMint: WRAPPED_SOL_MINT,
                  kind: "launchlab",
                  lifecycle: "graduated",
                  creator: "Creator11111111111111111111111111111111111",
                  name: "Stonk Alpha",
                  symbol: "STNK",
                  createdAt: "2026-12-04T19:00:00.000Z",
                  observedAt: "2026-12-04T19:57:00.000Z",
                  priceQuote: 0.00012,
                  priceUsd: 0.026,
                  marketCapUsd: 2600000,
                },
              ],
            },
          }),
          { status: 200 },
        );
      }

      return new Response("Not Found", { status: 404 });
    };

    const bundle = await fetchX4o2Feeds({
      apiKey: "x4o2_test_key_123",
      fetchImpl: mockFetch,
      bypassCache: true,
    });

    expect(capturedAuthHeaders.every((h) => h === "Bearer x4o2_test_key_123")).toBe(true);
    expect(bundle.dataFreshness).toBe("live");
    expect(bundle.paymentChallengeDetected).toBe(false);
    expect(bundle.computedDisclaimer).toBe("App-computed — not a CoinGecko field.");

    expect(bundle.items.length).toBe(5);
    for (const item of bundle.items) {
      expect(() => UnifiedAlphaFeedItemSchema.parse(item)).not.toThrow();
    }

    expect(bundle.stonkfunLaunches).toHaveLength(1);
    expect(bundle.stonkfunLaunches[0].symbol).toBe("STNK");
    expect(bundle.stonkfunLaunches[0].lifecycle).toBe("graduated");
    expect(bundle.stonkfunLaunches[0].dataFreshness).toBe("live");

    expect(bundle.health).toHaveLength(3);
    for (const h of bundle.health) {
      const parsed = DataSourceHealthSchema.parse(h);
      expect(parsed.status).toBe("live");
    }
  });

  it("falls back gracefully on HTTP 402 Payment Required without a funded key", async () => {
    const mock402Fetch: FetchLike = async () =>
      new Response(JSON.stringify({ error: "payment_required" }), {
        status: 402,
        headers: {
          "PAYMENT-REQUIRED": "eyJ4NDAyVmVyc2lvbiI6Mn0=",
        },
      });

    const bundle = await fetchX4o2Feeds({
      apiKey: null,
      fetchImpl: mock402Fetch,
      bypassCache: true,
    });

    expect(bundle.dataFreshness).toBe("saved_sample");
    expect(bundle.paymentChallengeDetected).toBe(true);
    expect(bundle.items.some((i) => i.source === "fomo")).toBe(true);
    expect(bundle.items.some((i) => i.source === "pump")).toBe(true);
    expect(bundle.items.some((i) => i.source === "stonkfun")).toBe(true);
    expect(bundle.stonkfunLaunches.length).toBeGreaterThan(0);
    expect(bundle.stonkfunLaunches.every((l) => l.dataFreshness === "saved_sample")).toBe(true);
    expect(bundle.health.every((h) => h.status === "cached")).toBe(true);
  });

  it("tags partly_saved when some upstreams succeed and others return 402", async () => {
    const mixedFetch: FetchLike = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("https://fomo.x4o2.com/v1/feed")) {
        return new Response(
          JSON.stringify({
            data: {
              feed: [
                {
                  id: "f-live",
                  tokenAddress: "MintLive1111111111111111111111111111111111",
                  createdAt: "2026-12-04T19:59:00.000Z",
                  type: "swap",
                  likes: 12,
                  body: { ticker: "LIVE", userHandle: "live_anon" },
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ error: "payment_required" }), { status: 402 });
    };

    const bundle = await fetchX4o2Feeds({
      apiKey: null,
      fetchImpl: mixedFetch,
      bypassCache: true,
    });

    expect(bundle.dataFreshness).toBe("partly_saved");
    expect(bundle.paymentChallengeDetected).toBe(true);
    const fomoHealth = bundle.health.find((h) => h.id === "x4o2_fomo");
    const pumpHealth = bundle.health.find((h) => h.id === "x4o2_pump");
    expect(fomoHealth?.status).toBe("live");
    expect(pumpHealth?.status).toBe("cached");
  });
});
