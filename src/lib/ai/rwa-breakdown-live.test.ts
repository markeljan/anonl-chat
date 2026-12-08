import { afterEach, describe, expect, mock, test } from "bun:test";
import { RWA_TRACKED_ASSETS } from "@/contracts/coingecko";
import { SAMPLE_RWA_CARDS } from "./rwa-card";

mock.module("server-only", () => ({}));

const { getCoinGeckoCache } = await import("@/lib/coingecko/cache");
const { fetchRwaBreakdownProps } = await import("./data-sources");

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

// 2026-12-07 is a Monday:
// 13:00 UTC -> 15:00 UTC (regular +10%) -> 16:00 UTC (regular +10%) -> 22:00 UTC (off-hours -5%) -> 23:00 UTC (off-hours -5%)
const SAMPLE_LIVE_RWA_SERIES: Array<[number, number]> = [
  [Date.UTC(2026, 11, 7, 13, 0, 0), 100],
  [Date.UTC(2026, 11, 7, 15, 0, 0), 110],
  [Date.UTC(2026, 11, 7, 16, 0, 0), 121],
  [Date.UTC(2026, 11, 7, 22, 0, 0), 114.95],
  [Date.UTC(2026, 11, 7, 23, 0, 0), 109.2025],
];

describe("fetchRwaBreakdownProps fallback step 2 (/rwas/{id} + /rwas/{id}/market_chart)", () => {
  test("queries /rwas/{id}?tokenized_market_data=true and /rwas/{id}/market_chart?days=7 and stamps partly saved", async () => {
    getCoinGeckoCache().invalidate();
    process.env.COINGECKO_API_KEY = "test-key-not-real";
    const calls: string[] = [];

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url === "https://pro-api.coingecko.com/api/v3/rwas/circle-internet-group?tokenized_market_data=true") {
        return new Response(
          JSON.stringify({
            id: "circle-internet-group",
            symbol: "crcl",
            name: "Circle Internet Group",
            tokenized_market_data: {
              current_price: 45.52,
              price_change_percentage_24h: -1.44949,
              market_cap: 289_806_646,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === "https://pro-api.coingecko.com/api/v3/rwas/circle-internet-group/market_chart?days=7") {
        return new Response(
          JSON.stringify({
            tokenized_prices: SAMPLE_LIVE_RWA_SERIES,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
    }) as typeof fetch;

    const props = await fetchRwaBreakdownProps({ assetId: "circle-internet-group" });

    expect(calls.sort()).toEqual([
      "https://pro-api.coingecko.com/api/v3/rwas/circle-internet-group/market_chart?days=7",
      "https://pro-api.coingecko.com/api/v3/rwas/circle-internet-group?tokenized_market_data=true",
    ]);
    expect(calls.some((u) => u.includes("/coins/"))).toBe(false);
    expect(props.priceUsd).toBe(45.52);
    expect(props.change24hPct).toBe(-1.45);
    expect(props.totalMarketCapUsd).toBe(289_806_646);
    expect(props.nyseRegularPct).toBe(21);
    expect(props.nyseOffHoursPct).toBe(-9.75);
    expect(props.attribution).toBe("Data by CoinGecko API · partly saved");
  });

  test("stays saved sample when 200 payloads contain no usable live market fields or tokenized_prices", async () => {
    getCoinGeckoCache().invalidate();
    process.env.COINGECKO_API_KEY = "test-key-not-real";

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/market_chart")) {
        return new Response(JSON.stringify({ tokenized_prices: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ id: "circle-internet-group", name: "Circle Internet Group", symbol: "crcl" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const props = await fetchRwaBreakdownProps({ assetId: "circle-internet-group" });
    const sample = SAMPLE_RWA_CARDS["circle-internet-group"];

    expect(props.priceUsd).toBe(sample.priceUsd);
    expect(props.change24hPct).toBe(sample.change24hPct);
    expect(props.totalMarketCapUsd).toBe(sample.totalMarketCapUsd);
    expect(props.nyseRegularPct).toBe(sample.nyseRegularPct);
    expect(props.nyseOffHoursPct).toBe(sample.nyseOffHoursPct);
    expect(props.attribution).toBe("Data by CoinGecko API · saved sample");
  });

  test("stamps partly saved when only /rwas/{id}/market_chart returns live tokenized_prices", async () => {
    getCoinGeckoCache().invalidate();
    process.env.COINGECKO_API_KEY = "test-key-not-real";

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/market_chart")) {
        return new Response(JSON.stringify({ tokenized_prices: SAMPLE_LIVE_RWA_SERIES }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "upstream error" }), { status: 503 });
    }) as typeof fetch;

    const props = await fetchRwaBreakdownProps({ assetId: "circle-internet-group" });
    const sample = SAMPLE_RWA_CARDS["circle-internet-group"];

    expect(props.priceUsd).toBe(sample.priceUsd);
    expect(props.nyseRegularPct).toBe(21);
    expect(props.nyseOffHoursPct).toBe(-9.75);
    expect(props.attribution).toBe("Data by CoinGecko API · partly saved");
  });

  test("routes every tracked RWA asset through /rwas/{id} and never /coins/{id}", async () => {
    process.env.COINGECKO_API_KEY = "test-key-not-real";

    for (const asset of RWA_TRACKED_ASSETS) {
      getCoinGeckoCache().invalidate();
      const calls: string[] = [];
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith(`/rwas/${asset.id}?tokenized_market_data=true`)) {
          return new Response(
            JSON.stringify({
              id: asset.id,
              symbol: asset.ticker.toLowerCase(),
              name: asset.name,
              tokenized_market_data: { current_price: 123.45, price_change_percentage_24h: 1.25, market_cap: 500_000_000 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url.endsWith(`/rwas/${asset.id}/market_chart?days=7`)) {
          return new Response(JSON.stringify({ tokenized_prices: SAMPLE_LIVE_RWA_SERIES }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ error: "unexpected path" }), { status: 404 });
      }) as typeof fetch;

      const props = await fetchRwaBreakdownProps({ assetId: asset.id });
      expect(calls.sort()).toEqual([
        `https://pro-api.coingecko.com/api/v3/rwas/${asset.id}/market_chart?days=7`,
        `https://pro-api.coingecko.com/api/v3/rwas/${asset.id}?tokenized_market_data=true`,
      ]);
      expect(props.priceUsd).toBe(123.45);
      expect(props.attribution).toBe("Data by CoinGecko API · partly saved");
    }
  });

  test("keyless fallback makes zero upstream fetches and returns saved sample", async () => {
    getCoinGeckoCache().invalidate();
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    let fetches = 0;
    globalThis.fetch = (async () => {
      fetches += 1;
      throw new Error("unexpected fetch in keyless mode");
    }) as unknown as typeof fetch;

    const props = await fetchRwaBreakdownProps({ assetId: "circle-internet-group" });
    expect(fetches).toBe(0);
    expect(props.attribution).toBe("Data by CoinGecko API · saved sample");
    expect(props.priceUsd).toBe(SAMPLE_RWA_CARDS["circle-internet-group"].priceUsd);
  });
});
