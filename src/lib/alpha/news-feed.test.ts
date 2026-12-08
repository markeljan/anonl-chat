import { afterEach, describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");
const { loadUnifiedAlphaFeed } = await import("./news-feed");

const originalFetch = globalThis.fetch;
const originalKey = process.env.COINGECKO_API_KEY;
const originalProKey = process.env.COINGECKO_PRO_API_KEY;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.COINGECKO_API_KEY;
  else process.env.COINGECKO_API_KEY = originalKey;
  if (originalProKey === undefined) delete process.env.COINGECKO_PRO_API_KEY;
  else process.env.COINGECKO_PRO_API_KEY = originalProKey;
  getCoinGeckoCache().invalidate();
});

describe("loadUnifiedAlphaFeed live CoinGecko Pro shapes", () => {
  test("reads live /news posted_at, related_coin_ids, author/source_name, and type alongside /search/trending and /coins/top_gainers_losers", async () => {
    getCoinGeckoCache().invalidate();
    process.env.COINGECKO_API_KEY = "test-key-not-real";

    const cgCalls: Array<{ url: string; apiKey: string | null }> = [];
    const now = Date.UTC(2026, 11, 8, 17, 30, 0);

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      if (url.startsWith("https://pro-api.coingecko.com/api/v3/")) {
        cgCalls.push({ url, apiKey: headers.get("x-cg-pro-api-key") });
      }

      if (url === "https://pro-api.coingecko.com/api/v3/news") {
        // Exact CoinGecko Pro /news payload shape (no id, description, content, updated_at, created_at, published_at).
        return new Response(
          JSON.stringify([
            {
              title: "Solana Tokenized Equities Volume Hits Monthly High",
              url: "https://cryptobriefing.com/solana-tokenized-equities-high",
              image: "https://static.coingecko.com/news.png",
              author: "Jane Desk",
              posted_at: "2026-12-08T17:00:51Z",
              type: "news",
              source_name: "Crypto Briefing",
              related_coin_ids: ["solana", "circle-xstock"],
            },
            {
              title: "DEX Liquidity Deepens Across Raydium and Meteora",
              url: "https://www.coindesk.com/solana-dex-liquidity",
              image: null,
              author: null,
              posted_at: "2026-12-08T16:15:00Z",
              type: "news",
              source_name: "CoinDesk",
              related_coin_ids: [],
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (url === "https://pro-api.coingecko.com/api/v3/search/trending") {
        return new Response(
          JSON.stringify({
            coins: [
              {
                item: {
                  id: "ethena",
                  name: "Ethena",
                  symbol: "ENA",
                  market_cap_rank: 56,
                  score: 0,
                  data: { price_change_percentage_24h: { usd: 2.55 } },
                },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (url === "https://pro-api.coingecko.com/api/v3/coins/top_gainers_losers?vs_currency=usd&duration=24h") {
        return new Response(
          JSON.stringify({
            top_gainers: [
              {
                id: "palladium-network",
                symbol: "PLLDv3",
                name: "Palladium Network",
                market_cap_rank: 384,
                usd: 0.42,
                usd_24h_vol: 1_200_000,
                usd_24h_change: 43.4,
              },
            ],
            top_losers: [],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      // x4o2 endpoints unavailable -> CoinGecko items live, feed honestly partly_saved.
      return new Response(JSON.stringify({ error: "payment required" }), { status: 402 });
    }) as typeof fetch;

    const feed = await loadUnifiedAlphaFeed(now, { bypassCache: true });

    expect(cgCalls.map((c) => c.url).sort()).toEqual([
      "https://pro-api.coingecko.com/api/v3/coins/top_gainers_losers?vs_currency=usd&duration=24h",
      "https://pro-api.coingecko.com/api/v3/news",
      "https://pro-api.coingecko.com/api/v3/search/trending",
    ]);
    expect(cgCalls.every((c) => c.apiKey === "test-key-not-real")).toBe(true);
    expect(feed.dataFreshness).toBe("partly_saved");

    const newsItems = feed.items.filter((i) => i.source === "coingecko_news");
    expect(newsItems).toHaveLength(2);

    const first = newsItems.find((i) => i.title.includes("Tokenized Equities"));
    expect(first).toBeDefined();
    // Real posted_at preserved instead of clobbered with nowIso (2026-12-08T17:30:00.000Z).
    expect(first!.publishedAt).toBe("2026-12-08T17:00:51.000Z");
    expect(first!.relatedCoinIds).toEqual(["solana", "circle-xstock"]);
    expect(first!.handle).toBe("Jane Desk");
    expect(first!.summary).toBe("Crypto Briefing (news) — solana, circle-xstock");

    const second = newsItems.find((i) => i.title.includes("DEX Liquidity"));
    expect(second).toBeDefined();
    expect(second!.publishedAt).toBe("2026-12-08T16:15:00.000Z");
    expect(second!.handle).toBe("CoinDesk");
    expect(second!.summary).toBe("CoinDesk (news) — DEX Liquidity Deepens Across Raydium and Meteora");

    const trending = feed.items.find((i) => i.id === "cg-trending:ethena");
    expect(trending?.priceDeltaSincePostPct).toBe(2.55);

    const gainer = feed.items.find((i) => i.id === "cg-gainer:palladium-network");
    expect(gainer?.priceDeltaSincePostPct).toBe(43.4);
  });

  test("falls back to saved_sample when all CoinGecko and x4o2 endpoints fail", async () => {
    getCoinGeckoCache().invalidate();
    process.env.COINGECKO_API_KEY = "test-key-not-real";
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "unavailable" }), { status: 503 })) as unknown as typeof fetch;

    const feed = await loadUnifiedAlphaFeed(Date.UTC(2026, 11, 8, 17, 30, 0), { bypassCache: true });
    expect(feed.dataFreshness).toBe("saved_sample");
    expect(feed.items.every((i) => i.id.startsWith("sample:"))).toBe(true);
  });
});
