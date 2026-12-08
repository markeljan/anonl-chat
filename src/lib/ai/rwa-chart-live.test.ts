import { afterEach, describe, expect, mock, test } from "bun:test";
import { getCoinGeckoCache } from "@/lib/coingecko/cache";
import { CHART_LIVE_ATTRIBUTION, CHART_SAMPLE_ATTRIBUTION, isSampleChart } from "./sample-labels";

mock.module("server-only", () => ({}));

const { fetchChartCardProps } = await import("./data-sources");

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

describe("fetchChartCardProps live RWA market chart path", () => {
  test("keyed RWA chart queries /rwas/{id}/market_chart and returns live 90d tokenized_prices", async () => {
    getCoinGeckoCache().invalidate();
    process.env.COINGECKO_API_KEY = "test-key-not-real";
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("/rwas/circle-internet-group/market_chart")) {
        return new Response(
          JSON.stringify({
            tokenized_prices: [
              [1_788_969_600_000, 90.0],
              [1_792_857_600_000, 60.0],
              [1_796_745_600_000, 45.0],
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
    }) as typeof fetch;

    const props = await fetchChartCardProps({
      coinId: "circle-internet-group",
      symbol: "CRCL",
      timeframe: "90d",
    });

    expect(calls).toEqual([
      "https://pro-api.coingecko.com/api/v3/rwas/circle-internet-group/market_chart?days=90",
    ]);
    expect(props.timeframe).toBe("90d");
    expect(props.attribution).toBe(CHART_LIVE_ATTRIBUTION);
    expect(isSampleChart(props)).toBe(false);
    expect(props.currentPriceUsd).toBe(45);
    expect(props.changePct).toBe(-50);
    expect(props.points).toHaveLength(3);
  });

  test("keyed RWA chart falls back to recorded 30d sample when upstream /rwas/{id}/market_chart fails", async () => {
    getCoinGeckoCache().invalidate();
    process.env.COINGECKO_API_KEY = "test-key-not-real";
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "upstream error" }), { status: 503 })) as unknown as typeof fetch;

    const props = await fetchChartCardProps({
      coinId: "circle-internet-group",
      symbol: "CRCL",
      timeframe: "90d",
    });

    expect(props.timeframe).toBe("30d");
    expect(props.attribution).toBe(CHART_SAMPLE_ATTRIBUTION);
    expect(isSampleChart(props)).toBe(true);
  });

  test("keyless RWA chart makes zero upstream fetches and preserves the 30d saved sample", async () => {
    getCoinGeckoCache().invalidate();
    delete process.env.COINGECKO_API_KEY;
    delete process.env.COINGECKO_PRO_API_KEY;
    let fetches = 0;
    globalThis.fetch = (async () => {
      fetches += 1;
      throw new Error("unexpected fetch in keyless mode");
    }) as unknown as typeof fetch;

    const props = await fetchChartCardProps({
      coinId: "circle-internet-group",
      symbol: "CRCL",
      timeframe: "90d",
    });

    expect(fetches).toBe(0);
    expect(props.timeframe).toBe("30d");
    expect(props.attribution).toBe(CHART_SAMPLE_ATTRIBUTION);
    expect(isSampleChart(props)).toBe(true);
  });
});
