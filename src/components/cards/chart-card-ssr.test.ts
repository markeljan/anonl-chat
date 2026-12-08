import { afterEach, describe, expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("server-only", () => ({}));
const { fetchChartCardProps } = await import("@/lib/ai/data-sources");
const { ChartCard } = await import("./ChartCard");
const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");

test("ChartCard renders its SVG <title> as one string: no React array-children warning", async () => {
  const props = await fetchChartCardProps({ coinId: "solana", symbol: "SOL", timeframe: "7d" });
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => errors.push(args.map(String).join(" "));
  let html = "";
  try {
    html = renderToStaticMarkup(createElement(ChartCard, props as never));
  } finally {
    console.error = original;
  }
  expect(errors.filter((e) => /<title>|title/.test(e))).toEqual([]);
  expect(html).toMatch(/<title>[^<]+ \(7d\) price history<\/title>/);
});

test("ChartCard stretches its series across the card width with round strokes (judge rehearsal, 2026-12-08)", async () => {
  const props = await fetchChartCardProps({ coinId: "solana", symbol: "SOL", timeframe: "7d" });
  const html = renderToStaticMarkup(createElement(ChartCard, props as never));
  const svg = html.match(/<svg[^>]*role="img"[^>]*>/)?.[0] ?? "";
  // The default "xMidYMid meet" drew a 420x132 series in the middle half of a 800 px wide card.
  expect(svg).toContain('preserveAspectRatio="none"');
  expect(svg).toContain('viewBox="0 0 420 132"');
  // The price line keeps a 2.25 px stroke however far the SVG is stretched.
  expect(html).toMatch(/<path d="M[^"]+" fill="none"[^>]*stroke-width="2.25"[^>]*vector-effect="non-scaling-stroke"/);
});

describe("ChartCard states its freshness on the card (judge rehearsal F7)", () => {
  const realFetch = globalThis.fetch;
  const savedKey = process.env.COINGECKO_API_KEY;
  const savedProKey = process.env.COINGECKO_PRO_API_KEY;
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (savedKey === undefined) delete process.env.COINGECKO_API_KEY;
    else process.env.COINGECKO_API_KEY = savedKey;
    if (savedProKey === undefined) delete process.env.COINGECKO_PRO_API_KEY;
    else process.env.COINGECKO_PRO_API_KEY = savedProKey;
  });
  const badge = (html: string) => html.match(/<span data-testid="chart-freshness"[^>]*>([^<]*)<\/span>/);

  test("keyed: the live CoinGecko series shows the green Live badge and no sample note", async () => {
    getCoinGeckoCache().invalidate();
    process.env.COINGECKO_API_KEY = "test-key-not-real";
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ prices: [[1, 100], [2, 105], [3, 110]] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as unknown as typeof fetch;
    const props = await fetchChartCardProps({ coinId: "solana", symbol: "SOL", timeframe: "7d" });
    const html = renderToStaticMarkup(createElement(ChartCard, props as never));
    const live = badge(html);
    expect(live?.[1]).toBe("Live");
    expect(live?.[0]).toContain("text-emerald-200");
    expect(html).not.toContain("chart-saved-sample");
    expect(html).not.toMatch(/Saved sample/i);
    expect(html).toContain('href="https://www.coingecko.com"');
    expect(html).toContain("App-computed — not a CoinGecko field.");
  });

  test("keyless: the recorded series shows the amber saved-sample badge (scan/dossier wording)", async () => {
    getCoinGeckoCache().invalidate();
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    const props = await fetchChartCardProps({ coinId: "solana", symbol: "SOL", timeframe: "7d" });
    const html = renderToStaticMarkup(createElement(ChartCard, props as never));
    const saved = badge(html);
    expect(saved?.[1]).toBe("Saved sample · not live");
    expect(saved?.[0]).toContain("text-amber-200");
    expect(html).toContain("chart-saved-sample");
    expect(html).not.toMatch(/>Live</);
  });

  test("props the chart server did not build carry no freshness claim", () => {
    const html = renderToStaticMarkup(
      createElement(ChartCard, {
        title: "Solana (SOL)",
        symbol: "SOL",
        coinId: "solana",
        timeframe: "7d",
        currentPriceUsd: 1,
        changePct: 0,
        points: [{ ts: 1, price: 1 }, { ts: 2, price: 1 }],
        attribution: "Data by CoinGecko API · something else",
      } as never),
    );
    expect(badge(html)).toBeNull();
  });
});
