import { describe, expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ROOM_DEFINITIONS } from "@/contracts";
import type { RwaAnalyticsSnapshot } from "@/contracts/coingecko";

mock.module("server-only", () => ({}));

const { SAMPLE_RWA_CARDS, rwaSnapshotCard } = await import("./rwa-card");
const { figuresFreshness, seededCardLabel } = await import("./seeded-card-label");
const { RwaBreakdownCard } = await import("@/components/cards/RwaBreakdownCard");

const {
  SEEDED_RWA_COLD_COINGECKO_REQUESTS,
  SEEDED_RWA_READ_TIMEOUT_MS,
  SEEDED_RWA_SAMPLE,
  SEEDED_RWA_WARM_COINGECKO_REQUESTS,
  loadSeededRwaCard,
  loadSeededRwaCardForRoom,
} = await import("./seeded-rwa-load");

const LIVE_PRICE = 88.5;

function snapshot(freshness: RwaAnalyticsSnapshot["dataFreshness"], priceUsd = LIVE_PRICE): RwaAnalyticsSnapshot {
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

function labelFromCard(card: { attribution: string }): string {
  return seededCardLabel({ coingeckoFigures: figuresFreshness(card.attribution) });
}

describe("seeded CRCL card server load", () => {
  test("keyless never calls CoinGecko and keeps today's sample and sample label", async () => {
    let calls = 0;
    const card = await loadSeededRwaCard(
      () => false,
      async () => {
        calls += 1;
        return snapshot("live");
      },
    );
    expect(calls).toBe(0);
    expect(card).toBe(SEEDED_RWA_SAMPLE);
    expect(card).toBe(SAMPLE_RWA_CARDS["circle-internet-group"]);
    expect(card.priceUsd).toBe(41.029);
    expect(card.attribution).toContain("saved sample");
    expect(figuresFreshness(card.attribution)).toBe("saved");
    expect(labelFromCard(card)).toBe("Saved room sample");
  });

  test("keyed + upstream ok gives live props and a live label derived from the card", async () => {
    let assetId = "";
    const live = snapshot("live");
    const card = await loadSeededRwaCard(
      () => true,
      async (id) => {
        assetId = id;
        return live;
      },
    );
    expect(assetId).toBe("circle-internet-group");
    expect(card).toEqual(rwaSnapshotCard(live));
    expect(card.priceUsd).toBe(LIVE_PRICE);
    expect(card.attribution).toBe("Data by CoinGecko API");
    expect(card.attribution).not.toContain("saved");
    expect(figuresFreshness(card.attribution)).toBe("live");
    expect(labelFromCard(card)).toBe("Seeded room card · live CoinGecko data");
    const html = renderToStaticMarkup(createElement(RwaBreakdownCard, card));
    expect(html).toContain("Data by CoinGecko API");
    expect(html).toContain("App-computed — not a CoinGecko field.");
    expect(html).not.toMatch(/saved sample/i);
  });

  test("keyed + partly saved snapshot keeps the partly-saved attribution and label", async () => {
    const partial = snapshot("partly_saved");
    const card = await loadSeededRwaCard(
      () => true,
      async () => partial,
    );
    expect(card.attribution).toBe("Data by CoinGecko API · partly saved");
    expect(figuresFreshness(card.attribution)).toBe("partly_saved");
    expect(labelFromCard(card)).toBe("Seeded room card · partly saved");
  });

  test("keyed + full saved_sample fallback (rate limit / all endpoints down) keeps today's sample", async () => {
    const card = await loadSeededRwaCard(
      () => true,
      async () => snapshot("saved_sample", 41.03),
    );
    expect(card).toBe(SEEDED_RWA_SAMPLE);
    expect(labelFromCard(card)).toBe("Saved room sample");
  });

  test("keyed + slow upstream falls back inside the cap with the sample label", async () => {
    let calls = 0;
    const started = Date.now();
    const card = await loadSeededRwaCard(
      () => true,
      () =>
        new Promise((resolve) => {
          calls += 1;
          setTimeout(() => resolve(snapshot("live")), 200);
        }),
      20,
    );
    expect(Date.now() - started).toBeLessThan(150);
    expect(calls).toBe(1);
    expect(card).toBe(SEEDED_RWA_SAMPLE);
    expect(labelFromCard(card)).toBe("Saved room sample");
    expect(SEEDED_RWA_READ_TIMEOUT_MS).toBe(1_500);
    expect(SEEDED_RWA_COLD_COINGECKO_REQUESTS).toBe(9);
    expect(SEEDED_RWA_WARM_COINGECKO_REQUESTS).toBe(0);
  });

  test("keyed + upstream error keeps today's sample", async () => {
    const card = await loadSeededRwaCard(
      () => true,
      async () => {
        throw new Error("429");
      },
    );
    expect(card).toBe(SEEDED_RWA_SAMPLE);
    expect(labelFromCard(card)).toBe("Saved room sample");
  });

  test("non-rwa-stocks rooms never call the loader and keep today's sample", async () => {
    const rooms = ROOM_DEFINITIONS.map((room) => room.slug).filter((slug) => slug !== "rwa-stocks");
    expect(rooms.length).toBeGreaterThan(0);
    for (const room of rooms) {
      let calls = 0;
      const card = await loadSeededRwaCardForRoom(
        room,
        () => true,
        async () => {
          calls += 1;
          return snapshot("live");
        },
      );
      expect(calls).toBe(0);
      expect(card).toBe(SEEDED_RWA_SAMPLE);
      expect(labelFromCard(card)).toBe("Saved room sample");
    }
  });

  test("rwa-stocks still loads through the 1.5 s cap", async () => {
    const live = snapshot("live");
    const card = await loadSeededRwaCardForRoom(
      "rwa-stocks",
      () => true,
      async () => live,
    );
    expect(card).toEqual(rwaSnapshotCard(live));
    expect(labelFromCard(card)).toBe("Seeded room card · live CoinGecko data");

    let calls = 0;
    const started = Date.now();
    const timedOut = await loadSeededRwaCardForRoom(
      "rwa-stocks",
      () => true,
      () =>
        new Promise((resolve) => {
          calls += 1;
          setTimeout(() => resolve(snapshot("live")), 200);
        }),
      20,
    );
    expect(Date.now() - started).toBeLessThan(150);
    expect(calls).toBe(1);
    expect(timedOut).toBe(SEEDED_RWA_SAMPLE);
    expect(labelFromCard(timedOut)).toBe("Saved room sample");
  });
});
