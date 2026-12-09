import { afterEach, describe, expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { NewsTweetCardProps } from "@/contracts/cards";

mock.module("server-only", () => ({}));

const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");
const { fetchAlphaNews } = await import("@/lib/ai/data-sources");
const { alphaDeskLine } = await import("@/lib/ai/desk-lines");
const { NewsTweetCard } = await import("./NewsTweetCard");
const { FEATURED_WHALE_TAPE_CARD } = await import("@/lib/alpha/featured-whale-card");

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

function mockLiveEndpoints() {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "https://pro-api.coingecko.com/api/v3/news") {
      return new Response(
        JSON.stringify([
          {
            title: "MoneyGram Cloud Move Hits 100%, Retiring Mainframes After MGUSD Launch",
            url: "https://bsc.news/news/moneygram-cloud-move-mainframe-mgusd",
            image: null,
            author: "BSCN",
            posted_at: "2026-12-08T18:01:16Z",
            type: "news",
            source_name: "BSC News",
            related_coin_ids: ["circle-internet-group", "mgusd"],
          },
        ]),
        { status: 200 },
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
                data: { price_change_percentage_24h: { usd: 2.9001 } },
              },
            },
          ],
        }),
        { status: 200 },
      );
    }
    if (url === "https://pro-api.coingecko.com/api/v3/coins/top_gainers_losers?vs_currency=usd&duration=24h") {
      return new Response(JSON.stringify({ top_gainers: [], top_losers: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
  }) as typeof fetch;
}

describe("NewsTweetCard live & keyless truth", () => {
  test("keyed /news renders Live badge, article link, real UTC time, and omits fabricated score/delta/symbol", async () => {
    getCoinGeckoCache().invalidate();
    process.env.COINGECKO_API_KEY = "test-key-not-real";
    mockLiveEndpoints();

    const { props, dataFreshness } = await fetchAlphaNews({ topic: "/news", origin: "http://127.0.0.1:4171" });
    expect(dataFreshness).toBe("live");
    const html = renderToStaticMarkup(createElement(NewsTweetCard, props));

    expect(html).toContain(">Live<");
    expect(html).toContain("BSCN · 2026-12-08 18:01 UTC");
    expect(html).not.toContain("@BSCN");
    expect(html).toContain('href="https://bsc.news/news/moneygram-cloud-move-mainframe-mgusd"');
    expect(html).toContain(">Read article<");
    expect(html).toContain(">Circle<");
    expect(html).toContain(">mgusd<");
    expect(html).not.toContain("#circle-internet-group");
    expect(html).not.toContain("Conviction");
    expect(html).not.toContain("since post");
    expect(html).not.toContain("4.20%");
    expect(html).not.toContain("$CRCL");
    expect(html).not.toContain("$SOL");
    expect(html).not.toContain("App-computed — not a CoinGecko field.");
    expect(html).toContain("Data by CoinGecko API");
    expect(html).toContain('href="https://www.coingecko.com"');

    const line = alphaDeskLine(props, dataFreshness);
    expect(line).toContain("BSCN: MoneyGram Cloud Move");
    expect(line).not.toContain("(SOL)");
  });

  test("keyed /alpha renders Live badge, real 24h delta label, score disclaimer, and coin link", async () => {
    getCoinGeckoCache().invalidate();
    process.env.COINGECKO_API_KEY = "test-key-not-real";
    mockLiveEndpoints();

    const { props, dataFreshness } = await fetchAlphaNews({
      topic: "/alpha CRCL Solana",
      symbol: "CRCL",
      origin: "http://127.0.0.1:4171",
    });
    expect(dataFreshness).toBe("live");
    const html = renderToStaticMarkup(createElement(NewsTweetCard, props));

    expect(html).toContain(">Live<");
    // A trending item is stamped with the time of the load: today's UTC date, not a fixed one
    // (the literal "2026-12-08" here failed from 2026-12-09 00:00 UTC).
    expect(html).toContain(`CoinGecko · ${new Date().toISOString().slice(0, 10)}`);
    expect(html).toContain("$TRUMP");
    expect(html).toContain("+2.90% (24h)");
    expect(html).not.toContain("since post");
    expect(html).toContain("Conviction ");
    expect(html).toContain("App-computed — not a CoinGecko field.");
    expect(html).toContain('href="https://www.coingecko.com/en/coins/official-trump"');
    expect(html).toContain(">View coin page<");
    expect(html).toContain("Data by CoinGecko API");
  });

  test("keyless /alpha renders Saved sample badge, 2026-12-04 15:00 UTC timestamp, score disclaimer, and no fake +4.2%", async () => {
    getCoinGeckoCache().invalidate();
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;

    const { props, dataFreshness } = await fetchAlphaNews({
      topic: "/alpha CRCL Solana",
      symbol: "CRCL",
      origin: "http://127.0.0.1:4172",
    });
    expect(dataFreshness).toBe("saved_sample");
    const html = renderToStaticMarkup(createElement(NewsTweetCard, props));

    expect(html).toContain("Saved sample · not live");
    expect(html).toContain("2026-12-04 15:00 UTC");
    expect(html).toContain("$SOL");
    expect(html).toContain("Conviction 58/100");
    expect(html).toContain("App-computed — not a CoinGecko field.");
    expect(html).toContain("Data by CoinGecko API");
    expect(html).toContain("Saved sample");
    expect(html).not.toContain("4.20%");
    expect(html).not.toContain(">Read article<");
    expect(html).not.toContain(">View coin page<");

    const line = alphaDeskLine(props, dataFreshness);
    expect(line.startsWith("Saved sample, not live data.")).toBe(true);
    expect(line).toContain("(SOL)");
  });

  test("keyless /news renders Saved sample badge, Circle name, and omits score and homepage link", async () => {
    getCoinGeckoCache().invalidate();
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;

    const { props, dataFreshness } = await fetchAlphaNews({ topic: "/news" });
    expect(dataFreshness).toBe("saved_sample");
    const html = renderToStaticMarkup(createElement(NewsTweetCard, props));

    expect(html).toContain("Saved sample · not live");
    expect(html).toContain("2026-12-04 15:00 UTC");
    expect(html).toContain(">Circle<");
    expect(html).not.toContain("circle-internet-group");
    expect(html).not.toContain("Conviction");
    expect(html).not.toContain("App-computed");
    expect(html).not.toContain(">Read article<");
  });

  test("omits duplicate handle, unsafe source URLs, CoinGecko homepage news links, and CoinGecko credit on x4o2 pulses", () => {
    const dupAndUnsafe: NewsTweetCardProps = {
      itemId: "cg-news:1",
      authorLabel: "CoinGecko News",
      handle: "CoinGecko News",
      headline: "Test headline",
      body: "CoinDesk · Headline only from CoinGecko.\nSource: javascript:alert(1)",
      relatedCoinIds: [],
      publishedAt: "2026-12-08T17:00:00.000Z",
      disclaimer: "App-computed — not a CoinGecko field.",
    };
    const dupHtml = renderToStaticMarkup(createElement(NewsTweetCard, dupAndUnsafe));
    expect(dupHtml).not.toContain("CoinGecko News · 2026-12-08");
    expect(dupHtml).toContain("2026-12-08 17:00 UTC");
    expect(dupHtml).not.toContain("javascript:");
    expect(dupHtml).not.toContain("Read article");

    const homepageNews: NewsTweetCardProps = {
      ...dupAndUnsafe,
      body: "CoinGecko news · Headline only from CoinGecko.\nSource: https://www.coingecko.com",
    };
    expect(renderToStaticMarkup(createElement(NewsTweetCard, homepageNews))).not.toContain("Read article");

    const x4o2Card: NewsTweetCardProps = {
      itemId: "fomo:1",
      authorLabel: "x4o2 FOMO Pulse",
      handle: "anon#9910",
      headline: "Whale rotation",
      body: "Whale rotation on the fomo pulse.",
      relatedCoinIds: ["solana"],
      priceDeltaSincePostPct: 12.5,
      convictionScore: 70,
      publishedAt: "2026-12-08T17:00:00.000Z",
      disclaimer: "App-computed — not a CoinGecko field.",
    };
    const x4o2Html = renderToStaticMarkup(createElement(NewsTweetCard, x4o2Card));
    expect(x4o2Html).toContain("+12.50% (24h)");
    expect(x4o2Html).toContain("x4o2 pulse · no CoinGecko data on this card");
    expect(x4o2Html).not.toContain('href="https://www.coingecko.com"');
  });

  test("#whale-tape featured sample card carries Saved sample badge and attribution", () => {
    const html = renderToStaticMarkup(createElement(NewsTweetCard, FEATURED_WHALE_TAPE_CARD));
    expect(html).toContain("Saved sample · not live");
    expect(html).toContain("Saved sample");
    expect(html).toContain("Data by CoinGecko API");
    expect(html).toContain('href="https://www.coingecko.com"');
    expect(html).toContain("App-computed — not a CoinGecko field.");
  });
});
