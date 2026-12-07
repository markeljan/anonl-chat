import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { RwaAnalyticsSnapshot } from "@/contracts/coingecko";
import { RwaBreakdownCard } from "@/components/cards/RwaBreakdownCard";
import {
  isLiveRwaAttribution,
  rwaBreakdownSummary,
  rwaCardSnapshotKey,
  rwaSnapshotCard,
  rwaSolanaMintAvailabilityCopy,
  SAMPLE_RWA_CARDS,
} from "./rwa-card";

test("a partially saved asset with missing measurements keeps its gaps and issuer ordering", () => {
  const token = {
    chains: ["ethereum"], solanaMint: null, priceUsd: null, dupSymbol: false,
  };
  const snapshot: RwaAnalyticsSnapshot = {
    assetId: "gold", name: "Gold", symbol: "XAU", assetClass: "commodity",
    issuerCount: 2, totalMarketCapUsd: 60, priceUsd: null, change24hPct: null,
    nyseSplit: null, solTokens: [], solPools: [], recentTrades: [], chartSeries: [],
    tokens: [
      { ...token, id: "a", issuer: "Small", symbol: "SM", marketCapUsd: 10 },
      { ...token, id: "b", issuer: "Large", symbol: "LG", marketCapUsd: 50 },
    ],
    dataFreshness: "partly_saved",
    attribution: { provider: "CoinGecko", url: "https://www.coingecko.com", sourceLabel: "Data by CoinGecko API" },
  };
  const card = rwaSnapshotCard(snapshot);
  expect(card).toMatchObject({
    assetId: "gold", priceUsd: null, change24hPct: null, nyseRegularPct: null,
    nyseOffHoursPct: null, solanaIssuerCount: 0,
  });
  expect(card.topIssuers.map(issuer => issuer.issuer)).toEqual(["Large", "Small"]);
  expect(card.attribution).toContain("partly saved");
});

test("saved-sample mint copy omits live unless attribution is live", () => {
  expect(isLiveRwaAttribution("Data by CoinGecko API")).toBe(true);
  expect(isLiveRwaAttribution("Data by CoinGecko API · saved sample")).toBe(false);
  expect(isLiveRwaAttribution("Data by CoinGecko API · partly saved")).toBe(false);
  expect(rwaSolanaMintAvailabilityCopy(2, "Data by CoinGecko API")).toBe("2 live on Solana");
  expect(rwaSolanaMintAvailabilityCopy(1, "Data by CoinGecko API · saved sample")).toBe(
    "1 with a Solana mint",
  );
  expect(rwaSolanaMintAvailabilityCopy(0, "Data by CoinGecko API · partly saved")).toBe(
    "0 with a Solana mint",
  );
});

test("rwaCardSnapshotKey changes when a live price replaces the sample", () => {
  const sample = SAMPLE_RWA_CARDS["circle-internet-group"];
  const live = { ...sample, priceUsd: 99.97, attribution: "Data by CoinGecko API" };
  expect(rwaCardSnapshotKey(sample)).not.toBe(rwaCardSnapshotKey(live));
  expect(rwaCardSnapshotKey(sample)).toBe(rwaCardSnapshotKey({ ...sample }));
});

test("SAMPLE_RWA_CARDS matches the CoinGecko saved-sample issuer counts", () => {
  const expected = [
    ["circle-internet-group", 11, 4],
    ["nvidia", 13, 4],
    ["tesla", 12, 4],
    ["spdr-s-p-500-etf-trust", 9, 3],
    ["invesco-qqq-etf", 9, 3],
    ["gold", 15, 6],
  ] as const;
  for (const [assetId, issuers, solana] of expected) {
    const card = SAMPLE_RWA_CARDS[assetId];
    expect(card.issuerCount).toBe(issuers);
    expect(card.solanaIssuerCount).toBe(solana);
    expect(card.topIssuers.filter((row) => row.hasSolanaMint)).toHaveLength(solana);
    expect(card.attribution).toContain("saved sample");
  }
});

