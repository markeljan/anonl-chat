import { expect, test } from "bun:test";
import type { RwaAnalyticsSnapshot } from "@/contracts/coingecko";
import { rwaSnapshotCard } from "./rwa-card";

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
