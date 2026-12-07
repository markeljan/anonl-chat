import { expect, test } from "bun:test";
import type { RwaAnalyticsSnapshot } from "@/contracts/coingecko";
import { rwaSnapshotCard } from "./rwa-card";
import {
  SEEDED_RWA_API_PATH,
  SEEDED_RWA_CLIENT_TIMEOUT_MS,
  acceptSeededRwaApiBody,
  requestSeededRwaCard,
} from "./seeded-rwa-client";

function snapshot(freshness: RwaAnalyticsSnapshot["dataFreshness"], priceUsd = 88.5): RwaAnalyticsSnapshot {
  const token = {
    id: "backed-circle-xstock",
    issuer: "xStocks",
    symbol: "CRCLX",
    chains: ["solana"],
    solanaMint: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1",
    marketCapUsd: 90_000_000,
    priceUsd,
    dupSymbol: false,
  };
  return {
    assetId: "circle-internet-group",
    name: "Circle Internet Group",
    symbol: "CRCL",
    assetClass: "stock",
    issuerCount: 3,
    totalMarketCapUsd: 120_000_000,
    priceUsd,
    change24hPct: 1.25,
    nyseSplit: {
      regularSessionReturnPct: 0.4,
      offHoursReturnPct: 0.2,
      totalReturnPct: 0.6,
      regularHoursCount: 10,
      offHoursCount: 20,
      windowDays: 30,
      computedNote: "App-computed from CoinGecko hourly market chart — not a CoinGecko field",
    },
    solTokens: [token],
    solPools: [],
    recentTrades: [],
    chartSeries: [],
    tokens: [token],
    dataFreshness: freshness,
    attribution: {
      provider: "CoinGecko",
      url: "https://www.coingecko.com",
      sourceLabel: "Data by CoinGecko API",
    },
  };
}

const stalled = Object.assign(
  (_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason), { once: true });
    }),
  { preconnect: globalThis.fetch.preconnect },
) as typeof fetch;

test("acceptSeededRwaApiBody keeps the sample unless the body is live or partly saved", () => {
  const live = snapshot("live");
  expect(acceptSeededRwaApiBody(live)).toEqual(rwaSnapshotCard(live));
  expect(acceptSeededRwaApiBody(snapshot("partly_saved"))?.attribution).toContain("partly saved");
  expect(acceptSeededRwaApiBody(snapshot("saved_sample"))).toBeNull();
  expect(acceptSeededRwaApiBody(null)).toBeNull();
  expect(acceptSeededRwaApiBody({ ok: false, error: "RWA analytics temporarily unavailable" })).toBeNull();
  expect(acceptSeededRwaApiBody({ dataFreshness: "live" })).toBeNull();
});

test("requestSeededRwaCard hits the CRCL route once and returns null on failure, abort, or timeout", async () => {
  expect(SEEDED_RWA_CLIENT_TIMEOUT_MS).toBe(4_000);
  const urls: string[] = [];
  const live = snapshot("live");
  const ok = Object.assign(async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return Response.json(live);
  }, { preconnect: globalThis.fetch.preconnect }) as typeof fetch;
  expect(await requestSeededRwaCard(new AbortController().signal, ok)).toEqual(rwaSnapshotCard(live));
  expect(urls).toEqual([SEEDED_RWA_API_PATH]);

  const sample = Object.assign(async () => Response.json(snapshot("saved_sample")), {
    preconnect: globalThis.fetch.preconnect,
  }) as typeof fetch;
  expect(await requestSeededRwaCard(new AbortController().signal, sample)).toBeNull();

  const err = Object.assign(async () => Response.json({}, { status: 500 }), {
    preconnect: globalThis.fetch.preconnect,
  }) as typeof fetch;
  expect(await requestSeededRwaCard(new AbortController().signal, err)).toBeNull();

  const down = Object.assign(async () => {
    throw new TypeError("fetch failed");
  }, { preconnect: globalThis.fetch.preconnect }) as typeof fetch;
  expect(await requestSeededRwaCard(new AbortController().signal, down)).toBeNull();

  const already = new AbortController();
  already.abort();
  let calls = 0;
  const counted = Object.assign(async () => {
    calls += 1;
    return Response.json(live);
  }, { preconnect: globalThis.fetch.preconnect }) as typeof fetch;
  expect(await requestSeededRwaCard(already.signal, counted)).toBeNull();
  expect(calls).toBe(0);

  const started = Date.now();
  expect(await requestSeededRwaCard(new AbortController().signal, stalled, 20)).toBeNull();
  expect(Date.now() - started).toBeLessThan(150);
});