test("a CRCL snapshot card keeps one of three issuers on Solana", () => {
  const snapshot: RwaAnalyticsSnapshot = {
    assetId: "circle-internet-group",
    name: "Circle",
    symbol: "CRCL",
    assetClass: "stock",
    issuerCount: 3,
    totalMarketCapUsd: 78_500_000,
    priceUsd: 41.03,
    change24hPct: -9.07,
    nyseSplit: null,
    solTokens: [
      {
        id: "backed-circle-xstock",
        issuer: "Backed Finance (xStocks)",
        symbol: "CRCLX",
        chains: ["solana", "ethereum"],
        solanaMint: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1",
        marketCapUsd: 42_855_000,
        priceUsd: 41.03,
        dupSymbol: false,
      },
    ],
    solPools: [],
    recentTrades: [],
    chartSeries: [],
    tokens: [
      {
        id: "backed-circle-xstock",
        issuer: "Backed Finance (xStocks)",
        symbol: "CRCLX",
        chains: ["solana", "ethereum"],
        solanaMint: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1",
        marketCapUsd: 42_855_000,
        priceUsd: 41.03,
        dupSymbol: false,
      },
      {
        id: "ondo-circle-tokenized",
        issuer: "Ondo Finance",
        symbol: "CRCLON",
        chains: ["ethereum"],
        solanaMint: null,
        marketCapUsd: 29_445_000,
        priceUsd: 41.00,
        dupSymbol: false,
      },
      {
        id: "dinari-circle-dshare",
        issuer: "Dinari",
        symbol: "CRCLX",
        chains: ["arbitrum"],
        solanaMint: null,
        marketCapUsd: 6_200_000,
        priceUsd: 41.14,
        dupSymbol: true,
      },
    ],
    dataFreshness: "saved_sample",
    attribution: {
      provider: "CoinGecko",
      url: "https://www.coingecko.com",
      sourceLabel: "Data by CoinGecko API",
    },
  };
  const card = rwaSnapshotCard(snapshot);
  expect(card.issuerCount).toBe(3);
  expect(card.solanaIssuerCount).toBe(1);
  expect(card.attribution).toContain("saved sample");
  expect(card.topIssuers.map((row) => row.hasSolanaMint)).toEqual([true, false, false]);
});

test("saved-sample CRCL card copy matches /rwa CRCL (4 of 11) and omits live", () => {
  const html = renderToStaticMarkup(
    createElement(RwaBreakdownCard, SAMPLE_RWA_CARDS["circle-internet-group"]),
  );
  expect(html).toContain("11 issuers · 4 with a Solana mint");
  expect(html).not.toContain("live on Solana");
  expect(html).not.toContain("no Solana mint to poll");
  expect(html).not.toContain("No live CoinGecko Solana token list");
  expect(html).toMatch(/saved sample/i);
  expect(html).toContain("last 30 days, cumulative");
  expect(html).toContain("App-computed — not a CoinGecko field.");
  expect(html).toContain("min-h-10");
  expect(html).toContain("min-w-10");
  expect(html).toContain("data-testid=\"rwa-issuer-table\"");
  expect(html).toContain("data-testid=\"rwa-spot-price\"");
  expect(html).toContain("$41.03");
  expect(html).toContain("overflow-x-hidden");
  expect(html).toContain("table-fixed");
  expect(html).not.toContain("overflow-x-auto");
  expect(html).not.toContain("min-h-7");
});

test("live CRCL attribution still says live on Solana", () => {
  const html = renderToStaticMarkup(
    createElement(RwaBreakdownCard, {
      ...SAMPLE_RWA_CARDS["circle-internet-group"],
      attribution: "Data by CoinGecko API",
    }),
  );
  expect(html).toContain("11 issuers · 4 live on Solana");
});

test("RWA desk summary names saved sample when attribution is not live", () => {
  const sample = rwaBreakdownSummary(SAMPLE_RWA_CARDS.tesla);
  expect(sample.startsWith("Saved sample, not live data.")).toBe(true);
  expect(sample).toContain("Tesla (TSLA)");
  expect(sample).toContain("$406.17");
  expect(sample).toContain("4 with a Solana mint");
  expect(sample).not.toContain("live on Solana");

  const live = rwaBreakdownSummary({
    ...SAMPLE_RWA_CARDS.tesla,
    attribution: "Data by CoinGecko API",
  });
  expect(live.startsWith("Loaded tokenized RWA telemetry")).toBe(true);
  expect(live).toContain("4 live on Solana");
  expect(live).not.toContain("Saved sample");
});
