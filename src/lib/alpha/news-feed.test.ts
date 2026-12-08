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
    expect(first!.summary).toBe(
      "Crypto Briefing · by Jane Desk · Related: Solana, Circle xStock · Headline and link only from CoinGecko.",
    );
    expect(first!.convictionScore).toBeUndefined();

    const second = newsItems.find((i) => i.title.includes("DEX Liquidity"));
    expect(second).toBeDefined();
    expect(second!.publishedAt).toBe("2026-12-08T16:15:00.000Z");
    expect(second!.handle).toBe("CoinDesk");
    expect(second!.summary).toBe("CoinDesk · Headline and link only from CoinGecko.");
    expect(second!.summary).not.toContain(second!.title);
    expect(second!.convictionScore).toBeUndefined();

    const trending = feed.items.find((i) => i.id === "cg-trending:ethena");
    expect(trending?.priceDeltaSincePostPct).toBe(2.55);

    const gainer = feed.items.find((i) => i.id === "cg-gainer:palladium-network");
    expect(gainer?.priceDeltaSincePostPct).toBe(43.4);
  });

  test("formats live /news, /search/trending, /top_gainers_losers, and digest truthfully with zero extra CoinGecko calls", async () => {
    getCoinGeckoCache().invalidate();
    process.env.COINGECKO_API_KEY = "test-key-not-real";
    const now = Date.UTC(2026, 11, 8, 18, 15, 0);

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://pro-api.coingecko.com/api/v3/news") {
        return new Response(
          JSON.stringify([
            {
              title: "MoneyGram Cloud Move Hits 100%, Retiring Mainframes After MGUSD Launch",
              url: "https://bsc.news/news/moneygram-cloud-move-mainframe-mgusd?utm_source=coingecko&utm_medium=feed",
              image: "https://assets.coingecko.com/articles/images/108991075/large/open-uri.png",
              author: "BSCN",
              posted_at: "2026-12-08T18:01:16Z",
              type: "news",
              source_name: "BSC News",
              related_coin_ids: ["mgusd"],
            },
            {
              title: "MICROSOFT: CVE-2026-70061 Windows iSCSI Remote Code Execution Vulnerability",
              url: "https://msrc.microsoft.com/update-guide/vulnerability/CVE-2026-70061",
              image: null,
              author: "msrc",
              posted_at: "2026-12-08T17:50:00Z",
              type: "news",
              source_name: "Tree News",
              related_coin_ids: [],
            },
            {
              title: "Tokenized equities wrap across Circle and OpenEden",
              url: "https://cryptobriefing.com/circle-openeden-wrap",
              image: null,
              author: "Estefano Gomez",
              posted_at: "2026-12-08T17:48:25Z",
              type: "opinion",
              source_name: "Crypto Briefing",
              related_coin_ids: ["circle-internet-group", "openeden"],
            },
            {
              title: "BLOOMBERG LAW: Blockchain Group's Chief Sees Long Odds for Crypto Legislation in Upcoming Session",
              url: "https://news.bloomberglaw.com/banking-law/blockchain-groups-chief",
              image: null,
              author: "news",
              posted_at: "2026-12-08T17:45:00Z",
              type: "news",
              source_name: "Tree News",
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
                  id: "official-trump",
                  name: "Official Trump",
                  symbol: "TRUMP",
                  slug: "official-trump",
                  market_cap_rank: 131,
                  score: 0,
                  data: { price_change_percentage_24h: { usd: 2.9000991894543637 } },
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
                id: "openeden",
                symbol: "eden",
                name: "OpenEden",
                market_cap_rank: 460,
                usd: 0.0895,
                usd_24h_vol: 125_359_460,
                usd_24h_change: 130.7321,
              },
              {
                id: "portal-2",
                symbol: "portal",
                name: "Portal",
                market_cap_rank: 818,
                usd: 0.0173,
                usd_24h_vol: 60_603_020,
                usd_24h_change: 82.8859,
              },
              {
                id: "intuition",
                symbol: "TRUST",
                name: "Intuition",
                market_cap_rank: 903,
                usd: 0.071,
                usd_24h_vol: 17_270_995,
                usd_24h_change: 62.4589,
              },
            ],
            top_losers: [],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === "https://fomo.x4o2.com/api/pulse") {
        // An x4o2 row with no 24h price change must not get a fabricated conviction score from its array index.
        return new Response(JSON.stringify([{ id: "f1", name: "Whale Rotation", symbol: "SOL" }]), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    }) as typeof fetch;

    const feed = await loadUnifiedAlphaFeed(now, { bypassCache: true });

    const mgusdNews = feed.items.find((i) => i.title.includes("MoneyGram"));
    expect(mgusdNews).toBeDefined();
    expect(mgusdNews!.summary).toBe("BSC News · by BSCN · Related: mgusd · Headline and link only from CoinGecko.");
    expect(mgusdNews!.convictionScore).toBeUndefined();
    expect(mgusdNews!.attributionLabel).toBe("Data by CoinGecko API (https://www.coingecko.com)");

    const cveNews = feed.items.find((i) => i.title.includes("CVE-2026-70061"));
    expect(cveNews).toBeDefined();
    expect(cveNews!.summary).toBe("Tree News · by msrc · Headline and link only from CoinGecko.");
    expect(cveNews!.summary).not.toContain("MICROSOFT:");
    expect(cveNews!.url).toBe("https://msrc.microsoft.com/update-guide/vulnerability/CVE-2026-70061");

    const circleWrap = feed.items.find((i) => i.title.includes("Circle and OpenEden"));
    expect(circleWrap!.summary).toBe(
      "Crypto Briefing (opinion) · by Estefano Gomez · Related: Circle, OpenEden · Headline and link only from CoinGecko.",
    );

    const treeGenericAuthor = feed.items.find((i) => i.title.includes("BLOOMBERG LAW"));
    expect(treeGenericAuthor).toBeDefined();
    expect(treeGenericAuthor!.handle).toBe("Tree News");
    expect(treeGenericAuthor!.summary).toBe("Tree News · Headline and link only from CoinGecko.");

    const trump = feed.items.find((i) => i.id === "cg-trending:official-trump");
    expect(trump!.summary).toBe("Official Trump (TRUMP) is #1 on CoinGecko trending, market cap rank #131, +2.90% (24h).");
    expect(trump!.priceDeltaSincePostPct).toBe(2.9);
    expect(trump!.convictionScore).toBeGreaterThan(0);
    expect(trump!.attributionLabel).toContain("App-computed — not a CoinGecko field.");

    const eden = feed.items.find((i) => i.id === "cg-gainer:openeden");
    const portal = feed.items.find((i) => i.id === "cg-gainer:portal-2");
    const intuition = feed.items.find((i) => i.id === "cg-gainer:intuition");
    expect(eden!.title).toBe("OpenEden is #1 among 24h top gainers");
    expect(portal!.title).toBe("Portal is #2 among 24h top gainers");
    expect(portal!.summary).toBe("Portal (PORTAL) is #2 on CoinGecko 24h top gainers (+82.89% in 24h), market cap rank #818.");
    expect(portal!.summary).not.toContain("leads");
    expect(intuition!.title).toBe("Intuition is #3 among 24h top gainers");

    const fomoItem = feed.items.find((i) => i.id === "fomo:f1");
    expect(fomoItem?.convictionScore).toBeUndefined();

    const digest = feed.items.find((i) => i.source === "x_alpha");
    expect(digest?.title).toBe("CoinGecko feed digest");
    expect(digest?.title).not.toContain("X synthesis");
    expect(digest?.summary.length).toBeLessThanOrEqual(400);
    expect(digest?.summary.endsWith("not a CoinGecko field.")).toBe(true);
    expect(digest?.attributionLabel).toContain("Data by CoinGecko API (https://www.coingecko.com)");
  });

  test("digest omits convictionScore when only plain news items succeeded (no market inputs)", async () => {
    getCoinGeckoCache().invalidate();
    process.env.COINGECKO_API_KEY = "test-key-not-real";

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://pro-api.coingecko.com/api/v3/news") {
        return new Response(
          JSON.stringify([
            {
              title: "Protocol governance note",
              url: "https://www.coindesk.com/governance-note",
              author: "Desk",
              posted_at: "2026-12-08T16:00:00Z",
              type: "news",
              source_name: "CoinDesk",
              related_coin_ids: [],
            },
          ]),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ error: "unavailable" }), { status: 503 });
    }) as typeof fetch;

    const feed = await loadUnifiedAlphaFeed(Date.UTC(2026, 11, 8, 18, 0, 0), { bypassCache: true });
    const digest = feed.items.find((i) => i.source === "x_alpha");
    expect(digest).toBeDefined();
    expect(digest!.convictionScore).toBeUndefined();
    expect(digest!.summary).toContain("No market-change score available.");
  });

  test("keyless path returns saved_sample immediately with zero network fetches and non-recent sample timestamp", async () => {
    getCoinGeckoCache().invalidate();
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;

    let fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount += 1;
      throw new Error("keyless alpha feed must not call network");
    }) as unknown as typeof fetch;

    const feed = await loadUnifiedAlphaFeed(Date.UTC(2026, 11, 8, 18, 0, 0), { bypassCache: true });
    expect(fetchCount).toBe(0);
    expect(feed.dataFreshness).toBe("saved_sample");
    expect(feed.generatedAt).toBe("2026-12-04T15:00:00.000Z");
    expect(feed.items.every((i) => i.id.startsWith("sample:"))).toBe(true);
    expect(feed.items.every((i) => i.publishedAt === "2026-12-04T15:00:00.000Z")).toBe(true);

    const sampleNews = feed.items.find((i) => i.id === "sample:cg-news:circle");
    expect(sampleNews?.convictionScore).toBeUndefined();
    expect(sampleNews?.url).toBeUndefined();
    expect(sampleNews?.summary).toContain("Circle (CRCL)");
    expect(sampleNews?.summary).not.toContain("circle-internet-group");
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
